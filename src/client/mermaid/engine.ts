/**
 * Serialized, coalescing Mermaid render queue with strict security configuration,
 * temporary DOM host cleanup, and fail-closed positive SVG sanitization.
 */

import { DisplayError, msg, type DisplayText } from '../messages.ts'
import mermaid from 'mermaid'
import type { DshTheme } from '../theme.ts'
import { isValidCssColor, sanitizeSvgDocument, SVG_NS } from '../svg-sanitize.ts'
import type { SanitizeSvgResult } from '../svg-sanitize.ts'
import { validateMermaidSource } from './validate.ts'

export type MermaidRenderResult =
  | {
      readonly ok: true
      readonly svgElement: SVGSVGElement
      readonly svgString: string
      readonly scopedRootId: string
    }
  | {
      readonly ok: false
      readonly reason: DisplayText
    }

export interface MermaidRenderBackend {
  render(source: string, theme: DshTheme, renderId: string): Promise<string>
}

interface QueuedJob {
  readonly blockId: string
  readonly seq: number
  readonly source: string
  readonly theme: DshTheme
  readonly backend: MermaidRenderBackend
  cancelled: boolean
  readonly resolve: (result: MermaidRenderResult | null) => void
}

let renderIdCounter = 1

function buildMermaidThemeVariables(theme: DshTheme): Record<string, string | boolean> {
  const isDark = theme.mode === 'dark'
  return {
    darkMode: isDark,
    background: theme.bgBase,
    fontFamily: theme.fontSans,
    fontSize: `${Math.max(12, theme.fontSizePx - 1)}px`,
    primaryColor: isDark ? '#25324a' : '#eaf1fe',
    primaryTextColor: theme.textPrimary,
    primaryBorderColor: theme.accent,
    secondaryColor: isDark ? '#26262a' : '#f3f4f6',
    secondaryTextColor: theme.textPrimary,
    secondaryBorderColor: theme.borderStrong,
    tertiaryColor: theme.bgToolbar,
    tertiaryTextColor: theme.textPrimary,
    tertiaryBorderColor: theme.border,
    lineColor: isDark ? '#9ca3af' : '#4b5563',
    textColor: theme.textPrimary,
    mainBkg: isDark ? '#232834' : '#f8fafc',
    nodeBorder: theme.accent,
    clusterBkg: isDark ? '#1c1d22' : '#f4f6f9',
    clusterBorder: theme.borderStrong,
    edgeLabelBackground: theme.bgBase,
    actorBkg: isDark ? '#25324a' : '#eaf1fe',
    actorBorder: theme.accent,
    actorTextColor: theme.textPrimary,
    actorLineColor: isDark ? '#9ca3af' : '#6b7280',
    signalColor: theme.textPrimary,
    signalTextColor: theme.textPrimary,
    labelBoxBkgColor: theme.bgToolbar,
    labelBoxBorderColor: theme.borderStrong,
    labelTextColor: theme.textPrimary,
    noteBkgColor: isDark ? '#2c2920' : '#fef9c3',
    noteBorderColor: isDark ? '#b45309' : '#ca8a04',
    noteTextColor: theme.textPrimary,
  }
}

export interface SvgIntrinsicDimensions {
  readonly width: number
  readonly height: number
}

export interface SvgViewBox {
  readonly minX: number
  readonly minY: number
  readonly width: number
  readonly height: number
}

export function parseSvgViewBox(svg: SVGSVGElement): SvgViewBox | null {
  const viewBox = svg.getAttribute('viewBox')
  if (!viewBox) return null
  const parts = viewBox
    .trim()
    .split(/[\s,]+/)
    .map((p) => Number.parseFloat(p))
  if (
    parts.length === 4 &&
    Number.isFinite(parts[0]) &&
    Number.isFinite(parts[1]) &&
    Number.isFinite(parts[2]) &&
    Number.isFinite(parts[3]) &&
    parts[2]! > 0 &&
    parts[3]! > 0
  ) {
    return {
      minX: parts[0]!,
      minY: parts[1]!,
      width: parts[2]!,
      height: parts[3]!,
    }
  }
  return null
}

