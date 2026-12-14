import { msg, type DisplayText } from '../messages.ts'
import { sanitizeTitleText } from '../meta.ts'
import type { EmbedHtmlPlacement } from '../meta.ts'
import { validateRepoRelativePath } from '../workspace-path.ts'

export const MAX_EMBED_HTML_BYTES = 128 * 1024 // 128 KiB UTF-8 (inline fence)
export const MAX_FILE_EMBED_HTML_BYTES = 256 * 1024 // 256 KiB UTF-8 (workspace .html file)

export interface EmbedHtmlPreflight {
  readonly title: string | null
}

export type EmbedHtmlPreflightResult =
  | { readonly ok: true; readonly preflight: EmbedHtmlPreflight }
  | { readonly ok: false; readonly reason: DisplayText }

export interface EmbedHtmlValidationOptions {
  readonly maxBytes?: number
  /** When true, rejects `file:` directive bodies (default true for inline HTML). */
  readonly rejectFileDirective?: boolean
}

export interface ParsedEmbedHtml {
  readonly title: string | null
  readonly headInnerHtml: string
  readonly bodyAttrs: ReadonlyArray<readonly [string, string]>
  readonly bodyInnerHtml: string
  /** Sandbox-only head markup with authored `<style>` tags marked so offline export excludes them. */
  readonly sandboxHeadInnerHtml?: string
  /** Sandbox-only body markup with authored `<style>` tags marked so offline export excludes them. */
  readonly sandboxBodyInnerHtml?: string
}

export type EmbedHtmlValidationResult =
  | { readonly ok: true; readonly parsed: ParsedEmbedHtml; readonly documentClosed: boolean }
  | { readonly ok: false; readonly reason: DisplayText }

export interface EmbedHtmlFileDirective {
  readonly normalizedPath: string
  readonly title: string | null
  readonly placement: EmbedHtmlPlacement | null
}

export type EmbedHtmlFileDirectiveResult =
  | { readonly isFileDirective: false }
  | { readonly isFileDirective: true; readonly ok: true; readonly directive: EmbedHtmlFileDirective }
  | { readonly isFileDirective: true; readonly ok: false; readonly reason: DisplayText }

const FILE_DIRECTIVE_RE = /^file\s*:\s*(.*)$/i
const TITLE_DIRECTIVE_RE = /^title\s*:\s*(.*)$/i
const PLACEMENT_DIRECTIVE_RE = /^placement\s*:\s*(.*)$/i
const HTML_COMMENTS_RE = /<!--[\s\S]*?-->/g
const AUTHORED_TAG_RE = /<[a-zA-Z][a-zA-Z0-9:-]*(?=[\s/>])/
const META_REFRESH_RE = /<meta\b[^>]*\bhttp-equiv\s*=\s*(?:"refresh"|'refresh'|refresh\b)[^>]*>/i
const TITLE_TAG_RE = /<title\b[^>]*>([^<]{1,240})<\/title>/i
const SAFE_BODY_ATTRS = new Set(['class', 'style', 'dir', 'lang', 'id'])

/** Cheap scheduling check only. The HTML parser must confirm the tag is outside raw text. */
export function endsWithHtmlClose(code: string): boolean {
  return /<\/html[\t\n\f\r ]*>[\t\n\f\r ]*$/i.test(code)
}

export function utf8ByteLength(text: string): number {
  if (typeof TextEncoder !== 'undefined') {
    return new TextEncoder().encode(text).byteLength
  }
  return text.length * 2
}

function isJsonDocument(trimmed: string): boolean {
  const first = trimmed[0]
  if (first !== '{' && first !== '[') return false
  try {
    const parsed: unknown = JSON.parse(trimmed)
    return parsed !== null && typeof parsed === 'object'
  } catch {
    return false
  }
}

function isSafeBodyAttr(name: string): boolean {
  const lower = name.toLowerCase()
  if (lower.startsWith('on')) return false
  if (SAFE_BODY_ATTRS.has(lower)) return true
  if (lower.startsWith('data-') || lower.startsWith('aria-')) return true
  return false
}

/**
 * Parse a file-backed `embed-html` fence body (e.g. `file: demos/queue.html`).
 * Rejects malformed/duplicate directives, mixed HTML + `file:` bodies, non-`.html` paths,
 * absolute paths, traversal (`..`), URL schemes, and control characters.
 */
