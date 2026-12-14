/**
 * In-memory single-live-instance ownership coordinator across inline, native right-sidebar,
 * Better Sidebar bottom-workbench, and Better Sidebar floating-window `embed-html` surfaces.
 *
 * - Zero `localStorage` persistence of HTML bytes.
 * - Uses opaque per-seat IDs (`seatId`), opaque `previewId` passed in host tab/window metadata,
 *   and monotonic `generation` counters so at most one live iframe runs per fence seat.
 * - Exposes cached immutable snapshots safe for React 19 `useSyncExternalStore`.
 */

import { DisplayError, msg, type DisplayText } from '../messages.ts'
import { useSyncExternalStore } from 'react'
import { createMountToken } from './bridge.ts'
import type { FileProvenanceAssessment } from './provenance.ts'
import type { ParsedEmbedHtml } from './validate.ts'

export const SIDEBAR_PREVIEW_TAB_ID = 'dsh-better-message-display/embed-html-preview'
export const SIDEBAR_PREVIEW_TAB_KIND = 'bmd-embed-html-preview'
export const SIDEBAR_PREVIEW_BOTTOM_TAB_TYPE = 'dsh-better-message-display:embed-html-preview-bottom'

export type ActivePreviewCarrier = 'sidebar' | 'bottom' | 'window'

export type ClosePreviewTabFn = (
  tabId: string,
  carrier: ActivePreviewCarrier,
  previewId: string,
) => void

export interface OpenPreviewCarrierResult {
  readonly carrier: ActivePreviewCarrier
  readonly tabId?: string
}

export interface SidebarPreviewEntry {
  readonly previewId: string
  readonly seatId: string
  readonly sessionId: string
  readonly generation: number
  readonly carrier: ActivePreviewCarrier
  readonly title: string
  readonly sourceKind: 'inline' | 'file'
  readonly rawCode: string
  readonly parsed: ParsedEmbedHtml
  readonly filePath?: string
  readonly fileVersion?: string
  readonly provenance?: FileProvenanceAssessment
  readonly tabId?: string
}

export interface ClaimSidebarInput {
  readonly seatId: string
  readonly sessionId: string
  readonly title: string
  readonly sourceKind: 'inline' | 'file'
  readonly rawCode: string
  readonly parsed: ParsedEmbedHtml
  readonly filePath?: string
  readonly fileVersion?: string
  readonly provenance?: FileProvenanceAssessment
}

export interface CoordinatorSnapshot {
  readonly byPreviewId: ReadonlyMap<string, SidebarPreviewEntry>
  readonly previewIdBySeatId: ReadonlyMap<string, string>
  readonly pendingInlineReturnBySeatId: ReadonlyMap<string, SidebarPreviewEntry>
  readonly version: number
}

export interface PreviewCoordinator {
  /** Consume a reply's automatic opening before calling the host, even if opening fails. */
  tryAutoOpen(sessionId: string, nodeKey: string): boolean
  subscribe(listener: () => void): () => void
  getSnapshot(): CoordinatorSnapshot
  getByPreviewId(previewId: string | undefined): SidebarPreviewEntry | undefined
  getBySeatId(seatId: string): SidebarPreviewEntry | undefined
  claimSidebar(
    input: ClaimSidebarInput,
    openSidebarTab: (previewId: string, title: string) => OpenPreviewCarrierResult | void,
    closeTab?: ClosePreviewTabFn,
  ): { readonly ok: true; readonly entry: SidebarPreviewEntry } | { readonly ok: false; readonly reason: DisplayText }
  bindTabId(previewId: string, tabId: string, carrier?: ActivePreviewCarrier): void
  updateFileEntry(
    previewId: string,
    patch: {
      readonly rawCode: string
      readonly parsed: ParsedEmbedHtml
      readonly fileVersion: string
      readonly provenance: FileProvenanceAssessment
      readonly title?: string
    },
  ): SidebarPreviewEntry | undefined
  releaseByPreviewId(
    previewId: string,
    options?: { readonly expectedGeneration?: number; readonly closeTab?: ClosePreviewTabFn },
  ): boolean
  releaseByNativeTab(sessionId: string, tabId: string, previewIdFromAddress?: string): boolean
  reconcileNativeOpenTabs(
    openTabs: readonly {
      readonly sessionId: string
      readonly tabId: string
      readonly kind: string
      readonly contentId: string
    }[],
    parsePreviewIdFromContentId: (contentId: string) => string | undefined,
  ): void
  requestReturnInline(previewId: string, closeTab?: ClosePreviewTabFn): boolean
  consumePendingInlineReturn(seatId: string): SidebarPreviewEntry | undefined
  releaseBySeatId(seatId: string, closeTab?: ClosePreviewTabFn): boolean
  disposeByCarrier(carrier: ActivePreviewCarrier, closeTab?: ClosePreviewTabFn): void
  disposeAll(closeTab?: ClosePreviewTabFn): void
}

