// @vitest-environment jsdom
import { act, StrictMode } from 'react'
import { preferencesRoot } from './preferences-root.tsx'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { DshServiceBridge, SessionServices } from '../src/client/dsh-services.ts'
import { createDshServiceBridge } from '../src/client/dsh-services.ts'
import {
  EMBED_HTML_CHANNEL,
  MAX_EXPORT_CSS_BYTES,
  validateFrameMessage,
} from '../src/client/embed-html/bridge.ts'
import {
  ALLOWED_TAILWIND_SCRIPT_URL,
  buildSandboxSrcdoc,
  buildStandaloneDownloadHtml,
  sanitizeExportedStyleText,
} from '../src/client/embed-html/document.ts'
import { EmbedHtmlBlock } from '../src/client/embed-html/EmbedHtmlBlock.tsx'
import { createPreviewCoordinator } from '../src/client/embed-html/preview-coordinator.ts'
import {
  BetterSidebarPreviewTabBody,
  BetterSidebarPreviewWindowBody,
} from '../src/client/embed-html/SidebarPreviewTab.tsx'
import {
  assessLoadedFileProvenance,
  assessPreReadProvenance,
} from '../src/client/embed-html/provenance.ts'
import { readEmbedTheme } from '../src/client/embed-html/theme.ts'
import { validateEmbedHtmlPayload } from '../src/client/embed-html/validate.ts'
import { createPreferences, PREFERENCES_STORAGE_KEY } from '../src/client/preferences.ts'
import { SettingsSection } from '../src/client/ui/SettingsSection.tsx'
import { DARK_THEME, LIGHT_THEME } from './test-themes.ts'
import type { ChatSnapshotView, DshCordisContext, UseChatHook } from '../src/types/dsh.d.ts'

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const SAMPLE_HTML = '<!DOCTYPE html><html><head><title>Queue Sim</title></head><body><div id="q">4</div></body></html>'

function createMemoryStorage(): Storage {
  const store = new Map<string, string>()
  return {
    get length() {
      return store.size
    },
    clear() {
      store.clear()
    },
    getItem(key: string) {
      return store.has(key) ? store.get(key)! : null
    },
    key(index: number) {
      return Array.from(store.keys())[index] ?? null
    },
    removeItem(key: string) {
      store.delete(key)
    },
    setItem(key: string, value: string) {
      store.set(key, String(value))
    },
  }
}