export function parseSvgIntrinsicDimensions(svg: SVGSVGElement): SvgIntrinsicDimensions | null {
  const vb = parseSvgViewBox(svg)
  if (vb) {
    return { width: vb.width, height: vb.height }
  }
  const rawW = svg.getAttribute('width')
  const rawH = svg.getAttribute('height')
  if (rawW && rawH && !rawW.includes('%') && !rawH.includes('%')) {
    const w = Number.parseFloat(rawW)
    const h = Number.parseFloat(rawH)
    if (Number.isFinite(w) && Number.isFinite(h) && w > 0 && h > 0) {
      return { width: w, height: h }
    }
  }
  return null
}

/**
 * Ensures Mermaid edge-label background rects render fully opaque matching the host surface
 * so vertical connector strokes never bleed through edge-label text.
 */
function patchEdgeLabelBackgrounds(
  svgElement: SVGSVGElement,
  scopedRootId: string,
  theme: DshTheme,
): string | null {
  const safeBg = isValidCssColor(theme.bgBase)
    ? theme.bgBase.trim()
    : theme.mode === 'dark'
      ? '#151517'
      : '#ffffff'

  const doc = svgElement.ownerDocument
  if (!doc) return null

  // Set opaque fill directly on edgeLabel background rects when present
  const rects = svgElement.querySelectorAll('.edgeLabel rect, .edgeLabel .background, .labelBkg')
  for (const el of Array.from(rects)) {
    el.setAttribute('opacity', '1')
    el.setAttribute('fill', safeBg)
    el.setAttribute('rx', '4')
    el.setAttribute('ry', '4')
  }

  // Also append a host-isolated scoped rule overriding Mermaid's `.edgeLabel rect { opacity: 0.5 }`
  let styleEl: Element | null = svgElement.querySelector('style')
  if (!styleEl) {
    styleEl = doc.createElementNS(SVG_NS, 'style')
    svgElement.insertBefore(styleEl, svgElement.firstChild)
  }
  const extraRule = `\n#${scopedRootId} .edgeLabel rect,#${scopedRootId} .edgeLabel .background,#${scopedRootId} .labelBkg{opacity:1 !important;fill:${safeBg} !important;background-color:${safeBg} !important;}`
  styleEl.textContent = `${styleEl.textContent ?? ''}${extraRule}`

  if (typeof XMLSerializer === 'function') {
    try {
      return new XMLSerializer().serializeToString(svgElement)
    } catch {
      return null
    }
  }
  return null
}

export function prepareMermaidExportSvg(
  svgElement: SVGSVGElement,
  backgroundColor: string,
): { readonly ok: true; readonly svgString: string } | { readonly ok: false; readonly reason: DisplayText } {
  const clone = svgElement.cloneNode(true) as SVGSVGElement
  const vb = parseSvgViewBox(clone)
  const dims = vb ? { width: vb.width, height: vb.height } : parseSvgIntrinsicDimensions(clone)
  if (dims) {
    clone.setAttribute('width', String(Math.round(dims.width)))
    clone.setAttribute('height', String(Math.round(dims.height)))
  }
  clone.setAttribute('xmlns', SVG_NS)

  const safeBg = isValidCssColor(backgroundColor) ? backgroundColor.trim() : '#ffffff'
  const bgRect = clone.ownerDocument.createElementNS(SVG_NS, 'rect')
  if (vb) {
    // Anchor background rect to viewBox origin/size so negative viewBox coords (e.g. sequenceDiagram)
    // never leave transparent strips along the top or left edge.
    bgRect.setAttribute('x', String(vb.minX))
    bgRect.setAttribute('y', String(vb.minY))
    bgRect.setAttribute('width', String(vb.width))
    bgRect.setAttribute('height', String(vb.height))
  } else {
    bgRect.setAttribute('x', '0')
    bgRect.setAttribute('y', '0')
    bgRect.setAttribute('width', '100%')
    bgRect.setAttribute('height', '100%')
  }
  bgRect.setAttribute('fill', safeBg)
  clone.insertBefore(bgRect, clone.firstChild)

  const serialized = new XMLSerializer().serializeToString(clone)
  const sanitized = sanitizeSvgDocument(serialized, { allowScopedStyle: true })
  if (!sanitized.ok) {
    return { ok: false, reason: sanitized.reason }
  }
  return { ok: true, svgString: sanitized.svgString }
}

