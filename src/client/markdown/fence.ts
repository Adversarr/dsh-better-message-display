const FENCE_OPEN_RE = /^(`{3,}|~{3,})[ \t]*([^\r\n]*)$/

export interface FenceOpenMatch {
  readonly markerChar: '`' | '~'
  readonly markerLen: number
  readonly lang: string
  readonly meta: string | undefined
}

export function matchFenceOpen(trimmedStartLine: string): FenceOpenMatch | null {
  const m = FENCE_OPEN_RE.exec(trimmedStartLine)
  if (!m) return null
  const marker = m[1]!
  const markerChar = marker[0] as '`' | '~'
  const rawInfo = (m[2] ?? '').trim()
  // CommonMark: backtick fence info strings cannot contain backticks
  if (markerChar === '`' && rawInfo.includes('`')) {
    return null
  }
  let lang = ''
  let meta: string | undefined
  if (rawInfo.length > 0) {
    const wsIdx = rawInfo.search(/[ \t]/)
    if (wsIdx === -1) {
      lang = rawInfo.toLowerCase()
    } else {
      lang = rawInfo.slice(0, wsIdx).toLowerCase()
      const rest = rawInfo.slice(wsIdx + 1).trim()
      meta = rest.length > 0 ? rest : undefined
    }
  }
  return {
    markerChar,
    markerLen: marker.length,
    lang,
    meta,
  }
}

export function matchesFenceClose(line: string, opening: FenceOpenMatch): boolean {
  if (line.length < opening.markerLen || line[0] !== opening.markerChar) return false
  const delimiter = /^(`+|~+)[ \t]*$/.exec(line)
  return !!delimiter && delimiter[1]!.length >= opening.markerLen
}
