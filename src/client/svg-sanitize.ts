/**
 * Shared fail-closed positive SVG sanitizer used for both:
 *  1. Mermaid rendered inline SVG (allowScopedStyle: true)
 *  2. ECharts standalone exported SVG / PNG source (allowScopedStyle: false)
 *
 * Defense layers:
 *  - Stage 1: DOMPurify initialized against the active Window (fails closed if !isSupported)
 *  - Stage 2: Strict XML DOMParser audit (SVG/XMLNS namespaces only, positive element/attribute
 *    allowlists, complexity caps, instance-scoped ID rewriting with owned-ID reference checks,
 *    linear-time CSS validation with host-isolated `#scopedRootId` selector anchoring)
 *  - Stage 3: Returns both the validated SVGElement (for `document.importNode`, zero reparsing gap)
 *    and its exact XMLSerializer output string.
 */

import { msg, type DisplayText } from './messages.ts'
import createDOMPurify from 'dompurify'

export const SVG_NS = 'http://www.w3.org/2000/svg'
export const XMLNS_NS = 'http://www.w3.org/2000/xmlns/'
const XML_NS = 'http://www.w3.org/XML/1998/namespace'

export const MAX_SVG_ELEMENTS = 5000
export const MAX_SVG_BYTES = 512 * 1024

const BASE_ALLOWED_ELEMENTS = new Set<string>([
  'svg',
  'g',
  'defs',
  'title',
  'desc',
  'marker',
  'clipPath',
  'linearGradient',
  'radialGradient',
  'stop',
  'path',
  'rect',
  'circle',
  'ellipse',
  'line',
  'polyline',
  'polygon',
  'text',
  'tspan',
])

const ALLOWED_ATTRIBUTES = new Set<string>([
  'id',
  'class',
  'viewBox',
  'width',
  'height',
  'preserveAspectRatio',
  'x',
  'y',
  'x1',
  'y1',
  'x2',
  'y2',
  'cx',
  'cy',
  'r',
  'rx',
  'ry',
  'dx',
  'dy',
  'd',
  'points',
  'transform',
  'fill',
  'fill-opacity',
  'fill-rule',
  'stroke',
  'stroke-width',
  'stroke-opacity',
  'stroke-dasharray',
  'stroke-dashoffset',
  'stroke-linecap',
  'stroke-linejoin',
  'stroke-miterlimit',
  'opacity',
  'font-family',
  'font-size',
  'font-weight',
  'font-style',
  'text-anchor',
  'dominant-baseline',
  'alignment-baseline',
  'letter-spacing',
  'visibility',
  'display',
  'overflow',
  'paint-order',
  'shape-rendering',
  'text-rendering',
  'vector-effect',
  'pointer-events',
  'marker-start',
  'marker-mid',
  'marker-end',
  'clip-path',
  'clip-rule',
  'refX',
  'refY',
  'markerWidth',
  'markerHeight',
  'markerUnits',
  'orient',
  'offset',
  'stop-color',
  'stop-opacity',
  'gradientUnits',
  'gradientTransform',
  'role',
  'aria-label',
  'aria-labelledby',
  'aria-hidden',
  'aria-roledescription',
  'style',
  'xmlns',
])

const FORBIDDEN_ATTR_NAMES = new Set<string>(['href', 'xlink:href', 'src', 'action', 'formaction'])

const REF_ATTRIBUTES = new Set<string>([
  'marker-start',
  'marker-mid',
  'marker-end',
  'clip-path',
  'fill',
  'stroke',
])

const ALLOWED_CSS_PROPS = new Set<string>([
  'fill',
  'fill-opacity',
  'fill-rule',
  'stroke',
  'stroke-width',
  'stroke-opacity',
  'stroke-dasharray',
  'stroke-dashoffset',
  'stroke-linecap',
  'stroke-linejoin',
  'opacity',
  'font-family',
  'font-size',
  'font-weight',
  'font-style',
  'text-anchor',
  'dominant-baseline',
  'alignment-baseline',
  'text-align',
  'line-height',
  'color',
  'background-color',
  'max-width',
  'display',
  'visibility',
  'user-select',
  'pointer-events',
  'marker-start',
  'marker-mid',
  'marker-end',
  'clip-path',
  'paint-order',
  'shape-rendering',
  'text-rendering',
])