export function exportMermaidAsSvg(
  svgElement: SVGSVGElement,
  backgroundColor: string,
  filename = 'diagram.svg',
): { ok: true } | { ok: false; reason: DisplayText } {
  if (typeof document === 'undefined' || typeof Blob === 'undefined' || typeof URL === 'undefined') {
    return { ok: false, reason: msg('noDownload') }
  }
  try {
    const prepared = prepareMermaidExportSvg(svgElement, backgroundColor)
    if (!prepared.ok) {
      return prepared
    }

    const blob = new Blob([prepared.svgString], { type: 'image/svg+xml;charset=utf-8' })
    const url = URL.createObjectURL(blob)
    try {
      const anchor = document.createElement('a')
      anchor.href = url
      anchor.download = filename
      anchor.rel = 'noopener noreferrer'
      anchor.style.display = 'none'
      document.body.appendChild(anchor)
      anchor.click()
      anchor.remove()
    } finally {
      setTimeout(() => {
        try {
          URL.revokeObjectURL(url)
        } catch {
          // ignore
        }
      }, 1000)
    }
    return { ok: true }
  } catch (err) {
    return { ok: false, reason: err instanceof Error ? err.message : msg('svgError') }
  }
}

export const defaultMermaidBackend: MermaidRenderBackend = {
  async render(source: string, theme: DshTheme, renderId: string): Promise<string> {
    if (typeof document === 'undefined' || !document.body) {
      throw new DisplayError(msg('noDocument'))
    }

    mermaid.initialize({
      startOnLoad: false,
      securityLevel: 'strict',
      htmlLabels: false,
      suppressErrorRendering: true,
      maxTextSize: 32768,
      maxEdges: 150,
      theme: 'base',
      themeVariables: buildMermaidThemeVariables(theme),
      flowchart: {
        useMaxWidth: true,
        nodeSpacing: 34,
        rankSpacing: 44,
        padding: 8,
        minNodeWidth: 48,
        wrappingWidth: 120,
      },
      sequence: {
        useMaxWidth: true,
      },
      secure: [
        'secure',
        'securityLevel',
        'startOnLoad',
        'maxTextSize',
        'maxEdges',
        'htmlLabels',
        'themeCSS',
        'fontFamily',
      ],
    })

    // Provide a temporary container owned by us so Mermaid's measurement DOM is always cleaned up
    const tempHost = document.createElement('div')
    tempHost.setAttribute('data-bmd-mermaid-sandbox', renderId)
    tempHost.style.position = 'fixed'
    tempHost.style.left = '-100000px'
    tempHost.style.top = '0'
    tempHost.style.width = '1200px'
    tempHost.style.visibility = 'hidden'
    tempHost.style.pointerEvents = 'none'
    document.body.appendChild(tempHost)

    try {
      // Never invoke returned bindFunctions — interactive click callbacks stay strictly disabled
      const result = await mermaid.render(renderId, source, tempHost)
      return result.svg
    } finally {
      tempHost.remove()
      // Defensively clean up any stray element Mermaid may have attached with renderId
      const stray = document.getElementById(`d${renderId}`)
      if (stray) stray.remove()
    }
  },
}

class MermaidRenderQueue {
  private readonly pendingByBlock = new Map<string, QueuedJob>()
  private readonly order: string[] = []
  private active = false

  enqueue(
    blockId: string,
    seq: number,
    source: string,
    theme: DshTheme,
    backend: MermaidRenderBackend,
  ): { promise: Promise<MermaidRenderResult | null>; cancel: () => void } {
    const existing = this.pendingByBlock.get(blockId)
    if (existing) {
      existing.cancelled = true
      existing.resolve(null)
    }

    let job!: QueuedJob
    const promise = new Promise<MermaidRenderResult | null>((resolve) => {
      job = {
        blockId,
        seq,
        source,
        theme,
        backend,
        cancelled: false,
        resolve,
      }
    })

    this.pendingByBlock.set(blockId, job)
    if (!this.order.includes(blockId)) {
      this.order.push(blockId)
    }

    this.pump()

    return {
      promise,
      cancel: () => {
        job.cancelled = true
        const current = this.pendingByBlock.get(blockId)
        if (current === job) {
          this.pendingByBlock.delete(blockId)
        }
        job.resolve(null)
      },
    }
  }