export function createPreviewCoordinator(): PreviewCoordinator {
  const attemptedReplies = new Set<string>()
  const byPreviewId = new Map<string, SidebarPreviewEntry>()
  const previewIdBySeatId = new Map<string, string>()
  const pendingInlineReturnBySeatId = new Map<string, SidebarPreviewEntry>()
  const listeners = new Set<() => void>()
  let generationCounter = 0
  let version = 0

  let cachedSnapshot: CoordinatorSnapshot = {
    byPreviewId: new Map(),
    previewIdBySeatId: new Map(),
    pendingInlineReturnBySeatId: new Map(),
    version,
  }

  function emit(): void {
    version += 1
    cachedSnapshot = {
      byPreviewId: new Map(byPreviewId),
      previewIdBySeatId: new Map(previewIdBySeatId),
      pendingInlineReturnBySeatId: new Map(pendingInlineReturnBySeatId),
      version,
    }
    for (const listener of listeners) {
      try {
        listener()
      } catch {
        // isolate subscriber failures
      }
    }
  }

  function closeEntryHandle(entry: SidebarPreviewEntry, closeTab?: ClosePreviewTabFn): void {
    if (!closeTab) return
    const targetId = entry.tabId ?? (entry.carrier === 'window' ? entry.previewId : undefined)
    if (!targetId) return
    try {
      closeTab(targetId, entry.carrier, entry.previewId)
    } catch {
      // ignore close errors on already-closed tabs/windows
    }
  }

  function removeEntryInternal(previewId: string, closeTab?: ClosePreviewTabFn): boolean {
    const existing = byPreviewId.get(previewId)
    if (!existing) return false
    byPreviewId.delete(previewId)
    if (previewIdBySeatId.get(existing.seatId) === previewId) {
      previewIdBySeatId.delete(existing.seatId)
    }
    closeEntryHandle(existing, closeTab)
    return true
  }

  return {
    tryAutoOpen(sessionId, nodeKey) {
      const key = JSON.stringify([sessionId, nodeKey])
      if (attemptedReplies.has(key)) return false
      attemptedReplies.add(key)
      return true
    },

    subscribe(listener: () => void): () => void {
      listeners.add(listener)
      return () => {
        listeners.delete(listener)
      }
    },

    getSnapshot(): CoordinatorSnapshot {
      return cachedSnapshot
    },

    getByPreviewId(previewId: string | undefined): SidebarPreviewEntry | undefined {
      if (!previewId) return undefined
      return cachedSnapshot.byPreviewId.get(previewId)
    },

    getBySeatId(seatId: string): SidebarPreviewEntry | undefined {
      const pid = cachedSnapshot.previewIdBySeatId.get(seatId)
      return pid ? cachedSnapshot.byPreviewId.get(pid) : undefined
    },

    claimSidebar(input, openSidebarTab, closeTab) {
      const priorPreviewId = previewIdBySeatId.get(input.seatId)
      const priorEntry = priorPreviewId ? byPreviewId.get(priorPreviewId) : undefined

      // Reuse the same previewId if the seat already owns a hosted preview entry, bumping generation.
      const previewId = priorEntry ? priorEntry.previewId : createMountToken()
      const nextGeneration = ++generationCounter

      const initialEntry: SidebarPreviewEntry = {
        previewId,
        seatId: input.seatId,
        sessionId: input.sessionId,
        generation: nextGeneration,
        carrier: priorEntry?.carrier ?? 'sidebar',
        title: input.title,
        sourceKind: input.sourceKind,
        rawCode: input.rawCode,
        parsed: input.parsed,
        filePath: input.filePath,
        fileVersion: input.fileVersion,
        provenance: input.provenance,
        tabId: priorEntry?.tabId,
      }

      byPreviewId.set(previewId, initialEntry)
      previewIdBySeatId.set(input.seatId, previewId)
      pendingInlineReturnBySeatId.delete(input.seatId)
      emit()

      try {
        const opened = openSidebarTab(previewId, initialEntry.title)
        const latest = byPreviewId.get(previewId)
        if (!latest || latest.generation !== nextGeneration) {
          return { ok: true, entry: latest ?? initialEntry }
        }
        const resolvedCarrier = opened?.carrier ?? latest.carrier
        const resolvedTabId = opened?.tabId ?? latest.tabId
        if (resolvedCarrier !== latest.carrier || resolvedTabId !== latest.tabId) {
          // If the seat switched carriers (e.g., sidebar -> window), close the previous carrier handle cleanly.
          if (priorEntry && priorEntry.carrier !== resolvedCarrier) {
            closeEntryHandle(priorEntry, closeTab)
          }
          const updated: SidebarPreviewEntry = {
            ...latest,
            carrier: resolvedCarrier,
            tabId: resolvedTabId,
          }
          byPreviewId.set(previewId, updated)
          emit()
          return { ok: true, entry: updated }
        }
        return { ok: true, entry: latest }
      } catch (err) {
        // Roll back ownership cleanly on failed host open.
        if (priorEntry) {
          byPreviewId.set(priorEntry.previewId, priorEntry)
          previewIdBySeatId.set(input.seatId, priorEntry.previewId)
        } else {
          removeEntryInternal(previewId, closeTab)
        }
        emit()
        return {
          ok: false,
          reason: err instanceof DisplayError ? err.detail : err instanceof Error ? err.message : msg('hostedFailed'),
        }
      }
    },

    bindTabId(previewId: string, tabId: string, carrier?: ActivePreviewCarrier): void {
      const existing = byPreviewId.get(previewId)
      if (!existing) return
      const nextCarrier = carrier ?? existing.carrier
      if (existing.tabId === tabId && existing.carrier === nextCarrier) return
      byPreviewId.set(previewId, { ...existing, tabId, carrier: nextCarrier })
      emit()
    },

    updateFileEntry(previewId, patch) {
      const existing = byPreviewId.get(previewId)
      if (!existing) return undefined
      const updated: SidebarPreviewEntry = {
        ...existing,
        generation: ++generationCounter,
        rawCode: patch.rawCode,
        parsed: patch.parsed,
        fileVersion: patch.fileVersion,
        provenance: patch.provenance,
        title: patch.title ?? existing.title,
      }
      byPreviewId.set(previewId, updated)
      emit()
      return updated
    },

    releaseByPreviewId(previewId, options) {
      const existing = byPreviewId.get(previewId)
      if (!existing) return false
      if (
        options?.expectedGeneration !== undefined &&
        existing.generation !== options.expectedGeneration
      ) {
        return false
      }
      const removed = removeEntryInternal(previewId, options?.closeTab)
      if (removed) emit()
      return removed
    },

    releaseByNativeTab(sessionId, tabId, previewIdFromAddress) {
      if (previewIdFromAddress) {
        const direct = byPreviewId.get(previewIdFromAddress)
        if (direct && direct.carrier === 'sidebar' && direct.sessionId === sessionId) {
          const removed = removeEntryInternal(direct.previewId)
          if (removed) emit()
          return removed
        }
      }
      for (const entry of byPreviewId.values()) {
        if (
          entry.carrier === 'sidebar' &&
          entry.sessionId === sessionId &&
          entry.tabId === tabId
        ) {
          const removed = removeEntryInternal(entry.previewId)
          if (removed) emit()
          return removed
        }
      }
      return false
    },

    reconcileNativeOpenTabs(openTabs, parsePreviewIdFromContentId) {
      const liveNativeByKey = new Set<string>()
      let changed = false

      for (const row of openTabs) {
        if (row.kind !== SIDEBAR_PREVIEW_TAB_KIND) continue
        liveNativeByKey.add(`${row.sessionId}\0${row.tabId}`)
        const pid = parsePreviewIdFromContentId(row.contentId)
        if (pid) {
          const existing = byPreviewId.get(pid)
          if (
            existing &&
            existing.carrier === 'sidebar' &&
            existing.sessionId === row.sessionId &&
            existing.tabId !== row.tabId
          ) {
            byPreviewId.set(pid, { ...existing, tabId: row.tabId })
            changed = true
          }
        }
      }

      for (const entry of Array.from(byPreviewId.values())) {
        if (entry.carrier !== 'sidebar' || !entry.tabId) continue
        if (!liveNativeByKey.has(`${entry.sessionId}\0${entry.tabId}`)) {
          if (removeEntryInternal(entry.previewId)) {
            changed = true
          }
        }
      }

      if (changed) emit()
    },

    requestReturnInline(previewId, closeTab) {
      const existing = byPreviewId.get(previewId)
      if (!existing) return false
      pendingInlineReturnBySeatId.set(existing.seatId, existing)
      removeEntryInternal(previewId, closeTab)
      emit()
      return true
    },

    consumePendingInlineReturn(seatId) {
      const pending = pendingInlineReturnBySeatId.get(seatId)
      if (!pending) return undefined
      pendingInlineReturnBySeatId.delete(seatId)
      emit()
      return pending
    },

    releaseBySeatId(seatId, closeTab) {
      const hadPending = pendingInlineReturnBySeatId.delete(seatId)
      const previewId = previewIdBySeatId.get(seatId)
      const removed = previewId ? removeEntryInternal(previewId, closeTab) : false
      if (removed || hadPending) emit()
      return removed
    },

    disposeByCarrier(carrier, closeTab) {
      const matching = Array.from(byPreviewId.values()).filter((e) => e.carrier === carrier)
      if (matching.length === 0) return
      for (const entry of matching) {
        byPreviewId.delete(entry.previewId)
        if (previewIdBySeatId.get(entry.seatId) === entry.previewId) {
          previewIdBySeatId.delete(entry.seatId)
        }
      }
      emit()
      if (closeTab) {
        for (const entry of matching) {
          closeEntryHandle(entry, closeTab)
        }
      }
    },

    disposeAll(closeTab) {
      attemptedReplies.clear()
      if (byPreviewId.size === 0 && pendingInlineReturnBySeatId.size === 0) return
      const entries = Array.from(byPreviewId.values())
      byPreviewId.clear()
      previewIdBySeatId.clear()
      pendingInlineReturnBySeatId.clear()
      emit()
      if (closeTab) {
        for (const entry of entries) {
          closeEntryHandle(entry, closeTab)
        }
      }
    },
  }
}