describe('Sidebar ownership, hybrid provenance, and offline Tailwind export (SIDE-1, SIDE-2)', () => {
  let container: HTMLDivElement | null = null
  let root: ReturnType<typeof preferencesRoot> | null = null

  let prefs: ReturnType<typeof createPreferences>
  beforeEach(() => {
    prefs = createPreferences()
    Object.defineProperty(window, 'localStorage', {
      configurable: true,
      writable: true,
      value: createMemoryStorage(),
    })
  })

  afterEach(() => {
    if (root) {
      act(() => root!.unmount())
      root = null
    }
    prefs.dispose()
    container?.remove()
    container = null
    vi.useRealTimers()
  })

  it('hardens offline download style sanitization against case-insensitive </STYLE > breakouts and strips Tailwind CDN', () => {
    const hostileCss = '.p-4{padding:1rem}</STYLE ><script>alert(1)</script><!--x-->'
    const sanitized = sanitizeExportedStyleText(hostileCss)
    expect(sanitized.toLowerCase()).not.toContain('</style')
    expect(sanitized).not.toContain('<!--')
    expect(sanitized).not.toContain('-->')

    const twHtml = `<!DOCTYPE html><html><head><script src="${ALLOWED_TAILWIND_SCRIPT_URL}"></script></head><body class="p-4">Hi</body></html>`
    const parsed = validateEmbedHtmlPayload(twHtml)
    expect(parsed.ok).toBe(true)
    if (!parsed.ok) return

    // Authored styles alone without tailwindCaptured=true MUST NOT strip Tailwind CDN or tighten CSP!
    const authoredOnly = buildStandaloneDownloadHtml(parsed.parsed, {
      capturedCss: '.custom{color:red}',
      tailwindCaptured: false,
    })
    expect(authoredOnly).toContain(ALLOWED_TAILWIND_SCRIPT_URL)

    // Positive tailwindCaptured=true strips Tailwind CDN, tightens CSP, and inlines styles
    const offline = buildStandaloneDownloadHtml(parsed.parsed, {
      capturedCss: '/*! tailwindcss v4 */ :root{--tw-border-spacing-x:0}.p-4{padding:1rem}',
      tailwindCaptured: true,
    })
    expect(offline).toContain('data-bmd-exported-styles="true"')
    expect(offline).toContain('.p-4{padding:1rem}')
    expect(offline).not.toContain(ALLOWED_TAILWIND_SCRIPT_URL)
    expect(offline).toContain('prefers-color-scheme: dark')
    expect(offline).toContain('themechange')

    // Bridge script excludes #__bmd_theme_style__ and authored styles, and tracks Tailwind script load/error
    const srcdoc = buildSandboxSrcdoc(parsed.parsed, readEmbedTheme(DARK_THEME), 'tok-1', 'http://127.0.0.1', {
      surface: 'sidebar',
    })
    expect(srcdoc).toContain("el.id === '__bmd_theme_style__'")
    expect(srcdoc).toContain("el.hasAttribute('data-bmd-authored-style')")
    expect(srcdoc).toContain('tailwindScriptLoaded')
    expect(srcdoc).toContain('background: var(--background)')
  })

  it('validates frame-to-host styles messages strictly and rejects oversized or invalid schemas', () => {
    const fakeWin = {} as MessageEventSource
    const okMsg = validateFrameMessage(
      {
        source: fakeWin,
        origin: 'null',
        data: {
          channel: EMBED_HTML_CHANNEL,
          direction: 'frame-to-host',
          token: 'tok-1',
          type: 'styles',
          requestId: 'req-1',
          css: '.a{color:red}',
          tailwindCaptured: true,
        },
      },
      fakeWin,
      'tok-1',
    )
    expect(okMsg?.type).toBe('styles')
    if (okMsg?.type === 'styles') {
      expect(okMsg.tailwindCaptured).toBe(true)
    }

    // Omitted tailwindCaptured defaults to false; non-boolean tailwindCaptured is rejected
    const omittedFlag = validateFrameMessage(
      {
        source: fakeWin,
        origin: 'null',
        data: {
          channel: EMBED_HTML_CHANNEL,
          direction: 'frame-to-host',
          token: 'tok-1',
          type: 'styles',
          requestId: 'req-1',
          css: '.a{color:red}',
        },
      },
      fakeWin,
      'tok-1',
    )
    expect(omittedFlag?.type === 'styles' && omittedFlag.tailwindCaptured).toBe(false)

    expect(
      validateFrameMessage(
        {
          source: fakeWin,
          origin: 'null',
          data: {
            channel: EMBED_HTML_CHANNEL,
            direction: 'frame-to-host',
            token: 'tok-1',
            type: 'styles',
            requestId: 'req-1',
            css: '.a{}',
            tailwindCaptured: 'yes',
          },
        },
        fakeWin,
        'tok-1',
      ),
    ).toBeNull()

    // Wrong origin, missing requestId, oversized CSS rejected
    expect(
      validateFrameMessage(
        {
          source: fakeWin,
          origin: 'http://127.0.0.1',
          data: {
            channel: EMBED_HTML_CHANNEL,
            direction: 'frame-to-host',
            token: 'tok-1',
            type: 'styles',
            requestId: 'req-1',
            css: '.a{}',
          },
        },
        fakeWin,
        'tok-1',
      ),
    ).toBeNull()

    expect(
      validateFrameMessage(
        {
          source: fakeWin,
          origin: 'null',
          data: {
            channel: EMBED_HTML_CHANNEL,
            direction: 'frame-to-host',
            token: 'tok-1',
            type: 'styles',
            requestId: 'req-1',
            css: 'a'.repeat(MAX_EXPORT_CSS_BYTES + 10),
          },
        },
        fakeWin,
        'tok-1',
      ),
    ).toBeNull()
  })

  it('assesses file provenance strictly using DSH node.data.root ToolResultNode shape (including PartialArguments & subCalls)', () => {
    const makeChat = (opts: {
      settledOk: boolean
      content: string
      unsettled?: boolean
    }): ChatSnapshotView => {
      const map = new Map<string, ReturnType<ChatSnapshotView['nodes']['get']>>()
      const argsRaw = JSON.stringify({ path: 'demos/queue.html', content: opts.content })
      map.set('n1', {
        kind: 'assistant-step',
        data: {
          status: 'settled',
          blocks: [
            {
              kind: 'tool-call',
              callId: 'c1',
              name: 'Write',
              argsRaw,
            },
          ],
        },
      })
      map.set('n2', {
        kind: 'tool-call',
        data: {
          root: opts.unsettled
            ? {
                phase: 'start',
                callId: 'c1',
                name: 'Write',
                argsRaw,
                subCalls: [],
              }
            : {
                kind: 'tool-result',
                callId: 'c1',
                name: 'Write',
                call: { name: 'Write', argsRaw },
                isError: !opts.settledOk,
                subCalls: [],
              },
        },
      })
      return { order: ['n1', 'n2'], nodes: { get: (k) => map.get(k) } }
    }

    const okChat = makeChat({ settledOk: true, content: SAMPLE_HTML })
    // Pre-read MUST NOT claim 'verified' before reading current contents from disk
    expect(assessPreReadProvenance(okChat, '/ws', 'demos/queue.html').status).toBe('session-written')

    const verified = assessLoadedFileProvenance(okChat, '/ws', 'demos/queue.html', SAMPLE_HTML, 'v1')
    expect(verified.status).toBe('verified')

    // Modified on disk after Write tool ran (including same-length single-character change)
    const modifiedVsWrite = assessLoadedFileProvenance(
      okChat,
      '/ws',
      'demos/queue.html',
      SAMPLE_HTML.replace('Queue Sim', 'Queue S1m'),
      'v2',
    )
    expect(modifiedVsWrite.status).toBe('modified')

    // Modified vs previous preview baseline (exact content comparison)
    const modifiedVsPrev = assessLoadedFileProvenance(
      null,
      '/ws',
      'demos/queue.html',
      SAMPLE_HTML + '<!-- edit -->',
      'v2',
      { version: 'v1', content: SAMPLE_HTML },
    )
    expect(modifiedVsPrev.status).toBe('modified')

    // Failed write tool call never verifies
    const failedChat = makeChat({ settledOk: false, content: SAMPLE_HTML })
    expect(assessLoadedFileProvenance(failedChat, '/ws', 'demos/queue.html', SAMPLE_HTML, 'v1').status).toBe(
      'unverified',
    )

    // Unsettled (running phase='start') write never verifies
    const runningChat = makeChat({ settledOk: true, content: SAMPLE_HTML, unsettled: true })
    expect(assessPreReadProvenance(runningChat, '/ws', 'demos/queue.html').status).toBe('unverified')
    expect(assessLoadedFileProvenance(runningChat, '/ws', 'demos/queue.html', SAMPLE_HTML, 'v1').status).toBe(
      'unverified',
    )

    // Supports PartialArguments-like args.text(key) & nested subCalls even when call head is null
    const nestedMap = new Map<string, ReturnType<ChatSnapshotView['nodes']['get']>>()
    nestedMap.set('t1', {
      kind: 'tool-call',
      data: {
        root: {
          kind: 'tool-result',
          callId: 'parent-1',
          name: 'ptc',
          isError: false,
          subCalls: [
            {
              kind: 'tool-result',
              callId: 'child-1',
              name: 'write_file',
              call: null,
              args: {
                text: (key: string) =>
                  key === 'path' ? '/ws/demos/queue.html' : key === 'content' ? SAMPLE_HTML : undefined,
              },
              isError: false,
              subCalls: [],
            },
          ],
        },
      },
    })
    const nestedChat: ChatSnapshotView = { order: ['t1'], nodes: { get: (k) => nestedMap.get(k) } }
    expect(assessLoadedFileProvenance(nestedChat, '/ws', 'demos/queue.html', SAMPLE_HTML, 'v1').status).toBe(
      'verified',
    )
  })

  it('enforces single-live-instance sidebar ownership, rolls back failed opens, and releases on seat change/dispose', () => {
    const coordinator = createPreviewCoordinator()
    const parsed = validateEmbedHtmlPayload(SAMPLE_HTML)
    expect(parsed.ok).toBe(true)
    if (!parsed.ok) return

    const closedTabs: string[] = []

    // Failed open rolls back cleanly
    const failed = coordinator.claimSidebar(
      {
        seatId: 'seat-1',
        sessionId: 's1',
        title: 'Queue',
        sourceKind: 'inline',
        rawCode: SAMPLE_HTML,
        parsed: parsed.parsed,
      },
      () => {
        throw new Error('sidebar missing')
      },
    )
    expect(failed.ok).toBe(false)
    expect(coordinator.getBySeatId('seat-1')).toBeUndefined()

    // Successful claim + bindTabId + disposeAll closes bound tab
    const opened: string[] = []
    const claimed = coordinator.claimSidebar(
      {
        seatId: 'seat-1',
        sessionId: 's1',
        title: 'Queue',
        sourceKind: 'inline',
        rawCode: SAMPLE_HTML,
        parsed: parsed.parsed,
      },
      (previewId) => {
        opened.push(previewId)
      },
    )
    expect(claimed.ok).toBe(true)
    if (!claimed.ok) return
    expect(opened).toEqual([claimed.entry.previewId])
    coordinator.bindTabId(claimed.entry.previewId, 'tab-42')
    expect(coordinator.getBySeatId('seat-1')?.tabId).toBe('tab-42')

    // Immutable cached snapshot reference stays stable between emits
    const snapA = coordinator.getSnapshot()
    const snapB = coordinator.getSnapshot()
    expect(snapA).toBe(snapB)

    coordinator.disposeAll((id) => closedTabs.push(id))
    expect(closedTabs).toEqual(['tab-42'])
    expect(coordinator.getBySeatId('seat-1')).toBeUndefined()
  })

  it('SIDE-1 & SIDE-2 component flow: file: blocks never auto-run, warn on modified bytes, and hand off single live instance to sidebar', async () => {
    const coordinator = createPreviewCoordinator()
    const openedPreviewIds: string[] = []
    const closedTabIds: string[] = []
    let diskText = SAMPLE_HTML
    let diskVersion = 'v1'

    const mockServices: SessionServices = {
      sessionId: 's1',
      isSidebarAvailable: () => true,
      isWorkspaceFilesAvailable: () => true,
      getSessionCwd: () => '/ws',
      openSidebarPreview: (previewId) => {
        openedPreviewIds.push(previewId)
        return { ok: true }
      },
      closeSidebarTab: (tabId) => {
        closedTabIds.push(tabId)
      },
      focusSidebarTab: () => {},
      isSidebarFullscreen: () => false,
      setSidebarFullscreen: () => true,
      openSessionFile: () => ({ ok: true }),
      readSessionHtmlFile: vi.fn(async (path: string) => ({
        ok: true as const,
        text: diskText,
        version: diskVersion,
        absolutePath: `/ws/${path}`,
        byteLength: diskText.length,
      })),
    }

    // Chat snapshot has Write tool matching v1 bytes using real DSH node.data.root shape
    const chatMap = new Map<string, ReturnType<ChatSnapshotView['nodes']['get']>>()
    const writeArgsRaw = JSON.stringify({ path: 'demos/queue.html', content: SAMPLE_HTML })
    chatMap.set('n1', {
      kind: 'assistant-step',
      data: {
        status: 'settled',
        blocks: [
          {
            kind: 'tool-call',
            callId: 'c1',
            name: 'Write',
            argsRaw: writeArgsRaw,
          },
        ],
      },
    })
    chatMap.set('n2', {
      kind: 'tool-call',
      data: {
        root: {
          kind: 'tool-result',
          callId: 'c1',
          name: 'Write',
          call: { name: 'Write', argsRaw: writeArgsRaw },
          isError: false,
          subCalls: [],
        },
      },
    })
    const stableChatSnap: ChatSnapshotView = {
      order: ['n1', 'n2'],
      nodes: { get: (k) => chatMap.get(k) },
    }
    const useChat = <T,>(sel: (s: ChatSnapshotView) => T) => sel(stableChatSnap)

    container = document.createElement('div')
    document.body.appendChild(container)
    root = preferencesRoot(container, () => prefs)

    // Even with autoRunOverride=true, file-backed embed-html MUST NOT auto-run or call readSessionHtmlFile!
    const renderFile = (code: string, streaming: boolean, meta?: string) => {
      act(() => {
        root!.render(
          <StrictMode>
            <EmbedHtmlBlock
              lang="embed-html"
              meta={meta}
              code={code}
              streaming={streaming}
              sessionId="s1"
              autoRunOverride={true}
              themeOverride={LIGHT_THEME}
              useChat={useChat}
              sessionServices={mockServices}
              previewCoordinator={coordinator}
            />
          </StrictMode>,
        )
      })
    }
    vi.useFakeTimers()
    for (const code of ['file: demos/queue.html', 'title: Test\nfile: demos/queue.html\n<html><b>Hi</b></html>']) {
      renderFile(code, true)
      act(() => { vi.advanceTimersByTime(1000) })
      expect(container.querySelector('iframe')).toBeNull()
      expect(mockServices.readSessionHtmlFile).not.toHaveBeenCalled()
      expect(openedPreviewIds).toHaveLength(0)
    }
    vi.useRealTimers()
    renderFile('file: demos/queue.html', false, 'placement=sidebar title="Queue growth"')

    expect(container.querySelector('iframe')).toBeNull()
    expect(mockServices.readSessionHtmlFile).not.toHaveBeenCalled()
    expect(container.querySelector('[data-bmd-action="open-preview"]')).not.toBeNull()
    // Pre-read badge MUST NOT claim 'verified' before reading disk contents
    expect(container.querySelector('[data-bmd-file-placeholder="true"]')?.getAttribute('data-bmd-provenance')).toBe(
      'session-written',
    )
    expect(container.textContent).toContain('Written in this session (verifies on open)')
    expect(container.textContent).not.toContain('Verified session file')

    // Now simulate file edited on disk before clicking Open preview -> MUST pause for Confirm & Run!
    diskText = SAMPLE_HTML.replace('4', '999')
    diskVersion = 'v2'

    await act(async () => {
      ;(container!.querySelector('[data-bmd-action="open-preview"]') as HTMLButtonElement).click()
    })

    expect(openedPreviewIds).toHaveLength(0)
    expect(container.querySelector('iframe')).toBeNull()
    expect(container.querySelector('[data-bmd-action="confirm-file"]')).not.toBeNull()

    // Explicit Confirm & Run opens in right sidebar with 0 inline iframes
    await act(async () => {
      ;(container!.querySelector('[data-bmd-action="confirm-file"]') as HTMLButtonElement).click()
    })

    expect(openedPreviewIds).toHaveLength(1)
    expect(container.querySelector('iframe')).toBeNull()
    expect(container.textContent).toContain('Viewing in right sidebar')

    // Regression #4: Closing the modified-file sidebar tab MUST return to Idle (NOT Confirm & Run)
    // and reopening MUST re-read fresh bytes from disk instead of executing cached bytes!
    await act(async () => {
      coordinator.releaseByPreviewId(openedPreviewIds[0]!)
    })
    expect(container.querySelector('[data-bmd-action="confirm-file"]')).toBeNull()
    expect(container.querySelector('[data-bmd-action="open-preview"]')).not.toBeNull()

    const readsBeforeReopen = (mockServices.readSessionHtmlFile as ReturnType<typeof vi.fn>).mock.calls.length
    diskText = SAMPLE_HTML.replace('4', '1000')
    diskVersion = 'v3'
    await act(async () => {
      ;(container!.querySelector('[data-bmd-action="open-preview"]') as HTMLButtonElement).click()
    })
    expect((mockServices.readSessionHtmlFile as ReturnType<typeof vi.fn>).mock.calls.length).toBe(
      readsBeforeReopen + 1,
    )
    expect(container.querySelector('[data-bmd-action="confirm-file"]')).not.toBeNull()
    await act(async () => {
      ;(container!.querySelector('[data-bmd-action="confirm-file"]') as HTMLButtonElement).click()
    })
    expect(openedPreviewIds).toHaveLength(2)

    // Return inline closes sidebar and mounts single inline iframe
    const entry = coordinator.getByPreviewId(openedPreviewIds[1]!)
    expect(entry).toBeDefined()
    act(() => {
      coordinator.bindTabId(openedPreviewIds[1]!, 'tab-9')
    })

    await act(async () => {
      ;(container!.querySelector('[data-bmd-action="return-inline"]') as HTMLButtonElement).click()
    })

    expect(closedTabIds).toEqual(['tab-9'])
    expect(container.querySelectorAll('iframe')).toHaveLength(1)

    // Move back to sidebar, then trigger Return inline from the sidebar toolbar (requestReturnInline) -> must auto-mount inline!
    await act(async () => {
      ;(container!.querySelector('[data-bmd-action="open-sidebar"]') as HTMLButtonElement).click()
    })
    expect(container.querySelectorAll('iframe')).toHaveLength(0)
    const thirdPreviewId = openedPreviewIds[2]!
    act(() => {
      coordinator.bindTabId(thirdPreviewId, 'tab-10')
    })

    await act(async () => {
      coordinator.requestReturnInline(thirdPreviewId, (id) => closedTabIds.push(id))
    })
    expect(closedTabIds).toEqual(['tab-9', 'tab-10'])
    expect(container.querySelectorAll('iframe')).toHaveLength(1)
  })

  it('Regression #2 & #3: requires Confirm & Run for unverified files and never remounts stale bytes on Retry during pending or failed re-read', async () => {
    const coordinator = createPreviewCoordinator()
    let pendingResolve:
      | ((res: Awaited<ReturnType<SessionServices['readSessionHtmlFile']>>) => void)
      | null = null
    let readMode: 'ok' | 'pending-fail' = 'ok'

    const mockServices: SessionServices = {
      sessionId: 's1',
      isSidebarAvailable: () => false,
      isWorkspaceFilesAvailable: () => true,
      getSessionCwd: () => '/ws',
      openSidebarPreview: () => ({ ok: false, reason: 'unavailable' }),
      closeSidebarTab: () => {},
      focusSidebarTab: () => {},
      isSidebarFullscreen: () => false,
      setSidebarFullscreen: () => false,
      openSessionFile: () => ({ ok: true }),
      readSessionHtmlFile: vi.fn(
        async (path: string): Promise<Awaited<ReturnType<SessionServices['readSessionHtmlFile']>>> => {
          if (readMode === 'pending-fail') {
            return await new Promise<Awaited<ReturnType<SessionServices['readSessionHtmlFile']>>>(
              (resolve) => {
                pendingResolve = resolve
              },
            )
          }
          return {
            ok: true as const,
            text: SAMPLE_HTML,
            version: 'v1',
            absolutePath: `/ws/${path}`,
            byteLength: SAMPLE_HTML.length,
          }
        },
      ),
    }

    container = document.createElement('div')
    document.body.appendChild(container)
    root = preferencesRoot(container, () => prefs)

    // No Write tool in chat -> file is 'unverified'
    act(() => {
      root!.render(
        <StrictMode>
          <EmbedHtmlBlock
            lang="embed-html"
            meta='placement=inline title="Unverified Demo"'
            code="file: demos/unverified.html"
            streaming={false}
            sessionId="s1"
            themeOverride={LIGHT_THEME}
            handshakeTimeoutMs={50}
            sessionServices={mockServices}
            previewCoordinator={coordinator}
          />
        </StrictMode>,
      )
    })

    // Initial click loads file, MUST pause at Confirm & Run (0 iframes) for unverified content!
    await act(async () => {
      ;(container!.querySelector('[data-bmd-action="run"]') as HTMLButtonElement).click()
    })
    expect(container.querySelector('iframe')).toBeNull()
    expect(container.querySelector('[data-bmd-action="confirm-file"]')).not.toBeNull()
    expect(container.querySelector('[data-bmd-file-placeholder="true"]')?.getAttribute('data-bmd-provenance')).toBe(
      'unverified',
    )

    // Clicking Confirm & Run mounts the inline iframe
    await act(async () => {
      ;(container!.querySelector('[data-bmd-action="confirm-file"]') as HTMLButtonElement).click()
    })
    const iframe = container.querySelector('iframe') as HTMLIFrameElement
    expect(iframe).not.toBeNull()

    // Trigger fatal error via second-load teardown (simulates crashed/navigated widget)
    await act(async () => {
      iframe.dispatchEvent(new Event('load'))
      iframe.dispatchEvent(new Event('load'))
    })
    expect(container.querySelector('iframe')).toBeNull()
    expect(container.querySelector('[data-bmd-action="retry"]')).not.toBeNull()

    // Now switch readSessionHtmlFile to pending-then-fail and click Retry:
    // MUST NOT remount stale iframe while read is in flight, AND MUST NOT remount after read fails!
    readMode = 'pending-fail'
    await act(async () => {
      ;(container!.querySelector('[data-bmd-action="retry"]') as HTMLButtonElement).click()
    })
    expect(container.querySelector('iframe')).toBeNull()
    expect(pendingResolve).not.toBeNull()

    await act(async () => {
      pendingResolve!({ ok: false, reason: 'File was deleted on disk.' })
      await Promise.resolve()
    })
    expect(container.querySelector('iframe')).toBeNull()
    expect(container.textContent).toContain('File was deleted on disk.')
  })

  it('does not subscribe to useChat for inline embed-html blocks', () => {
    const onUseChatCall = vi.fn()
    const useChat: UseChatHook = (sel) => {
      onUseChatCall()
      return sel({ order: [], nodes: { get: () => undefined } })
    }

    container = document.createElement('div')
    document.body.appendChild(container)
    root = preferencesRoot(container, () => prefs)

    act(() => {
      root!.render(
        <StrictMode>
          <EmbedHtmlBlock
            lang="embed-html"
            code={SAMPLE_HTML}
            streaming={false}
            sessionId="s1"
            themeOverride={LIGHT_THEME}
            useChat={useChat}
          />
        </StrictMode>,
      )
    })

    expect(onUseChatCall).not.toHaveBeenCalled()
  })

  it('renders BetterSidebarPreviewTabBody and BetterSidebarPreviewWindowBody with sandbox isolation, session scoping, reload fallback, and Return inline', () => {
    const coordinator = createPreviewCoordinator()
    const parsed = validateEmbedHtmlPayload(SAMPLE_HTML)
    expect(parsed.ok).toBe(true)
    if (!parsed.ok) return

    const closeTab = vi.fn()
    const mockBridge: DshServiceBridge = createDshServiceBridge({
      effect: () => () => {},
      inject(deps, cb) {
        if (deps.includes('betterSidebar')) {
          cb({
            effect: () => () => {},
            inject: () => () => {},
            betterSidebar: {
              registerTab: () => () => {},
              openTab: () => {},
              closeTab,
            },
          })
        }
        return () => {}
      },
    } as DshCordisContext)

    const claimed = coordinator.claimSidebar(
      {
        seatId: 'seat-b',
        sessionId: 's1',
        title: 'Bottom Widget',
        sourceKind: 'inline',
        rawCode: SAMPLE_HTML,
        parsed: parsed.parsed,
      },
      () => ({ carrier: 'bottom', tabId: 'bmd-preview:tab-b' }),
    )
    expect(claimed.ok).toBe(true)
    if (!claimed.ok) return

    container = document.createElement('div')
    document.body.appendChild(container)
    root = preferencesRoot(container, () => prefs)

    // Cross-session render is blocked
    act(() => {
      root!.render(
        <StrictMode>
          <BetterSidebarPreviewTabBody
            scope={{ sessionId: 's-other' }}
            tab={{
              id: 'bmd-preview:tab-b',
              type: 'dsh-better-message-display:embed-html-preview-bottom',
              title: 'Bottom Widget',
              meta: { previewId: claimed.entry.previewId },
            }}
            visible={true}
            coordinator={coordinator}
            services={mockBridge}
            themeOverride={LIGHT_THEME}
          />
        </StrictMode>,
      )
    })
    expect(container.querySelector('[data-bmd-sidebar-error="cross-session"]')).not.toBeNull()
    expect(container.querySelector('iframe')).toBeNull()

    // Same-session bottom tab mounts sandboxed iframe without right-sidebar fullscreen button
    act(() => {
      root!.render(
        <StrictMode>
          <BetterSidebarPreviewTabBody
            scope={{ sessionId: 's1' }}
            tab={{
              id: 'bmd-preview:tab-b',
              type: 'dsh-better-message-display:embed-html-preview-bottom',
              title: 'Bottom Widget',
              meta: { previewId: claimed.entry.previewId },
            }}
            visible={true}
            coordinator={coordinator}
            services={mockBridge}
            themeOverride={LIGHT_THEME}
          />
        </StrictMode>,
      )
    })
    const iframe = container.querySelector('iframe')
    expect(iframe).not.toBeNull()
    expect(iframe?.getAttribute('sandbox')).toBe('allow-scripts')
    expect(container.querySelector('[data-bmd-preview-carrier="bottom"]')).not.toBeNull()
    expect(container.querySelector('[data-bmd-action="sidebar-fullscreen"]')).toBeNull()

    // Clicking Return inline closes the bottom tab via betterSidebar.closeTab and queues inline return
    act(() => {
      ;(container!.querySelector('[data-bmd-action="return-inline"]') as HTMLButtonElement).click()
    })
    expect(closeTab).toHaveBeenCalledWith('bmd-preview:tab-b', { sessionId: 's1' })
    expect(coordinator.getByPreviewId(claimed.entry.previewId)).toBeUndefined()
    expect(container.querySelector('[data-bmd-sidebar-empty="true"]')).not.toBeNull()
    expect(container.querySelector('iframe')).toBeNull()

    // Window body renders empty state cleanly when coordinator has no entry (simulated reload)
    act(() => {
      root!.render(
        <StrictMode>
          <BetterSidebarPreviewWindowBody
            previewId="stale-after-reload"
            sessionId="s1"
            coordinator={coordinator}
            sessionServices={mockBridge.forSession('s1')}
            themeOverride={DARK_THEME}
          />
        </StrictMode>,
      )
    })
    expect(container.querySelector('[data-bmd-sidebar-empty="true"]')).not.toBeNull()
    expect(container.querySelector('[data-bmd-preview-carrier="window"]')).not.toBeNull()
    expect(container.querySelector('iframe')).toBeNull()
  })

  it('persists previewSurface preference in SettingsSection and gates Better Sidebar options by host capability', () => {
    const bridge = createDshServiceBridge({
      effect: () => () => {},
      inject(deps, cb) {
        if (deps.includes('sidebarRight')) {
          cb({
            effect: () => () => {},
            inject: () => () => {},
            sidebarRight: { openResource: () => {}, close: () => {} },
          })
        }
        if (deps.includes('betterSidebar')) {
          cb({
            effect: () => () => {},
            inject: () => () => {},
            betterSidebar: {
              version: '0.33.0',
              features: ['openFile'],
              registerTab: () => () => {},
              openTab: () => {},
              closeTab: () => {},
            },
          })
        }
        return () => {}
      },
    } as DshCordisContext)

    container = document.createElement('div')
    document.body.appendChild(container)
    root = preferencesRoot(container, () => prefs)

    act(() => {
      root!.render(
        <StrictMode>
          <SettingsSection services={bridge} />
        </StrictMode>,
      )
    })

    const bottomRadio = container.querySelector(
      '[data-bmd-setting="preview-surface-bottom"]',
    ) as HTMLInputElement
    const windowRadio = container.querySelector(
      '[data-bmd-setting="preview-surface-window"]',
    ) as HTMLInputElement
    expect(bottomRadio.disabled).toBe(false)
    expect(windowRadio.disabled).toBe(true)

    act(() => {
      bottomRadio.click()
    })
    expect(prefs.getPreviewSurfacePreference()).toBe('bottom')
    expect(JSON.parse(window.localStorage.getItem(PREFERENCES_STORAGE_KEY) ?? '{}')).toEqual({
      autoRunEmbedHtml: false,
      previewSurface: 'bottom',
    })
    expect(container.querySelector('[data-bmd-setting-status="preview-surface"]')?.textContent).toContain(
      'Bottom workbench (Better Sidebar)',
    )
  })
})
