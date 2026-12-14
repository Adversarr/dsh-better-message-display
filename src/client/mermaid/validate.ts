/**
 * Pre-render best-effort capability validator for Mermaid diagrams.
 * Runs BEFORE Mermaid parses or touches any DOM.
 *
 * Blocks active directives, DOM reads, raw CSS/SVG fill injections, and
 * dangerous HTML tags while allowing ordinary engineering text labels
 * (e.g. `unix://`, `https://...`, `Profile: web`, `<br/>`, `Channel<Frame>`).
 *
 * Supported families:
 *  - flowchart (TB | TD | BT | RL | LR)
 *  - graph (TB | TD | BT | RL | LR)
 *  - sequenceDiagram
 */

import { msg, type DisplayText } from '../messages.ts'
import { containsDangerousHtmlTag, isValidCssColor } from '../svg-sanitize.ts'

export const MAX_MERMAID_BYTES = 32 * 1024
export const MAX_MERMAID_LINES = 400
export const MAX_MERMAID_LINE_LENGTH = 512
export const MAX_MERMAID_STATEMENTS = 150

export type MermaidFamily = 'flowchart' | 'sequence'

export type MermaidValidationResult =
  | {
      readonly ok: true
      readonly family: MermaidFamily
      readonly source: string
      readonly statementCount: number
    }
  | {
      readonly ok: false
      readonly reason: DisplayText
    }

const FLOWCHART_HEADER_RE = /^(?:flowchart|graph)(?:\s+(?:TB|TD|BT|RL|LR))?$/i
const SEQUENCE_HEADER_RE = /^sequenceDiagram$/

const PROHIBITED_FLOWCHART_KEYWORDS = new Set([
  'click',
  'style',
  'classdef',
  'class',
  'linkstyle',
  'href',
])

const PROHIBITED_SEQUENCE_KEYWORDS = new Set([
  'click',
  'link',
  'links',
  'properties',
  'details',
  'style',
  'classdef',
  'class',
  'linkstyle',
  'href',
])

const QUOTED_LABEL_SINGLE_CHAR_OPENERS = new Set(['[', '(', '{', '>', '|', '/', '\\'])

function isSafeSequenceRectColor(rawArg: string): boolean {
  const trimmed = rawArg.trim()
  if (trimmed.length === 0) return true
  return isValidCssColor(trimmed)
}

/**
 * Determine whether a `"` at `quoteIdx` opens a valid Mermaid flowchart quoted
 * label (node shape, pipe edge label, inline edge label `-- "..."`, `-. "..."`,
 * `== "..."`, `~~ "..."`, or `subgraph "..."`), as opposed to a stray quote
 * inside an unquoted label like `A[quote " inside]; click A "..."`.
 */
function canOpenFlowchartQuote(line: string, quoteIdx: number): boolean {
  let k = quoteIdx - 1
  while (k >= 0 && (line[k] === ' ' || line[k] === '\t')) {
    k--
  }
  if (k < 0) return false

  if (QUOTED_LABEL_SINGLE_CHAR_OPENERS.has(line[k])) {
    return true
  }

  if (k >= 1) {
    const two = line.slice(k - 1, k + 1)
    if (two === '--' || two === '-.' || two === '==' || two === '~~') {
      return true
    }
  }

  // `subgraph "Title; ..."`
  if (k >= 7 && line.slice(k - 7, k + 1).toLowerCase() === 'subgraph') {
    const before = k - 8
    if (before < 0 || line[before] === ' ' || line[before] === '\t' || line[before] === ';') {
      return true
    }
  }

  return false
}

function splitFlowchartStatements(line: string): {
  statements: string[]
  hasUnbalancedQuotes: boolean
} {
  const statements: string[] = []
  let current = ''
  let inDoubleQuotes = false

  for (let i = 0; i < line.length; i++) {
    const ch = line[i]
    if (ch === '"' && line[i - 1] !== '\\') {
      if (!inDoubleQuotes) {
        if (canOpenFlowchartQuote(line, i)) {
          inDoubleQuotes = true
        }
      } else {
        inDoubleQuotes = false
      }
      current += ch
      continue
    }
    if (ch === ';' && !inDoubleQuotes) {
      const trimmed = current.trim()
      if (trimmed.length > 0) statements.push(trimmed)
      current = ''
      continue
    }
    current += ch
  }

  const tail = current.trim()
  if (tail.length > 0) statements.push(tail)
  return { statements, hasUnbalancedQuotes: inDoubleQuotes }
}

/**
 * Mermaid `sequenceDiagram` lexes `;` unconditionally as a statement terminator
 * (no quoted-string state exists in its lexer).
 */
function splitSequenceStatements(line: string): string[] {
  const statements: string[] = []
  for (const part of line.split(';')) {
    const trimmed = part.trim()
    if (trimmed.length > 0) statements.push(trimmed)
  }
  return statements
}

function firstIdentifierLower(statement: string): string {
  let end = 0
  while (end < statement.length) {
    const code = statement.charCodeAt(end)
    const isAlphaNum =
      (code >= 65 && code <= 90) ||
      (code >= 97 && code <= 122) ||
      (code >= 48 && code <= 57) ||
      code === 95 ||
      code === 45
    if (!isAlphaNum) break
    end++
  }
  return statement.slice(0, end).toLowerCase()
}