const EMPTY_COORDINATOR_SNAPSHOT: CoordinatorSnapshot = {
  byPreviewId: new Map(),
  previewIdBySeatId: new Map(),
  pendingInlineReturnBySeatId: new Map(),
  version: 0,
}

const NOOP_SUBSCRIBE = () => () => {}
const GET_EMPTY_SNAPSHOT = () => EMPTY_COORDINATOR_SNAPSHOT

export function useCoordinatorEntryByPreviewId(
  coordinator: PreviewCoordinator | undefined,
  previewId: string | undefined,
): SidebarPreviewEntry | undefined {
  const snapshot = useSyncExternalStore(
    coordinator ? coordinator.subscribe : NOOP_SUBSCRIBE,
    coordinator ? coordinator.getSnapshot : GET_EMPTY_SNAPSHOT,
    coordinator ? coordinator.getSnapshot : GET_EMPTY_SNAPSHOT,
  )
  return previewId ? snapshot.byPreviewId.get(previewId) : undefined
}

export function useCoordinatorEntryBySeatId(
  coordinator: PreviewCoordinator | undefined,
  seatId: string,
): SidebarPreviewEntry | undefined {
  const snapshot = useSyncExternalStore(
    coordinator ? coordinator.subscribe : NOOP_SUBSCRIBE,
    coordinator ? coordinator.getSnapshot : GET_EMPTY_SNAPSHOT,
    coordinator ? coordinator.getSnapshot : GET_EMPTY_SNAPSHOT,
  )
  const previewId = snapshot.previewIdBySeatId.get(seatId)
  return previewId ? snapshot.byPreviewId.get(previewId) : undefined
}

export function usePendingInlineReturnBySeatId(
  coordinator: PreviewCoordinator | undefined,
  seatId: string,
): SidebarPreviewEntry | undefined {
  const snapshot = useSyncExternalStore(
    coordinator ? coordinator.subscribe : NOOP_SUBSCRIBE,
    coordinator ? coordinator.getSnapshot : GET_EMPTY_SNAPSHOT,
    coordinator ? coordinator.getSnapshot : GET_EMPTY_SNAPSHOT,
  )
  return snapshot.pendingInlineReturnBySeatId.get(seatId)
}
