/**
 * Progressive parser for `details` disclosure fences (`CALL-1`).
 */

import { parseDetailsMeta, sanitizeTitleText } from '../meta.ts'

export interface ParsedDetails {
  readonly summary: string | null
  readonly defaultOpen: boolean
  readonly body: string
  readonly bodyEndsWithNewline: boolean
}

const HEADER_LINE_RE = /^(summary|title|open)\s*:\s*(.*)$/i

export function parseDetails(rawCode: string, meta: string | undefined): ParsedDetails {
  const metaParsed = parseDetailsMeta(meta)
  let summary = metaParsed.summary
  let defaultOpen = metaParsed.open

  const normalized = typeof rawCode === 'string' ? rawCode.replace(/\r\n/g, '\n') : ''
  const trimmedStart = normalized.replace(/^\n+/, '')

  const sepIndex = trimmedStart.indexOf('\n\n')
  let body = trimmedStart

  if (sepIndex !== -1) {
    const headLines = trimmedStart.slice(0, sepIndex).split('\n')
    const allHeaders =
      headLines.length > 0 && headLines.every((l) => HEADER_LINE_RE.test(l.trim()))
    if (allHeaders) {
      for (const l of headLines) {
        const m = HEADER_LINE_RE.exec(l.trim())
        if (!m) continue
        const key = m[1]!.toLowerCase()
        const val = m[2] ?? ''
        if (key === 'summary' || key === 'title') {
          const cleaned = sanitizeTitleText(val)
          if (cleaned) summary = cleaned
        } else if (key === 'open') {
          const lower = val.trim().toLowerCase()
          defaultOpen = lower === 'true' || lower === '1'
        }
      }
      body = trimmedStart.slice(sepIndex + 2)
    }
  } else {
    const lines = trimmedStart.split('\n')
    let headerEnd = 0
    while (headerEnd < lines.length && HEADER_LINE_RE.test(lines[headerEnd]!.trim())) {
      headerEnd++
    }
    if (headerEnd > 0) {
      for (let i = 0; i < headerEnd; i++) {
        const m = HEADER_LINE_RE.exec(lines[i]!.trim())
        if (!m) continue
        const key = m[1]!.toLowerCase()
        const val = m[2] ?? ''
        if (key === 'summary' || key === 'title') {
          const cleaned = sanitizeTitleText(val)
          if (cleaned) summary = cleaned
        } else if (key === 'open') {
          const lower = val.trim().toLowerCase()
          defaultOpen = lower === 'true' || lower === '1'
        }
      }
      body = lines.slice(headerEnd).join('\n').trimStart()
    }
  }

  const bodyEndsWithNewline = /\n[ \t]*$/.test(body)

  return {
    summary,
    defaultOpen,
    body: body.trimEnd(),
    bodyEndsWithNewline,
  }
}
