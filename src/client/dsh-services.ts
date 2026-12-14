/**
 * Bind optional services separately so a missing preview surface never blocks other fences.
 * DSH 0.2.3 added openContent before 0.3 added explicit fullscreen controls.
 * Detect those capabilities independently. Workspace reads rely on the host, whose
 * leaf symlink check does not guarantee containment through ancestor directories.
 */

import { english, msg, type DisplayText } from './messages.ts'
import type { ReactNode } from 'react'
import type {
  BetterSidebarServiceLike,
  BetterSidebarWindowHandle,
  DshCordisContext,
  ISidebarRight,
  RemoteErrorLike,
  SessionsServiceLike,
  SidebarRightOpenTabRecord,
  WorkspaceFilesRemote,
} from '../types/dsh.d.ts'
import type { PreviewSurfacePreference } from './preferences.ts'
import {
  SIDEBAR_PREVIEW_BOTTOM_TAB_TYPE,
  SIDEBAR_PREVIEW_TAB_KIND,
} from './embed-html/preview-coordinator.ts'
import type { ActivePreviewCarrier, ClosePreviewTabFn } from './embed-html/preview-coordinator.ts'
import { MAX_FILE_EMBED_HTML_BYTES } from './embed-html/validate.ts'
import {
  buildSessionFileAddress,
  resolveSessionFilePath,
  validateRepoRelativePath,
} from './workspace-path.ts'

export type ActionResult =
  | { readonly ok: true }
  | { readonly ok: false; readonly reason: DisplayText }

export type OpenPreviewResult =
  | { readonly ok: true; readonly carrier: ActivePreviewCarrier; readonly tabId?: string }
  | { readonly ok: false; readonly reason: DisplayText }

export interface OpenSidebarPreviewOptions {
  readonly preferredSurface?: PreviewSurfacePreference
  readonly title?: string
  readonly renderWindowContent?: () => ReactNode
  readonly onWindowClose?: () => void
}

export interface ServiceAvailabilitySnapshot {
  /** True if either native right sidebar or Better Sidebar can host interactive previews. */
  readonly sidebar: boolean
  /** True if native DSH `ctx.sidebarRight` exposes a supported opener method. */
  readonly nativeSidebar: boolean
  /** True if `ctx.betterSidebar` is mounted and can host bottom-workbench / fallback tabs. */
  readonly betterSidebarBottom: boolean
  /** True if `ctx.betterSidebar` exposes `windowHost` (`windows.open`, v0.35+). */
  readonly betterSidebarWindow: boolean
  /** True if `code-comment` can open workspace files via Better Sidebar or native sidebarRight. */
  readonly fileOpen: boolean
  /** True if `remote.workspaceFiles` is mounted for file-backed `embed-html` reads. */
  readonly workspaceFiles: boolean
}

export type WorkspaceHtmlReadResult =
  | {
      readonly ok: true
      readonly text: string
      readonly version: string
      readonly absolutePath: string
      readonly byteLength: number
    }
  | { readonly ok: false; readonly reason: DisplayText; readonly code?: string }

export interface SessionServices {
  readonly sessionId: string
  readonly isSidebarAvailable: () => boolean
  readonly canOpenSessionFile?: () => boolean
  readonly isWorkspaceFilesAvailable: () => boolean
  readonly getAvailabilitySnapshot?: () => ServiceAvailabilitySnapshot
  readonly subscribeAvailability?: (listener: () => void) => () => void
  readonly resolvePreviewSurface?: (preferred: PreviewSurfacePreference) => ActivePreviewCarrier | null
  readonly getSessionCwd: () => string | undefined
  readonly openSidebarPreview: (
    previewId: string,
    options?: OpenSidebarPreviewOptions,
  ) => OpenPreviewResult | ActionResult
  readonly closeSidebarTab: (tabId: string, carrier?: ActivePreviewCarrier, previewId?: string) => void
  readonly focusSidebarTab: (tabId: string, carrier?: ActivePreviewCarrier, previewId?: string) => void
  readonly updatePreviewTitle?: (
    previewId: string,
    tabId: string | undefined,
    carrier: ActivePreviewCarrier,
    title: string,
  ) => void
  readonly isSidebarFullscreen: () => boolean
  readonly setSidebarFullscreen: (fullscreen: boolean) => boolean
  readonly openSessionFile: (
    normalizedRelativePath: string,
    line?: number,
    lineEnd?: number,
  ) => ActionResult
  readonly readSessionHtmlFile: (
    normalizedRelativePath: string,
    signal?: AbortSignal,
  ) => Promise<WorkspaceHtmlReadResult>
}

