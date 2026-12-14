// @vitest-environment jsdom
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import type { DshCordisContext } from '../src/types/dsh.d.ts'
import { CalloutBlock } from '../src/client/callout/CalloutBlock.tsx'
import { ChartBlock } from '../src/client/chart/ChartBlock.tsx'
import { CodeCommentBlock } from '../src/client/code-comment/CodeCommentBlock.tsx'
import { DetailsBlock } from '../src/client/details/DetailsBlock.tsx'
import { EmbedHtmlBlock } from '../src/client/embed-html/EmbedHtmlBlock.tsx'
import { FollowupsBlock } from '../src/client/followups/FollowupsBlock.tsx'
import { MermaidBlock } from '../src/client/mermaid/MermaidBlock.tsx'
import { en, type Dictionary } from '../src/client/en.ts'
import { zh } from '../src/client/zh.ts'
import { createTranslations, display, msg, NAMESPACE, TranslationContext } from '../src/client/messages.ts'
import { createPreferences, PreferencesContext, PREFERENCES_STORAGE_KEY } from '../src/client/preferences.ts'
import { SettingsSection } from '../src/client/ui/SettingsSection.tsx'
import { installUiStyles } from '../src/client/ui/styles.ts'

function harness() {
  let attach!: (ctx: DshCordisContext) => void
  const disposers: Array<() => void> = []
  const listeners = new Set<() => void>()
  const unregister = vi.fn()
  let language = 'en'
  let dictionaries: Record<string, Dictionary> = {}
  const ctx: DshCordisContext = {
    inject(deps, callback) {
      expect(deps).toEqual(['locale'])
      attach = callback
      return () => {}
    },
    effect(callback) {
      const dispose = callback() ?? (() => {})
      disposers.push(dispose)
      return dispose
    },
    locale: {
      register(namespace, values) {
        expect(namespace).toBe(NAMESPACE)
        dictionaries = values
        return unregister
      },
      bind: () => (key, params) =>
        (dictionaries[language] ?? dictionaries.en)[key].replace(/\{(\w+)\}/g, (m, k) => String(params?.[k] ?? m)),
      subscribe(listener) {
        listeners.add(listener)
        return () => listeners.delete(listener)
      },
      getSnapshot: () => ({ revision: 0 }),
    },
  }
  return {
    store: createTranslations(ctx),
    attach: () => attach(ctx),
    change(next: string) {
      language = next
      for (const notify of listeners) notify()
    },
    detach() {
      for (const dispose of disposers.splice(0).reverse()) dispose()
      expect(listeners.size).toBe(0)
    },
    unregister,
  }
}

let root: ReturnType<typeof createRoot>
let host: HTMLDivElement

beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  host = document.createElement('div')
  document.body.appendChild(host)
  root = createRoot(host)
})

afterEach(() => {
  act(() => root.unmount())
  host.remove()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
  window.localStorage.clear()
})

it('I18N-1 keeps both dictionaries complete with matching named placeholders', () => {
  const names = (text: string) => (text.match(/\{\w+\}/g) ?? []).sort()
  expect(Object.keys(zh).sort()).toEqual(Object.keys(en).sort())
  for (const key of Object.keys(en) as (keyof Dictionary)[]) {
    expect(names(zh[key]), key).toEqual(names(en[key]))
    for (const text of [en[key], zh[key]]) {
      expect(text.trim(), key).not.toBe('')
      expect(text, key).not.toMatch(/[\u200b\ufeff]/)
    }
  }
})

it('I18N-3 / INT-1 handles late registration, host fallback, disposal and replacement', () => {
  const h = harness()
  const error = msg('svgFailed', { detail: msg('svgElement', { localName: 'script' }) })
  const read = () => display(h.store.snapshot(), error)
  expect(read()).toContain('SVG export failed')
  h.change('zh')
  h.attach()
  expect(read()).toContain('不允许使用 SVG 元素 <script>')
  expect(display(h.store.snapshot(), 'Warning')).toBe('Warning')
  h.change('es')
  expect(read()).toContain('Disallowed SVG element <script>')
  h.change('zh')
  h.detach()
  expect(read()).toContain('SVG export failed')
  h.attach()
  expect(read()).toContain('SVG 导出失败')
  h.detach()
  expect(h.unregister).toHaveBeenCalledTimes(2)
})

