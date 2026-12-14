// @vitest-environment jsdom
import { act, StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { SessionServices } from '../src/client/dsh-services.ts'
import { EmbedHtmlBlock } from '../src/client/embed-html/EmbedHtmlBlock.tsx'
import { createPreviewCoordinator } from '../src/client/embed-html/preview-coordinator.ts'
import type { ChatNodeRecord, ChatSnapshotView, UseChatHook } from '../src/types/dsh.d.ts'
import { DARK_THEME, LIGHT_THEME } from './test-themes.ts'

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const side = 'placement=sidebar'
const fragment = '<button>Click</button>'
const doc = '<html><body>' + fragment + '</body></html>'
const block = (code: string, meta = '', delimiter = '```') =>
  delimiter + 'embed-html' + (meta ? ' ' + meta : '') + '\n' + code + '\n' + delimiter + '\n'

describe('STR-1 / GUI-1 / SIDE-1: HTML routing in a live DSH response', () => {
  let host: HTMLDivElement
  let root: ReturnType<typeof createRoot>

  beforeEach(() => {
    vi.useFakeTimers()
    host = document.createElement('div')
    document.body.appendChild(host)
    root = createRoot(host)
  })

  afterEach(() => {
    act(() => root.unmount())
    host.remove()
    vi.useRealTimers()
    vi.restoreAllMocks()
  })

  function setup() {
    const coordinator = createPreviewCoordinator()
    const open = vi.fn<SessionServices['openSidebarPreview']>(() => ({ ok: true, carrier: 'sidebar', tabId: 'tab' }))
    const close = vi.fn()
    const read = vi.fn()
    const listeners = new Set<() => void>()
    let node: ChatNodeRecord
    const nodes: ChatSnapshotView['nodes'] = {
      get: () => node,
      source: () => ({
        getSnapshot: () => node,
        subscribe: fn => { listeners.add(fn); return () => { listeners.delete(fn) } },
      }),
    }
    const snapshot = { order: ['step'], nodes }
    const useChat: UseChatHook = select => select(snapshot)
    function update(text: string, status = 'running') {
      node = { kind: 'assistant-step', data: { status, blocks: [{ kind: 'text', text }] } }
    }
    function render(
      text: string,
      seats: readonly [string, string?][],
      options: {
        session?: string; step?: string; status?: string; enabled?: boolean; reasoning?: boolean
        dark?: boolean; available?: boolean; noChat?: boolean
      } = {},
    ) {
      const { session = 's', step = 'step', status = 'running', enabled = true } = options
      update(text, status)
      const services: SessionServices = {
        sessionId: session, isSidebarAvailable: () => options.available ?? true,
        isWorkspaceFilesAvailable: () => true, getSessionCwd: () => '/test',
        openSidebarPreview: open, closeSidebarTab: close, focusSidebarTab: vi.fn(),
        isSidebarFullscreen: () => false, setSidebarFullscreen: () => false,
        openSessionFile: () => ({ ok: true }), readSessionHtmlFile: read,
      }
      act(() => {
        root.render(
          <StrictMode>
            <div key={step} data-chat-flow-kind="assistant-step" data-chat-node-key={step} data-chat-group-part="response">
              <div data-variant={options.reasoning ? 'think' : undefined}>
                {seats.map(([code, meta], i) => (
                  <div key={i} data-slot="conversation.chat.markdown.fence">
                    <EmbedHtmlBlock lang="embed-html" code={code} meta={meta} streaming={status === 'running'}
                      sessionId={session} sessionServices={services} previewCoordinator={coordinator}
                      autoRunOverride={enabled} themeOverride={options.dark ? DARK_THEME : LIGHT_THEME}
                      useChat={options.noChat ? undefined : useChat} />
                  </div>
                ))}
              </div>
            </div>
          </StrictMode>,
        )
      })
    }
    function publish(text: string) {
      update(text)
      act(() => { for (const notify of listeners) notify() })
    }
    const tick = (ms: number) => act(() => { vi.advanceTimersByTime(ms) })
    const frames = () => Array.from(host.querySelectorAll('iframe'))
    return { coordinator, open, close, read, render, publish, tick, frames }
  }

  it('reacts to the node reader even when the fence props freeze, with exact order, meta and body', () => {
    const { render, publish, frames, tick } = setup()
    const prefix = '````text\n' + block(fragment) + '````\n' + block(fragment)
    const meta = 'title="Second"'
    const head = prefix + '~~~~embed-html ' + meta + '\n' + fragment + '\n'
    render(head, [[fragment], [fragment, meta]])
    expect(frames()).toHaveLength(1)
    const first = frames()[0]
    for (const ending of ['~~~\n', '````\n', '~~~~', '~~~~ text\n']) {
      publish(head + ending)
      tick(700)
      expect(frames()).toEqual([first])
    }
    publish(head + '~~~~~\n')
    expect(frames()).toHaveLength(2)
    expect(frames()[0]).toBe(first)
    expect(frames()[1]!.title).toBe('Second')
  })

  it('does not accept mismatched or ambiguous snapshot evidence', () => {
    const { render, publish, tick, frames } = setup()
    render(block(fragment, 'title=X'), [[fragment]])
    publish(block('<button>Other</button>'))
    publish(block(fragment) + block(fragment))
    tick(1000)
    expect(frames()).toHaveLength(0)
  })

  it.each([
    ['a list example', '- ~~~~markdown\n  ~~~embed-html\n  ' + fragment + '\n  ~~~\n  ~~~~\n\n~~~embed-html\n' + fragment],
    ['an HTML comment', '<!--\n' + block(fragment) + '-->\n\n> ~~~embed-html\n> ' + fragment],
  ])('STR-1: does not borrow the closing marker from %s for an identical, unfinished fragment', (_, text) => {
    const { render, tick, frames } = setup()
    // DSH renders the example as literal text and gives only the last fragment a seat.
    render(text, [[fragment]])
    tick(550)
    expect(frames()).toHaveLength(0)
    render(text, [[fragment]], { status: 'settled' })
    expect(frames()).toHaveLength(1)
  })

  it('STR-1: a known opener width cannot authorize a fragment when Markdown is ambiguous', () => {
    const { render, tick, frames } = setup()
    const text = '<!-- earlier comment -->\n\n' + block(fragment, '', '~~~~')
    render(text, [[fragment]])
    tick(550)
    expect(frames()).toHaveLength(0)
    render(text, [[fragment]], { status: 'settled' })
    expect(frames()).toHaveLength(1)
  })

  it('STR-2: a new sibling can commit after the reader publishes a frozen fragment’s closing line', async () => {
    const { render, publish, frames } = setup()
    const prefix = block(fragment)
    render(prefix.slice(0, -5), [[fragment]])
    const text = prefix + block(fragment, side)
    publish(text)
    expect(frames()).toHaveLength(0)
    render(text, [[fragment], [fragment, side]])
    await act(async () => { await Promise.resolve() })
    const first = frames()[0]
    expect(first).toBeDefined()
    publish(text + block(fragment))
    expect(frames()[0]).toBe(first)
  })

  it('keeps the first slot reserved when a later document becomes ready first', () => {
    const { render, tick, open, frames } = setup()
    const seats: [string, string][] = [[fragment, side], [doc, side]]
    // A quoted fence cannot be attributed by the top-level boundary check.
    const text = block(fragment, side).trim().split('\n').map(line => '> ' + line).join('\n') +
      '\n\n' + block(doc, side)
    render(text, seats)
    tick(501)
    expect(open).not.toHaveBeenCalled()
    expect(frames()).toHaveLength(1)
    const second = frames()[0]
    render(text, seats, { status: 'settled' })
    expect(open).toHaveBeenCalledTimes(1)
    expect(frames()[0]).toBe(second)
  })

  it('GUI-2: rejects a false document end, an oversized body and a partial closer', () => {
    const { render, tick, open, frames } = setup()
    for (const code of [doc + '<script>let s = "</html>', fragment + 'é'.repeat(65536)]) {
      render(block(code, side), [[code, side]])
      tick(650)
    }
    render('```embed-html placement=sidebar\n' + doc + '\n``', [[doc + '\n``', side]])
    tick(650)
    expect(open).not.toHaveBeenCalled()
    expect(frames()).toHaveLength(0)
  })

  it('STR-2: a real replacement revokes the hosted preview and never reopens it automatically', () => {
    const { coordinator, render, open, close, frames } = setup()
    render(block(doc, side), [[doc, side]])
    render(block(fragment, side), [[fragment, side]])
    expect(close).toHaveBeenCalledTimes(1)
    expect(coordinator.getSnapshot().byPreviewId.size).toBe(0)
    expect(open).toHaveBeenCalledTimes(1)
    expect(frames()).toHaveLength(0)
  })

  it('SIDE-2: skips files and inline widgets, reserves the first sidebar and inlines the rest', () => {
    const { render, frames, open, read, coordinator } = setup()
    const file = 'title: File\nfile: demos/queue.html'
    const text = block(fragment) + block(file, side) + block(fragment, side) + block(fragment, side)
    const seats: [string, string?][] = [[fragment], [file, side], [fragment, side], [fragment, side]]
    render(text, seats)
    expect(open).toHaveBeenCalledTimes(1)
    expect(host.querySelectorAll('[data-slot]')[2]!.querySelector('[data-bmd-action="return-inline"]')).not.toBeNull()
    expect(coordinator.getSnapshot().byPreviewId.size).toBe(1)
    const originals = frames()
    expect(originals).toHaveLength(2)
    render(text, seats, { status: 'settled' })
    expect(frames()).toEqual(originals)
    expect(open).toHaveBeenCalledTimes(1)
    expect(read).not.toHaveBeenCalled()
    render(text, seats, { status: 'settled', step: 'history' })
    expect(frames()).toHaveLength(3)
    expect(open).toHaveBeenCalledTimes(1)
    expect(read).not.toHaveBeenCalled()
  })

  it.each([
    ['plain text', ''],
    ['an ambiguous HTML comment', '<!-- earlier comment -->\n\n'],
  ])('STR-2: retains the hosted instance through split closers, whitespace, theme, and settlement after %s', (_, prefix) => {
    const { render, open, close, tick, frames, coordinator } = setup()
    const head = prefix + '````embed-html ' + side + '\n'
    render(head + doc, [[doc, side]])
    tick(499)
    expect(open).not.toHaveBeenCalled()
    tick(1)
    expect(open).toHaveBeenCalledTimes(1)
    const id = open.mock.calls[0]![0]
    for (const suffix of ['  ', '\n`', '\n``', '\n```']) {
      render(head + doc + suffix, [[doc + suffix, side]], { dark: true })
      tick(600)
      expect(coordinator.getByPreviewId(id)).toBeDefined()
    }
    render(head + doc + '\n````\nMore', [[doc, side]], { status: 'settled' })
    expect(close).not.toHaveBeenCalled()
    expect(frames()).toHaveLength(0)
    act(() => { coordinator.releaseByPreviewId(id) })
    render(head + doc + '\n````\nMore', [[doc, side]], { status: 'settled', dark: true })
    expect(open).toHaveBeenCalledTimes(1)
    expect(frames()).toHaveLength(0)
    expect(host.querySelector('[data-bmd-action="open-preview"]')).not.toBeNull()
  })

  it.each(['chat', 'sidebar'])('STR-2 / SIDE-1: keeps the returned iframe through whitespace after Return inline from %s', (from) => {
    const { render, open, tick, frames, coordinator } = setup()
    const head = '~~~embed-html ' + side + '\n'
    render(head + doc, [[doc, side]])
    tick(500)
    expect(open).toHaveBeenCalledTimes(1)
    act(() => {
      if (from === 'sidebar') coordinator.requestReturnInline(open.mock.calls[0]![0])
      else host.querySelector<HTMLButtonElement>('[data-bmd-action="return-inline"]')!.click()
    })
    const first = frames()[0]
    expect(first).toBeDefined()
    // A blank line before the closer adds a newline to DSH's fence body.
    render(head + doc + '\n\n', [[doc + '\n', side]])
    expect(frames()[0]).toBe(first)
    render(head + doc + '\n\n~~', [[doc + '\n\n~~', side]])
    expect(frames()[0]).toBe(first)
    render(block(doc + '\n', side, '~~~'), [[doc + '\n', side]], { status: 'settled' })
    expect(frames()[0]).toBe(first)
    render(block(fragment, side), [[fragment, side]], { status: 'settled' })
    expect(frames()).toHaveLength(0)
    expect(open).toHaveBeenCalledTimes(1)
  })

  it('GUI-1: returning inline never grants manual consent for changed whitespace', () => {
    const { render, open, coordinator, frames } = setup()
    render(block(doc, side), [[doc, side]])
    act(() => { coordinator.requestReturnInline(open.mock.calls[0]![0]) })
    expect(frames()).toHaveLength(1)
    render(block(doc + ' ', side), [[doc + ' ', side]], { status: 'settled', enabled: false })
    expect(frames()).toHaveLength(0)
  })

  it('never reopens after Return inline, including across settlement and preference toggles', () => {
    const { render, frames, coordinator, open } = setup()
    const text = block(doc, side)
    render(text, [[doc, side]])
    act(() => { coordinator.requestReturnInline(open.mock.calls[0]![0]) })
    const first = frames()[0]
    expect(first).toBeDefined()
    render(text, [[doc, side]], { enabled: false })
    expect(frames()[0]).toBe(first)
    for (const enabled of [true, false, true]) {
      render(text, [[doc, side]], { status: 'settled', enabled })
      expect(frames()[0]).toBe(first)
    }
    expect(open).toHaveBeenCalledTimes(1)
  })

  it('revokes automatic ownership on opt-out, preserves explicit opens and scopes attempts by session and node', () => {
    const { render, frames, close, open, coordinator } = setup()
    const text = block(doc, side)
    render(text, [[doc, side]])
    render(text, [[doc, side]], { enabled: false })
    expect(close).toHaveBeenCalledTimes(1)
    expect(coordinator.getSnapshot().byPreviewId.size).toBe(0)
    render(text, [[doc, side]])
    expect(open).toHaveBeenCalledTimes(1)
    render(text, [[doc, side]], { step: 'next' })
    render(text, [[doc, side]], { session: 'other', step: 'next' })
    expect(open).toHaveBeenCalledTimes(3)
    render(text, [[doc, side]], { enabled: false, status: 'settled', session: 'other', step: 'next' })
    act(() => host.querySelector<HTMLButtonElement>('[data-bmd-action="open-preview"]')!.click())
    expect(open).toHaveBeenCalledTimes(4)
    expect(frames()).toHaveLength(0)
    expect(coordinator.getSnapshot().byPreviewId.size).toBe(1)
  })

  it('skips interrupted, reasoning, disabled and unidentified sources, but allows early normal settlement', () => {
    const { render, open, tick } = setup()
    const text = block(doc, side)
    render(text, [[doc, side]], { reasoning: true, step: 'reasoning' })
    render(text, [[doc, side]], { noChat: true, step: 'unknown' })
    render(text, [[doc, side]], { enabled: false, step: 'disabled' })
    render(text.slice(0, -5), [[doc, side]])
    tick(100)
    render(text, [[doc, side]], { status: 'interrupted' })
    expect(open).not.toHaveBeenCalled()
    render(text.slice(0, -5), [[doc, side]], { step: 'fresh' })
    tick(100)
    render(text, [[doc, side]], { step: 'fresh', status: 'settled' })
    expect(open).toHaveBeenCalledTimes(1)
  })

  it('does not retry failed or unavailable hosts or silently run the first widget inline', () => {
    const { render, frames, open, coordinator } = setup()
    open.mockReturnValueOnce({ ok: false, reason: 'Host refused the preview' })
    const text = block(fragment, side)
    render(text, [[fragment, side]])
    expect(host.textContent).toContain('Host refused')
    expect(coordinator.getSnapshot().byPreviewId.size).toBe(0)
    render(text, [[fragment, side]], { status: 'settled' })
    render(text, [[fragment, side]], { step: 'other', available: false })
    render(text, [[fragment, side]], { step: 'other', available: true })
    expect(open).toHaveBeenCalledTimes(1)
    expect(frames()).toHaveLength(0)
  })
})