export interface DshServiceBridge {
  forSession(sessionId: string): SessionServices
  getSidebarRight(): ISidebarRight | null
  getBetterSidebar(): BetterSidebarServiceLike | null
  closePreviewHandle(tabId: string, carrier: ActivePreviewCarrier, previewId: string, sessionId?: string): void
  subscribe(listener: () => void): () => void
  getAvailabilitySnapshot(): ServiceAvailabilitySnapshot
}

export function resolveEffectivePreviewSurface(
  preferred: PreviewSurfacePreference,
  availability: Pick<
    ServiceAvailabilitySnapshot,
    'nativeSidebar' | 'betterSidebarBottom' | 'betterSidebarWindow'
  >,
): ActivePreviewCarrier | null {
  if (preferred === 'window') {
    if (availability.betterSidebarWindow) return 'window'
    if (availability.nativeSidebar) return 'sidebar'
    if (availability.betterSidebarBottom) return 'bottom'
    return null
  }
  if (preferred === 'bottom') {
    if (availability.betterSidebarBottom) return 'bottom'
    if (availability.nativeSidebar) return 'sidebar'
    return null
  }
  if (availability.nativeSidebar) return 'sidebar'
  if (availability.betterSidebarBottom) return 'bottom'
  return null
}

function formatRemoteError(error: RemoteErrorLike | undefined, path: string): DisplayText {
  const code = error?.code ?? ''
  if (code === 'workspace-file/not-found') {
    return msg('fileMissing', { path })
  }
  if (code === 'workspace-file/not-regular-file') {
    const kind = typeof error?.details?.kind === 'string' ? error.details.kind : msg('irregular')
    return msg('fileBlocked', { path, kind })
  }
  if (code === 'workspace-file/too-large') {
    return msg('fileTooLarge', { path })
  }
  if (code === 'workspace-file/permission-denied' || code === 'workspace-file/outside-workspace') {
    return msg('accessDenied', { path })
  }
  if (typeof error?.message === 'string' && error.message.trim().length > 0) {
    return error.message.trim()
  }
  if (code) {
    return msg('readCode', { path, code })
  }
  return msg('readWorkspace', { path })
}

function readCwdFromSessions(sessions: SessionsServiceLike | null, sessionId: string): string | undefined {
  if (!sessions) return undefined
  const snap =
    sessions.list && typeof sessions.list.getSnapshot === 'function'
      ? sessions.list.getSnapshot()
      : sessions.state && typeof sessions.state.getSnapshot === 'function'
        ? sessions.state.getSnapshot()
        : typeof sessions.getSnapshot === 'function'
          ? sessions.getSnapshot()
          : undefined
  const cwd = snap?.byId?.[sessionId]?.cwd
  return typeof cwd === 'string' && cwd.length > 0 ? cwd : undefined
}

export const SIDEBAR_PREVIEW_RESOURCE_PREFIX = `dsh-resource://${SIDEBAR_PREVIEW_TAB_KIND}/`

export function buildSidebarPreviewResourceAddress(previewId: string): string {
  return `${SIDEBAR_PREVIEW_RESOURCE_PREFIX}${encodeURIComponent(previewId)}`
}

export function parseSidebarPreviewIdFromAddress(address: string | undefined): string | undefined {
  if (typeof address !== 'string' || !address.startsWith(SIDEBAR_PREVIEW_RESOURCE_PREFIX)) {
    return undefined
  }
  const rest = address.slice(SIDEBAR_PREVIEW_RESOURCE_PREFIX.length)
  if (rest.length === 0 || rest.includes('/')) return undefined
  try {
    const decoded = decodeURIComponent(rest)
    return decoded.length > 0 ? decoded : undefined
  } catch {
    return undefined
  }
}

export function buildBetterSidebarPreviewTabId(previewId: string): string {
  return `bmd-preview:${previewId}`
}