it('I18N-2 / I18N-4 updates seven mounted renderers without resetting interactions or author text', async () => {
  const h = harness()
  const chart = {
    setOption: vi.fn(), dispose: vi.fn(), getOption: () => ({}), resize: vi.fn(),
    getWidth: () => 400, getHeight: () => 300, renderToSVGString: () => '',
  }
  const render = vi.fn(async () => '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 160 80"><text>Read</text></svg>')
  const click = (selector: string) => act(() => host.querySelector<HTMLButtonElement>(selector)!.click())
  await act(async () => root.render(
    <TranslationContext.Provider value={h.store}>
      <SettingsSection />
      <CalloutBlock lang="callout" code="Warning" meta="type=warning" streaming={false} />
      <DetailsBlock lang="details" code="Original" streaming={false} />
      <DetailsBlock lang="details" meta='summary="Details"' code="Literal" streaming={false} />
      <CodeCommentBlock lang="code-comment" code={'file: src/main.ts\n\nDetails'} streaming={false} />
      <FollowupsBlock lang="followups" code="Ask again" streaming={false} isTrailingOverride />
      <EmbedHtmlBlock lang="embed-html" code="<input>" streaming={false} />
      <MermaidBlock lang="mermaid" code={'flowchart LR\nA-->B'} streaming={false} backend={{ render }} />
      <ChartBlock lang="chart" code='{"series":[{"type":"bar","data":[1,2]}]}' streaming={false} engine={{ init: () => chart }} />
      <ChartBlock lang="chart" code='{"series":[]}' streaming={false} />
    </TranslationContext.Provider>,
  ))
  click('[data-bmd-action="toggle-details"]')
  click('[data-bmd-action="run"]')
  click('[data-bmd-action="zoom-in"]')
  const frame = host.querySelector('iframe')!
  expect(frame.title).toBe(en.widget)
  const doc = frame.srcdoc
  const writes = chart.setOption.mock.calls.length
  expect(writes).toBeGreaterThan(0)
  act(() => { h.attach(); h.change('zh') })
  expect(host.querySelector('[data-bmd-settings-section]')?.ariaLabel).toBe(zh.settingsLabel)
  expect(host.querySelector('[data-bmd-setting="mermaid-sizing-fit"]')?.closest('label')?.textContent).toContain(zh.fitWidth)
  expect(host.querySelector('[data-bmd-setting="mermaid-sizing-auto"]')?.closest('[role="radiogroup"]')?.ariaLabel).toBe(zh.mermaidSizing)
  expect(host.querySelector('[data-bmd-action="zoom-in"]')?.ariaLabel).toBe(zh.zoomInDiagram)
  expect(host.querySelector('[data-bmd-block="mermaid"]')?.textContent).toContain('125%')
  expect(host.querySelector('[data-bmd-block="chart"] [role="toolbar"]')?.ariaLabel).toBe(zh.chartActions)
  expect(host.textContent).toContain('option.series 必须包含')
  expect(host.querySelector('[data-bmd-block="callout"]')?.textContent).toContain('Warning')
  expect(host.textContent).toContain(zh.warning)
  expect(host.textContent).toContain(zh.reviewComment)
  expect(host.textContent).toContain('src/main.ts')
  expect(host.textContent).toContain(zh.suggestions)
  expect(host.textContent).toContain('Ask again')
  const details = host.querySelectorAll('[data-bmd-action="toggle-details"]')
  expect(details[0].textContent).toBe(zh.details)
  expect(details[0].getAttribute('aria-expanded')).toBe('true')
  expect(details[1].textContent).toBe('Details')
  expect(frame.title).toBe(zh.widget)
  act(() => h.detach())
  expect(frame.title).toBe(en.widget)
  expect(host.querySelector('iframe')).toBe(frame)
  expect(frame.srcdoc).toBe(doc)
  expect(chart.setOption).toHaveBeenCalledTimes(writes)
  expect(chart.dispose).not.toHaveBeenCalled()
  expect(render).toHaveBeenCalledTimes(1)
})

it('PREF-1 retains diagram sizing in memory when saving fails and a stale HTML opt-in is removed', () => {
  const prefs = createPreferences()
  prefs.setAutoRunEmbedHtml(true)
  act(() => root.render(<PreferencesContext.Provider value={prefs}><SettingsSection /></PreferencesContext.Provider>))
  vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new Error('quota') })
  act(() => { prefs.setMermaidSizing('fit') })
  expect(host.querySelector('[data-bmd-setting-error="mermaid-sizing"]')?.textContent).toBe(en.saveFailed)
  act(() => { prefs.setAutoRunEmbedHtml(false) })
  expect(localStorage.getItem(PREFERENCES_STORAGE_KEY)).toBeNull()
  expect(host.querySelector('[role="alert"]')?.textContent).toBe(en.partialSave)
  expect(prefs.getMermaidSizing()).toBe('fit')
  expect(prefs.getAutoRunEmbedHtml()).toBe(false)
})