  private pump(): void {
    if (this.active) return
    this.active = true

    const runNext = async (): Promise<void> => {
      try {
        while (this.order.length > 0) {
          const blockId = this.order.shift()!
          const job = this.pendingByBlock.get(blockId)
          if (!job) continue
          this.pendingByBlock.delete(blockId)

          if (job.cancelled) {
            job.resolve(null)
            continue
          }

          const renderId = `bmd-mmd-${renderIdCounter++}`
          try {
            const rawSvg = await job.backend.render(job.source, job.theme, renderId)
            if (job.cancelled) {
              job.resolve(null)
              continue
            }

            const sanitized: SanitizeSvgResult = sanitizeSvgDocument(rawSvg, {
              allowScopedStyle: true,
              scopePrefix: renderId,
            })

            if (!sanitized.ok) {
              job.resolve({ ok: false, reason: sanitized.reason })
            } else {
              const patchedString = patchEdgeLabelBackgrounds(
                sanitized.svgElement,
                sanitized.scopedRootId,
                job.theme,
              )
              job.resolve({
                ok: true,
                svgElement: sanitized.svgElement,
                svgString: patchedString ?? sanitized.svgString,
                scopedRootId: sanitized.scopedRootId,
              })
            }
          } catch (err) {
            const message = err instanceof DisplayError ? err.detail : err instanceof Error ? formatMermaidError(err.message) : msg('mermaidLayout')
            job.resolve({ ok: false, reason: message })
          }
        }
      } finally {
        this.active = false
        if (this.order.length > 0) {
          this.pump()
        }
      }
    }

    void runNext()
  }
}

function formatMermaidError(raw: string): DisplayText {
  const firstLine = raw.split('\n')[0]?.trim()
  if (!firstLine) return msg('mermaidSyntax')
  return firstLine.length > 220 ? `${firstLine.slice(0, 217)}...` : firstLine
}

const MERMAID_BR_TAG_RE = /^<\/?br\s*\/?>/i

/**
 * Escape literal `<` followed by an ASCII letter or `/` (e.g. `Channel<Frame>`,
 * `RingBuffer<Image>`, `Vec<u8>`, `x<a and p<0.05`) to Mermaid's `#lt;` entity
 * before `mermaid.render()` runs so Mermaid's internal HTML-mode DOMPurify pass
 * does not strip generic types or rewrite `<Image>` into `<img>`, while keeping
 * `<br>` / `<br/>` line breaks and Mermaid arrows (`<-->`, `<<->>`, `<-`) intact.
 */
export function escapeMermaidLiteralAngleBrackets(source: string): string {
  const lines = source.split('\n')
  return lines
    .map((line) => {
      if (line.trimStart().startsWith('%%')) return line
      let out = ''
      let i = 0
      let escapedAngleDepth = 0
      while (i < line.length) {
        const code = line.charCodeAt(i)
        if (code === 60 /* '<' */) {
          const rest = line.slice(i)
          const brMatch = MERMAID_BR_TAG_RE.exec(rest)
          if (brMatch) {
            out += brMatch[0]
            i += brMatch[0].length
            continue
          }
          const next = i + 1 < line.length ? line.charCodeAt(i + 1) : -1
          const isLetterOrSlash =
            (next >= 65 && next <= 90) || (next >= 97 && next <= 122) || next === 47
          if (isLetterOrSlash) {
            out += '#lt;'
            escapedAngleDepth++
            i++
            continue
          }
        } else if (code === 62 /* '>' */ && escapedAngleDepth > 0) {
          // Only escape matching closing `>` (never Mermaid arrows like `-->`, `->`, `==>`)
          const prev = i > 0 ? line.charCodeAt(i - 1) : -1
          const isArrowTail = prev === 45 /* '-' */ || prev === 61 /* '=' */
          if (!isArrowTail) {
            out += '#gt;'
            escapedAngleDepth--
            i++
            continue
          }
        } else if (code === 34 /* '"' */ || code === 93 /* ']' */ || code === 124 /* '|' */) {
          escapedAngleDepth = 0
        }
        out += line[i]
        i++
      }
      return out
    })
    .join('\n')
}

const globalQueue = new MermaidRenderQueue()

export function renderMermaidSafely(
  blockId: string,
  seq: number,
  rawCode: string,
  theme: DshTheme,
  backend: MermaidRenderBackend = defaultMermaidBackend,
): { promise: Promise<MermaidRenderResult | null>; cancel: () => void } {
  const validated = validateMermaidSource(rawCode)
  if (!validated.ok) {
    return {
      promise: Promise.resolve({ ok: false, reason: validated.reason }),
      cancel: () => {},
    }
  }

  const renderSource = escapeMermaidLiteralAngleBrackets(validated.source)
  return globalQueue.enqueue(blockId, seq, renderSource, theme, backend)
}
