/**
 * Strict repository-relative path validation and DSH session file-address helpers.
 * Shared by file-backed HTML and code review navigation.
 */

import { msg, type DisplayText } from './messages.ts'
export const MAX_REPO_RELATIVE_PATH_LENGTH = 512

const CONTROL_CHAR_RE = /[\u0000-\u001F\u007F]/
const URL_SCHEME_RE = /^[a-zA-Z][a-zA-Z0-9+.-]*:/
const WINDOWS_DRIVE_RE = /^[a-zA-Z]:/
const HTML_EXTENSION_RE = /\.html$/i

export interface RepoPathValidationOptions {
  /** Require strictly a `.html` extension (case-insensitive; rejects `.htm` and other types). */
  readonly requireHtmlExtension?: boolean
}

export type RepoPathValidationResult =
  | { readonly ok: true; readonly normalizedPath: string }
  | { readonly ok: false; readonly reason: DisplayText }

/**
 * Validate a candidate repository-relative file path.
 * Rejects absolute paths, drive prefixes, UNC paths, URL schemes, `~` home expansion,
 * query/fragment suffixes, control characters, and `..` traversal segments.
 */
export function validateRepoRelativePath(
  rawPath: string | null | undefined,
  options: RepoPathValidationOptions = {},
): RepoPathValidationResult {
  if (typeof rawPath !== 'string') {
    return { ok: false, reason: msg('pathMissing') }
  }

  const trimmed = rawPath.trim()
  if (trimmed.length === 0) {
    return { ok: false, reason: msg('pathEmpty') }
  }
  if (trimmed.length > MAX_REPO_RELATIVE_PATH_LENGTH) {
    return { ok: false, reason: msg('pathLength', { limit: MAX_REPO_RELATIVE_PATH_LENGTH }) }
  }
  if (CONTROL_CHAR_RE.test(trimmed)) {
    return { ok: false, reason: msg('pathControl') }
  }
  if (trimmed.includes('?') || trimmed.includes('#')) {
    return { ok: false, reason: msg('pathQuery') }
  }
  if (trimmed.startsWith('~')) {
    return { ok: false, reason: msg('pathHome') }
  }
  if (trimmed.startsWith('/') || trimmed.startsWith('\\')) {
    return { ok: false, reason: msg('pathAbsolute') }
  }
  if (WINDOWS_DRIVE_RE.test(trimmed)) {
    return { ok: false, reason: msg('pathDrive') }
  }
  if (URL_SCHEME_RE.test(trimmed)) {
    return { ok: false, reason: msg('pathScheme') }
  }

  const slashNormalized = trimmed.replace(/\\/g, '/')
  if (slashNormalized.startsWith('/') || slashNormalized.endsWith('/')) {
    return { ok: false, reason: msg('pathDirectory') }
  }

  const rawSegments = slashNormalized.split('/')
  const cleanedSegments: string[] = []
  let leadingDotPhase = true

  for (const segment of rawSegments) {
    if (segment === '') {
      return { ok: false, reason: msg('pathSegment') }
    }
    if (segment === '..') {
      return { ok: false, reason: msg('pathParent') }
    }
    if (segment === '.') {
      if (leadingDotPhase) {
        continue
      }
      return { ok: false, reason: msg('pathDot') }
    }
    leadingDotPhase = false
    cleanedSegments.push(segment)
  }

  if (cleanedSegments.length === 0) {
    return { ok: false, reason: msg('pathFile') }
  }

  const normalizedPath = cleanedSegments.join('/')
  if (options.requireHtmlExtension && !HTML_EXTENSION_RE.test(normalizedPath)) {
    return { ok: false, reason: msg('pathHtml') }
  }

  return { ok: true, normalizedPath }
}

function encodeAddressSegment(segment: string): string {
  return encodeURIComponent(segment).replace(/%3A/gi, ':')
}

function encodeAddressPath(path: string): string {
  return path.split('/').map(encodeAddressSegment).join('/')
}

/**
 * Build a session-scoped `dsh-resource://file/session/<sessionId>/<path>` address
 * matching `@deepseek-ai/dsh-util-workspace-path`'s `fileAddressFor` / `sessionFileAddress`.
 */
export function buildSessionFileAddress(
  sessionId: string,
  normalizedRelativePath: string,
  cwd?: string | null,
): string {
  const safeSession = encodeAddressSegment(sessionId)
  let targetPath = normalizedRelativePath
  if (typeof cwd === 'string' && cwd.trim().length > 0) {
    const cleanBase = cwd.replace(/\\/g, '/').replace(/\/+$/, '')
    if (cleanBase.length > 0) {
      targetPath = `${cleanBase}/${normalizedRelativePath}`
    }
  }
  return `dsh-resource://file/session/${safeSession}/${encodeAddressPath(targetPath)}`
}

/**
 * Resolve a validated repo-relative path against a session `cwd` using the base's
 * separator dialect (matching `dsh-better-sidebar`'s `resolveAddressPath` so
 * `armLineEnd` and `EditorHost`'s `peekLineTarget` use identical `${path}#${line}` keys).
 */
export function resolveSessionFilePath(
  cwd: string | null | undefined,
  normalizedRelativePath: string,
): string {
  if (typeof cwd !== 'string' || cwd.trim().length === 0) {
    return normalizedRelativePath
  }
  const trimmedBase = cwd.trim()
  const isWindowsBase = trimmedBase.includes('\\')
  if (isWindowsBase) {
    const cleanBase = trimmedBase.replace(/[\\/]+$/, '')
    const joined = `${cleanBase}\\${normalizedRelativePath}`
    const folded = joined.replace(/[/\\]+/g, '\\')
    return /^[\\/]{2}/.test(joined) ? `\\\\${folded.replace(/^\\+/, '')}` : folded
  }
  const cleanBase = trimmedBase.replace(/\/+$/, '')
  return cleanBase.length > 0 ? `${cleanBase}/${normalizedRelativePath}` : normalizedRelativePath
}

/**
 * Normalize a tool-call path argument relative to `sessionCwd` (if absolute) so provenance
 * matching compares canonical POSIX repo-relative paths.
 */
export function normalizeToolPathRelativeToCwd(
  rawToolPath: string,
  sessionCwd?: string | null,
): string | null {
  if (typeof rawToolPath !== 'string' || rawToolPath.trim().length === 0) return null
  const slashPath = rawToolPath.trim().replace(/\\/g, '/')

  if (typeof sessionCwd === 'string' && sessionCwd.trim().length > 0) {
    const base = sessionCwd.trim().replace(/\\/g, '/').replace(/\/+$/, '')
    if (base.length > 0) {
      const prefix = `${base}/`
      const isWinDrive = /^[a-zA-Z]:\//.test(prefix)
      const matchesPrefix = isWinDrive
        ? slashPath.slice(0, prefix.length).toLowerCase() === prefix.toLowerCase()
        : slashPath.startsWith(prefix)
      if (matchesPrefix) {
        const rel = validateRepoRelativePath(slashPath.slice(prefix.length))
        return rel.ok ? rel.normalizedPath : null
      }
    }
  }

  const rel = validateRepoRelativePath(slashPath)
  return rel.ok ? rel.normalizedPath : null
}
