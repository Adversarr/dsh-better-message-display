/**
 * Hybrid session write-provenance & exact content-identity assessment for file-backed HTML.
 *
 * - Always pairs with click-to-run (file-backed HTML NEVER auto-runs).
 * - Pre-read assessment only classifies a file as `'session-written'` (never `'verified'`)
 *   until current disk contents are read and compared.
 * - Post-read assessment classifies a file as `'verified'` ONLY when a settled, non-error
 *   same-session file-write tool call for the normalized workspace-relative path is observed
 *   AND its exact full-content baseline matches the text loaded from disk.
 * - Classifies as `'modified'` when disk text differs from the observed write baseline or
 *   from the previously previewed `(version, content)`.
 * - Otherwise classifies as `'unverified'` so the UI warns and requires explicit confirmation.
 */

import { msg, type DisplayText } from '../messages.ts'
import type {
  ChatSnapshotView,
  ChatToolCallBlock,
  PartialArgumentsLike,
} from '../../types/dsh.d.ts'
import { normalizeToolPathRelativeToCwd } from '../workspace-path.ts'

export type PreReadProvenanceStatus = 'session-written' | 'unverified'

export interface PreReadProvenanceAssessment {
  readonly status: PreReadProvenanceStatus
  readonly reason: DisplayText
  readonly toolName?: string
}

export type FileProvenanceStatus = 'verified' | 'modified' | 'unverified'

export interface FileProvenanceAssessment {
  readonly status: FileProvenanceStatus
  readonly reason: DisplayText
  readonly toolName?: string
}

export interface FileContentBaseline {
  readonly version: string
  readonly content: string
}

const WRITE_TOOL_NAMES = new Set([
  'write',
  'write_file',
  'writefile',
  'create_file',
  'createfile',
  'edit',
  'edit_file',
  'editfile',
  'patch',
  'apply_patch',
])

const FULL_WRITE_TOOL_NAMES = new Set(['write', 'write_file', 'writefile', 'create_file', 'createfile'])

const PATH_ARG_KEYS = ['path', 'file_path', 'filePath', 'target_file', 'targetFile', 'filename']
const CONTENT_ARG_KEYS = ['content', 'contents', 'text', 'code', 'file_text']

function parseRawJsonArgs(argsRaw: unknown): Record<string, unknown> | null {
  if (typeof argsRaw === 'string' && argsRaw.trim().startsWith('{')) {
    try {
      const parsed: unknown = JSON.parse(argsRaw)
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        return parsed as Record<string, unknown>
      }
    } catch {
      return null
    }
  }
  return null
}

function isPartialArgumentsLike(value: unknown): value is PartialArgumentsLike {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false
  const rec = value as PartialArgumentsLike
  return typeof rec.text === 'function' || typeof rec.value === 'function'
}

function extractStringFromArgs(
  argsRaw: unknown,
  argsObj: unknown,
  keys: readonly string[],
): string | null {
  const parsed = parseRawJsonArgs(argsRaw)
  if (parsed) {
    for (const key of keys) {
      const val = parsed[key]
      if (typeof val === 'string') return val
    }
  }

  if (isPartialArgumentsLike(argsObj)) {
    for (const key of keys) {
      try {
        if (typeof argsObj.text === 'function') {
          const t = argsObj.text(key)
          if (typeof t === 'string') return t
        }
        if (typeof argsObj.value === 'function') {
          const v = argsObj.value(key)
          if (typeof v === 'string') return v
        }
      } catch {
        // Ignore unsealed/invalid PartialArguments reads and keep failing safe.
      }
    }
  } else if (argsObj && typeof argsObj === 'object' && !Array.isArray(argsObj)) {
    const rec = argsObj as Record<string, unknown>
    for (const key of keys) {
      const val = rec[key]
      if (typeof val === 'string') return val
    }
  }

  return null
}

interface ObservedWriteCall {
  readonly callId: string
  readonly toolName: string
  readonly normalizedPath: string
  readonly fullContent: string | null
  readonly isFullWrite: boolean
}