function hasNativeSidebarOpener(sr: ISidebarRight | null): boolean {
  if (!sr) return false
  return (
    typeof sr.openContent === 'function' ||
    typeof sr.openResource === 'function' ||
    typeof sr.openTab === 'function'
  )
}

function hasBetterSidebarBottomSupport(bs: BetterSidebarServiceLike | null): boolean {
  if (!bs) return false
  return typeof bs.openTab === 'function' && typeof bs.closeTab === 'function'
}

function hasBetterSidebarWindowSupport(bs: BetterSidebarServiceLike | null): boolean {
  if (!bs) return false
  const hasFeature = !Array.isArray(bs.features) || bs.features.includes('windowHost')
  return hasFeature && typeof bs.windows?.open === 'function'
}

function canUseBetterSidebarOpenFile(bs: BetterSidebarServiceLike | null): boolean {
  if (!bs || typeof bs.openFile !== 'function') return false
  if (Array.isArray(bs.features) && !bs.features.includes('openFile')) return false
  if (typeof bs.isTabEnabled === 'function') {
    try {
      if (bs.isTabEnabled('editor') === false) return false
    } catch {
      return false
    }
  }
  return true
}

function hasAnyFileOpener(sr: ISidebarRight | null, bs: BetterSidebarServiceLike | null): boolean {
  return (
    Boolean(sr && typeof sr.openResource === 'function') ||
    canUseBetterSidebarOpenFile(bs)
  )
}