it('PREF-1 attributes storage failures and preserves other values when removing a stale opt-in', () => {
  const prefs = createPreferences()
  prefs.setPreviewSurfacePreference('bottom')
  prefs.setAutoRunEmbedHtml(true)
  act(() => root.render(<PreferencesContext.Provider value={prefs}><SettingsSection /></PreferencesContext.Provider>))
  const write = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new Error('quota') })
  act(() => { prefs.setDisplayDensity('compact') })
  expect(host.querySelector('[role="alert"]')?.getAttribute('data-bmd-setting-error')).toBe('display-density')
  act(() => { prefs.setPreviewSurfacePreference('window') })
  expect(host.querySelector('[role="alert"]')?.getAttribute('data-bmd-setting-error')).toBe('preview-surface')
  act(() => { prefs.setAutoRunEmbedHtml(false) })
  expect(host.querySelector('[role="alert"]')?.textContent).toBe(en.partialSave)
  expect(localStorage.getItem(PREFERENCES_STORAGE_KEY)).toBeNull()
  expect(prefs.getDisplayDensity()).toBe('compact')
  expect(prefs.getPreviewSurfacePreference()).toBe('window')
  expect(prefs.getAutoRunEmbedHtml()).toBe(false)
  expect(createPreferences().getDisplayDensity()).toBe('standard')
  write.mockRestore()
  act(() => { prefs.setAutoRunEmbedHtml(false) })
  expect(host.querySelector('[role="alert"]')).toBeNull()
  act(() => {
    localStorage.removeItem(PREFERENCES_STORAGE_KEY)
    window.dispatchEvent(new StorageEvent('storage', { key: PREFERENCES_STORAGE_KEY }))
  })
  expect(host.querySelector<HTMLInputElement>('[data-bmd-setting="display-density-standard"]')?.checked).toBe(true)
})

it('INT-1 releases only the stylesheet acquired by this mount', () => {
  const first = installUiStyles()
  const second = installUiStyles()
  first()
  first()
  const node = document.querySelector('#bmd-ui-styles')!
  const replacement = node.cloneNode()
  node.replaceWith(replacement)
  second()
  expect(replacement.isConnected).toBe(true)
  replacement.parentNode!.removeChild(replacement)
})

it('I18N-4 / SIDE-2 does not read or authorize a file when the language changes', async () => {
  const h = harness()
  h.attach()
  const text = '<input value="original">'
  const readSessionHtmlFile = vi.fn(async () => ({
    ok: true as const, text, version: 'v1', absolutePath: '/work/demo.html', byteLength: text.length,
  }))
  const services = {
    sessionId: 'test',
    getSessionCwd: () => '/work',
    isSidebarAvailable: () => false,
    isSidebarFullscreen: () => false,
    isWorkspaceFilesAvailable: () => true,
    setSidebarFullscreen: () => false,
    openSidebarPreview: vi.fn(),
    openSessionFile: vi.fn(),
    closeSidebarTab: vi.fn(),
    focusSidebarTab: vi.fn(),
    readSessionHtmlFile,
  }
  act(() => root.render(
    <TranslationContext.Provider value={h.store}>
      <EmbedHtmlBlock lang="embed-html" code="file: demo.html" sessionId="test"
        streaming={false} sessionServices={services} autoRunOverride />
    </TranslationContext.Provider>,
  ))
  act(() => h.change('zh'))
  expect(readSessionHtmlFile).not.toHaveBeenCalled()
  await act(async () => host.querySelector<HTMLButtonElement>('[data-bmd-action="run"]')!.click())
  const confirm = host.querySelector<HTMLButtonElement>('[data-bmd-action="confirm-file"]')!
  expect(confirm.textContent).toBe(zh.confirmRun)
  act(() => h.change('en'))
  expect(confirm.textContent).toBe(en.confirmRun)
  expect(host.querySelector('iframe')).toBeNull()
  act(() => confirm.click())
  const frame = host.querySelector('iframe')!
  expect(frame.srcdoc).toContain(text)
  act(() => h.change('zh'))
  expect(host.querySelector('iframe')).toBe(frame)
  expect(readSessionHtmlFile).toHaveBeenCalledTimes(1)
  act(() => h.detach())
})