function checkProhibitedStatement(
  stmt: string,
  family: MermaidFamily,
): DisplayText | null {
  const keyword = firstIdentifierLower(stmt)
  const prohibited =
    family === 'sequence' ? PROHIBITED_SEQUENCE_KEYWORDS : PROHIBITED_FLOWCHART_KEYWORDS
  if (prohibited.has(keyword)) {
    return msg('mermaidDirective', { keyword })
  }

  // `sequenceDiagram` `rect <color>` passes its argument directly into SVG `fill` during render.
  if (family === 'sequence' && keyword === 'rect') {
    const rest = stmt.slice(4)
    if (rest.length === 0 || /^\s/.test(rest)) {
      if (!isSafeSequenceRectColor(rest)) {
        return msg('rectColor')
      }
    }
  }

  return null
}

export function validateMermaidSource(rawCode: string): MermaidValidationResult {
  if (typeof rawCode !== 'string' || rawCode.trim().length === 0) {
    return { ok: false, reason: msg('diagramEmpty') }
  }

  const byteLength = new TextEncoder().encode(rawCode).byteLength
  if (byteLength > MAX_MERMAID_BYTES) {
    return { ok: false, reason: msg('diagramBytes', { limit: MAX_MERMAID_BYTES }) }
  }

  // Reject Mermaid init directives anywhere
  if (rawCode.includes('%%{')) {
    return { ok: false, reason: msg('directivesDisabled') }
  }

  // Normalize line endings once
  const normalized = rawCode.replace(/\r\n?/g, '\n')
  const lines = normalized.split('\n')

  if (lines.length > MAX_MERMAID_LINES) {
    return { ok: false, reason: msg('linesLimit', { limit: MAX_MERMAID_LINES }) }
  }

  let family: MermaidFamily | null = null
  let statementCount = 0
  let seenNonEmptyLine = false

  for (let lineIdx = 0; lineIdx < lines.length; lineIdx++) {
    const rawLine = lines[lineIdx]
    if (rawLine.length > MAX_MERMAID_LINE_LENGTH) {
      return {
        ok: false,
        reason: msg('lineLimit', { line: lineIdx + 1, limit: MAX_MERMAID_LINE_LENGTH }),
      }
    }

    const trimmed = rawLine.trim()
    if (trimmed.length === 0) continue

    // Reject YAML frontmatter before or at header
    if (!seenNonEmptyLine && trimmed === '---') {
      return { ok: false, reason: msg('frontmatter') }
    }
    seenNonEmptyLine = true

    // Plain Mermaid comments (%%{ already rejected above)
    if (trimmed.startsWith('%%')) {
      continue
    }

    // Reject expanded v11/v12 node shape syntax @{ ... } which can reference external images/icons
    if (trimmed.includes('@{')) {
      return { ok: false, reason: msg('shapeData') }
    }

    // Reject class shorthand :::
    if (trimmed.includes(':::')) {
      return { ok: false, reason: msg('classStyle') }
    }

    // Reject dangerous active HTML tags before Mermaid parses (allowing <br/> and generic types)
    if (containsDangerousHtmlTag(trimmed)) {
      return { ok: false, reason: msg('diagramHtml') }
    }

    // Resolve diagram family on the first non-empty, non-comment line before splitting
    // so statement splitting always matches the active family's lexer rules.
    let lineToSplit = trimmed
    if (family === null) {
      const firstSemi = trimmed.indexOf(';')
      const headerCandidate = (firstSemi === -1 ? trimmed : trimmed.slice(0, firstSemi)).trim()
      if (FLOWCHART_HEADER_RE.test(headerCandidate)) {
        family = 'flowchart'
      } else if (SEQUENCE_HEADER_RE.test(headerCandidate)) {
        family = 'sequence'
      } else {
        return {
          ok: false,
          reason:
            msg('diagramType'),
        }
      }
      if (firstSemi === -1) continue
      lineToSplit = trimmed.slice(firstSemi + 1).trim()
      if (lineToSplit.length === 0) continue
    }

    const splitResult =
      family === 'sequence'
        ? { statements: splitSequenceStatements(lineToSplit), hasUnbalancedQuotes: false }
        : splitFlowchartStatements(lineToSplit)

    for (const stmt of splitResult.statements) {
      statementCount += 1
      if (statementCount > MAX_MERMAID_STATEMENTS) {
        return {
          ok: false,
          reason: msg('statements', { limit: MAX_MERMAID_STATEMENTS }),
        }
      }

      const violation = checkProhibitedStatement(stmt, family)
      if (violation !== null) {
        return { ok: false, reason: violation }
      }
    }

    // Defense against unbalanced quotes hiding a trailing `; directive` on the same flowchart line
    if (family === 'flowchart' && splitResult.hasUnbalancedQuotes && lineToSplit.includes(';')) {
      for (const rawFrag of lineToSplit.split(';')) {
        const frag = rawFrag.trim()
        if (frag.length === 0) continue
        const violation = checkProhibitedStatement(frag, family)
        if (violation !== null) {
          return { ok: false, reason: violation }
        }
      }
    }
  }

  if (family === null) {
    return { ok: false, reason: msg('diagramHeader') }
  }

  return {
    ok: true,
    family,
    source: normalized.trim(),
    statementCount,
  }
}
