import { describe, expect, it, vi } from 'vitest'
import {
  buildBetterSidebarPreviewTabId,
  buildSidebarPreviewResourceAddress,
  createDshServiceBridge,
  parseSidebarPreviewIdFromAddress,
} from '../src/client/dsh-services.ts'
import {
  createPreviewCoordinator,
  SIDEBAR_PREVIEW_BOTTOM_TAB_TYPE,
  SIDEBAR_PREVIEW_TAB_KIND,
} from '../src/client/embed-html/preview-coordinator.ts'
import type { ParsedEmbedHtml } from '../src/client/embed-html/validate.ts'
import type {
  BetterSidebarServiceLike,
  BetterSidebarWindowHandle,
  DshCordisContext,
  ISidebarRight,
  SessionsServiceLike,
  SidebarRightOpenTabRecord,
} from '../src/types/dsh.d.ts'

function createMockContext(
  sidebarRight?: ISidebarRight,
  sessions?: SessionsServiceLike,
  betterSidebar?: BetterSidebarServiceLike,
): { readonly ctx: DshCordisContext; readonly disposeBetterSidebar: () => void } {
  let betterSidebarDisposer: (() => void) | void
  const ctx: DshCordisContext = {
    effect: () => () => {},
    inject(deps, cb) {
      if (deps.includes('sidebarRight') && sidebarRight) {
        cb({
          effect: () => () => {},
          inject: () => () => {},
          sidebarRight,
        })
      }
      if (deps.includes('betterSidebar') && betterSidebar) {
        betterSidebarDisposer = cb({
          effect: () => () => {},
          inject: () => () => {},
          betterSidebar,
        })
      }
      if (deps.includes('sessions') && sessions) {
        cb({
          effect: () => () => {},
          inject: () => () => {},
          sessions,
        })
      }
      return () => {}
    },
  }
  return {
    ctx,
    disposeBetterSidebar: () => {
      if (typeof betterSidebarDisposer === 'function') betterSidebarDisposer()
    },
  }
}

