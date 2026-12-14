/**
 * Progressive parser for `callout` fences (`CALL-1`).
 */

import {
  normalizeCalloutSeverity,
  parseCalloutMeta,
  sanitizeTitleText,
} from '../meta.ts'
import type { CalloutSeverity } from '../meta.ts'

export interface ParsedCallout {
  readonly severity: CalloutSeverity
  readonly title: string | null
  readonly body: string
  readonly bodyEndsWithNewline: boolean
}

const HEADER_LINE_RE = /^(type|severity|kind|title)\s*:\s*(.*)$/i

export function parseCallout(rawCode: string, meta: string | undefined): ParsedCallout {
  const metaParsed = parseCalloutMeta(meta)
  let severity: CalloutSeverity = metaParsed.type ?? 'note'
  let title: string | null = metaParsed.title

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
        if (key === 'title') {
          const cleaned = sanitizeTitleText(val)
          if (cleaned) title = cleaned
        } else {
          const sev = normalizeCalloutSeverity(val)
          if (sev) severity = sev
        }
      }
      body = trimmedStart.slice(sepIndex + 2)
    }
  } else {
    // Support single-block header lines when no meta was provided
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
        if (key === 'title') {
          const cleaned = sanitizeTitleText(val)
          if (cleaned) title = cleaned
        } else {
          const sev = normalizeCalloutSeverity(val)
          if (sev) severity = sev
        }
      }
      body = lines.slice(headerEnd).join('\n').trimStart()
    }
  }

  const bodyEndsWithNewline = /\n[ \t]*$/.test(body)

  return {
    severity,
    title,
    body: body.trimEnd(),
    bodyEndsWithNewline,
  }
}