const MAX_TOOL_SUBCALL_DEPTH = 8

function inspectObservedSessionWrites(
  chatSnapshot: ChatSnapshotView | null | undefined,
  sessionCwd: string | null | undefined,
  normalizedTargetPath: string,
): { readonly latestSettledMatch: ObservedWriteCall | null; readonly hasUnsettledMatch: boolean } {
  if (!chatSnapshot || !Array.isArray(chatSnapshot.order) || !chatSnapshot.nodes) {
    return { latestSettledMatch: null, hasUnsettledMatch: false }
  }

  const writeCalls = new Map<string, ObservedWriteCall>()
  const settledSuccessCallIds = new Set<string>()
  const settledErrorCallIds = new Set<string>()
  const orderedMatchingCallIds: string[] = []
  const visitedBlocks = new Set<ChatToolCallBlock>()

  const recordWriteCall = (
    callId: string,
    rawToolName: string | null,
    argsRaw: unknown,
    argsObj: unknown,
  ) => {
    if (!rawToolName) return
    const trimmedName = rawToolName.trim()
    const lowerName = trimmedName.toLowerCase()
    if (!WRITE_TOOL_NAMES.has(lowerName)) return
    const rawPath = extractStringFromArgs(argsRaw, argsObj, PATH_ARG_KEYS)
    if (!rawPath) return
    const normalized = normalizeToolPathRelativeToCwd(rawPath, sessionCwd)
    if (normalized !== normalizedTargetPath) return

    const isFullWrite = FULL_WRITE_TOOL_NAMES.has(lowerName)
    const fullContent = isFullWrite
      ? extractStringFromArgs(argsRaw, argsObj, CONTENT_ARG_KEYS)
      : null
    const existing = writeCalls.get(callId)
    if (!existing) {
      writeCalls.set(callId, {
        callId,
        toolName: trimmedName,
        normalizedPath: normalized,
        fullContent,
        isFullWrite,
      })
      orderedMatchingCallIds.push(callId)
    } else if (existing.fullContent === null && fullContent !== null) {
      writeCalls.set(callId, {
        ...existing,
        fullContent,
        isFullWrite: existing.isFullWrite || isFullWrite,
      })
    }
  }

  const visitToolBlock = (block: ChatToolCallBlock | null | undefined, depth: number) => {
    if (!block || typeof block !== 'object' || depth > MAX_TOOL_SUBCALL_DEPTH) return
    if (visitedBlocks.has(block)) return
    visitedBlocks.add(block)

    const callId = typeof block.callId === 'string' && block.callId.length > 0 ? block.callId : null
    if (callId) {
      const toolName =
        typeof block.name === 'string' && block.name.trim().length > 0
          ? block.name
          : typeof block.call?.name === 'string' && block.call.name.trim().length > 0
            ? block.call.name
            : null
      const argsRaw =
        typeof block.call?.argsRaw === 'string'
          ? block.call.argsRaw
          : typeof block.argsRaw === 'string'
            ? block.argsRaw
            : undefined
      recordWriteCall(callId, toolName, argsRaw, block.args)

      // In DSH 0.3.0-rc.1, settled tool results live under `node.data.root` (and `subCalls`)
      // as `ToolResultNode` with `kind === 'tool-result'`. Running calls have `phase: 'preparing' | 'start'`.
      if (block.kind === 'tool-result') {
        const failed = block.isError === true || Boolean(block.error)
        if (failed) {
          settledErrorCallIds.add(callId)
        } else {
          settledSuccessCallIds.add(callId)
        }
      }
    }

    if (Array.isArray(block.subCalls)) {
      for (const sub of block.subCalls) {
        visitToolBlock(sub, depth + 1)
      }
    }
  }

  for (const nodeKey of chatSnapshot.order) {
    const node = chatSnapshot.nodes.get(nodeKey)
    if (!node || !node.data) continue

    // 1. Collect tool-call blocks inside assistant-step nodes
    if (Array.isArray(node.data.blocks)) {
      for (const block of node.data.blocks) {
        if (block.kind !== 'tool-call' || typeof block.callId !== 'string' || typeof block.name !== 'string') {
          continue
        }
        recordWriteCall(block.callId, block.name, block.argsRaw, undefined)
      }
    }

    // 2. Collect tool-call / settled ToolResultNode trees under `node.data.root` (DSH 0.3.0-rc.1)
    if (node.kind === 'tool-call' && node.data.root && typeof node.data.root === 'object') {
      visitToolBlock(node.data.root, 0)
    }
  }

  let latestSettledMatch: ObservedWriteCall | null = null
  let hasUnsettledMatch = false

  for (let i = orderedMatchingCallIds.length - 1; i >= 0; i--) {
    const id = orderedMatchingCallIds[i]!
    const call = writeCalls.get(id)
    if (!call) continue
    if (settledSuccessCallIds.has(id) && !settledErrorCallIds.has(id)) {
      latestSettledMatch = call
      break
    }
    if (!settledErrorCallIds.has(id)) {
      hasUnsettledMatch = true
    }
  }

  return { latestSettledMatch, hasUnsettledMatch }
}

