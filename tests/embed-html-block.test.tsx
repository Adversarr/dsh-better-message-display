// @vitest-environment jsdom
import { act, StrictMode } from 'react'
import { preferencesRoot } from './preferences-root.tsx'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { EMBED_HTML_CHANNEL, validateFrameMessage } from '../src/client/embed-html/bridge.ts'
import { EmbedHtmlBlock } from '../src/client/embed-html/EmbedHtmlBlock.tsx'
import {
  MAX_EMBED_HTML_BYTES,
  preflightEmbedHtmlPayload,
  validateEmbedHtmlPayload,
} from '../src/client/embed-html/validate.ts'
import { createPreferences, PREFERENCES_STORAGE_KEY } from '../src/client/preferences.ts'
import type { DshTheme } from '../src/client/theme.ts'
import { SettingsSection } from '../src/client/ui/SettingsSection.tsx'

;(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const LIGHT_THEME: DshTheme = {
  mode: 'light',
  bgBase: '#ffffff',
  bgSurface: '#fafafa',
  bgToolbar: '#f5f6f7',
  border: 'rgba(0,0,0,0.12)',
  borderStrong: 'rgba(0,0,0,0.2)',
  textPrimary: '#0f1115',
  textSecondary: '#43454a',
  textMuted: '#61666b',
  accent: '#4176e6',
  errorBg: '#fef2f2',
  errorBorder: 'rgba(236,19,19,0.35)',
  errorText: '#991b1b',
  fontSans: 'sans-serif',
  fontMono: 'monospace',
  fontSizePx: 14,
  chartPalette: ['#4176e6', '#16a34a', '#d97706', '#7c3aed', '#db2777', '#0891b2'],
}

const DARK_THEME: DshTheme = {
  ...LIGHT_THEME,
  mode: 'dark',
  bgBase: '#151517',
  bgSurface: '#1b1b1c',
  bgToolbar: '#232324',
  textPrimary: '#f3f4f6',
  accent: '#7aaaff',
}

const SAMPLE_HTML_A = `<!DOCTYPE html><html><head><title>Widget A</title></head><body><input id="w" type="range" value="4"><output>120</output></body></html>`
const SAMPLE_HTML_B = `<!DOCTYPE html><html><head><title>Widget B</title></head><body><div>Second widget</div></body></html>`

function extractTokenFromSrcDoc(srcDoc: string): string {
  const match = /var TOKEN = "([a-f0-9]+)"/.exec(srcDoc)
  if (!match) throw new Error('Token not found in srcDoc')
  return match[1]
}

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

describe('EmbedHtmlBlock lifecycle, security, theme sync, and GUI-1..GUI-4', () => {
  let host: HTMLDivElement
  let root: ReturnType<typeof preferencesRoot>
  let storage: Storage

  let prefs: ReturnType<typeof createPreferences>
  beforeEach(() => {
    storage = createMemoryStorage()
    Object.defineProperty(window, 'localStorage', {
      configurable: true,
      value: storage,
    })
    prefs = createPreferences()
    host = document.createElement('div')
    document.body.appendChild(host)
    root = preferencesRoot(host, () => prefs)
  })

  afterEach(() => {
    act(() => {
      root?.unmount()
    })
    host?.remove()
    storage.clear()
    prefs.dispose()
    vi.useRealTimers()
    vi.restoreAllMocks()
  })

  it('STR-1 & P2-1: click-to-run skips streaming validation and waits for Run before DOMParser', () => {
    vi.useFakeTimers()
    const preflightSpy = vi.fn(preflightEmbedHtmlPayload)
    const parserSpy = vi.fn(validateEmbedHtmlPayload)

    act(() => {
      root.render(
        <StrictMode>
          <EmbedHtmlBlock
            lang="embed-html"
            code={SAMPLE_HTML_A}
            streaming={true}
            sessionId="s1"
            preflightValidator={preflightSpy}
            validator={parserSpy}
            themeOverride={LIGHT_THEME}
          />
        </StrictMode>,
      )
    })

    act(() => { vi.advanceTimersByTime(1000) })
    expect(preflightSpy).toHaveBeenCalledTimes(0)
    expect(parserSpy).toHaveBeenCalledTimes(0)
    expect(host.querySelector('iframe')).toBeNull()

    // Settles to click-to-run placeholder: preflight runs, DOMParser STILL 0 calls!
    act(() => {
      root.render(
        <StrictMode>
          <EmbedHtmlBlock
            lang="embed-html"
            code={SAMPLE_HTML_A}
            streaming={false}
            sessionId="s1"
            preflightValidator={preflightSpy}
            validator={parserSpy}
            themeOverride={LIGHT_THEME}
          />
        </StrictMode>,
      )
    })

    expect(preflightSpy.mock.calls.length).toBeGreaterThanOrEqual(1)
    expect(parserSpy).toHaveBeenCalledTimes(0)
    expect(host.querySelector('[data-bmd-embed-placeholder="true"]')?.textContent).toContain('Widget A')
    expect(host.querySelector('iframe')).toBeNull()

    // Clicking Run invokes DOMParser and mounts iframe
    const runBtn = host.querySelector<HTMLButtonElement>('[data-bmd-action="run"]')!
    act(() => {
      runBtn.click()
    })
    expect(parserSpy.mock.calls.length).toBeGreaterThanOrEqual(1)
    expect(host.querySelector('iframe')).not.toBeNull()
  })

  function streamingWidget() {
    vi.useFakeTimers()
    const preflight = vi.fn(preflightEmbedHtmlPayload)
    const validate = vi.fn(validateEmbedHtmlPayload)
    const render = (code: string, options: {
      streaming?: boolean
      sessionId?: string
      theme?: DshTheme
      meta?: string
    } = {}) => {
      act(() => {
        root.render(
          <EmbedHtmlBlock
            lang="embed-html"
            code={code}
            meta={options.meta}
            streaming={options.streaming ?? true}
            sessionId={options.sessionId ?? 's1'}
            themeOverride={options.theme ?? LIGHT_THEME}
            preflightValidator={preflight}
            validator={validate}
          />,
        )
      })
    }
    prefs.setAutoRunEmbedHtml(true)
    const tick = (ms: number) => act(() => { vi.advanceTimersByTime(ms) })
    const frame = () => host.querySelector('iframe')
    return { render, tick, frame, preflight, validate }
  }

  it('STR-1 / GUI-1: without response attribution only stable inline documents start early', () => {
    const { render, tick, frame, preflight, validate } = streamingWidget()
    for (const code of ['<div>Fragment</div>', '<html><body><script>', SAMPLE_HTML_A.slice(0, -1)]) {
      render(code)
      tick(1200)
    }
    render(SAMPLE_HTML_A, { meta: 'placement=sidebar' })
    tick(1000)
    render(SAMPLE_HTML_A)
    tick(499)
    expect(preflight).not.toHaveBeenCalled()
    expect(validate).not.toHaveBeenCalled()
    expect(frame()).toBeNull()
    render(SAMPLE_HTML_A + ' \r\n')
    tick(1)
    expect(validate).toHaveBeenCalledExactlyOnceWith(SAMPLE_HTML_A + ' \r\n')
    expect(frame()?.getAttribute('sandbox')).toBe('allow-scripts')
    expect(frame()?.getAttribute('referrerpolicy')).toBe('no-referrer')
    expect(host.querySelector('[data-bmd-action="reset"]')).not.toBeNull()

    const first = frame()
    render(SAMPLE_HTML_B)
    expect(frame()).toBeNull()
    tick(100)
    render(SAMPLE_HTML_B, { streaming: false })
    expect(frame()).not.toBeNull()
    expect(frame()).not.toBe(first)
    tick(1000)
    expect(validate).toHaveBeenCalledTimes(2)
  })

  it('STR-2 / GUI-3: one validation and one iframe across split delimiters, later prose, theme and settlement', () => {
    const { render, tick, frame, validate } = streamingWidget()
    render(SAMPLE_HTML_A)
    tick(500)
    const first = frame()!
    const token = extractTokenFromSrcDoc(first.srcdoc)
    for (const suffix of ['\n`', '\n``', '', '\r\n~', '\r\n~~', '']) {
      render(SAMPLE_HTML_A + suffix, { theme: DARK_THEME })
      tick(750)
      expect(frame()).toBe(first)
    }
    render(SAMPLE_HTML_A, { streaming: false })
    expect(frame()).toBe(first)
    expect(extractTokenFromSrcDoc(frame()!.srcdoc)).toBe(token)
    expect(validate).toHaveBeenCalledTimes(1)
  })

  it('STR-2 / GUI-1: invalidate an active preview and pending timers on real edits, opt-out and session changes', () => {
    const { render, tick, frame, validate } = streamingWidget()
    render(SAMPLE_HTML_A)
    tick(500)
    const first = frame()
    render(SAMPLE_HTML_A + '\n`real change')
    expect(frame()).toBeNull()
    render(SAMPLE_HTML_A)
    tick(400)
    render(SAMPLE_HTML_A, { sessionId: 's2' })
    tick(400)
    act(() => { prefs.setAutoRunEmbedHtml(false) })
    tick(1000)
    expect(frame()).toBeNull()
    expect(validate).toHaveBeenCalledTimes(1)
    act(() => { prefs.setAutoRunEmbedHtml(true) })
    tick(499)
    expect(frame()).toBeNull()
    tick(1)
    expect(frame()).not.toBeNull()
    expect(frame()).not.toBe(first)
    act(() => { prefs.setAutoRunEmbedHtml(false) })
    expect(frame()).toBeNull()
    render(SAMPLE_HTML_A, { sessionId: 's2', streaming: false })
    expect(host.querySelector('[data-bmd-action="run"]')).not.toBeNull()
  })

  it('STR-1 / GUI-1: buffer false closing tags and fragments, and suppress speculative errors until settlement', () => {
    const { render, tick, frame, validate } = streamingWidget()
    for (const tail of ['<script>const x = "</html>', '<!-- </html>', '<textarea></html>']) {
      render('<html><body><b>Test</b>' + tail)
      tick(800)
      expect(frame()).toBeNull()
      expect(host.querySelector('[role="alert"]')).toBeNull()
    }
    const rejected = '<html><head><meta http-equiv="refre&#115;h"></head><body><b>Hi</b></body></html>'
    render(rejected)
    tick(500)
    const calls = validate.mock.calls.length
    expect(frame()).toBeNull()
    expect(host.querySelector('[role="alert"]')).toBeNull()
    render(rejected, { streaming: false })
    expect(host.querySelector('[role="alert"]')?.textContent).toContain('Meta refresh')
    expect(validate).toHaveBeenCalledTimes(calls)
    const fragment = '<button>Hi</button>'
    render(fragment)
    tick(800)
    expect(frame()).toBeNull()
    render(fragment, { streaming: false })
    expect(frame()).not.toBeNull()
  })

  it('GUI-1 / GUI-2: enforce the UTF-8 budget including whitespace and never start from a partial fence suffix', () => {
    const { render, tick, frame, validate } = streamingWidget()
    render(SAMPLE_HTML_A + '\n`')
    tick(800)
    expect(frame()).toBeNull()
    const atLimit = SAMPLE_HTML_A.replace('120', 'é120') +
      ' '.repeat(MAX_EMBED_HTML_BYTES - SAMPLE_HTML_A.length - 2)
    render(atLimit + ' ')
    tick(800)
    expect(frame()).toBeNull()
    expect(validate).not.toHaveBeenCalled()
    render(atLimit + ' ', { streaming: false })
    expect(host.querySelector('[role="alert"]')?.textContent).toContain('128 KiB')
  })

  it('GUI-2 / GUI-4: a failed streaming iframe stays stopped through split delimiters and settlement', () => {
    const { render, tick, frame, validate } = streamingWidget()
    render(SAMPLE_HTML_A)
    tick(500)
    const iframe = frame()!
    act(() => {
      window.dispatchEvent(new MessageEvent('message', {
        origin: 'null',
        source: iframe.contentWindow,
        data: {
          channel: EMBED_HTML_CHANNEL,
          direction: 'frame-to-host',
          token: extractTokenFromSrcDoc(iframe.srcdoc),
          type: 'error',
          message: 'Stopped during streaming',
        },
      }))
    })
    expect(frame()).toBeNull()
    expect(host.textContent).toContain('Stopped during streaming')
    render(SAMPLE_HTML_A + '\n`')
    tick(800)
    render(SAMPLE_HTML_A, { streaming: false })
    expect(validate).toHaveBeenCalledTimes(1)
    expect(frame()).toBeNull()
    act(() => { host.querySelector<HTMLButtonElement>('[data-bmd-action="retry"]')!.click() })
    expect(frame()).not.toBeNull()
  })

  it('GUI-1 & P1-2: revokes click authorization permanently across A -> B -> A (same session) and s1 -> s2 -> s1 (same payload)', () => {
    const renderBlock = (code: string, sessionId: string) => {
      act(() => {
        root.render(
          <StrictMode>
            <EmbedHtmlBlock
              lang="embed-html"
              code={code}
              streaming={false}
              sessionId={sessionId}
              themeOverride={LIGHT_THEME}
            />
          </StrictMode>,
        )
      })
    }

    // 1. Run A in s1
    renderBlock(SAMPLE_HTML_A, 's1')
    act(() => {
      host.querySelector<HTMLButtonElement>('[data-bmd-action="run"]')!.click()
    })
    expect(host.querySelector('iframe')).not.toBeNull()

    // 2. Replace with B in same session s1 -> must require Run
    renderBlock(SAMPLE_HTML_B, 's1')
    expect(host.querySelector('iframe')).toBeNull()
    expect(host.querySelector('[data-bmd-embed-placeholder="true"]')?.textContent).toContain('Widget B')

    // 3. Return to A in SAME session s1 (A -> B -> A) -> MUST STILL require Run!
    renderBlock(SAMPLE_HTML_A, 's1')
    expect(host.querySelector('iframe')).toBeNull()
    expect(host.querySelector('[data-bmd-embed-placeholder="true"]')?.textContent).toContain('Widget A')

    // 4. Run A in s1 again, then switch s1 -> s2 -> s1 (same payload) -> MUST STILL require Run!
    act(() => {
      host.querySelector<HTMLButtonElement>('[data-bmd-action="run"]')!.click()
    })
    expect(host.querySelector('iframe')).not.toBeNull()

    renderBlock(SAMPLE_HTML_A, 's2')
    expect(host.querySelector('iframe')).toBeNull()

    renderBlock(SAMPLE_HTML_A, 's1')
    expect(host.querySelector('iframe')).toBeNull()

    // 5. Opt-in auto-run via preference store launches immediately without clicking Run
    act(() => {
      prefs.setAutoRunEmbedHtml(true)
    })
    expect(prefs.getAutoRunEmbedHtml()).toBe(true)
    expect(host.querySelector('iframe')).not.toBeNull()
  })

  it('GUI-1: applies settings in memory when the browser blocks the storage getter', () => {
    Object.defineProperty(window, 'localStorage', {
      configurable: true,
      get() { throw new DOMException('Storage blocked', 'SecurityError') },
    })
    prefs = createPreferences()
    expect(prefs.getAutoRunEmbedHtml()).toBe(false)
    expect(prefs.setAutoRunEmbedHtml(true)).toMatchObject({ ok: false, error: expect.any(String) })
    expect(prefs.getAutoRunEmbedHtml()).toBe(true)
    expect(prefs.setAutoRunEmbedHtml(false)).toMatchObject({ ok: false, error: expect.any(String) })
    expect(prefs.getAutoRunEmbedHtml()).toBe(false)
  })

  it('GUI-1 & P1-3: fails closed on corrupt storage and preserves opt-out + surfaces error on storage write failure', () => {
    window.localStorage.setItem(PREFERENCES_STORAGE_KEY, '{not-valid-json')
    prefs = createPreferences()
    expect(prefs.getAutoRunEmbedHtml()).toBe(false)

    window.localStorage.setItem(PREFERENCES_STORAGE_KEY, JSON.stringify({ autoRunEmbedHtml: 'yes' }))
    prefs = createPreferences()
    expect(prefs.getAutoRunEmbedHtml()).toBe(false)

    // Enable auto-run first (persisted in storage)
    expect(prefs.setAutoRunEmbedHtml(true)).toEqual({ ok: true, error: null })
    expect(prefs.getAutoRunEmbedHtml()).toBe(true)

    // Case A: setItem throws while disabling, removeItem succeeds -> cleans stale key cleanly
    vi.spyOn(storage, 'setItem').mockImplementation(() => {
      throw new Error('QuotaExceededError')
    })
    expect(prefs.setAutoRunEmbedHtml(false)).toEqual({ ok: true, error: null })
    expect(prefs.getAutoRunEmbedHtml()).toBe(false)
    expect(storage.getItem(PREFERENCES_STORAGE_KEY)).toBeNull()

    // Case B: Both setItem and removeItem throw while disabling previously persisted auto-run
    vi.restoreAllMocks()
    prefs.setAutoRunEmbedHtml(true)
    vi.spyOn(storage, 'setItem').mockImplementation(() => {
      throw new Error('SecurityError')
    })
    vi.spyOn(storage, 'removeItem').mockImplementation(() => {
      throw new Error('SecurityError')
    })

    const disableResult = prefs.setAutoRunEmbedHtml(false)
    expect(disableResult.ok).toBe(false)
    expect(disableResult.error).toBe('disableFailed')

    // Re-subscribing (simulating reopening conversation) MUST preserve in-memory opt-out!
    const unsub = prefs.subscribe(() => {})
    expect(prefs.getAutoRunEmbedHtml()).toBe(false)
    unsub()

    // SettingsSection visibly surfaces the persistence failure
    act(() => {
      root.render(<SettingsSection />)
    })
    expect(host.querySelector('[data-bmd-setting-error="auto-run-embed-html"]')?.textContent).toContain(
      'Auto-run is off in this tab',
    )
  })

  it('GUI-2 & P1-1: fails closed on startup navigation (missing pong after load #1) and tears down on load #2', () => {
    vi.useFakeTimers()

    // Case A: Startup navigation replaces document before load #1 -> ping gets no pong -> fail closed
    act(() => {
      root.render(
        <EmbedHtmlBlock
          lang="embed-html"
          code={SAMPLE_HTML_A}
          streaming={false}
          sessionId="s1"
          themeOverride={LIGHT_THEME}
          autoRunOverride={true}
          handshakeTimeoutMs={500}
        />,
      )
    })

    const earlyIframe = host.querySelector<HTMLIFrameElement>('iframe[data-bmd-embed-iframe="true"]')!
    expect(earlyIframe.getAttribute('sandbox')).toBe('allow-scripts')
    expect(earlyIframe.getAttribute('referrerpolicy')).toBe('no-referrer')
    const earlyPostSpy = vi.fn()
    Object.defineProperty(earlyIframe, 'contentWindow', {
      configurable: true,
      value: { postMessage: earlyPostSpy },
    })

    act(() => {
      earlyIframe.dispatchEvent(new Event('load'))
    })
    expect(earlyPostSpy).toHaveBeenCalledTimes(1)
    expect(earlyPostSpy.mock.calls[0][0]).toMatchObject({
      channel: EMBED_HTML_CHANNEL,
      direction: 'host-to-frame',
      type: 'ping',
    })

    // No pong arrives -> timeout triggers fail-closed teardown (no infinite retry with autoRun=true)
    act(() => {
      vi.advanceTimersByTime(600)
    })
    expect(host.querySelector('iframe')).toBeNull()
    expect(host.querySelector('[data-bmd-error="true"]')?.textContent).toContain(
      'failed sandbox bridge verification',
    )

    // Case B: Retry -> load #1 + valid pong keeps iframe alive; load #2 tears down immediately
    act(() => {
      host.querySelector<HTMLButtonElement>('[data-bmd-action="retry"]')!.click()
    })
    const iframe2 = host.querySelector<HTMLIFrameElement>('iframe[data-bmd-embed-iframe="true"]')!
    const token2 = extractTokenFromSrcDoc(iframe2.getAttribute('srcdoc')!)
    const postSpy2 = vi.fn()
    const win2 = { postMessage: postSpy2 } as unknown as Window
    Object.defineProperty(iframe2, 'contentWindow', { configurable: true, value: win2 })

    act(() => {
      iframe2.dispatchEvent(new Event('load'))
    })
    const pingId = postSpy2.mock.calls[0][0].pingId as string
    act(() => {
      window.dispatchEvent(
        new MessageEvent('message', {
          origin: 'null',
          source: win2,
          data: {
            channel: EMBED_HTML_CHANNEL,
            direction: 'frame-to-host',
            token: token2,
            type: 'pong',
            pingId,
          },
        }),
      )
      vi.advanceTimersByTime(1500)
    })
    expect(host.querySelector('iframe')).toBe(iframe2)

    // Second load = post-load self-navigation -> immediate teardown
    act(() => {
      iframe2.dispatchEvent(new Event('load'))
    })
    expect(host.querySelector('iframe')).toBeNull()
    expect(host.querySelector('[data-bmd-error="true"]')?.textContent).toContain('navigate away')
  })

  it('GUI-3 & P2-2: renders non-overlapping inline strip, syncs live theme via postMessage, preserves iframe across Expand, marks background siblings inert, traps Tab focus & scroll, and restores focus after Escape', () => {
    const renderTree = (theme: DshTheme) => (
      <div data-testid="page-shell">
        <button type="button" data-testid="bg-before">
          Before
        </button>
        <EmbedHtmlBlock
          lang="embed-html"
          code={SAMPLE_HTML_A}
          streaming={false}
          sessionId="s1"
          themeOverride={theme}
          autoRunOverride={true}
        />
        <button type="button" data-testid="bg-after">
          After
        </button>
      </div>
    )

    act(() => {
      root.render(renderTree(LIGHT_THEME))
    })

    const bgBefore = host.querySelector<HTMLButtonElement>('[data-testid="bg-before"]')!
    const bgAfter = host.querySelector<HTMLButtonElement>('[data-testid="bg-after"]')!
    const iframe = host.querySelector<HTMLIFrameElement>('iframe')!

    // Inline toolbar sits in its own dedicated strip above the iframe (never an absolute overlay blocking controls)
    const inlineBar = host.querySelector<HTMLElement>('[data-bmd-embed-inline-bar="true"]')
    expect(inlineBar).not.toBeNull()
    expect(inlineBar!.querySelector('[data-bmd-toolbar="inline"]')).not.toBeNull()
    expect(inlineBar!.compareDocumentPosition(iframe) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    expect(host.querySelector('[data-bmd-toolbar="floating"]')).toBeNull()

    const initialSrcDoc = iframe.getAttribute('srcdoc')!
    const token = extractTokenFromSrcDoc(initialSrcDoc)
    const postSpy = vi.fn()
    Object.defineProperty(iframe, 'contentWindow', {
      configurable: true,
      value: { postMessage: postSpy },
    })

    // Switch theme Light -> Dark: exact same iframe DOM node, srcDoc unchanged, theme postMessage sent
    act(() => {
      root.render(renderTree(DARK_THEME))
    })
    expect(host.querySelector('iframe')).toBe(iframe)
    expect(iframe.getAttribute('srcdoc')).toBe(initialSrcDoc)
    expect(postSpy).toHaveBeenCalledTimes(1)
    expect(postSpy.mock.calls[0][0]).toMatchObject({
      channel: EMBED_HTML_CHANNEL,
      direction: 'host-to-frame',
      token,
      type: 'theme',
      mode: 'dark',
    })

    // Expand modal keeps the EXACT same mounted iframe node, marks background siblings inert,
    // locks overscroll via overflow:auto + overscroll-behavior:contain, and focuses Close button
    const expandBtn = host.querySelector<HTMLButtonElement>('[data-bmd-action="expand"]')!
    act(() => {
      expandBtn.click()
    })
    const expandedWrapper = host.querySelector<HTMLElement>('[data-bmd-expanded="true"]')
    expect(expandedWrapper).not.toBeNull()
    expect(expandedWrapper?.style.overflow).toBe('auto')
    expect(expandedWrapper?.style.overscrollBehavior).toBe('contain')
    expect(host.querySelector('iframe')).toBe(iframe)
    expect(bgBefore.inert).toBe(true)
    expect(bgAfter.inert).toBe(true)

    const closeBtn = host.querySelector<HTMLButtonElement>('[data-bmd-action="collapse"]')!
    expect(document.activeElement).toBe(closeBtn)

    // Toolbar uses roving tabindex (one active tab stop), so Tab wraps cleanly between iframe and active toolbar button
    act(() => {
      iframe.focus()
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab', bubbles: true, cancelable: true }))
    })
    expect(document.activeElement).toBe(closeBtn)

    // Shift+Tab on active toolbar button wraps to last focusable (iframe)
    act(() => {
      window.dispatchEvent(
        new KeyboardEvent('keydown', { key: 'Tab', shiftKey: true, bubbles: true, cancelable: true }),
      )
    })
    expect(document.activeElement).toBe(iframe)

    // Escape sent from inside iframe closes Expand modal, restores inert state on siblings, and restores focus post-commit
    act(() => {
      window.dispatchEvent(
        new MessageEvent('message', {
          origin: 'null',
          source: iframe.contentWindow as Window,
          data: {
            channel: EMBED_HTML_CHANNEL,
            direction: 'frame-to-host',
            token,
            type: 'escape',
          },
        }),
      )
    })
    expect(host.querySelector('[data-bmd-expanded="false"]')).not.toBeNull()
    expect(host.querySelector('iframe')).toBe(iframe)
    expect(bgBefore.inert).toBe(false)
    expect(bgAfter.inert).toBe(false)
    expect(document.activeElement).toBe(host.querySelector('[data-bmd-action="expand"]'))

    // Reset replaces the iframe DOM node with a brand-new token
    const resetBtn = host.querySelector<HTMLButtonElement>('[data-bmd-action="reset"]')!
    act(() => {
      resetBtn.click()
    })
    const newIframe = host.querySelector<HTMLIFrameElement>('iframe')!
    expect(newIframe).not.toBe(iframe)
    expect(extractTokenFromSrcDoc(newIframe.getAttribute('srcdoc')!)).not.toBe(token)
  })

  it('GUI-4 & P2-3: clamps height, rejects malformed error schemas, ignores foreign messages, and isolates valid errors', () => {
    Object.defineProperty(window, 'innerWidth', { configurable: true, value: 360 })

    act(() => {
      root.render(
        <EmbedHtmlBlock
          lang="embed-html"
          code={SAMPLE_HTML_A}
          streaming={false}
          sessionId="s1"
          themeOverride={LIGHT_THEME}
          autoRunOverride={true}
        />,
      )
    })

    const iframe = host.querySelector<HTMLIFrameElement>('iframe')!
    const token = extractTokenFromSrcDoc(iframe.getAttribute('srcdoc')!)
    const fakeWin = { postMessage: vi.fn() } as unknown as Window
    Object.defineProperty(iframe, 'contentWindow', { configurable: true, value: fakeWin })

    // P2-3: Malformed error schemas (missing, numeric, object, whitespace) are rejected
    for (const badMsg of [undefined, 123, { a: 1 }, '   ']) {
      expect(
        validateFrameMessage(
          {
            origin: 'null',
            source: fakeWin,
            data: {
              channel: EMBED_HTML_CHANNEL,
              direction: 'frame-to-host',
              token,
              type: 'error',
              message: badMsg,
            },
          },
          fakeWin,
          token,
        ),
      ).toBeNull()
    }

    // Foreign origin, wrong token, non-finite height, malformed error -> ignored (iframe stays mounted)
    act(() => {
      window.dispatchEvent(
        new MessageEvent('message', {
          origin: 'https://evil.example',
          source: fakeWin,
          data: { channel: EMBED_HTML_CHANNEL, direction: 'frame-to-host', token, type: 'resize', height: 400 },
        }),
      )
      window.dispatchEvent(
        new MessageEvent('message', {
          origin: 'null',
          source: fakeWin,
          data: { channel: EMBED_HTML_CHANNEL, direction: 'frame-to-host', token: 'wrong', type: 'resize', height: 400 },
        }),
      )
      window.dispatchEvent(
        new MessageEvent('message', {
          origin: 'null',
          source: fakeWin,
          data: { channel: EMBED_HTML_CHANNEL, direction: 'frame-to-host', token, type: 'resize', height: Number.NaN },
        }),
      )
      window.dispatchEvent(
        new MessageEvent('message', {
          origin: 'null',
          source: fakeWin,
          data: { channel: EMBED_HTML_CHANNEL, direction: 'frame-to-host', token, type: 'error', message: 42 },
        }),
      )
    })
    expect(iframe.style.height).toBe('180px')
    expect(host.querySelector('iframe')).toBe(iframe)

    // Oversized height on 360px container -> clamped to 450px with overflowing=true
    act(() => {
      window.dispatchEvent(
        new MessageEvent('message', {
          origin: 'null',
          source: fakeWin,
          data: { channel: EMBED_HTML_CHANNEL, direction: 'frame-to-host', token, type: 'resize', height: 1200 },
        }),
      )
    })
    expect(iframe.style.height).toBe('450px')
    expect(host.querySelector('[data-bmd-overflowing="true"]')).not.toBeNull()

    // Valid fatal script error -> unmounts iframe and displays escaped plain text + source (no infinite retry)
    act(() => {
      window.dispatchEvent(
        new MessageEvent('message', {
          origin: 'null',
          source: fakeWin,
          data: {
            channel: EMBED_HTML_CHANNEL,
            direction: 'frame-to-host',
            token,
            type: 'error',
            message: '<img src=x onerror=alert(1)> boom',
          },
        }),
      )
    })
    expect(host.querySelector('iframe')).toBeNull()
    const errorEl = host.querySelector('[data-bmd-error="true"]')!
    expect(errorEl.textContent).toContain('<img src=x onerror=alert(1)> boom')
    expect(errorEl.querySelector('img')).toBeNull()
  })
})
