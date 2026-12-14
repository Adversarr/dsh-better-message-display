/**
 * Lightweight, zero-dependency, streaming-safe React Markdown + unified-diff renderer.
 * Shared by `code-comment`, `callout` and `details`.
 *
 * Security invariants:
 * - Renders strictly via React elements (ZERO `dangerouslySetInnerHTML`, ZERO raw HTML parsing).
 * - Limits the input to 65,536 UTF-16 code units and 1,500 lines.
 * - Links strictly allowlist `http:` and `https:` URLs (`rel="noopener noreferrer" target="_blank"`).
 * - Raw HTML tags render literally as escaped text.
 */

import { useTranslation } from '../messages.ts'
import { Fragment, useEffect, useMemo, useRef, useState } from 'react'
import type { CSSProperties, ReactNode } from 'react'
import { matchFenceOpen, matchesFenceClose } from './fence.ts'
import { ChartBlock } from '../chart/ChartBlock.tsx'
import type { ChartEngineAdapter } from '../chart/echarts-runtime.ts'
import { MermaidBlock } from '../mermaid/MermaidBlock.tsx'
import type { MermaidRenderBackend } from '../mermaid/engine.ts'
import type { DisplayDensityPreference } from '../preferences.ts'
import type { DshTheme } from '../theme.ts'
import { ActionToolbar } from '../ui/ActionToolbar.tsx'
import { CheckIcon, CopyIcon, WrapIcon } from '../ui/Icons.tsx'

export const MAX_SAFE_MARKDOWN_CHARS = 64 * 1024
export const MAX_SAFE_MARKDOWN_LINES = 1500
export const MAX_SAFE_TABLE_COLUMNS = 20
export const MAX_NESTED_VISUALIZATIONS = 2

export interface SafeMarkdownProps {
  readonly markdown: string
  readonly theme: DshTheme
  readonly density?: DisplayDensityPreference
  readonly streaming?: boolean
  /** Opt-in non-recursive dispatch for up to 2 explicitly closed nested `mermaid`/`chart` blocks. */
  readonly allowVisualizations?: boolean
  readonly sessionId?: string
  /** Visibility hint forwarded to nested charts (e.g. collapsed Details disclosure). Defaults to true. */
  readonly visible?: boolean
  /** True when the container's untrimmed body ended with a newline (proves a tail closer terminated). */
  readonly bodyEndsWithNewline?: boolean
  /** Optional test overrides for deterministic nested visualization tests. */
  readonly mermaidBackend?: MermaidRenderBackend
  readonly chartEngine?: ChartEngineAdapter
}

type TableAlign = 'left' | 'center' | 'right' | null

type BlockNode =
  | { readonly kind: 'heading'; readonly level: 1 | 2 | 3 | 4; readonly text: string }
  | { readonly kind: 'paragraph'; readonly text: string }
  | { readonly kind: 'blockquote'; readonly lines: readonly string[] }
  | { readonly kind: 'ul'; readonly items: readonly string[] }
  | { readonly kind: 'ol'; readonly items: readonly string[] }
  | { readonly kind: 'hr' }
  | {
      readonly kind: 'table'
      readonly headers: readonly string[]
      readonly alignments: readonly TableAlign[]
      readonly rows: readonly (readonly string[])[]
    }
  | {
      readonly kind: 'code'
      readonly lang: string
      readonly meta: string | undefined
      readonly code: string
      readonly openLine: number
      readonly unclosed: boolean
      readonly closedBeforeTruncation: boolean
      readonly closedBeforeBoundary: boolean
    }