export function parseEmbedHtmlFileDirective(rawCode: string): EmbedHtmlFileDirectiveResult {
  if (typeof rawCode !== 'string' || rawCode.trim().length === 0) {
    return { isFileDirective: false }
  }

  const lines = rawCode.split(/\r?\n/)
  const nonEmptyLines = lines.map((line) => line.trim()).filter((line) => line.length > 0)
  if (nonEmptyLines.length === 0) {
    return { isFileDirective: false }
  }

  const hasFileLine = nonEmptyLines.some((line) => FILE_DIRECTIVE_RE.test(line))
  if (!hasFileLine) {
    return { isFileDirective: false }
  }

  // Must start with a directive line (not inline HTML that happens to contain `file:` in body text).
  const firstLine = nonEmptyLines[0]!
  if (
    !FILE_DIRECTIVE_RE.test(firstLine) &&
    !TITLE_DIRECTIVE_RE.test(firstLine) &&
    !PLACEMENT_DIRECTIVE_RE.test(firstLine)
  ) {
    return { isFileDirective: false }
  }

  let rawFilePath: string | null = null
  let title: string | null = null
  let placement: EmbedHtmlPlacement | null = null

  for (const line of nonEmptyLines) {
    const fileMatch = FILE_DIRECTIVE_RE.exec(line)
    if (fileMatch) {
      if (rawFilePath !== null) {
        return {
          isFileDirective: true,
          ok: false,
          reason: msg('multipleFiles'),
        }
      }
      rawFilePath = (fileMatch[1] ?? '').trim()
      continue
    }

    const titleMatch = TITLE_DIRECTIVE_RE.exec(line)
    if (titleMatch) {
      const sanitized = sanitizeTitleText(titleMatch[1] ?? '')
      if (sanitized !== null) title = sanitized
      continue
    }

    const placementMatch = PLACEMENT_DIRECTIVE_RE.exec(line)
    if (placementMatch) {
      const val = (placementMatch[1] ?? '').trim().toLowerCase()
      if (val === 'inline' || val === 'sidebar') {
        placement = val
      } else {
        return {
          isFileDirective: true,
          ok: false,
          reason: msg('placement', { value: val || msg('emptyValue') }),
        }
      }
      continue
    }

    return {
      isFileDirective: true,
      ok: false,
      reason: msg('directives'),
    }
  }

  if (rawFilePath === null || rawFilePath.length === 0) {
    return {
      isFileDirective: true,
      ok: false,
      reason: msg('missingHtmlPath'),
    }
  }

  const pathCheck = validateRepoRelativePath(rawFilePath, { requireHtmlExtension: true })
  if (!pathCheck.ok) {
    return {
      isFileDirective: true,
      ok: false,
      reason: pathCheck.reason,
    }
  }

  return {
    isFileDirective: true,
    ok: true,
    directive: {
      normalizedPath: pathCheck.normalizedPath,
      title,
      placement,
    },
  }
}

/**
 * Pure string preflight validation for a stable auto-run candidate or a settled block.
 * Performs zero DOMParser invocation and zero network activity.
 */
export function preflightEmbedHtmlPayload(
  rawCode: string,
  options: EmbedHtmlValidationOptions = {},
): EmbedHtmlPreflightResult {
  const maxBytes = options.maxBytes ?? MAX_EMBED_HTML_BYTES
  const rejectFileDirective = options.rejectFileDirective ?? true

  if (typeof rawCode !== 'string' || rawCode.trim().length === 0) {
    return { ok: false, reason: msg('htmlEmpty') }
  }

  const byteLen = utf8ByteLength(rawCode)
  if (byteLen > maxBytes) {
    return {
      ok: false,
      reason: msg('htmlLimit', { limit: Math.round(maxBytes / 1024) }),
    }
  }

  const trimmed = rawCode.trim()
  if (rejectFileDirective) {
    const firstLine = trimmed.split(/\r?\n/, 1)[0]?.trim() ?? ''
    if (FILE_DIRECTIVE_RE.test(firstLine)) {
      return {
        ok: false,
        reason: msg('fileDirective'),
      }
    }
  }

  if (isJsonDocument(trimmed)) {
    return {
      ok: false,
      reason: msg('looksJson'),
    }
  }

  const withoutComments = trimmed.replace(HTML_COMMENTS_RE, '')
  if (!AUTHORED_TAG_RE.test(withoutComments)) {
    return {
      ok: false,
      reason: msg('noElements'),
    }
  }

  if (META_REFRESH_RE.test(withoutComments)) {
    return {
      ok: false,
      reason: msg('refresh'),
    }
  }

  const titleMatch = TITLE_TAG_RE.exec(withoutComments)
  const title = titleMatch ? sanitizeTitleText(titleMatch[1] ?? '') : null

  return { ok: true, preflight: { title } }
}

