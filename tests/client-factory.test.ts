import { existsSync, readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import vm from 'node:vm'
import { describe, expect, it } from 'vitest'

const ROOT = resolve(import.meta.dirname, '..')
const CLIENT_BUNDLE_PATH = resolve(ROOT, 'lib/client.js')
const NOTICES_PATH = resolve(ROOT, 'lib/THIRD_PARTY_NOTICES.txt')

describe('DSH client module bundle (lib/client.js)', () => {
  it('includes licenses and notices for direct and transitive dependencies in the bundle', () => {
    expect(existsSync(NOTICES_PATH)).toBe(true)
    const notices = readFileSync(NOTICES_PATH, 'utf8')
    for (const file of [
      'mermaid/LICENSE',
      'mermaid/THIRD_PARTY_NOTICES',
      'echarts/LICENSE',
      'echarts/NOTICE',
      'echarts/licenses/LICENSE-d3',
      'dompurify/LICENSE',
      'dompurify/LICENSE-MPL',
    ]) {
      expect(notices).toContain(readFileSync(resolve(ROOT, 'node_modules', file), 'utf8').trim())
    }
    const ids = [...notices.matchAll(/^([^\s]+@\d+\.\d+\.\d+) \(/gm)].map(match => match[1])
    expect(ids).toHaveLength(new Set(ids).size)
    expect(ids).toEqual(expect.arrayContaining([
      expect.stringMatching(/^@mermaid-js\/parser@/),
      expect.stringMatching(/^zrender@/),
      expect.stringMatching(/^elkjs@/),
      expect.stringMatching(/^d3-array@2\./),
      expect.stringMatching(/^d3-array@3\./),
    ]))
    expect(ids.some(id => /^(react|react-dom|vitest|esbuild)@/.test(id))).toBe(false)
  })

  it('contains no dev runtime or Node built-ins', () => {
    expect(existsSync(CLIENT_BUNDLE_PATH)).toBe(true)
    const code = readFileSync(CLIENT_BUNDLE_PATH, 'utf8')
    expect(code).not.toContain('jsx-dev-runtime')
    expect(code).not.toContain('require("node:')
    expect(code).not.toContain("require('node:")
  })

  it('registers via the module loader in a restricted VM and disposes all fences, settings and optional sidebar tabs', () => {
    const code = readFileSync(CLIENT_BUNDLE_PATH, 'utf8')

    const loadedEntries: Array<{ id: string; factory: (req: (id: string) => unknown) => Record<string, unknown> }> = []
    const requestedModules: string[] = []

    const fakeReact = {
      createContext: (value: unknown) => ({ Provider: {}, value }),
      createElement: (...args: unknown[]) => ({ $$typeof: 'fake-element', args }),
      Component: class FakeComponent {},
      useCallback: (fn: unknown) => fn,
      useEffect: () => {},
      useLayoutEffect: () => {},
      useId: () => ':r0:',
      useMemo: (fn: () => unknown) => fn(),
      useRef: (v: unknown) => ({ current: v }),
      useState: (v: unknown) => [typeof v === 'function' ? (v as () => unknown)() : v, () => {}],
      useSyncExternalStore: (_sub: unknown, getSnap: () => unknown) => getSnap(),
    }
    const fakeJsxRuntime = {
      jsx: (...args: unknown[]) => ({ $$typeof: 'fake-jsx', args }),
      jsxs: (...args: unknown[]) => ({ $$typeof: 'fake-jsxs', args }),
      Fragment: Symbol('Fragment'),
    }

    const fakeRequire = (specifier: string) => {
      requestedModules.push(specifier)
      if (specifier === 'react') return fakeReact
      if (specifier === 'react/jsx-runtime') return fakeJsxRuntime
      throw new Error(`Unexpected external require from lib/client.js: ${specifier}`)
    }

    const sandboxWindow: Record<string, unknown> = {
      __ModuleLoader__: {
        load(entry: { id: string; factory: (req: (id: string) => unknown) => Record<string, unknown> }) {
          loadedEntries.push(entry)
        },
      },
      addEventListener: () => {},
      removeEventListener: () => {},
      location: { href: 'http://127.0.0.1/' },
      navigator: { userAgent: 'vm-test' },
    }

    const context = vm.createContext({
      window: sandboxWindow,
      self: sandboxWindow,
      globalThis: sandboxWindow,
      console,
      URL,
      Blob,
      TextEncoder,
      TextDecoder,
      Uint8Array,
      ArrayBuffer,
      Map,
      Set,
      WeakMap,
      WeakSet,
      Promise,
      Symbol,
      setTimeout,
      clearTimeout,
      queueMicrotask,
      // Explicitly withhold Node globals
      process: undefined,
      Buffer: undefined,
      require: undefined,
      module: undefined,
      exports: undefined,
    })

    vm.runInContext(code, context, { filename: 'lib/client.js' })

    expect(loadedEntries).toHaveLength(1)
    expect(loadedEntries[0].id).toBe('dsh-better-message-display')

    const clientExports = loadedEntries[0].factory(fakeRequire)
    expect(clientExports.name).toBe('dsh-better-message-display')
    expect(clientExports.inject).toEqual(['slots'])
    expect(clientExports.REGISTERED_LANGUAGES).toEqual([
      'mermaid',
      'chart',
      'embed-html',
      'code-comment',
      'followups',
      'callout',
      'details',
    ])
    expect(clientExports.SETTINGS_SECTION_ID).toBe('dsh-better-message-display')
    expect(typeof clientExports.apply).toBe('function')
    expect(Array.from(new Set(requestedModules)).sort()).toEqual(['react', 'react/jsx-runtime'])

    // Execute apply() and verify slot registration and disposal.
    const registeredFences: string[] = []
    const disposedFences: string[] = []
    const registeredSettings: string[] = []
    const disposedSettings: string[] = []
    const registeredSidebarTabs: Array<{
      id: string
      keepMounted?: boolean
      patterns?: readonly string[]
    }> = []
    const disposedSidebarTabs: string[] = []
    const registeredBetterSidebarTabs: Array<{ id: string; hidden?: boolean; bottomOnly?: boolean }> = []
    const disposedBetterSidebarTabs: string[] = []
    const registeredSidebarSlots: string[] = []
    const disposedSidebarSlots: string[] = []
    const effectDisposers: Array<() => void> = []
    const slotDisposers: Array<() => void> = []
    const injectDisposers: Array<() => void> = []

    const fakeCtx: Record<string, unknown> = {
      effect(cb: () => (() => void) | void) {
        const d = cb()
        if (typeof d === 'function') effectDisposers.push(d)
        return () => {}
      },
      inject(deps: readonly string[], cb: (scope: Record<string, unknown>) => (() => void) | void) {
        if (deps.includes('sidebarRightTabs') || deps.includes('betterSidebar')) {
          const d = cb(fakeCtx)
          if (typeof d === 'function') injectDisposers.push(d)
        }
        return () => {}
      },
      betterSidebar: {
        registerTab(def: { id: string; hidden?: boolean; bottomOnly?: boolean }) {
          registeredBetterSidebarTabs.push({
            id: def.id,
            hidden: def.hidden,
            bottomOnly: def.bottomOnly,
          })
          return () => {
            disposedBetterSidebarTabs.push(def.id)
          }
        },
        openTab() {},
        closeTab() {},
      },
      sidebarRightTabs: {
        register(def: { id: string; keepMounted?: boolean; patterns?: readonly string[] }) {
          registeredSidebarTabs.push({
            id: def.id,
            keepMounted: def.keepMounted,
            patterns: def.patterns,
          })
          return () => {
            disposedSidebarTabs.push(def.id)
          }
        },
      },
      slots: {
        inject(_slotName: string, cb: () => (() => void) | void) {
          const d = cb()
          if (typeof d === 'function') slotDisposers.push(d)
          return () => {
            if (typeof d === 'function') d()
          }
        },
        register(desc: { name: string; key?: string; id?: string }) {
          if (desc.name === 'conversation.chat.markdown.fence' && desc.key) {
            registeredFences.push(desc.key)
            return () => {
              disposedFences.push(desc.key!)
            }
          }
          if (desc.name === 'settings.section' && desc.id) {
            registeredSettings.push(desc.id)
            return () => {
              disposedSettings.push(desc.id!)
            }
          }
          if (
            (desc.name === 'sidebar.right.pane.tab' || desc.name === 'sidebar.right.pane.tab.title') &&
            desc.key
          ) {
            registeredSidebarSlots.push(`${desc.name}:${desc.key}`)
            return () => {
              disposedSidebarSlots.push(`${desc.name}:${desc.key}`)
            }
          }
          return () => {}
        },
      },
    }

    ;(clientExports.apply as (ctx: typeof fakeCtx) => void)(fakeCtx)
    expect(registeredFences).toEqual([
      'mermaid',
      'chart',
      'embed-html',
      'code-comment',
      'followups',
      'callout',
      'details',
    ])
    expect(registeredSettings).toEqual(['dsh-better-message-display'])
    expect(registeredSidebarTabs).toEqual([
      {
        id: 'dsh-better-message-display/embed-html-preview',
        keepMounted: true,
        patterns: ['dsh-resource://bmd-embed-html-preview/**'],
      },
    ])
    expect(registeredBetterSidebarTabs).toEqual([
      {
        id: 'dsh-better-message-display:embed-html-preview-bottom',
        hidden: true,
        bottomOnly: true,
      },
    ])
    expect(registeredSidebarSlots).toEqual([
      'sidebar.right.pane.tab:dsh-better-message-display/embed-html-preview',
      'sidebar.right.pane.tab.title:dsh-better-message-display/embed-html-preview',
    ])

    for (const d of injectDisposers) d()
    for (const d of slotDisposers) d()
    for (const d of effectDisposers) d()
    expect(disposedFences).toEqual([
      'mermaid',
      'chart',
      'embed-html',
      'code-comment',
      'followups',
      'callout',
      'details',
    ])
    expect(disposedSettings).toEqual(['dsh-better-message-display'])
    expect(disposedSidebarTabs).toEqual(['dsh-better-message-display/embed-html-preview'])
    expect(disposedBetterSidebarTabs).toEqual([
      'dsh-better-message-display:embed-html-preview-bottom',
    ])
    expect(disposedSidebarSlots.length).toBeGreaterThanOrEqual(2)
  })
})