const HEADING_RE = /^(#{1,4})\s+(.+)$/
const UL_ITEM_RE = /^\s*[-*+]\s+(.*)$/
const OL_ITEM_RE = /^\s*\d+\.\s+(.*)$/
const HR_RE = /^\s*(?:---+|\*\*\*+|___+)\s*$/
const SAFE_URL_RE = /^https?:\/\/[^\s<>"]+$/i
const TABLE_DELIM_CELL_RE = /^:?-{3,}:?$/

interface SplitTableRowResult {
  readonly cells: string[]
  readonly overflowed: boolean
}

function splitTableRow(line: string): SplitTableRowResult | null {
  const trimmed = line.trim()
  if (!trimmed.includes('|')) return null
  let inner = trimmed
  if (inner.startsWith('|')) inner = inner.slice(1)
  if (inner.endsWith('|') && !inner.endsWith('\\|')) inner = inner.slice(0, -1)
  const cells: string[] = []
  let buf = ''
  let overflowed = false
  for (let i = 0; i < inner.length; i++) {
    const ch = inner[i]!
    if (ch === '\\' && inner[i + 1] === '|') {
      buf += '|'
      i++
      continue
    }
    if (ch === '|') {
      cells.push(buf.trim())
      buf = ''
      if (cells.length >= MAX_SAFE_TABLE_COLUMNS) {
        overflowed = true
        break
      }
      continue
    }
    buf += ch
  }
  if (!overflowed) {
    cells.push(buf.trim())
  }
  return cells.length > 0 ? { cells, overflowed } : null
}

function parseTableDelimiterRow(line: string): TableAlign[] | null {
  const split = splitTableRow(line)
  if (!split || split.overflowed || split.cells.length === 0) return null
  const aligns: TableAlign[] = []
  for (const cell of split.cells) {
    if (!TABLE_DELIM_CELL_RE.test(cell)) return null
    const left = cell.startsWith(':')
    const right = cell.endsWith(':')
    if (left && right) aligns.push('center')
    else if (right) aligns.push('right')
    else if (left) aligns.push('left')
    else aligns.push(null)
  }
  return aligns
}

function isValidTableStart(lines: readonly string[], startIdx: number): boolean {
  if (startIdx + 1 >= lines.length) return false
  const headerLine = lines[startIdx]!
  if (!headerLine.includes('|')) return false
  const headerSplit = splitTableRow(headerLine)
  if (!headerSplit || headerSplit.overflowed) return false
  const alignments = parseTableDelimiterRow(lines[startIdx + 1]!)
  if (!alignments || headerSplit.cells.length !== alignments.length) return false
  // Pre-scan body rows so tables exceeding MAX_SAFE_TABLE_COLUMNS fall back cleanly to literal Markdown
  // instead of silently dropping trailing columns.
  for (let r = startIdx + 2; r < lines.length; r++) {
    const rowLine = lines[r]!
    if (rowLine.trim().length === 0 || !rowLine.includes('|')) break
    if (matchFenceOpen(rowLine.trimStart()) !== null) break
    const rowSplit = splitTableRow(rowLine)
    if (!rowSplit) break
    if (rowSplit.overflowed || rowSplit.cells.length > MAX_SAFE_TABLE_COLUMNS) return false
  }
  return true
}

function isSafeHttpUrl(raw: string): boolean {
  const trimmed = raw.trim()
  if (!SAFE_URL_RE.test(trimmed)) return false
  try {
    const parsed = new URL(trimmed)
    return parsed.protocol === 'http:' || parsed.protocol === 'https:'
  } catch {
    return false
  }
}

function parseBlocks(
  rawInput: string,
  bodyEndsWithNewline: boolean,
): {
  readonly blocks: readonly BlockNode[]
  readonly truncated: boolean
} {
  let truncated = false
  let text = rawInput
  if (text.length > MAX_SAFE_MARKDOWN_CHARS) {
    text = text.slice(0, MAX_SAFE_MARKDOWN_CHARS)
    truncated = true
  }

  let lines = text.split(/\r?\n/)
  if (lines.length > MAX_SAFE_MARKDOWN_LINES) {
    lines = lines.slice(0, MAX_SAFE_MARKDOWN_LINES)
    truncated = true
  }

  const blocks: BlockNode[] = []
  let i = 0
  const n = lines.length

  while (i < n) {
    const line = lines[i]!
    if (line.trim().length === 0) {
      i++
      continue
    }

    // 1. Fenced code block (homogeneous 3+ backticks or tildes; tracks exact closing line vs boundary)
    const fenceMatch = matchFenceOpen(line.trimStart())
    if (fenceMatch) {
      const openLine = i
      const { lang, meta } = fenceMatch
      const codeLines: string[] = []
      let closed = false
      let closingLineIdx = -1
      i++
      while (i < n) {
        const current = lines[i]!
        const trimmed = current.trim()
        if (matchesFenceClose(trimmed, fenceMatch)) {
          closed = true
          closingLineIdx = i
          i++
          break
        }
        codeLines.push(current)
        i++
      }
      const closedBeforeTruncation = closed && (!truncated || closingLineIdx < n - 1)
      const closedBeforeBoundary =
        closedBeforeTruncation && (closingLineIdx < n - 1 || (!truncated && bodyEndsWithNewline))
      blocks.push({
        kind: 'code',
        lang,
        meta,
        code: codeLines.join('\n'),
        openLine,
        unclosed: !closed,
        closedBeforeTruncation,
        closedBeforeBoundary,
      })
      continue
    }

    // 2. Thematic break
    if (HR_RE.test(line)) {
      blocks.push({ kind: 'hr' })
      i++
      continue
    }

    // 3. Heading
    const headingMatch = HEADING_RE.exec(line.trimStart())
    if (headingMatch) {
      const level = Math.min(4, Math.max(1, headingMatch[1]!.length)) as 1 | 2 | 3 | 4
      blocks.push({ kind: 'heading', level, text: headingMatch[2]!.trim() })
      i++
      continue
    }

    // 4. Blockquote
    if (line.trimStart().startsWith('>')) {
      const quoteLines: string[] = []
      while (i < n && lines[i]!.trimStart().startsWith('>')) {
        quoteLines.push(lines[i]!.trimStart().replace(/^>\s?/, ''))
        i++
      }
      blocks.push({ kind: 'blockquote', lines: quoteLines })
      continue
    }

    // 5. Unordered list
    if (UL_ITEM_RE.test(line)) {
      const items: string[] = []
      while (i < n) {
        const m = UL_ITEM_RE.exec(lines[i]!)
        if (!m) break
        items.push(m[1]!.trim())
        i++
      }
      blocks.push({ kind: 'ul', items })
      continue
    }

    // 6. Ordered list
    if (OL_ITEM_RE.test(line)) {
      const items: string[] = []
      while (i < n) {
        const m = OL_ITEM_RE.exec(lines[i]!)
        if (!m) break
        items.push(m[1]!.trim())
        i++
      }
      blocks.push({ kind: 'ol', items })
      continue
    }

    // 6.5. GFM pipe table (header row + delimiter row + 0+ body rows, <= MAX_SAFE_TABLE_COLUMNS;
    // wider tables fall back to literal Markdown so columns are never silently dropped)
    if (isValidTableStart(lines, i)) {
      const headerCells = splitTableRow(line)!.cells
      const alignments = parseTableDelimiterRow(lines[i + 1]!)!
      i += 2
      const rows: string[][] = []
      while (i < n) {
        const rowLine = lines[i]!
        if (rowLine.trim().length === 0 || !rowLine.includes('|')) break
        if (matchFenceOpen(rowLine.trimStart()) !== null) break
        const parsedRow = splitTableRow(rowLine)
        if (!parsedRow) break
        const normalized = headerCells.map((_, colIdx) => parsedRow.cells[colIdx] ?? '')
        rows.push(normalized)
        i++
      }
      blocks.push({
        kind: 'table',
        headers: headerCells,
        alignments,
        rows,
      })
      continue
    }

    // 7. Paragraph (collect consecutive non-special lines)
    const paraLines: string[] = [line]
    i++
    while (i < n) {
      const next = lines[i]!
      if (
        next.trim().length === 0 ||
        matchFenceOpen(next.trimStart()) !== null ||
        HEADING_RE.test(next.trimStart()) ||
        HR_RE.test(next) ||
        next.trimStart().startsWith('>') ||
        UL_ITEM_RE.test(next) ||
        OL_ITEM_RE.test(next) ||
        isValidTableStart(lines, i)
      ) {
        break
      }
      paraLines.push(next)
      i++
    }
    blocks.push({ kind: 'paragraph', text: paraLines.join('\n') })
  }

  return { blocks, truncated }
}

/**
 * Linear-time inline tokenizer supporting code spans, bold, italic, strikethrough, and http(s) links.
 * Never parses HTML tags — all unrecognized text becomes plain React text nodes.
 */
function renderInline(text: string, theme: DshTheme, keyPrefix: string): ReactNode[] {
  const nodes: ReactNode[] = []
  let i = 0
  let buf = ''
  let partIdx = 0
  const n = text.length

  const flushBuf = () => {
    if (buf.length > 0) {
      nodes.push(<Fragment key={`${keyPrefix}-t-${partIdx++}`}>{buf}</Fragment>)
      buf = ''
    }
  }

  while (i < n) {
    const ch = text[i]!

    // Inline code span: `code`
    if (ch === '`') {
      const close = text.indexOf('`', i + 1)
      if (close > i + 1) {
        flushBuf()
        const codeText = text.slice(i + 1, close)
        nodes.push(
          <code
            key={`${keyPrefix}-c-${partIdx++}`}
            style={{
              fontFamily: theme.fontMono,
              fontSize: '0.9em',
              padding: '1px 4px',
              borderRadius: '4px',
              backgroundColor: theme.bgToolbar,
              border: `1px solid ${theme.border}`,
              color: theme.textPrimary,
            }}
          >
            {codeText}
          </code>,
        )
        i = close + 1
        continue
      }
    }

    // Link: [label](url)
    if (ch === '[') {
      const closeBracket = text.indexOf(']', i + 1)
      if (closeBracket > i + 1 && text[closeBracket + 1] === '(') {
        const closeParen = text.indexOf(')', closeBracket + 2)
        if (closeParen > closeBracket + 2) {
          const label = text.slice(i + 1, closeBracket)
          const href = text.slice(closeBracket + 2, closeParen).trim()
          if (isSafeHttpUrl(href)) {
            flushBuf()
            nodes.push(
              <a
                key={`${keyPrefix}-a-${partIdx++}`}
                href={href}
                target="_blank"
                rel="noopener noreferrer"
                style={{ color: theme.accent, textDecoration: 'underline' }}
              >
                {label}
              </a>,
            )
            i = closeParen + 1
            continue
          }
          // Unsafe URL scheme (javascript:, data:, etc.) -> render label as plain text (no link)
          flushBuf()
          nodes.push(<Fragment key={`${keyPrefix}-u-${partIdx++}`}>{label}</Fragment>)
          i = closeParen + 1
          continue
        }
      }
    }

    // Bold: **text**
    if (ch === '*' && text[i + 1] === '*') {
      const close = text.indexOf('**', i + 2)
      if (close > i + 2) {
        flushBuf()
        nodes.push(
          <strong key={`${keyPrefix}-b-${partIdx++}`}>
            {renderInline(text.slice(i + 2, close), theme, `${keyPrefix}-b${partIdx}`)}
          </strong>,
        )
        i = close + 2
        continue
      }
    }

    // Strikethrough: ~~text~~
    if (ch === '~' && text[i + 1] === '~') {
      const close = text.indexOf('~~', i + 2)
      if (close > i + 2) {
        flushBuf()
        nodes.push(
          <del key={`${keyPrefix}-d-${partIdx++}`}>
            {renderInline(text.slice(i + 2, close), theme, `${keyPrefix}-d${partIdx}`)}
          </del>,
        )
        i = close + 2
        continue
      }
    }

    // Italic: *text* (avoid matching ** or whitespace-padded *)
    if (ch === '*' && text[i + 1] !== '*' && text[i + 1] !== ' ') {
      const close = text.indexOf('*', i + 1)
      if (close > i + 1 && text[close - 1] !== ' ') {
        flushBuf()
        nodes.push(
          <em key={`${keyPrefix}-i-${partIdx++}`}>
            {renderInline(text.slice(i + 1, close), theme, `${keyPrefix}-i${partIdx}`)}
          </em>,
        )
        i = close + 1
        continue
      }
    }

    buf += ch
    i++
  }

  flushBuf()
  return nodes
}

function DiffCodeBlock({
  code,
  unclosed,
  streaming,
  theme,
  compact,
  blockKey,
}: {
  readonly code: string
  readonly unclosed: boolean
  readonly streaming: boolean
  readonly theme: DshTheme
  readonly compact: boolean
  readonly blockKey: string
}): ReactNode {
  const t = useTranslation()
  const [wrapped, setWrapped] = useState(false)
  const [copyStatus, setCopyStatus] = useState<'idle' | 'copied' | 'failed'>('idle')
  const copied = copyStatus === 'copied'
  const copyError = copyStatus === 'failed' ? t('copyFailed') : ''
  const lines = code.split('\n')
  const isDark = theme.mode === 'dark'
  const addBg = isDark ? 'rgba(34, 197, 94, 0.16)' : 'rgba(22, 163, 74, 0.12)'
  const addText = isDark ? '#86efac' : '#166534'
  const delBg = isDark ? 'rgba(239, 68, 68, 0.16)' : 'rgba(220, 38, 38, 0.12)'
  const delText = isDark ? '#fca5a5' : '#991b1b'
  const hunkBg = isDark ? 'rgba(59, 130, 246, 0.16)' : 'rgba(37, 99, 235, 0.1)'
  const hunkText = isDark ? '#93c5fd' : '#1d4ed8'

  useEffect(() => {
    if (!copied) return
    const timer = setTimeout(() => setCopyStatus('idle'), 1800)
    return () => clearTimeout(timer)
  }, [copied])

  const handleCopy = async () => {
    try {
      if (typeof navigator === 'undefined' || !navigator.clipboard?.writeText) {
        setCopyStatus('failed')
        return
      }
      await navigator.clipboard.writeText(code)
      setCopyStatus('copied')
    } catch {
      setCopyStatus('failed')
    }
  }

  return (
    <div
      className="bmd-widget-surface"
      data-bmd-diff-block="true"
      data-bmd-diff-wrapped={wrapped ? 'true' : 'false'}
      data-bmd-incomplete={!streaming && unclosed ? 'true' : 'false'}
      style={{
        margin: compact ? '6px 0' : '8px 0',
        borderRadius: '8px',
        border: `1px solid ${theme.border}`,
        backgroundColor: theme.bgBase,
        overflow: 'hidden',
      }}
    >
      <ActionToolbar
        ariaLabel={t('diffActions')}
        theme={theme}
        variant="floating"
        autoHide={true}
        pinned={wrapped || copied}
        compact={true}
        statusAnnouncement={copied ? t('copiedDiff') : copyError}
        style={{ top: '4px', right: '4px' }}
        items={[
          {
            id: 'toggle-wrap',
            icon: <WrapIcon size={14} />,
            tooltip: wrapped ? t('unwrap') : t('wrap'),
            ariaLabel: wrapped ? t('unwrapDiff') : t('wrapDiff'),
            toggle: true,
            pressed: wrapped,
            onClick: () => setWrapped((v) => !v),
          },
          {
            id: 'copy-diff',
            icon: copied ? <CheckIcon size={14} /> : <CopyIcon size={14} />,
            tooltip: copied ? t('copied') : t('copyDiff'),
            ariaLabel: t('copyDiffText'),
            onClick: handleCopy,
          },
        ]}
      />
      {copyError ? (
        <div
          data-bmd-copy-error="true"
          aria-hidden="true"
          style={{ padding: '6px 72px 6px 10px', backgroundColor: theme.errorBg, color: theme.errorText, fontSize: '12px' }}
        >
          {copyError}
        </div>
      ) : null}
      {!streaming && unclosed ? (
        <div
          style={{
            padding: '4px 10px',
            backgroundColor: theme.bgToolbar,
            borderBottom: `1px solid ${theme.border}`,
            fontSize: '11px',
            color: theme.errorText,
          }}
        >
          {t('incompleteDiff')}
        </div>
      ) : null}
      <div className="bmd-scroll-pane" style={{ overflowX: wrapped ? 'hidden' : 'auto' }}>
        <pre
          style={{
            margin: 0,
            padding: compact ? '5px 0' : '6px 0',
            fontFamily: theme.fontMono,
            fontSize: '12px',
            lineHeight: 1.5,
          }}
        >
          {lines.map((line, idx) => {
            let bg: string | undefined
            let color = theme.textPrimary
            let kind: 'add' | 'del' | 'hunk' | 'ctx' = 'ctx'
            if (line.startsWith('@@')) {
              bg = hunkBg
              color = hunkText
              kind = 'hunk'
            } else if (line.startsWith('+') && !line.startsWith('+++')) {
              bg = addBg
              color = addText
              kind = 'add'
            } else if (line.startsWith('-') && !line.startsWith('---')) {
              bg = delBg
              color = delText
              kind = 'del'
            }
            return (
              <div
                key={`${blockKey}-l-${idx}`}
                data-bmd-diff-line={kind}
                style={{
                  padding: '0 10px',
                  backgroundColor: bg,
                  color,
                  whiteSpace: wrapped ? 'pre-wrap' : 'pre',
                  overflowWrap: wrapped ? 'anywhere' : undefined,
                }}
              >
                {line.length > 0 ? line : ' '}
              </div>
            )
          })}
        </pre>
      </div>
    </div>
  )
}

export function SafeMarkdown({
  markdown,
  theme,
  density = 'standard',
  streaming = false,
  allowVisualizations = false,
  sessionId,
  visible = true,
  bodyEndsWithNewline = false,
  mermaidBackend,
  chartEngine,
}: SafeMarkdownProps): ReactNode {
  const t = useTranslation()
  const compact = density === 'compact'
  const { blocks, truncated } = useMemo(
    () => parseBlocks(markdown, bodyEndsWithNewline),
    [markdown, bodyEndsWithNewline],
  )

  // Monotonic closure latch per mounted SafeMarkdown: once an inner visualization fence is
  // confirmed closed before boundary, stripping a trailing outer closing fence + newline while
  // DSH finishes streaming must never demote that unchanged closed fence back to literal code.
  const confirmedClosedVizRef = useRef<Map<string, string>>(new Map())

  useEffect(() => {
    const activeKeys = new Set<string>()
    for (const block of blocks) {
      if (
        block.kind === 'code' &&
        (block.lang === 'mermaid' || block.lang === 'chart') &&
        block.closedBeforeTruncation
      ) {
        const vizKey = `${block.openLine}\0${block.lang}`
        if (block.closedBeforeBoundary || confirmedClosedVizRef.current.get(vizKey) === block.code) {
          activeKeys.add(vizKey)
        }
      }
    }
    for (const key of confirmedClosedVizRef.current.keys()) {
      if (!activeKeys.has(key)) {
        confirmedClosedVizRef.current.delete(key)
      }
    }
  }, [blocks])

  const headingSizes: Record<1 | 2 | 3 | 4, string> = {
    1: '1.15em',
    2: '1.08em',
    3: '1.02em',
    4: '1em',
  }

  const baseParaStyle: CSSProperties = {
    margin: compact ? '4px 0' : '6px 0',
    lineHeight: compact ? 1.48 : 1.55,
    whiteSpace: 'pre-wrap',
    wordBreak: 'break-word',
  }

  let vizSlotCount = 0

  return (
    <div
      data-bmd-safe-markdown="true"
      style={{
        fontFamily: theme.fontSans,
        fontSize: `${theme.fontSizePx}px`,
        color: theme.textPrimary,
      }}
    >
      {blocks.map((block, idx) => {
        const key = `md-${idx}`
        switch (block.kind) {
          case 'heading': {
            const Tag = `h${Math.min(6, block.level + 2)}` as 'h3' | 'h4' | 'h5' | 'h6'
            return (
              <Tag
                key={key}
                style={{
                  margin: '8px 0 4px',
                  fontSize: headingSizes[block.level],
                  fontWeight: 600,
                  lineHeight: 1.35,
                }}
              >
                {renderInline(block.text, theme, key)}
              </Tag>
            )
          }
          case 'paragraph':
            return (
              <p key={key} style={baseParaStyle}>
                {renderInline(block.text, theme, key)}
              </p>
            )
          case 'blockquote':
            return (
              <blockquote
                key={key}
                style={{
                  margin: '6px 0',
                  padding: '4px 10px',
                  borderLeft: `3px solid ${theme.borderStrong}`,
                  color: theme.textMuted,
                }}
              >
                {block.lines.map((l, li) => (
                  <div key={`${key}-q-${li}`}>{renderInline(l, theme, `${key}-q-${li}`)}</div>
                ))}
              </blockquote>
            )
          case 'ul':
            return (
              <ul key={key} style={{ margin: '6px 0', paddingLeft: '20px', lineHeight: 1.5 }}>
                {block.items.map((item, ii) => (
                  <li key={`${key}-u-${ii}`}>{renderInline(item, theme, `${key}-u-${ii}`)}</li>
                ))}
              </ul>
            )
          case 'ol':
            return (
              <ol key={key} style={{ margin: '6px 0', paddingLeft: '20px', lineHeight: 1.5 }}>
                {block.items.map((item, ii) => (
                  <li key={`${key}-o-${ii}`}>{renderInline(item, theme, `${key}-o-${ii}`)}</li>
                ))}
              </ol>
            )
          case 'hr':
            return (
              <hr
                key={key}
                style={{
                  border: 0,
                  borderTop: `1px solid ${theme.border}`,
                  margin: compact ? '6px 0' : '10px 0',
                }}
              />
            )
          case 'table':
            return (
              <div
                key={key}
                className="bmd-scroll-pane"
                data-bmd-markdown-table="true"
                style={{
                  margin: compact ? '6px 0' : '8px 0',
                  overflowX: 'auto',
                  maxWidth: '100%',
                  borderRadius: '8px',
                  border: `1px solid ${theme.border}`,
                }}
              >
                <table
                  style={{
                    width: '100%',
                    borderCollapse: 'collapse',
                    fontSize: compact ? '12px' : '13px',
                    lineHeight: 1.45,
                  }}
                >
                  <thead>
                    <tr style={{ backgroundColor: theme.bgToolbar }}>
                      {block.headers.map((cell, ci) => (
                        <th
                          key={`${key}-th-${ci}`}
                          scope="col"
                          style={{
                            padding: compact ? '5px 8px' : '7px 10px',
                            textAlign: block.alignments[ci] ?? 'left',
                            fontWeight: 600,
                            color: theme.textPrimary,
                            borderBottom: `1px solid ${theme.borderStrong}`,
                            verticalAlign: 'top',
                          }}
                        >
                          {renderInline(cell, theme, `${key}-th-${ci}`)}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {block.rows.map((row, ri) => (
                      <tr
                        key={`${key}-tr-${ri}`}
                        style={{
                          borderTop: ri > 0 ? `1px solid ${theme.border}` : undefined,
                        }}
                      >
                        {row.map((cell, ci) => (
                          <td
                            key={`${key}-td-${ri}-${ci}`}
                            style={{
                              padding: compact ? '5px 8px' : '7px 10px',
                              textAlign: block.alignments[ci] ?? 'left',
                              color: theme.textPrimary,
                              verticalAlign: 'top',
                              wordBreak: 'break-word',
                            }}
                          >
                            {renderInline(cell, theme, `${key}-td-${ri}-${ci}`)}
                          </td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )
          case 'code': {
            if (allowVisualizations && (block.lang === 'mermaid' || block.lang === 'chart')) {
              const slotIndex = vizSlotCount++
              const vizKey = `${block.openLine}\0${block.lang}`
              if (block.closedBeforeBoundary) {
                confirmedClosedVizRef.current.set(vizKey, block.code)
              }
              const wasConfirmedClosed =
                block.closedBeforeTruncation &&
                confirmedClosedVizRef.current.get(vizKey) === block.code
              const isVizReady =
                block.closedBeforeTruncation &&
                (!streaming || block.closedBeforeBoundary || wasConfirmedClosed)
              if (slotIndex < MAX_NESTED_VISUALIZATIONS && isVizReady) {
                if (block.lang === 'mermaid') {
                  return (
                    <div
                      key={`viz-mermaid-${block.openLine}`}
                      data-bmd-nested-viz="mermaid"
                      style={{ margin: '8px 0' }}
                    >
                      <MermaidBlock
                        lang="mermaid"
                        code={block.code}
                        meta={block.meta}
                        streaming={false}
                        sessionId={sessionId}
                        themeOverride={theme}
                        backend={mermaidBackend}
                      />
                    </div>
                  )
                }
                return (
                  <div
                    key={`viz-chart-${block.openLine}`}
                    data-bmd-nested-viz="chart"
                    style={{ margin: '8px 0' }}
                  >
                    <ChartBlock
                      lang="chart"
                      code={block.code}
                      meta={block.meta}
                      streaming={false}
                      sessionId={sessionId}
                      themeOverride={theme}
                      visible={visible}
                      engine={chartEngine}
                    />
                  </div>
                )
              }
            }
            if (block.lang === 'diff' || block.lang === 'patch') {
              return (
                <DiffCodeBlock
                  key={key}
                  code={block.code}
                  unclosed={block.unclosed}
                  streaming={streaming}
                  theme={theme}
                  compact={compact}
                  blockKey={key}
                />
              )
            }
            return (
              <div
                key={key}
                style={{
                  margin: '8px 0',
                  borderRadius: '8px',
                  border: `1px solid ${theme.border}`,
                  backgroundColor: theme.bgBase,
                  overflow: 'hidden',
                }}
              >
                {block.lang || (!streaming && block.unclosed) ? (
                  <div
                    style={{
                      display: 'flex',
                      justifyContent: 'space-between',
                      padding: '4px 10px',
                      backgroundColor: theme.bgToolbar,
                      borderBottom: `1px solid ${theme.border}`,
                      fontSize: '11px',
                      color: theme.textMuted,
                    }}
                  >
                    <span>{block.lang || 'code'}</span>
                    {!streaming && block.unclosed ? (
                      <span style={{ color: theme.errorText }}>{t('incompleteCode')}</span>
                    ) : null}
                  </div>
                ) : null}
                <pre
                  style={{
                    margin: 0,
                    padding: '8px 10px',
                    overflowX: 'auto',
                    fontFamily: theme.fontMono,
                    fontSize: '12px',
                    lineHeight: 1.5,
                    color: theme.textPrimary,
                  }}
                >
                  <code>{block.code}</code>
                </pre>
              </div>
            )
          }
        }
      })}
      {truncated ? (
        <div
          data-bmd-markdown-truncated="true"
          style={{
            marginTop: '6px',
            fontSize: '12px',
            color: theme.textMuted,
            fontStyle: 'italic',
          }}
        >
          {t('truncated')}
        </div>
      ) : null}
    </div>
  )
}