const REF_CSS_PROPS = new Set<string>(['fill', 'stroke', 'marker-start', 'marker-mid', 'marker-end', 'clip-path'])

// Complete CSS Color Level 4 named colors (148 standard names) plus SVG/CSS keywords
const SAFE_NAMED_COLORS = new Set<string>([
  'transparent',
  'currentcolor',
  'none',
  'aliceblue',
  'antiquewhite',
  'aqua',
  'aquamarine',
  'azure',
  'beige',
  'bisque',
  'black',
  'blanchedalmond',
  'blue',
  'blueviolet',
  'brown',
  'burlywood',
  'cadetblue',
  'chartreuse',
  'chocolate',
  'coral',
  'cornflowerblue',
  'cornsilk',
  'crimson',
  'cyan',
  'darkblue',
  'darkcyan',
  'darkgoldenrod',
  'darkgray',
  'darkgreen',
  'darkgrey',
  'darkkhaki',
  'darkmagenta',
  'darkolivegreen',
  'darkorange',
  'darkorchid',
  'darkred',
  'darksalmon',
  'darkseagreen',
  'darkslateblue',
  'darkslategray',
  'darkslategrey',
  'darkturquoise',
  'darkviolet',
  'deeppink',
  'deepskyblue',
  'dimgray',
  'dimgrey',
  'dodgerblue',
  'firebrick',
  'floralwhite',
  'forestgreen',
  'fuchsia',
  'gainsboro',
  'ghostwhite',
  'gold',
  'goldenrod',
  'gray',
  'green',
  'greenyellow',
  'grey',
  'honeydew',
  'hotpink',
  'indianred',
  'indigo',
  'ivory',
  'khaki',
  'lavender',
  'lavenderblush',
  'lawngreen',
  'lemonchiffon',
  'lightblue',
  'lightcoral',
  'lightcyan',
  'lightgoldenrodyellow',
  'lightgray',
  'lightgreen',
  'lightgrey',
  'lightpink',
  'lightsalmon',
  'lightseagreen',
  'lightskyblue',
  'lightslategray',
  'lightslategrey',
  'lightsteelblue',
  'lightyellow',
  'lime',
  'limegreen',
  'linen',
  'magenta',
  'maroon',
  'mediumaquamarine',
  'mediumblue',
  'mediumorchid',
  'mediumpurple',
  'mediumseagreen',
  'mediumslateblue',
  'mediumspringgreen',
  'mediumturquoise',
  'mediumvioletred',
  'midnightblue',
  'mintcream',
  'mistyrose',
  'moccasin',
  'navajowhite',
  'navy',
  'oldlace',
  'olive',
  'olivedrab',
  'orange',
  'orangered',
  'orchid',
  'palegoldenrod',
  'palegreen',
  'paleturquoise',
  'palevioletred',
  'papayawhip',
  'peachpuff',
  'peru',
  'pink',
  'plum',
  'powderblue',
  'purple',
  'rebeccapurple',
  'red',
  'rosybrown',
  'royalblue',
  'saddlebrown',
  'salmon',
  'sandybrown',
  'seagreen',
  'seashell',
  'sienna',
  'silver',
  'skyblue',
  'slateblue',
  'slategray',
  'slategrey',
  'snow',
  'springgreen',
  'steelblue',
  'tan',
  'teal',
  'thistle',
  'tomato',
  'turquoise',
  'violet',
  'wheat',
  'white',
  'whitesmoke',
  'yellow',
  'yellowgreen',
])