describe('createDshServiceBridge — sidebarRight compatibility', () => {
  it('uses openContent and enterFullscreen/exitFullscreen when available (dsh 0.3.0-rc.1)', () => {
    const openContent = vi.fn()
    const openResource = vi.fn()
    const enterFullscreen = vi.fn()
    const exitFullscreen = vi.fn()
    const close = vi.fn()

    const sr: ISidebarRight = {
      mounted: { getSnapshot: () => 's1', subscribe: () => () => {} },
      openContent,
      openResource,
      close,
      isFullscreen: () => true,
      enterFullscreen,
      exitFullscreen,
    }

    const bridge = createDshServiceBridge(createMockContext(sr).ctx)
    const session = bridge.forSession('s1')

    expect(session.isSidebarAvailable()).toBe(true)
    expect(session.openSidebarPreview('prev-1')).toEqual({ ok: true, carrier: 'sidebar' })
    expect(openContent).toHaveBeenCalledWith(
      SIDEBAR_PREVIEW_TAB_KIND,
      { previewId: 'prev-1' },
      { key: 'prev-1', destination: 'sidebar' },
    )
    expect(openResource).not.toHaveBeenCalled()

    expect(session.isSidebarFullscreen()).toBe(true)
    expect(session.setSidebarFullscreen(true)).toBe(true)
    expect(enterFullscreen).toHaveBeenCalledTimes(1)
    expect(session.setSidebarFullscreen(false)).toBe(true)
    expect(exitFullscreen).toHaveBeenCalledTimes(1)
  })

  it('combines openContent with target-based fullscreen on 0.2.3 alpha releases (SIDE-1)', () => {
    const openContent = vi.fn()
    const target = { sessionId: 's1', paneId: 'pane1', host: 'dock' }
    const toggleFullscreen = vi.fn()
    const { ctx } = createMockContext({
      mounted: { getSnapshot: () => 's1', subscribe: () => () => {} },
      openContent,
      close: vi.fn(),
      commandTarget: () => target,
      toggleFullscreen,
    })
    const session = createDshServiceBridge(ctx).forSession('s1')
    expect(session.openSidebarPreview('sample')).toEqual({ ok: true, carrier: 'sidebar' })
    expect(openContent).toHaveBeenCalledWith(
      SIDEBAR_PREVIEW_TAB_KIND,
      { previewId: 'sample' },
      { key: 'sample', destination: 'sidebar' },
    )
    expect(session.setSidebarFullscreen(true)).toBe(true)
    expect(session.setSidebarFullscreen(false)).toBe(true)
    expect(toggleFullscreen.mock.calls).toEqual([[target], [target]])
  })

  it('falls back to openResource, commandTarget+toggleFullscreen, and expand-on-focus when openContent is absent (dsh 0.2.2-rc.5)', () => {
    const openResource = vi.fn()
    const openTab = vi.fn()
    const focus = vi.fn()
    const toggleExpanded = vi.fn()
    const fakeTarget = { sessionId: 's1', paneId: 'pane1', host: 'dock' }
    const commandTarget = vi.fn(() => fakeTarget)
    const toggleFullscreen = vi.fn()
    const close = vi.fn()
    let expanded = false

    const sr: ISidebarRight = {
      mounted: { getSnapshot: () => 's1', subscribe: () => () => {} },
      openResource,
      openTab,
      close,
      focus,
      isExpanded: () => expanded,
      toggleExpanded: () => {
        expanded = !expanded
        toggleExpanded()
      },
      commandTarget,
      toggleFullscreen,
    }

    const bridge = createDshServiceBridge(createMockContext(sr).ctx)
    const session = bridge.forSession('s1')

    expect(session.isSidebarAvailable()).toBe(true)
    expect(session.openSidebarPreview('tok/1')).toEqual({ ok: true, carrier: 'sidebar' })
    expect(openResource).toHaveBeenCalledWith(buildSidebarPreviewResourceAddress('tok/1'), {
      kind: SIDEBAR_PREVIEW_TAB_KIND,
      params: { previewId: 'tok/1' },
      destination: 'sidebar',
    })
    expect(openResource.mock.calls[0]?.[0]).toBe(
      `dsh-resource://${SIDEBAR_PREVIEW_TAB_KIND}/tok%2F1`,
    )
    expect(openTab).not.toHaveBeenCalled()

    // Focus expands a collapsed sidebar before focusing the tab
    session.focusSidebarTab('tab1')
    expect(toggleExpanded).toHaveBeenCalledTimes(1)
    expect(focus).toHaveBeenCalledWith('tab1')

    // Second focus does not re-toggle now that sidebar is expanded
    session.focusSidebarTab('tab1')
    expect(toggleExpanded).toHaveBeenCalledTimes(1)
    expect(focus).toHaveBeenCalledTimes(2)

    // Fullscreen falls back to commandTarget() + toggleFullscreen(target)
    expect(session.setSidebarFullscreen(true)).toBe(true)
    expect(commandTarget).toHaveBeenCalledTimes(1)
    expect(toggleFullscreen).toHaveBeenCalledWith(fakeTarget)
  })

  it('falls back to openTab when neither openContent nor openResource exists', () => {
    const openTab = vi.fn()
    const sr: ISidebarRight = {
      mounted: { getSnapshot: () => 's1', subscribe: () => () => {} },
      openTab,
      close: vi.fn(),
    }

    const bridge = createDshServiceBridge(createMockContext(sr).ctx)
    const session = bridge.forSession('s1')

    expect(session.isSidebarAvailable()).toBe(true)
    expect(session.openSidebarPreview('prev-2')).toEqual({ ok: true, carrier: 'sidebar' })
    expect(openTab).toHaveBeenCalledWith(SIDEBAR_PREVIEW_TAB_KIND, {
      params: { previewId: 'prev-2' },
    })
  })

  it('marks sidebar unavailable and fails cleanly when sidebarRight has no open method, and blocks off-screen sessions', () => {
    const emptySr: ISidebarRight = {
      mounted: { getSnapshot: () => 's1', subscribe: () => () => {} },
      close: vi.fn(),
    }
    const emptyBridge = createDshServiceBridge(createMockContext(emptySr).ctx)
    const emptySession = emptyBridge.forSession('s1')
    expect(emptySession.isSidebarAvailable()).toBe(false)
    expect(emptySession.openSidebarPreview('prev-3')).toEqual({
      ok: false,
      reason: { key: 'sidebarMissing' },
    })

    // Off-screen session is blocked even when openResource exists
    const openResource = vi.fn()
    const otherSr: ISidebarRight = {
      mounted: { getSnapshot: () => 's-other', subscribe: () => () => {} },
      openResource,
      close: vi.fn(),
    }
    const otherBridge = createDshServiceBridge(createMockContext(otherSr).ctx)
    const blockedRes = otherBridge.forSession('s1').openSidebarPreview('prev-4')
    expect(blockedRes.ok).toBe(false)
    expect(openResource).not.toHaveBeenCalled()
  })

  it('round-trips preview resource addresses, reads cwd from sessions.list, and opens canonical session-relative file addresses', () => {
    const addr = buildSidebarPreviewResourceAddress('tok/a b')
    expect(parseSidebarPreviewIdFromAddress(addr)).toBe('tok/a b')
    expect(parseSidebarPreviewIdFromAddress('dsh-resource://file/session/s1/a.html')).toBeUndefined()
    expect(parseSidebarPreviewIdFromAddress('dsh-resource://bmd-embed-html-preview/a/b')).toBeUndefined()
    expect(parseSidebarPreviewIdFromAddress('dsh-resource://bmd-embed-html-preview/%E0%A4%A')).toBeUndefined()

    const openResource = vi.fn()
    const sr: ISidebarRight = {
      mounted: { getSnapshot: () => 's1', subscribe: () => () => {} },
      openResource,
      close: vi.fn(),
    }
    const sessions: SessionsServiceLike = {
      list: {
        getSnapshot: () => ({ byId: { s1: { cwd: '/Users/dev/project' } } }),
        subscribe: () => () => {},
      },
    }

    const bridge = createDshServiceBridge(createMockContext(sr, sessions).ctx)
    const session = bridge.forSession('s1')
    expect(session.getSessionCwd()).toBe('/Users/dev/project')

    // Canonical relative file address matches DSH ui-chat and dsh-better-sidebar editor deduplication
    expect(session.openSessionFile('src/worker.py', 18)).toEqual({ ok: true })
    expect(openResource).toHaveBeenCalledWith('dsh-resource://file/session/s1/src/worker.py', {
      params: { line: 18 },
    })
  })

  it('auto-falls back to ctx.betterSidebar when native sidebarRight is absent and routes code-comment openFile with lineEnd', () => {
    const openTab = vi.fn()
    const closeTab = vi.fn()
    const activateTab = vi.fn()
    const updateTab = vi.fn()
    const openFile = vi.fn()
    const bs: BetterSidebarServiceLike = {
      version: '0.33.0',
      features: ['openFile', 'targetedOpen'],
      registerTab: vi.fn(() => () => {}),
      openTab,
      closeTab,
      activateTab,
      updateTab,
      isTabEnabled: () => true,
      openFile,
    }
    const sessions: SessionsServiceLike = {
      list: {
        getSnapshot: () => ({ byId: { s1: { cwd: '/repo' } } }),
        subscribe: () => () => {},
      },
    }

    const bridge = createDshServiceBridge(createMockContext(undefined, sessions, bs).ctx)
    const snap = bridge.getAvailabilitySnapshot()
    expect(snap).toEqual({
      sidebar: true,
      nativeSidebar: false,
      betterSidebarBottom: true,
      betterSidebarWindow: false,
      fileOpen: true,
      workspaceFiles: false,
    })

    const session = bridge.forSession('s1')
    expect(session.isSidebarAvailable()).toBe(true)
    expect(session.canOpenSessionFile?.()).toBe(true)

    // Default 'sidebar' preference auto-falls back to Better Sidebar bottom/fallback tab
    expect(session.openSidebarPreview('p1', { title: 'Queue Sim' })).toEqual({
      ok: true,
      carrier: 'bottom',
      tabId: buildBetterSidebarPreviewTabId('p1'),
    })
    expect(openTab).toHaveBeenCalledWith(
      {
        type: SIDEBAR_PREVIEW_BOTTOM_TAB_TYPE,
        id: buildBetterSidebarPreviewTabId('p1'),
        title: 'Queue Sim',
        target: 'bottom',
        reveal: true,
        meta: { previewId: 'p1' },
      },
      { sessionId: 's1', cwd: '/repo' },
    )

    // Focus on bottom workbench re-invokes openTab(..., { reveal: true }) to expand a collapsed panel
    session.updatePreviewTitle?.('p1', buildBetterSidebarPreviewTabId('p1'), 'bottom', 'Updated Sim')
    expect(updateTab).toHaveBeenCalledWith(
      buildBetterSidebarPreviewTabId('p1'),
      { title: 'Updated Sim' },
      's1',
    )

    session.focusSidebarTab(buildBetterSidebarPreviewTabId('p1'), 'bottom', 'p1')
    expect(openTab).toHaveBeenLastCalledWith(
      {
        type: SIDEBAR_PREVIEW_BOTTOM_TAB_TYPE,
        id: buildBetterSidebarPreviewTabId('p1'),
        title: 'Updated Sim',
        target: 'bottom',
        reveal: true,
        meta: { previewId: 'p1' },
      },
      { sessionId: 's1', cwd: '/repo' },
    )
    expect(activateTab).not.toHaveBeenCalled()

    session.closeSidebarTab(buildBetterSidebarPreviewTabId('p1'), 'bottom', 'p1')
    expect(closeTab).toHaveBeenCalledWith(buildBetterSidebarPreviewTabId('p1'), { sessionId: 's1' })

    // code-comment resolves against session cwd so armLineEnd and EditorHost's peekLineTarget match `/repo/src/worker.py#18`
    expect(session.openSessionFile('src/worker.py', 18, 21)).toEqual({ ok: true })
    expect(openFile).toHaveBeenCalledWith(
      { sessionId: 's1', cwd: '/repo' },
      '/repo/src/worker.py',
      undefined,
      {
        line: 18,
        lineEnd: 21,
      },
    )
  })

  it('supports Better Sidebar bottom workbench, v0.35+ floating windows, editor-disabled fallback, and clean disposal', () => {
    const openResource = vi.fn()
    const sr: ISidebarRight = {
      mounted: { getSnapshot: () => 's1', subscribe: () => () => {} },
      openResource,
      close: vi.fn(),
    }

    let editorEnabled = true
    const handleFocus = vi.fn()
    const handleClose = vi.fn()
    const handleUpdate = vi.fn()
    const openWindow = vi.fn(
      (opts: { id: string; onClose?: () => void }): BetterSidebarWindowHandle => ({
        id: opts.id,
        focus: handleFocus,
        close: handleClose,
        update: handleUpdate,
      }),
    )
    const openTab = vi.fn()
    const closeTab = vi.fn()
    const openFile = vi.fn()

    const bs: BetterSidebarServiceLike = {
      version: '0.35.1',
      features: ['openFile', 'windowHost'],
      registerTab: vi.fn(() => () => {}),
      openTab,
      closeTab,
      isTabEnabled: (id) => (id === 'editor' ? editorEnabled : true),
      openFile,
      windows: { open: openWindow },
    }

    const { ctx, disposeBetterSidebar } = createMockContext(sr, undefined, bs)
    const bridge = createDshServiceBridge(ctx)
    expect(bridge.getAvailabilitySnapshot()).toMatchObject({
      sidebar: true,
      nativeSidebar: true,
      betterSidebarBottom: true,
      betterSidebarWindow: true,
      fileOpen: true,
    })

    const session = bridge.forSession('s1')

    // Explicit floating window surface uses windows.open with dockable: false (prevents iframe reload on dock)
    const winRes = session.openSidebarPreview('w1', {
      preferredSurface: 'window',
      title: 'Wire Sim',
      renderWindowContent: () => null,
    })
    expect(winRes).toEqual({ ok: true, carrier: 'window', tabId: 'w1' })
    expect(openWindow).toHaveBeenCalledTimes(1)
    expect(openWindow).toHaveBeenCalledWith(
      expect.objectContaining({
        id: buildBetterSidebarPreviewTabId('w1'),
        sessionId: 's1',
        surface: 'floating',
        dockable: false,
      }),
    )
    expect(openResource).not.toHaveBeenCalled()

    session.focusSidebarTab('w1', 'window', 'w1')
    expect(handleFocus).toHaveBeenCalledTimes(1)

    session.updatePreviewTitle?.('w1', 'w1', 'window', 'Wire Sim v2')
    expect(handleUpdate).toHaveBeenCalledWith({ title: 'Wire Sim v2' })

    // Explicit bottom workbench surface uses betterSidebar.openTab(target: 'bottom')
    const botRes = session.openSidebarPreview('b1', {
      preferredSurface: 'bottom',
      title: 'Bottom Sim',
    })
    expect(botRes).toEqual({
      ok: true,
      carrier: 'bottom',
      tabId: buildBetterSidebarPreviewTabId('b1'),
    })
    expect(openTab).toHaveBeenCalledTimes(1)

    // When user disables 'editor' in Better Sidebar, openSessionFile falls back to native sidebarRight.openResource
    editorEnabled = false
    expect(session.openSessionFile('src/worker.py', 5, 8)).toEqual({ ok: true })
    expect(openFile).not.toHaveBeenCalled()
    expect(openResource).toHaveBeenCalledWith('dsh-resource://file/session/s1/src/worker.py', {
      params: { line: 5 },
    })

    // Disposing betterSidebar closes active floating window handles and updates availability
    disposeBetterSidebar()
    expect(handleClose).toHaveBeenCalledTimes(1)
    expect(bridge.getAvailabilitySnapshot().betterSidebarWindow).toBe(false)
    expect(bridge.getAvailabilitySnapshot().betterSidebarBottom).toBe(false)
    expect(bridge.getAvailabilitySnapshot().nativeSidebar).toBe(true)
  })

  it('releases native sidebar ownership independently of mounted body via registerCloseHandler and openTabs reconciliation', () => {
    const coordinator = createPreviewCoordinator()
    const parsedFixture: ParsedEmbedHtml = {
      title: 'Sim',
      headInnerHtml: '',
      bodyAttrs: [],
      bodyInnerHtml: '<p>ok</p>',
    }

    let closeHandler:
      | ((sessionId: string, tab: { readonly id: string; readonly kind: string; readonly contentId: string }) => void)
      | null = null
    const openTabsListeners = new Set<() => void>()
    let currentOpenTabs: SidebarRightOpenTabRecord[] = []

    const sr: ISidebarRight = {
      mounted: { getSnapshot: () => 's1', subscribe: () => () => {} },
      openTabs: {
        getSnapshot: () => currentOpenTabs,
        subscribe: (listener) => {
          openTabsListeners.add(listener)
          return () => openTabsListeners.delete(listener)
        },
      },
      registerCloseHandler: (kind, handler) => {
        if (kind === SIDEBAR_PREVIEW_TAB_KIND) closeHandler = handler
        return () => {
          closeHandler = null
        }
      },
      openResource: vi.fn(),
      close: vi.fn(),
    }

    const emitOpenTabs = (next: SidebarRightOpenTabRecord[]) => {
      currentOpenTabs = next
      for (const listener of openTabsListeners) listener()
    }

    createDshServiceBridge(createMockContext(sr).ctx, {
      onNativeTabClose: (closedSessionId, tabId, contentId) => {
        coordinator.releaseByNativeTab(
          closedSessionId,
          tabId,
          parseSidebarPreviewIdFromAddress(contentId),
        )
      },
      onNativeOpenTabsSync: (tabs) => {
        coordinator.reconcileNativeOpenTabs(tabs, parseSidebarPreviewIdFromAddress)
      },
    })

    expect(closeHandler).not.toBeNull()

    // Case 1: Inactive tab closed via registerCloseHandler (body never mounted / unmounted)
    const claimed1 = coordinator.claimSidebar(
      {
        seatId: 'seat-1',
        sessionId: 's1',
        title: 'Sim 1',
        sourceKind: 'inline',
        rawCode: '<p>ok</p>',
        parsed: parsedFixture,
      },
      () => ({ carrier: 'sidebar' }),
    )
    expect(claimed1.ok).toBe(true)
    if (!claimed1.ok) return
    const addr1 = buildSidebarPreviewResourceAddress(claimed1.entry.previewId)
    emitOpenTabs([
      { sessionId: 's1', tabId: 'tab-1', kind: SIDEBAR_PREVIEW_TAB_KIND, contentId: addr1 },
    ])
    expect(coordinator.getBySeatId('seat-1')?.tabId).toBe('tab-1')

    closeHandler!('s1', { id: 'tab-1', kind: SIDEBAR_PREVIEW_TAB_KIND, contentId: addr1 })
    expect(coordinator.getBySeatId('seat-1')).toBeUndefined()

    // Case 2: Tab disappears from openTabs without registerCloseHandler firing (e.g. undo)
    const claimed2 = coordinator.claimSidebar(
      {
        seatId: 'seat-2',
        sessionId: 's1',
        title: 'Sim 2',
        sourceKind: 'inline',
        rawCode: '<p>ok</p>',
        parsed: parsedFixture,
      },
      () => ({ carrier: 'sidebar' }),
    )
    expect(claimed2.ok).toBe(true)
    if (!claimed2.ok) return
    const addr2 = buildSidebarPreviewResourceAddress(claimed2.entry.previewId)
    emitOpenTabs([
      { sessionId: 's1', tabId: 'tab-2', kind: SIDEBAR_PREVIEW_TAB_KIND, contentId: addr2 },
    ])
    expect(coordinator.getBySeatId('seat-2')?.tabId).toBe('tab-2')

    emitOpenTabs([])
    expect(coordinator.getBySeatId('seat-2')).toBeUndefined()
  })

  it('matches Better Sidebar armLineEnd and EditorHost peekLineTarget key on POSIX and Windows cwds', () => {
    const armed = new Map<string, { readonly end?: number }>()
    const openResourceAddresses: string[] = []

    // Exact replica of Better Sidebar's openFile -> armLineEnd + fileAddressFor -> fileParamsOf -> peekLineTarget
    const runCase = (cwd: string, relPath: string, expectedEditorPath: string) => {
      armed.clear()
      openResourceAddresses.length = 0

      const bs: BetterSidebarServiceLike = {
        version: '0.35.1',
        features: ['openFile'],
        registerTab: () => () => {},
        openTab: () => {},
        closeTab: () => {},
        isTabEnabled: () => true,
        openFile: (scope, path, _title, opts) => {
          if (opts?.line !== undefined) {
            armed.set(`${path}#${opts.line}`, { end: opts.lineEnd })
          }
          // Better Sidebar's fileAddressFor strips cwd back to session-relative address
          const normPath = path.replace(/\\/g, '/')
          const normCwd = (scope.cwd ?? '').replace(/\\/g, '/').replace(/\/+$/, '')
          const rel = normPath.startsWith(`${normCwd}/`) ? normPath.slice(normCwd.length + 1) : normPath
          openResourceAddresses.push(`dsh-resource://file/session/${scope.sessionId}/${rel}`)
        },
      }
      const sessions: SessionsServiceLike = {
        list: {
          getSnapshot: () => ({ byId: { s1: { cwd } } }),
          subscribe: () => () => {},
        },
      }

      const bridge = createDshServiceBridge(createMockContext(undefined, sessions, bs).ctx)
      expect(bridge.forSession('s1').openSessionFile(relPath, 18, 21)).toEqual({ ok: true })

      // Canonical session-relative tab address preserved for deduplication
      expect(openResourceAddresses).toEqual([`dsh-resource://file/session/s1/${relPath}`])
      // EditorHost looks up `${resolvedEditorPath}#18` and finds end: 21!
      expect(armed.get(`${expectedEditorPath}#18`)).toEqual({ end: 21 })
    }

    runCase('/repo', 'src/worker.py', '/repo/src/worker.py')
    runCase('C:\\repo', 'src/worker.py', 'C:\\repo\\src\\worker.py')
  })
})