export function createDshServiceBridge(
  ctx: DshCordisContext,
  options?: {
    readonly previewTitle?: () => string
    readonly onSidebarDispose?: (closeTab: ClosePreviewTabFn) => void
    readonly onBetterSidebarDispose?: (closeTab: ClosePreviewTabFn) => void
    readonly onNativeTabClose?: (sessionId: string, tabId: string, contentId: string) => void
    readonly onNativeOpenTabsSync?: (openTabs: readonly SidebarRightOpenTabRecord[]) => void
  },
): DshServiceBridge {
  let sidebarRight: ISidebarRight | null = null
  let betterSidebar: BetterSidebarServiceLike | null = null
  let workspaceFiles: WorkspaceFilesRemote | null = null
  let sessions: SessionsServiceLike | null = null
  const listeners = new Set<() => void>()
  const windowHandles = new Map<
    string,
    { readonly sessionId: string; readonly handle: BetterSidebarWindowHandle }
  >()
  const bottomTabMetaByPreviewId = new Map<
    string,
    { readonly sessionId: string; readonly tabId: string; readonly title: string }
  >()

  let availabilitySnapshot: ServiceAvailabilitySnapshot = {
    sidebar: false,
    nativeSidebar: false,
    betterSidebarBottom: false,
    betterSidebarWindow: false,
    fileOpen: false,
    workspaceFiles: false,
  }

  function computeAvailability(): ServiceAvailabilitySnapshot {
    const nativeSidebar = hasNativeSidebarOpener(sidebarRight)
    const betterSidebarBottom = hasBetterSidebarBottomSupport(betterSidebar)
    const betterSidebarWindow = hasBetterSidebarWindowSupport(betterSidebar)
    const fileOpen = hasAnyFileOpener(sidebarRight, betterSidebar)
    const nextFiles = workspaceFiles !== null
    return {
      sidebar: nativeSidebar || betterSidebarBottom || betterSidebarWindow,
      nativeSidebar,
      betterSidebarBottom,
      betterSidebarWindow,
      fileOpen,
      workspaceFiles: nextFiles,
    }
  }

  function emitAvailability(): void {
    const next = computeAvailability()
    if (
      availabilitySnapshot.sidebar === next.sidebar &&
      availabilitySnapshot.nativeSidebar === next.nativeSidebar &&
      availabilitySnapshot.betterSidebarBottom === next.betterSidebarBottom &&
      availabilitySnapshot.betterSidebarWindow === next.betterSidebarWindow &&
      availabilitySnapshot.fileOpen === next.fileOpen &&
      availabilitySnapshot.workspaceFiles === next.workspaceFiles
    ) {
      return
    }
    availabilitySnapshot = next
    for (const listener of listeners) {
      try {
        listener()
      } catch {
        // isolate subscriber errors
      }
    }
  }

  function assertOnScreenSession(sr: ISidebarRight | null, sessionId: string): ActionResult {
    if (sr && sr.mounted && typeof sr.mounted.getSnapshot === 'function') {
      const mounted = sr.mounted.getSnapshot()
      if (mounted !== undefined && mounted !== sessionId) {
        return {
          ok: false,
          reason: msg('inactive'),
        }
      }
    }
    return { ok: true }
  }

  function closePreviewHandleInternal(
    tabId: string,
    carrier: ActivePreviewCarrier,
    previewId: string,
    sessionId?: string,
    srOverride?: ISidebarRight | null,
    bsOverride?: BetterSidebarServiceLike | null,
  ): void {
    const sr = srOverride !== undefined ? srOverride : sidebarRight
    const bs = bsOverride !== undefined ? bsOverride : betterSidebar
    if (carrier === 'window') {
      const key = windowHandles.has(previewId) ? previewId : tabId
      const record = windowHandles.get(key)
      windowHandles.delete(key)
      if (record) {
        try {
          void record.handle.close()
        } catch {
          // ignore close failures on already-closed windows
        }
      }
      return
    }
    if (carrier === 'bottom') {
      const meta = bottomTabMetaByPreviewId.get(previewId)
      const targetSession = sessionId ?? meta?.sessionId
      bottomTabMetaByPreviewId.delete(previewId)
      if (!bs || typeof bs.closeTab !== 'function') return
      try {
        bs.closeTab(tabId, targetSession ? { sessionId: targetSession } : undefined)
      } catch {
        // ignore close failures on already-closed bottom tabs
      }
      return
    }
    if (!sr || typeof sr.close !== 'function') return
    try {
      sr.close(tabId)
    } catch {
      // ignore close failures on already-closed sidebar tabs
    }
  }

  // 1. Independently wire native right-sidebar controller (+ body-independent close & openTabs hooks)
  ctx.inject(['sidebarRight'], (scope) => {
    sidebarRight = scope.sidebarRight ?? null
    let disposeCloseHandler: (() => void) | undefined
    let unsubscribeOpenTabs: (() => void) | undefined

    if (sidebarRight && typeof sidebarRight.registerCloseHandler === 'function' && options?.onNativeTabClose) {
      try {
        disposeCloseHandler = sidebarRight.registerCloseHandler(
          SIDEBAR_PREVIEW_TAB_KIND,
          (closedSessionId, tab) => {
            // Never throw from a DSH close handler (a throw vetoes tab closure).
            try {
              options.onNativeTabClose?.(closedSessionId, tab.id, tab.contentId)
            } catch {
              // ignore callback errors
            }
          },
        )
      } catch {
        // ignore duplicate/unsupported close handler registration
      }
    }

    const openTabsSource = sidebarRight?.openTabs
    if (
      openTabsSource &&
      typeof openTabsSource.subscribe === 'function' &&
      typeof openTabsSource.getSnapshot === 'function' &&
      options?.onNativeOpenTabsSync
    ) {
      const syncOpenTabs = (): void => {
        try {
          options.onNativeOpenTabsSync?.(openTabsSource.getSnapshot())
        } catch {
          // ignore openTabs reconciliation errors
        }
      }
      unsubscribeOpenTabs = openTabsSource.subscribe(syncOpenTabs)
      syncOpenTabs()
    }

    emitAvailability()
    return () => {
      try {
        unsubscribeOpenTabs?.()
      } catch {
        // ignore unsubscribe errors
      }
      try {
        disposeCloseHandler?.()
      } catch {
        // ignore close handler dispose errors
      }
      const closing = sidebarRight
      sidebarRight = null
      if (closing && options?.onSidebarDispose) {
        options.onSidebarDispose((tabId, carrier, previewId) => {
          closePreviewHandleInternal(tabId, carrier, previewId, undefined, closing, null)
        })
      }
      emitAvailability()
    }
  })

  // 2. Independently wire optional dsh-better-sidebar service
  ctx.inject(['betterSidebar'], (scope) => {
    betterSidebar = scope.betterSidebar ?? null
    emitAvailability()
    return () => {
      const closing = betterSidebar
      betterSidebar = null
      if (closing && options?.onBetterSidebarDispose) {
        options.onBetterSidebarDispose((tabId, carrier, previewId) => {
          closePreviewHandleInternal(tabId, carrier, previewId, undefined, null, closing)
        })
      }
      for (const record of windowHandles.values()) {
        try {
          void record.handle.close()
        } catch {
          // ignore teardown errors
        }
      }
      windowHandles.clear()
      bottomTabMetaByPreviewId.clear()
      emitAvailability()
    }
  })

  // 3. Independently wire workspaceFiles remote (requires both 'remote' and 'remote.workspaceFiles')
  ctx.inject(['remote', 'remote.workspaceFiles'], (scope) => {
    workspaceFiles = scope.remote?.workspaceFiles ?? null
    emitAvailability()
    return () => {
      workspaceFiles = null
      emitAvailability()
    }
  })

  // 4. Independently wire sessions service for cwd resolution
  ctx.inject(['sessions'], (scope) => {
    sessions = scope.sessions ?? null
    return () => {
      sessions = null
    }
  })

  const subscribe = (listener: () => void): (() => void) => {
    listeners.add(listener)
    return () => {
      listeners.delete(listener)
    }
  }

  return {
    getSidebarRight(): ISidebarRight | null {
      return sidebarRight
    },

    getBetterSidebar(): BetterSidebarServiceLike | null {
      return betterSidebar
    },

    closePreviewHandle(
      tabId: string,
      carrier: ActivePreviewCarrier,
      previewId: string,
      sessionId?: string,
    ): void {
      closePreviewHandleInternal(tabId, carrier, previewId, sessionId)
    },

    subscribe,

    getAvailabilitySnapshot(): ServiceAvailabilitySnapshot {
      return availabilitySnapshot
    },

    forSession(sessionId: string): SessionServices {
      return {
        sessionId,
        isSidebarAvailable: () => availabilitySnapshot.sidebar,
        canOpenSessionFile: () => hasAnyFileOpener(sidebarRight, betterSidebar),
        isWorkspaceFilesAvailable: () => workspaceFiles !== null,
        getAvailabilitySnapshot: () => availabilitySnapshot,
        subscribeAvailability: subscribe,
        resolvePreviewSurface: (preferred) =>
          resolveEffectivePreviewSurface(preferred, availabilitySnapshot),
        getSessionCwd: () => readCwdFromSessions(sessions, sessionId),

        openSidebarPreview(
          previewId: string,
          openOptions?: OpenSidebarPreviewOptions,
        ): OpenPreviewResult {
          const preferred = openOptions?.preferredSurface ?? 'sidebar'
          const carrier = resolveEffectivePreviewSurface(preferred, availabilitySnapshot)
          if (!carrier) {
            return { ok: false, reason: msg('sidebarMissing') }
          }

          if (carrier === 'window') {
            if (!betterSidebar || !hasBetterSidebarWindowSupport(betterSidebar)) {
              return { ok: false, reason: msg('windowMissing') }
            }
            const guard = assertOnScreenSession(sidebarRight, sessionId)
            if (!guard.ok) return guard
            try {
              const content = openOptions?.renderWindowContent?.()
              const handle = betterSidebar.windows!.open({
                id: buildBetterSidebarPreviewTabId(previewId),
                sessionId,
                title: openOptions?.title ?? options?.previewTitle?.() ?? english('preview'),
                content: content ?? null,
                surface: 'floating',
                // Keep docking disabled: Better Sidebar reparents the portal DOM on dock,
                // which reloads the sandboxed iframe in Chromium and triggers second-load protection.
                dockable: false,
                bodyLayout: 'fill',
                initialSize: { width: 760, height: 560 },
                minSize: { width: 360, height: 280 },
                onClose: () => {
                  windowHandles.delete(previewId)
                  openOptions?.onWindowClose?.()
                },
              })
              windowHandles.set(previewId, { sessionId, handle })
              return { ok: true, carrier: 'window', tabId: previewId }
            } catch (err) {
              return {
                ok: false,
                reason:
                  err instanceof Error ? err.message : msg('windowFailed'),
              }
            }
          }

          if (carrier === 'bottom') {
            if (!betterSidebar || !hasBetterSidebarBottomSupport(betterSidebar)) {
              return { ok: false, reason: msg('bottomMissing') }
            }
            const guard = assertOnScreenSession(sidebarRight, sessionId)
            if (!guard.ok) return guard
            try {
              const tabId = buildBetterSidebarPreviewTabId(previewId)
              const resolvedTitle = openOptions?.title ?? options?.previewTitle?.() ?? english('preview')
              const cwd = readCwdFromSessions(sessions, sessionId)
              betterSidebar.openTab(
                {
                  type: SIDEBAR_PREVIEW_BOTTOM_TAB_TYPE,
                  id: tabId,
                  title: resolvedTitle,
                  target: 'bottom',
                  reveal: true,
                  meta: { previewId },
                },
                { sessionId, ...(cwd ? { cwd } : {}) },
              )
              bottomTabMetaByPreviewId.set(previewId, {
                sessionId,
                tabId,
                title: resolvedTitle,
              })
              return { ok: true, carrier: 'bottom', tabId }
            } catch (err) {
              return {
                ok: false,
                reason:
                  err instanceof Error ? err.message : msg('bottomFailed'),
              }
            }
          }

          // Native DSH right sidebar (0.2.3+ openContent -> 0.2.2-rc.5 openResource -> openTab)
          if (!sidebarRight) {
            return { ok: false, reason: msg('sidebarMissing') }
          }
          const guard = assertOnScreenSession(sidebarRight, sessionId)
          if (!guard.ok) return guard
          try {
            if (typeof sidebarRight.openContent === 'function') {
              sidebarRight.openContent(
                SIDEBAR_PREVIEW_TAB_KIND,
                { previewId },
                { key: previewId, destination: 'sidebar' },
              )
              return { ok: true, carrier: 'sidebar' }
            }
            if (typeof sidebarRight.openResource === 'function') {
              sidebarRight.openResource(buildSidebarPreviewResourceAddress(previewId), {
                kind: SIDEBAR_PREVIEW_TAB_KIND,
                params: { previewId },
                destination: 'sidebar',
              })
              return { ok: true, carrier: 'sidebar' }
            }
            if (typeof sidebarRight.openTab === 'function') {
              sidebarRight.openTab(SIDEBAR_PREVIEW_TAB_KIND, {
                params: { previewId },
              })
              return { ok: true, carrier: 'sidebar' }
            }
            return {
              ok: false,
              reason: msg('sidebarUnsupported'),
            }
          } catch (err) {
            return {
              ok: false,
              reason: err instanceof Error ? err.message : msg('sidebarFailed'),
            }
          }
        },

        closeSidebarTab(
          tabId: string,
          carrier: ActivePreviewCarrier = 'sidebar',
          previewId = tabId,
        ): void {
          if (carrier === 'sidebar') {
            if (!sidebarRight || typeof sidebarRight.close !== 'function') return
            const guard = assertOnScreenSession(sidebarRight, sessionId)
            if (!guard.ok) return
          }
          closePreviewHandleInternal(tabId, carrier, previewId, sessionId)
        },

        focusSidebarTab(
          tabId: string,
          carrier: ActivePreviewCarrier = 'sidebar',
          previewId = tabId,
        ): void {
          if (carrier === 'window') {
            const record = windowHandles.get(previewId) ?? windowHandles.get(tabId)
            if (!record) return
            try {
              record.handle.focus()
            } catch {
              // ignore window focus errors
            }
            return
          }
          if (carrier === 'bottom') {
            if (!betterSidebar) return
            try {
              // Re-invoking openTab with the same deduplicated id/previewId and reveal: true
              // both activates the tab AND expands the bottom workbench if it was collapsed
              // (activateTab alone leaves a collapsed bottom workbench hidden).
              if (typeof betterSidebar.openTab === 'function') {
                const meta = bottomTabMetaByPreviewId.get(previewId)
                const cwd = readCwdFromSessions(sessions, sessionId)
                betterSidebar.openTab(
                  {
                    type: SIDEBAR_PREVIEW_BOTTOM_TAB_TYPE,
                    id: meta?.tabId ?? tabId,
                    title: meta?.title ?? options?.previewTitle?.() ?? english('preview'),
                    target: 'bottom',
                    reveal: true,
                    meta: { previewId },
                  },
                  { sessionId, ...(cwd ? { cwd } : {}) },
                )
                return
              }
              if (typeof betterSidebar.activateTab === 'function') {
                betterSidebar.activateTab(tabId, { sessionId })
              }
            } catch {
              // ignore bottom tab focus errors
            }
            return
          }
          if (!sidebarRight || typeof sidebarRight.focus !== 'function') return
          const guard = assertOnScreenSession(sidebarRight, sessionId)
          if (!guard.ok) return
          try {
            if (
              typeof sidebarRight.isExpanded === 'function' &&
              typeof sidebarRight.toggleExpanded === 'function' &&
              !sidebarRight.isExpanded()
            ) {
              sidebarRight.toggleExpanded()
            }
            sidebarRight.focus(tabId)
          } catch {
            // ignore focus errors
          }
        },

        updatePreviewTitle(
          previewId: string,
          tabId: string | undefined,
          carrier: ActivePreviewCarrier,
          title: string,
        ): void {
          if (carrier === 'window') {
            try {
              windowHandles.get(previewId)?.handle.update?.({ title })
            } catch {
              // ignore title update errors
            }
            return
          }
          if (carrier === 'bottom' && tabId && typeof betterSidebar?.updateTab === 'function') {
            const existingMeta = bottomTabMetaByPreviewId.get(previewId)
            if (existingMeta) {
              bottomTabMetaByPreviewId.set(previewId, { ...existingMeta, title })
            }
            try {
              betterSidebar.updateTab(tabId, { title }, sessionId)
            } catch {
              // ignore title update errors
            }
          }
        },

        isSidebarFullscreen(): boolean {
          if (!sidebarRight || typeof sidebarRight.isFullscreen !== 'function') return false
          try {
            return Boolean(sidebarRight.isFullscreen())
          } catch {
            return false
          }
        },

        setSidebarFullscreen(fullscreen: boolean): boolean {
          if (!sidebarRight) return false
          const guard = assertOnScreenSession(sidebarRight, sessionId)
          if (!guard.ok) return false
          try {
            if (fullscreen && typeof sidebarRight.enterFullscreen === 'function') {
              sidebarRight.enterFullscreen()
              return true
            }
            if (!fullscreen && typeof sidebarRight.exitFullscreen === 'function') {
              sidebarRight.exitFullscreen()
              return true
            }
            if (
              typeof sidebarRight.toggleFullscreen === 'function' &&
              typeof sidebarRight.commandTarget === 'function'
            ) {
              const target = sidebarRight.commandTarget()
              if (target !== undefined) {
                sidebarRight.toggleFullscreen(target)
                return true
              }
            }
          } catch {
            return false
          }
          return false
        },

        openSessionFile(
          normalizedRelativePath: string,
          line?: number,
          lineEnd?: number,
        ): ActionResult {
          const check = validateRepoRelativePath(normalizedRelativePath)
          if (!check.ok) {
            return { ok: false, reason: check.reason }
          }
          const guard = assertOnScreenSession(sidebarRight, sessionId)
          if (!guard.ok) return guard

          const validLine = typeof line === 'number' && Number.isSafeInteger(line) && line >= 1 ? line : undefined
          const validLineEnd =
            validLine !== undefined &&
            typeof lineEnd === 'number' &&
            Number.isSafeInteger(lineEnd) &&
            lineEnd > validLine
              ? lineEnd
              : undefined

          // Prefer dsh-better-sidebar's `openFile` when available & editor is enabled so multi-line
          // review ranges (`lineEnd`) flash/highlight the full span and non-native setups still work.
          // Resolve against session `cwd` so `armLineEnd` and `EditorHost`'s `peekLineTarget`
          // compute the exact same `${resolvedPath}#${line}` key, while Better Sidebar's
          // `fileAddressFor` still produces the canonical session-relative tab address.
          if (canUseBetterSidebarOpenFile(betterSidebar)) {
            try {
              const cwd = readCwdFromSessions(sessions, sessionId)
              const resolvedPath = resolveSessionFilePath(cwd, check.normalizedPath)
              const lineOptions =
                validLine !== undefined
                  ? validLineEnd !== undefined
                    ? { line: validLine, lineEnd: validLineEnd }
                    : { line: validLine }
                  : undefined
              betterSidebar!.openFile!(
                { sessionId, ...(cwd ? { cwd } : {}) },
                resolvedPath,
                undefined,
                lineOptions,
              )
              return { ok: true }
            } catch (err) {
              // Fall through to native sidebarRight.openResource if available
              if (!sidebarRight || typeof sidebarRight.openResource !== 'function') {
                return {
                  ok: false,
                  reason:
                    err instanceof Error ? err.message : msg('cannotOpen', { path: check.normalizedPath }),
                }
              }
            }
          }

          if (!sidebarRight || typeof sidebarRight.openResource !== 'function') {
            return { ok: false, reason: msg('noFilePreview') }
          }
          try {
            // Canonical session-relative file address (`dsh-resource://file/session/<id>/<relPath>`)
            // matches DSH `ui-chat` and `dsh-better-sidebar` so already-open editor tabs deduplicate.
            const address = buildSessionFileAddress(sessionId, check.normalizedPath)
            if (validLine !== undefined) {
              sidebarRight.openResource(address, { params: { line: validLine } })
            } else {
              sidebarRight.openResource(address)
            }
            return { ok: true }
          } catch (err) {
            return {
              ok: false,
              reason: err instanceof Error ? err.message : msg('cannotOpen', { path: check.normalizedPath }),
            }
          }
        },

        async readSessionHtmlFile(
          normalizedRelativePath: string,
          signal?: AbortSignal,
        ): Promise<WorkspaceHtmlReadResult> {
          const check = validateRepoRelativePath(normalizedRelativePath, {
            requireHtmlExtension: true,
          })
          if (!check.ok) {
            return { ok: false, reason: check.reason }
          }
          if (!workspaceFiles) {
            return {
              ok: false,
              reason: msg('readUnavailable'),
            }
          }
          if (signal?.aborted) {
            return { ok: false, reason: msg('readCancelled') }
          }

          try {
            // TODO(upstream-dsh): In dsh-v0.3.0-rc.1, remote.workspaceFiles.readBytes checks only
            // final entry type (`workspace-file/not-regular-file`) and does not enforce
            // resolved-path workspace containment across symlinked ancestor directories
            // (`workspace-file/outside-workspace` applies only to directory listing/watching).
            // Revisit once upstream DSH enforces resolved-path containment on file reads.
            const result = await workspaceFiles.readBytes(
              sessionId,
              check.normalizedPath,
              { range: { offset: 0, length: MAX_FILE_EMBED_HTML_BYTES + 1 } },
              signal,
            )
            if (signal?.aborted) {
              return { ok: false, reason: msg('readCancelled') }
            }
            if (!result || typeof result !== 'object') {
              return { ok: false, reason: msg('invalidResponse', { path: check.normalizedPath }) }
            }
            if (!result.ok) {
              return {
                ok: false,
                reason: formatRemoteError(result.error, check.normalizedPath),
                code: result.error?.code,
              }
            }

            const value = result.value
            if (!value || !(value.data instanceof Uint8Array) || typeof value.version !== 'string') {
              return {
                ok: false,
                reason: msg('incompleteMetadata', { path: check.normalizedPath }),
              }
            }

            const reportedBytes = typeof value.bytes === 'number' ? value.bytes : value.data.byteLength
            if (
              !value.eof ||
              value.data.byteLength > MAX_FILE_EMBED_HTML_BYTES ||
              reportedBytes > MAX_FILE_EMBED_HTML_BYTES
            ) {
              return {
                ok: false,
                reason: msg('fileLimit', { path: check.normalizedPath, limit: Math.round(MAX_FILE_EMBED_HTML_BYTES / 1024) }),
              }
            }
            if (value.data.byteLength === 0) {
              return { ok: false, reason: msg('fileEmpty', { path: check.normalizedPath }) }
            }
            if (typeof value.bytes === 'number' && value.bytes !== value.data.byteLength) {
              return {
                ok: false,
                reason: msg('byteLength', { path: check.normalizedPath }),
              }
            }

            let decoded: string
            try {
              decoded = new TextDecoder('utf-8', { fatal: true }).decode(value.data)
            } catch {
              return {
                ok: false,
                reason: msg('utf8', { path: check.normalizedPath }),
              }
            }

            return {
              ok: true,
              text: decoded,
              version: value.version,
              absolutePath: value.absolutePath,
              byteLength: value.data.byteLength,
            }
          } catch (err) {
            return {
              ok: false,
              reason: err instanceof Error ? err.message : msg('readFailed', { path: check.normalizedPath }),
            }
          }
        },
      }
    },
  }
}