/**
 * Assess pre-read provenance (shown as an informational badge before clicking Open preview).
 * Never returns `'verified'` because disk contents have not been read yet.
 */
export function assessPreReadProvenance(
  chatSnapshot: ChatSnapshotView | null | undefined,
  sessionCwd: string | null | undefined,
  normalizedPath: string,
): PreReadProvenanceAssessment {
  const { latestSettledMatch, hasUnsettledMatch } = inspectObservedSessionWrites(
    chatSnapshot,
    sessionCwd,
    normalizedPath,
  )
  if (latestSettledMatch && latestSettledMatch.isFullWrite && latestSettledMatch.fullContent !== null) {
    return {
      status: 'session-written',
      toolName: latestSettledMatch.toolName,
      reason: msg('wroteTool', { toolName: latestSettledMatch.toolName }),
    }
  }
  if (latestSettledMatch) {
    return {
      status: 'unverified',
      toolName: latestSettledMatch.toolName,
      reason: msg('modifiedTool', { toolName: latestSettledMatch.toolName }),
    }
  }
  if (hasUnsettledMatch) {
    return {
      status: 'unverified',
      reason: msg('pendingWrite'),
    }
  }
  return {
    status: 'unverified',
    reason: msg('noWrite'),
  }
}

/**
 * Assess post-read provenance using exact content comparison against the settled same-session
 * write baseline and any previous seat preview baseline `(version, content)`.
 */
export function assessLoadedFileProvenance(
  chatSnapshot: ChatSnapshotView | null | undefined,
  sessionCwd: string | null | undefined,
  normalizedPath: string,
  loadedText: string,
  loadedVersion: string,
  previousBaseline?: FileContentBaseline | null,
): FileProvenanceAssessment {
  if (
    previousBaseline &&
    (previousBaseline.version !== loadedVersion || previousBaseline.content !== loadedText)
  ) {
    return {
      status: 'modified',
      reason: msg('changed'),
    }
  }

  const { latestSettledMatch } = inspectObservedSessionWrites(chatSnapshot, sessionCwd, normalizedPath)
  if (latestSettledMatch && latestSettledMatch.isFullWrite && latestSettledMatch.fullContent !== null) {
    if (latestSettledMatch.fullContent === loadedText) {
      return {
        status: 'verified',
        toolName: latestSettledMatch.toolName,
        reason: msg('verifiedTool', { toolName: latestSettledMatch.toolName }),
      }
    }
    return {
      status: 'modified',
      toolName: latestSettledMatch.toolName,
      reason: msg('different', { toolName: latestSettledMatch.toolName }),
    }
  }

  return {
    status: 'unverified',
    toolName: latestSettledMatch?.toolName,
    reason: msg('unverified'),
  }
}