const HEX_COLOR_RE = /^#(?:[0-9a-fA-F]{3}|[0-9a-fA-F]{4}|[0-9a-fA-F]{6}|[0-9a-fA-F]{8})$/
const RGB_COLOR_RE = /^rgba?\(\s*\d{1,3}(?:\.\d+)?%?\s*[,\s]\s*\d{1,3}(?:\.\d+)?%?\s*[,\s]\s*\d{1,3}(?:\.\d+)?%?(?:\s*[,/]\s*(?:0?\.\d+|1(?:\.0+)?|\d{1,3}%?))?\s*\)$/i
const HSL_COLOR_RE = /^hsla?\(\s*\d{1,3}(?:\.\d+)?(?:deg|rad|turn)?\s*[,\s]\s*\d{1,3}(?:\.\d+)?%\s*[,\s]\s*\d{1,3}(?:\.\d+)?%(?:\s*[,/]\s*(?:0?\.\d+|1(?:\.0+)?|\d{1,3}%?))?\s*\)$/i

const FRAGMENT_URL_RE = /^url\(\s*['"]?#([^'"()\s]+)['"]?\s*\)$/i
const SAFE_SELECTOR_CHARS_RE = /^[A-Za-z0-9_#.\-\s>+~,:()=*'"[\]]+$/
const SAFE_ID_CHARS_RE = /[^A-Za-z0-9_-]/g

let scopeCounter = 1

export function isValidCssColor(value: string): boolean {
  const trimmed = value.trim()
  if (trimmed.length === 0 || trimmed.length > 64) return false
  if (SAFE_NAMED_COLORS.has(trimmed.toLowerCase())) return true
  if (HEX_COLOR_RE.test(trimmed)) return true
  if (RGB_COLOR_RE.test(trimmed)) return true
  if (HSL_COLOR_RE.test(trimmed)) return true
  return false
}

const ALWAYS_DANGEROUS_HTML_TAGS = new Set<string>([
  'script',
  'iframe',
  'img',
  'svg',
  'foreignobject',
  'applet',
  'frameset',
])

const CONTEXTUAL_DANGEROUS_HTML_TAGS = new Set<string>([
  'object',
  'embed',
  'image',
  'link',
  'style',
  'meta',
  'base',
  'form',
  'input',
  'button',
  'textarea',
  'select',
  'audio',
  'video',
  'source',
  'track',
  'frame',
  'template',
  'math',
])

function isAsciiLetterCode(code: number): boolean {
  return (code >= 65 && code <= 90) || (code >= 97 && code <= 122)
}

function isIdentCharCode(code: number): boolean {
  return isAsciiLetterCode(code) || (code >= 48 && code <= 57) || code === 95
}

/**
 * Best-effort linear-time detector for dangerous active HTML tags (`<script>`,
 * `<img ...>`, `<iframe ...>`, `<a href=...>`, `<!--`, `<?`) that avoids false
 * positives on Mermaid `<br/>` line breaks, generic types (`Channel<Frame>`,
 * `RingBuffer<Image>`, `Vec<u8>`), and math comparisons (`p<0.05`, `x<a`).
 */
export function containsDangerousHtmlTag(text: string): boolean {
  const len = text.length
  for (let i = 0; i < len - 1; i++) {
    if (text.charCodeAt(i) !== 60 /* '<' */) continue

    const next = text.charCodeAt(i + 1)
    // Reject HTML comments (<!--) and XML processing instructions (<?)
    if (next === 63 /* '?' */) return true
    if (next === 33 /* '!' */ && text.startsWith('<!--', i)) return true

    let start = i + 1
    let isClosing = false
    if (next === 47 /* '/' */) {
      isClosing = true
      start = i + 2
    }
    if (start >= len || !isAsciiLetterCode(text.charCodeAt(start))) continue

    let end = start
    while (end < len && isAsciiLetterCode(text.charCodeAt(end))) {
      end++
    }
    const tag = text.slice(start, end).toLowerCase()
    const after = end < len ? text.charCodeAt(end) : -1
    const isTagBoundary =
      after === 62 /* '>' */ ||
      after === 47 /* '/' */ ||
      after === 32 /* ' ' */ ||
      after === 9 /* '\t' */ ||
      after === 10 /* '\n' */ ||
      after === 13 /* '\r' */
    if (!isTagBoundary) continue

    if (ALWAYS_DANGEROUS_HTML_TAGS.has(tag)) {
      return true
    }

    if (tag === 'a') {
      if (isClosing) continue
      // Only flag `<a ...>` when it carries an attribute assignment (`=`) before `>` / EOL
      if (after === 32 || after === 9 || after === 10 || after === 13) {
        for (let j = end + 1; j < len; j++) {
          const ch = text.charCodeAt(j)
          if (ch === 61 /* '=' */) return true
          if (ch === 62 /* '>' */ || ch === 10 || ch === 13) break
        }
      }
      continue
    }

    if (CONTEXTUAL_DANGEROUS_HTML_TAGS.has(tag)) {
      // Allow generic type syntax like `Channel<Frame>`, `RingBuffer<Image>`, `Box<Style>`
      const precededByIdent = i > 0 && isIdentCharCode(text.charCodeAt(i - 1))
      if (!isClosing && precededByIdent && after === 62 /* '>' */) {
        continue
      }
      return true
    }
  }
  return false
}

function hasDangerousCssTokens(value: string): boolean {
  const lower = value.toLowerCase()
  return (
    lower.includes('\\') ||
    lower.includes('/*') ||
    lower.includes('*/') ||
    lower.includes('@import') ||
    lower.includes('expression(') ||
    lower.includes('javascript:') ||
    lower.includes('vbscript:') ||
    lower.includes('behavior:') ||
    lower.includes('-moz-binding') ||
    lower.includes('data:') ||
    lower.includes('http:') ||
    lower.includes('https:') ||
    lower.includes('//')
  )
}

function rewriteReferenceValue(value: string, idMap: ReadonlyMap<string, string>): string | null {
  const trimmed = value.trim()
  if (trimmed.length === 0) return null
  if (hasDangerousCssTokens(trimmed)) return null

  const lower = trimmed.toLowerCase()
  if (lower.includes('url(')) {
    const match = FRAGMENT_URL_RE.exec(trimmed)
    if (!match) return null
    const target = idMap.get(match[1])
    if (!target) return null
    return `url(#${target})`
  }

  return trimmed
}

function sanitizeCssDeclarations(rawDecls: string, idMap: ReadonlyMap<string, string>): string {
  if (rawDecls.length === 0 || rawDecls.includes('\\') || rawDecls.includes('/*')) return ''
  const parts = rawDecls.split(';')
  const kept: string[] = []

  for (const part of parts) {
    const colonIdx = part.indexOf(':')
    if (colonIdx <= 0) continue
    const prop = part.slice(0, colonIdx).trim().toLowerCase()
    let val = part.slice(colonIdx + 1).trim()
    if (!ALLOWED_CSS_PROPS.has(prop) || val.length === 0) continue

    // Strip optional !important cleanly
    let important = false
    if (val.toLowerCase().endsWith('!important')) {
      important = true
      val = val.slice(0, -'!important'.length).trim()
    }
    if (val.length === 0) continue

    if (REF_CSS_PROPS.has(prop)) {
      const safeRef = rewriteReferenceValue(val, idMap)
      if (safeRef === null) continue
      val = safeRef
    } else {
      if (hasDangerousCssTokens(val) || val.toLowerCase().includes('url(')) continue
    }

    kept.push(`${prop}:${val}${important ? ' !important' : ''}`)
  }

  return kept.join(';')
}

function rewriteRootSelectorToken(selector: string, origRootId: string | null, scopedRootId: string): string {
  if (!origRootId) return selector
  const needle = `#${origRootId}`
  let out = ''
  let i = 0
  while (i < selector.length) {
    if (selector.startsWith(needle, i)) {
      const afterIdx = i + needle.length
      const nextCh = afterIdx < selector.length ? selector[afterIdx] : ''
      const boundary = nextCh === '' || !/[A-Za-z0-9_-]/.test(nextCh)
      if (boundary) {
        out += `#${scopedRootId}`
        i = afterIdx
        continue
      }
    }
    out += selector[i]
    i++
  }
  return out
}

function isAnchoredToRoot(selector: string, scopedRootId: string): boolean {
  const prefix = `#${scopedRootId}`
  if (!selector.startsWith(prefix)) return false
  if (selector.length === prefix.length) return true
  const ch = selector[prefix.length]
  return ch === ' ' || ch === '.' || ch === ':' || ch === '>' || ch === '+' || ch === '~' || ch === '['
}

function sanitizeScopedStyleSheet(
  rawCss: string,
  origRootId: string | null,
  scopedRootId: string,
  idMap: ReadonlyMap<string, string>,
): string {
  // Reject comments, escapes, and dangerous directives upfront
  if (rawCss.includes('\\') || rawCss.includes('/*')) {
    return ''
  }

  const outRules: string[] = []
  let i = 0
  const len = rawCss.length

  while (i < len) {
    // Skip whitespace
    while (i < len && /\s/.test(rawCss[i])) i++
    if (i >= len) break

    // Skip any @-rule cleanly (at-rule to ';' or balanced '{...}')
    if (rawCss[i] === '@') {
      let depth = 0
      while (i < len) {
        const ch = rawCss[i++]
        if (ch === '{') depth++
        else if (ch === '}') {
          depth--
          if (depth <= 0) break
        } else if (ch === ';' && depth === 0) {
          break
        }
      }
      continue
    }

    const openBrace = rawCss.indexOf('{', i)
    if (openBrace === -1) break
    const closeBrace = rawCss.indexOf('}', openBrace + 1)
    if (closeBrace === -1) break

    const rawSelectors = rawCss.slice(i, openBrace).trim()
    const rawDecls = rawCss.slice(openBrace + 1, closeBrace).trim()
    i = closeBrace + 1

    // Nested blocks inside declarations are rejected
    if (rawDecls.includes('{')) continue

    const cleanDecls = sanitizeCssDeclarations(rawDecls, idMap)
    if (cleanDecls.length === 0) continue

    const selectors = rawSelectors
      .split(',')
      .map((s) => s.trim())
      .filter((s) => s.length > 0 && s.length <= 256 && !s.includes('@') && SAFE_SELECTOR_CHARS_RE.test(s))
      .map((s) => rewriteRootSelectorToken(s, origRootId, scopedRootId))
      .map((s) => (isAnchoredToRoot(s, scopedRootId) ? s : `#${scopedRootId} ${s}`))

    if (selectors.length === 0) continue
    outRules.push(`${selectors.join(',')}{${cleanDecls}}`)
  }

  return outRules.join('\n')
}

export type DomWindowLike = Window & typeof globalThis

export interface SanitizeSvgOptions {
  readonly allowScopedStyle: boolean
  readonly window?: DomWindowLike
  readonly scopePrefix?: string
}

export type SanitizeSvgResult =
  | {
      readonly ok: true
      readonly svgElement: SVGSVGElement
      readonly svgString: string
      readonly scopedRootId: string
      readonly elementCount: number
    }
  | {
      readonly ok: false
      readonly reason: DisplayText
    }

export function sanitizeSvgDocument(rawSvg: string, options: SanitizeSvgOptions): SanitizeSvgResult {
  const win = options.window ?? (typeof window !== 'undefined' ? (window as DomWindowLike) : undefined)
  if (!win || typeof win.DOMParser !== 'function' || typeof win.XMLSerializer !== 'function') {
    return { ok: false, reason: msg('svgDom') }
  }

  if (typeof rawSvg !== 'string' || rawSvg.trim().length === 0) {
    return { ok: false, reason: msg('svgEmpty') }
  }

  if (new TextEncoder().encode(rawSvg).byteLength > MAX_SVG_BYTES * 2) {
    return { ok: false, reason: msg('svgLimit') }
  }

  // Stage 1: DOMPurify defense-in-depth (fail closed if unsupported)
  let purify: ReturnType<typeof createDOMPurify>
  try {
    purify = createDOMPurify(win as unknown as Parameters<typeof createDOMPurify>[0])
  } catch {
    return { ok: false, reason: msg('sanitizerInit') }
  }

  if (!purify || !purify.isSupported || typeof purify.sanitize !== 'function') {
    return { ok: false, reason: msg('sanitizerUnsupported') }
  }

  const allowedElements = new Set(BASE_ALLOWED_ELEMENTS)
  if (options.allowScopedStyle) {
    allowedElements.add('style')
  }

  const purified = String(
    purify.sanitize(rawSvg, {
      NAMESPACE: SVG_NS,
      ALLOWED_TAGS: ['#text', ...allowedElements],
      FORBID_TAGS: [
        'script',
        'foreignObject',
        'iframe',
        'object',
        'embed',
        'a',
        'image',
        'use',
        'filter',
        'animate',
        'animateTransform',
        'set',
        'audio',
        'video',
        'canvas',
        'link',
        'meta',
        'base',
        'switch',
        ...(options.allowScopedStyle ? [] : ['style']),
      ],
      ALLOWED_ATTR: [...ALLOWED_ATTRIBUTES],
      ALLOW_UNKNOWN_PROTOCOLS: false,
      ALLOW_DATA_ATTR: false,
      ALLOW_ARIA_ATTR: false,
      KEEP_CONTENT: false,
    }),
  )

  if (purified.trim().length === 0) {
    return { ok: false, reason: msg('sanitizerFailed') }
  }

  // Ensure root xmlns exists for strict XML parsing
  const xmlInput = purified.includes('xmlns=')
    ? purified
    : purified.replace(/^<svg\b/, `<svg xmlns="${SVG_NS}"`)

  // Stage 2: Strict XML DOM audit and rewriting
  const parser = new win.DOMParser()
  const doc = parser.parseFromString(xmlInput, 'image/svg+xml')

  if (doc.getElementsByTagName('parsererror').length > 0) {
    return { ok: false, reason: msg('svgXml') }
  }

  const root = doc.documentElement
  if (!root || root.localName !== 'svg' || root.namespaceURI !== SVG_NS) {
    return { ok: false, reason: msg('svgRoot') }
  }

  const scopePrefix = options.scopePrefix ?? `bmd-s${scopeCounter++}`
  const origRootId = root.getAttribute('id')
  const idMap = new Map<string, string>()
  const usedScopedIds = new Set<string>()
  const allElements: Element[] = []

  // Pass 1: Tree walk — check namespaces, elements, forbidden attributes, complexity caps, collect IDs
  const stack: Element[] = [root]
  while (stack.length > 0) {
    const el = stack.pop()!
    allElements.push(el)
    if (allElements.length > MAX_SVG_ELEMENTS) {
      return { ok: false, reason: msg('svgCount', { limit: MAX_SVG_ELEMENTS }) }
    }

    if (el.namespaceURI !== SVG_NS || !allowedElements.has(el.localName)) {
      return { ok: false, reason: msg('svgElement', { localName: el.localName }) }
    }

    // Check and prune non-element dangerous children (comments / PIs)
    for (let child = el.firstChild; child !== null; ) {
      const next = child.nextSibling
      if (child.nodeType === 1) {
        stack.push(child as Element)
      } else if (child.nodeType !== 3) {
        // Remove comments (8), processing instructions (7), CDATA (4), etc.
        el.removeChild(child)
      }
      child = next
    }

    // Check attributes for forbidden namespaces/names
    for (const attr of Array.from(el.attributes)) {
      const lowerName = attr.name.toLowerCase()
      if (attr.namespaceURI === XML_NS && attr.localName === 'space') {
        el.removeAttributeNS(XML_NS, 'space')
        continue
      }
      if (attr.namespaceURI && attr.namespaceURI !== XMLNS_NS) {
        return { ok: false, reason: msg('xmlAttribute', { name: attr.name }) }
      }
      if (attr.namespaceURI === XMLNS_NS) {
        if (el === root && attr.name === 'xmlns' && attr.value === SVG_NS) {
          continue
        }
        return { ok: false, reason: msg('xmlNamespace', { name: attr.name }) }
      }
      if (lowerName.startsWith('on') || FORBIDDEN_ATTR_NAMES.has(lowerName)) {
        return { ok: false, reason: msg('svgAttribute', { name: attr.name }) }
      }
    }

    const oldId = el.getAttribute('id')
    if (oldId && !idMap.has(oldId)) {
      const safe = oldId.replace(SAFE_ID_CHARS_RE, '_').slice(0, 64) || 'n'
      let candidate = `${scopePrefix}-${safe}`
      let suffix = 1
      while (usedScopedIds.has(candidate)) {
        candidate = `${scopePrefix}-${safe}-${suffix++}`
      }
      usedScopedIds.add(candidate)
      idMap.set(oldId, candidate)
    }
  }

  // Ensure root SVG has a unique scoped id so <style> selectors are always host-isolated
  let scopedRootId: string
  if (origRootId && idMap.has(origRootId)) {
    scopedRootId = idMap.get(origRootId)!
  } else {
    scopedRootId = `${scopePrefix}-root`
    root.setAttribute('id', scopedRootId)
  }

  // Pass 2: Enforce positive attribute allowlist, rewrite IDs & references, sanitize inline styles and <style>
  for (const el of allElements) {
    for (const attr of Array.from(el.attributes)) {
      if (attr.namespaceURI === XMLNS_NS) continue

      if (!ALLOWED_ATTRIBUTES.has(attr.name)) {
        el.removeAttribute(attr.name)
        continue
      }

      if (attr.name === 'id') {
        const mapped = idMap.get(attr.value)
        el.setAttribute('id', mapped ?? scopedRootId)
        continue
      }

      if (attr.name === 'aria-labelledby') {
        const mappedRefs = attr.value
          .trim()
          .split(/\s+/)
          .map((id) => idMap.get(id))
          .filter((id): id is string => Boolean(id))
        if (mappedRefs.length > 0) el.setAttribute('aria-labelledby', mappedRefs.join(' '))
        else el.removeAttribute('aria-labelledby')
        continue
      }

      if (attr.name === 'style') {
        const clean = sanitizeCssDeclarations(attr.value, idMap)
        if (clean.length > 0) el.setAttribute('style', clean)
        else el.removeAttribute('style')
        continue
      }

      if (REF_ATTRIBUTES.has(attr.name)) {
        const safe = rewriteReferenceValue(attr.value, idMap)
        if (safe === null) {
          if (attr.value.toLowerCase().includes('url(') || hasDangerousCssTokens(attr.value)) {
            el.removeAttribute(attr.name)
          }
        } else {
          el.setAttribute(attr.name, safe)
        }
        continue
      }

      // Defensive guard against stray URI schemes or CSS escapes in remaining string attributes
      if (hasDangerousCssTokens(attr.value)) {
        el.removeAttribute(attr.name)
      }
    }

    if (el.localName === 'style') {
      if (!options.allowScopedStyle) {
        return { ok: false, reason: msg('svgStyle') }
      }
      const cleanSheet = sanitizeScopedStyleSheet(el.textContent ?? '', origRootId, scopedRootId, idMap)
      if (cleanSheet.length > 0) {
        el.textContent = cleanSheet
      } else {
        el.parentNode?.removeChild(el)
      }
    }
  }

  // Stage 3: Serialize exact validated tree & check final byte cap
  const serializer = new win.XMLSerializer()
  const svgString = serializer.serializeToString(root)
  const finalBytes = new TextEncoder().encode(svgString).byteLength
  if (finalBytes > MAX_SVG_BYTES) {
    return { ok: false, reason: msg('svgBytes', { limit: MAX_SVG_BYTES }) }
  }

  return {
    ok: true,
    svgElement: root as unknown as SVGSVGElement,
    svgString,
    scopedRootId,
    elementCount: allElements.length,
  }
}
