/**
 * Progressive parser for `code-comment` fences (`REV-1`).
 */

import type { DisplayText } from '../messages.ts'
import { validateRepoRelativePath } from '../workspace-path.ts'

export type CodeCommentSeverity = 'error' | 'warning' | 'suggestion' | 'nit'

export interface ParsedLineRange {
  readonly start: number
  readonly end: number
  readonly display: string
}

export interface ParsedCodeComment {
  readonly headerReady: boolean
  readonly title: string | null
  readonly severity: CodeCommentSeverity
  readonly file: string | null
  readonly fileError: DisplayText | null
  readonly lines: ParsedLineRange | null
  readonly linesInvalid: boolean
  readonly body: string
}

const VALID_SEVERITIES = new Set<CodeCommentSeverity>(['error', 'warning', 'suggestion', 'nit'])
const HEADER_LINE_RE = /^([a-zA-Z][a-zA-Z0-9_-]*)\s*:\s*(.*)$/
const KNOWN_HEADER_KEYS = new Set(['title', 'file', 'lines', 'severity'])
const SINGLE_LINE_RE = /^(\d+)$/
const RANGE_LINE_RE = /^(\d+)\s*-\s*(\d+)$/
const CONTROL_CHARS_RE = /[\u0000-\u001F\u007F]+/g
const MAX_LINE_NUMBER = 1_000_000
const MAX_TITLE_LENGTH = 200

function sanitizeSingleLine(raw: string): string {
  const cleaned = raw.replace(CONTROL_CHARS_RE, ' ').replace(/\s+/g, ' ').trim()
  return cleaned.length > MAX_TITLE_LENGTH ? cleaned.slice(0, MAX_TITLE_LENGTH).trimEnd() : cleaned
}

export function parseCodeCommentLines(raw: string | undefined): {
  readonly range: ParsedLineRange | null
  readonly invalid: boolean
} {
  if (typeof raw !== 'string') return { range: null, invalid: false }
  const trimmed = raw.trim()
  if (trimmed.length === 0) return { range: null, invalid: false }

  const single = SINGLE_LINE_RE.exec(trimmed)
  if (single) {
    const n = Number(single[1])
    if (Number.isSafeInteger(n) && n >= 1 && n <= MAX_LINE_NUMBER) {
      return { range: { start: n, end: n, display: `${n}` }, invalid: false }
    }
    return { range: null, invalid: true }
  }

  const rangeMatch = RANGE_LINE_RE.exec(trimmed)
  if (rangeMatch) {
    const start = Number(rangeMatch[1])
    const end = Number(rangeMatch[2])
    if (
      Number.isSafeInteger(start) &&
      Number.isSafeInteger(end) &&
      start >= 1 &&
      end >= start &&
      end <= MAX_LINE_NUMBER
    ) {
      return {
        range: {
          start,
          end,
          display: start === end ? `${start}` : `${start}-${end}`,
        },
        invalid: false,
      }
    }
    return { range: null, invalid: true }
  }

  return { range: null, invalid: true }
}

/**
 * Parse a `code-comment` fence body progressively.
 * While `streaming === true` and the blank-line header separator has not arrived yet,
 * returns `headerReady: false` so partial header lines do not flash transient warnings.
 */
export function parseCodeComment(rawCode: string, streaming: boolean): ParsedCodeComment {
  const normalized = typeof rawCode === 'string' ? rawCode.replace(/\r\n/g, '\n') : ''
  const trimmedStart = normalized.replace(/^\n+/, '')
  const sepIndex = trimmedStart.indexOf('\n\n')

  if (streaming && sepIndex === -1) {
    // Hold header lines until separator arrives (unless content clearly isn't header lines).
    const lines = trimmedStart.split('\n')
    const allLookLikeHeaderOrBlank = lines.every((l) => {
      const t = l.trim()
      if (t.length === 0) return true
      const m = HEADER_LINE_RE.exec(t)
      if (!m) return t.length < 24 && !t.includes(' ')
      return KNOWN_HEADER_KEYS.has(m[1]!.toLowerCase())
    })
    if (allLookLikeHeaderOrBlank) {
      return {
        headerReady: false,
        title: null,
        severity: 'suggestion',
        file: null,
        fileError: null,
        lines: null,
        linesInvalid: false,
        body: '',
      }
    }
  }

  let headerBlock = ''
  let body = ''
  if (sepIndex !== -1) {
    headerBlock = trimmedStart.slice(0, sepIndex)
    body = trimmedStart.slice(sepIndex + 2)
  } else {
    // Settled without a blank line: check if leading lines are known headers.
    const lines = trimmedStart.split('\n')
    let headerEnd = 0
    while (headerEnd < lines.length) {
      const m = HEADER_LINE_RE.exec(lines[headerEnd]!.trim())
      if (!m || !KNOWN_HEADER_KEYS.has(m[1]!.toLowerCase())) break
      headerEnd++
    }
    if (headerEnd > 0) {
      headerBlock = lines.slice(0, headerEnd).join('\n')
      body = lines.slice(headerEnd).join('\n').trimStart()
    } else {
      body = trimmedStart
    }
  }

  let title: string | null = null
  let severity: CodeCommentSeverity = 'suggestion'
  let rawFile: string | undefined
  let rawLines: string | undefined

  if (headerBlock.length > 0) {
    const headerLines = headerBlock.split('\n')
    let recognizedCount = 0
    for (const line of headerLines) {
      const m = HEADER_LINE_RE.exec(line.trim())
      if (!m) continue
      const key = m[1]!.toLowerCase()
      const value = m[2] ?? ''
      if (!KNOWN_HEADER_KEYS.has(key)) continue
      recognizedCount++
      if (key === 'title') {
        const cleaned = sanitizeSingleLine(value)
        if (cleaned.length > 0) title = cleaned
      } else if (key === 'severity') {
        const candidate = value.trim().toLowerCase() as CodeCommentSeverity
        if (VALID_SEVERITIES.has(candidate)) severity = candidate
      } else if (key === 'file') {
        rawFile = value.trim()
      } else if (key === 'lines') {
        rawLines = value.trim()
      }
    }
    // If header block had zero recognized header keys, treat the whole content as body.
    if (recognizedCount === 0) {
      body = trimmedStart
    }
  }

  let file: string | null = null
  let fileError: DisplayText | null = null
  if (rawFile !== undefined && rawFile.length > 0) {
    const pathCheck = validateRepoRelativePath(rawFile)
    if (pathCheck.ok) {
      file = pathCheck.normalizedPath
    } else {
      fileError = pathCheck.reason
    }
  }

  const parsedLines = parseCodeCommentLines(rawLines)

  return {
    headerReady: true,
    title,
    severity,
    file,
    fileError,
    lines: parsedLines.range,
    linesInvalid: parsedLines.invalid,
    body: body.trimEnd(),
  }
}