/**
 * Full HTML structural validation & extraction using DOMParser.
 * Requires an explicit action (Run, Open preview, Download) or an eligible opt-in auto-run.
 */
export function validateEmbedHtmlPayload(
  rawCode: string,
  options: EmbedHtmlValidationOptions = {},
): EmbedHtmlValidationResult {
  const preflight = preflightEmbedHtmlPayload(rawCode, options)
  if (!preflight.ok) return preflight

  if (typeof DOMParser === 'undefined') {
    return {
      ok: false,
      reason: msg('parser'),
    }
  }

  let doc: Document
  let documentClosed = false
  try {
    const parser = new DOMParser()
    if (endsWithHtmlClose(rawCode)) {
      // Only a real </html> puts the following comment at document level. An unfinished
      // script, style, attribute or comment can swallow the same literal suffix.
      // An authored document-level comment must not masquerade as our marker.
      let markerText = 'bmd-document-end'
      while (rawCode.includes(markerText)) markerText += markerText
      doc = parser.parseFromString(`${rawCode}<!--${markerText}-->`, 'text/html')
      const marker = doc.lastChild
      documentClosed = marker?.nodeType === 8 && marker.nodeValue === markerText
      // Preserve the normal settled fragment behavior without ever exporting the probe.
      if (!documentClosed) doc = parser.parseFromString(rawCode, 'text/html')
    } else {
      doc = parser.parseFromString(rawCode, 'text/html')
    }
  } catch {
    return { ok: false, reason: msg('parseHtml') }
  }

  const head = doc.head
  const body = doc.body
  const authoredElementCount = (head?.children.length ?? 0) + (body?.children.length ?? 0)
  if (authoredElementCount === 0) {
    return {
      ok: false,
      reason: msg('noElements'),
    }
  }

  // Defense-in-depth DOM check for <meta http-equiv="refresh">
  const metaNodes = doc.querySelectorAll('meta[http-equiv]')
  for (const metaNode of metaNodes) {
    const httpEquiv = metaNode.getAttribute('http-equiv')?.trim().toLowerCase()
    if (httpEquiv === 'refresh') {
      return {
        ok: false,
        reason: msg('refresh'),
      }
    }
  }

  const rawTitle = doc.querySelector('title')?.textContent ?? ''
  const title = sanitizeTitleText(rawTitle) ?? preflight.preflight.title

  // Strip <base> elements and host-managed charset/viewport metas from authored head.
  if (head) {
    for (const baseEl of Array.from(head.querySelectorAll('base'))) {
      baseEl.remove()
    }
    for (const metaEl of Array.from(head.querySelectorAll('meta'))) {
      if (metaEl.hasAttribute('charset')) {
        metaEl.remove()
        continue
      }
      const nameAttr = metaEl.getAttribute('name')?.trim().toLowerCase()
      if (nameAttr === 'viewport') {
        metaEl.remove()
      }
    }
  }
  if (body) {
    for (const baseEl of Array.from(body.querySelectorAll('base'))) {
      baseEl.remove()
    }
  }

  const bodyAttrs: Array<readonly [string, string]> = []
  if (body) {
    for (const attr of Array.from(body.attributes)) {
      if (isSafeBodyAttr(attr.name)) {
        bodyAttrs.push([attr.name, attr.value] as const)
      }
    }
  }

  const headInnerHtml = head ? head.innerHTML : ''
  const bodyInnerHtml = body ? body.innerHTML : ''

  // Mark authored <style> elements on the sandbox copy only so export-styles captures runtime-generated
  // CSS (e.g., Tailwind Play CDN) without duplicating authored styles or mistaking them for Tailwind.
  for (const styleEl of Array.from(doc.querySelectorAll('style'))) {
    styleEl.setAttribute('data-bmd-authored-style', 'true')
  }
  const sandboxHeadInnerHtml = head ? head.innerHTML : ''
  const sandboxBodyInnerHtml = body ? body.innerHTML : ''

  return {
    ok: true,
    documentClosed,
    parsed: {
      title,
      headInnerHtml,
      bodyAttrs,
      bodyInnerHtml,
      sandboxHeadInnerHtml,
      sandboxBodyInnerHtml,
    },
  }
}
