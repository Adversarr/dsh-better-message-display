/**
 * Deterministic, bounded fence metadata parsers for chart, embed-html,
 * followups, callout, and details fences. Unknown tokens are ignored.
 */

export const DEFAULT_CHART_HEIGHT = 340
export const MIN_CHART_HEIGHT = 180
export const MAX_CHART_HEIGHT = 720
export const MAX_META_LENGTH = 256
export const MAX_EMBED_TITLE_LENGTH = 120

export interface ChartFenceMeta {
  readonly height: number
  readonly explicitHeight: boolean
}

export type EmbedHtmlPlacement = 'inline' | 'sidebar'

export interface EmbedHtmlFenceMeta {
  readonly title: string | null
  readonly placement: EmbedHtmlPlacement
}

export interface FollowupsFenceMeta {
  readonly title: string | null
}

export type CalloutSeverity = 'note' | 'tip' | 'important' | 'warning' | 'caution'

export interface CalloutFenceMeta {
  readonly type: CalloutSeverity | null
  readonly title: string | null
}

export interface DetailsFenceMeta {
  readonly summary: string | null
  readonly open: boolean
}

const HEIGHT_VALUE_RE = /^-?\d+(?:\.\d+)?$/
const CONTROL_CHARS_RE = /[\u0000-\u001F\u007F]+/g
const VALID_CALLOUT_TYPES = new Set<CalloutSeverity>(['note', 'tip', 'important', 'warning', 'caution'])

export function parseChartMeta(meta: string | undefined): ChartFenceMeta {
  if (typeof meta !== 'string' || meta.length === 0) {
    return { height: DEFAULT_CHART_HEIGHT, explicitHeight: false }
  }

  const bounded = meta.length > MAX_META_LENGTH ? meta.slice(0, MAX_META_LENGTH) : meta
  const tokens = bounded.trim().split(/\s+/)

  let matched: number | null = null
  for (const token of tokens) {
    if (!token.startsWith('height=')) continue
    const raw = token.slice('height='.length)
    if (!HEIGHT_VALUE_RE.test(raw)) continue
    const num = Number(raw)
    if (!Number.isFinite(num)) continue
    matched = Math.min(MAX_CHART_HEIGHT, Math.max(MIN_CHART_HEIGHT, Math.round(num)))
  }

  if (matched === null) {
    return { height: DEFAULT_CHART_HEIGHT, explicitHeight: false }
  }

  return { height: matched, explicitHeight: true }
}

export function sanitizeTitleText(raw: string): string | null {
  const cleaned = raw.replace(CONTROL_CHARS_RE, ' ').replace(/\s+/g, ' ').trim()
  if (cleaned.length === 0) return null
  return cleaned.length > MAX_EMBED_TITLE_LENGTH
    ? cleaned.slice(0, MAX_EMBED_TITLE_LENGTH).trimEnd()
    : cleaned
}

function parseKeyValueMeta(meta: string | undefined): ReadonlyArray<readonly [string, string]> {
  if (typeof meta !== 'string' || meta.length === 0) return []
  const bounded = meta.length > MAX_META_LENGTH ? meta.slice(0, MAX_META_LENGTH) : meta
  const pairs: Array<readonly [string, string]> = []
  let i = 0
  const n = bounded.length

  while (i < n) {
    while (i < n && /\s/.test(bounded[i]!)) i++
    if (i >= n) break

    const keyStart = i
    while (i < n && bounded[i] !== '=' && !/\s/.test(bounded[i]!)) i++
    const key = bounded.slice(keyStart, i)

    if (i >= n || bounded[i] !== '=') {
      // Bare boolean flag token (e.g. `open`)
      if (key.length > 0) {
        pairs.push([key, ''])
      }
      while (i < n && !/\s/.test(bounded[i]!)) i++
      continue
    }

    i++ // skip '='
    if (i >= n) break

    let rawValue = ''
    const quote = bounded[i]
    if (quote === '"' || quote === "'") {
      i++
      const valStart = i
      while (i < n && bounded[i] !== quote) i++
      rawValue = bounded.slice(valStart, i)
      if (i < n && bounded[i] === quote) i++
    } else {
      const valStart = i
      while (i < n && !/\s/.test(bounded[i]!)) i++
      rawValue = bounded.slice(valStart, i)
    }

    if (key.length > 0) {
      pairs.push([key, rawValue])
    }
  }

  return pairs
}

export function parseEmbedHtmlMeta(meta: string | undefined): EmbedHtmlFenceMeta {
  let title: string | null = null
  let placement: EmbedHtmlPlacement = 'inline'

  for (const [key, rawValue] of parseKeyValueMeta(meta)) {
    if (key === 'title') {
      const sanitized = sanitizeTitleText(rawValue)
      if (sanitized !== null) {
        title = sanitized
      }
    } else if (key === 'placement') {
      const normalized = rawValue.trim().toLowerCase()
      if (normalized === 'sidebar' || normalized === 'inline') {
        placement = normalized
      }
    }
  }

  return { title, placement }
}

export function parseFollowupsMeta(meta: string | undefined): FollowupsFenceMeta {
  let title: string | null = null
  for (const [key, rawValue] of parseKeyValueMeta(meta)) {
    if (key === 'title') {
      const sanitized = sanitizeTitleText(rawValue)
      if (sanitized !== null) title = sanitized
    }
  }
  return { title }
}

export function normalizeCalloutSeverity(raw: string | undefined): CalloutSeverity | null {
  if (typeof raw !== 'string') return null
  const lower = raw.trim().toLowerCase() as CalloutSeverity
  return VALID_CALLOUT_TYPES.has(lower) ? lower : null
}

export function parseCalloutMeta(meta: string | undefined): CalloutFenceMeta {
  let type: CalloutSeverity | null = null
  let title: string | null = null

  for (const [key, rawValue] of parseKeyValueMeta(meta)) {
    if (key === 'type' || key === 'severity' || key === 'kind') {
      const parsed = normalizeCalloutSeverity(rawValue)
      if (parsed) type = parsed
    } else if (key === 'title') {
      const sanitized = sanitizeTitleText(rawValue)
      if (sanitized !== null) title = sanitized
    } else if (rawValue === '') {
      // Allow shorthand bare severity token like ```callout warning title="..."
      const bareType = normalizeCalloutSeverity(key)
      if (bareType) type = bareType
    }
  }

  return { type, title }
}

export function parseDetailsMeta(meta: string | undefined): DetailsFenceMeta {
  let summary: string | null = null
  let open = false

  for (const [key, rawValue] of parseKeyValueMeta(meta)) {
    if (key === 'summary' || key === 'title') {
      const sanitized = sanitizeTitleText(rawValue)
      if (sanitized !== null) summary = sanitized
    } else if (key === 'open') {
      const normalized = rawValue.trim().toLowerCase()
      open = normalized === '' || normalized === 'true' || normalized === '1'
    }
  }

  return { summary, open }
}
