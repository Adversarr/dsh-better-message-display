/**
 * Parser and spacing helpers for `followups` fences (`FLW-1`).
 */

export const MAX_FOLLOWUP_SUGGESTIONS = 4
export const MAX_FOLLOWUP_ITEM_LENGTH = 240

const CONTROL_CHARS_RE = /[\u0000-\u001F\u007F]+/g

export function parseFollowups(rawCode: string): readonly string[] {
  if (typeof rawCode !== 'string' || rawCode.trim().length === 0) {
    return []
  }

  const lines = rawCode.split(/\r?\n/)
  const suggestions: string[] = []

  for (const rawLine of lines) {
    const cleaned = rawLine.replace(CONTROL_CHARS_RE, ' ').trim()
    if (cleaned.length === 0) continue
    const bounded =
      cleaned.length > MAX_FOLLOWUP_ITEM_LENGTH
        ? cleaned.slice(0, MAX_FOLLOWUP_ITEM_LENGTH).trimEnd()
        : cleaned
    if (bounded.length === 0) continue
    suggestions.push(bounded)
    if (suggestions.length >= MAX_FOLLOWUP_SUGGESTIONS) break
  }

  return suggestions
}

/**
 * Format suggestion text for insertion at `insertOffset` without assuming plain-text length
 * matches Lexical detect-coordinates when reference chips are present.
 */
export function formatFollowupInsertionText(
  suggestion: string,
  insertOffset: number,
  currentDraft?: string | null,
): string {
  if (insertOffset <= 0) return suggestion
  if (typeof currentDraft === 'string' && currentDraft.length > 0) {
    if (insertOffset <= currentDraft.length) {
      const prevChar = currentDraft[insertOffset - 1]
      if (prevChar && !/\s/.test(prevChar)) {
        return ` ${suggestion}`
      }
      return suggestion
    }
    // Offset lies past plain-text length (e.g., chip-adjacent); separate if draft doesn't end in space.
    if (!/\s$/.test(currentDraft)) {
      return ` ${suggestion}`
    }
  }
  return suggestion
}
