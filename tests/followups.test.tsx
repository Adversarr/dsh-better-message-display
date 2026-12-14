// @vitest-environment jsdom
import { act, StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { FollowupsBlock } from '../src/client/followups/FollowupsBlock.tsx'
import { parseFollowups } from '../src/client/followups/parse.ts'
import { LIGHT_THEME } from './test-themes.ts'
import type { ChatSnapshotView, InputActions, InputStateSnapshot, TokenSpan } from '../src/types/dsh.d.ts'

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

describe('FollowupsBlock & parser (FLW-1)', () => {
  let container: HTMLDivElement | null = null
  let root: ReturnType<typeof createRoot> | null = null

  afterEach(() => {
    if (root) {
      act(() => root!.unmount())
      root = null
    }
    container?.remove()
    container = null
  })

  it('trims lines, skips blanks, treats text literally, caps at 4, and omits empty blocks', () => {
    expect(parseFollowups('\n   \n\t\n')).toEqual([])
    expect(
      parseFollowups(
        [
          '  First suggestion  ',
          '',
          'Second suggestion',
          '   ',
          'Third suggestion',
          'Fourth suggestion',
          'Fifth (dropped)',
          'Sixth (dropped)',
        ].join('\n'),
      ),
    ).toEqual([
      'First suggestion',
      'Second suggestion',
      'Third suggestion',
      'Fourth suggestion',
    ])
  })

  it('activates ONLY the trailing block in a finalized assistant answer; Reasoning and mid-answer blocks stay inert', () => {
    const chatNodes = new Map<string, ReturnType<ChatSnapshotView['nodes']['get']>>()
    chatNodes.set('step-1', {
      kind: 'assistant-step',
      data: {
        status: 'settled',
        blocks: [
          { kind: 'reasoning', text: '```followups\nFrom reasoning\n```' },
          { kind: 'text', text: 'Middle\n```followups\nMid\n```\nMore prose\n```followups\nTrail\n```' },
        ],
      },
    })
    const stableChatSnap: ChatSnapshotView = {
      order: ['step-1'],
      nodes: { get: (k) => chatNodes.get(k) },
    }
    const useChat = <T,>(sel: (s: ChatSnapshotView) => T) => sel(stableChatSnap)

    container = document.createElement('div')
    document.body.appendChild(container)
    root = createRoot(container)

    act(() => {
      root!.render(
        <StrictMode>
          <div>
            {/* Reasoning container */}
            <div data-slot="conversation.chat.reasoning.body" data-variant="think">
              <div data-chat-flow-kind="assistant-step" data-chat-group-part="response" data-chat-node-key="step-1">
                <div>
                  <div data-slot="conversation.chat.markdown.fence">
                    <FollowupsBlock
                      lang="followups"
                      code="From reasoning"
                      streaming={false}
                      themeOverride={LIGHT_THEME}
                      useChat={useChat}
                    />
                  </div>
                </div>
              </div>
            </div>

            {/* Real assistant response with mid-answer + trailing followups */}
            <div data-chat-flow-kind="assistant-step" data-chat-group-part="response" data-chat-node-key="step-1">
              <div data-text-interaction-source="">
                <div className="fenceSeat">
                  <div data-slot="conversation.chat.markdown.fence">
                    <FollowupsBlock
                      lang="followups"
                      code="Mid-answer suggestion"
                      streaming={false}
                      themeOverride={LIGHT_THEME}
                      useChat={useChat}
                    />
                  </div>
                </div>
                <p>More prose after mid block</p>
                <div className="fenceSeat">
                  <div data-slot="conversation.chat.markdown.fence">
                    <FollowupsBlock
                      lang="followups"
                      code={'One\nTwo\nThree\nFour\nFive'}
                      streaming={false}
                      themeOverride={LIGHT_THEME}
                      useChat={useChat}
                    />
                  </div>
                </div>
              </div>
            </div>
          </div>
        </StrictMode>,
      )
    })

    const blocks = container.querySelectorAll('[data-bmd-block="followups"]')
    expect(blocks).toHaveLength(3)
    expect(blocks[0]?.getAttribute('data-bmd-status')).toBe('inert')
    expect(blocks[1]?.getAttribute('data-bmd-status')).toBe('inert')
    expect(blocks[2]?.getAttribute('data-bmd-status')).toBe('active')
    expect((blocks[2] as HTMLElement).style.marginTop).toBe('')
    expect(blocks[2]?.querySelectorAll('[data-bmd-followup-chip]')).toHaveLength(4)
  })

  it.each([undefined, 'completed', 'pending'])('FLW-1 leaves status %s inert without positive settlement', status => {
    const snap: ChatSnapshotView = {
      order: ['step'],
      nodes: new Map([['step', { kind: 'assistant-step', data: { status, blocks: [{ kind: 'text', text: 'Answer' }] } }]]),
    }
    container = document.createElement('div')
    document.body.appendChild(container)
    root = createRoot(container)
    act(() => {
      root!.render(
        <div data-chat-flow-kind="assistant-step" data-chat-group-part="response" data-chat-node-key="step">
          <div data-slot="conversation.chat.markdown.fence">
            <FollowupsBlock lang="followups" code="Continue" streaming={false} useChat={select => select(snap)} />
          </div>
        </div>,
      )
    })
    expect(container.querySelector('[data-bmd-block="followups"]')?.getAttribute('data-bmd-status')).toBe('inert')
    expect(container.querySelector('[data-bmd-followup-chip]')).toBeNull()
  })

  it('Regression #5: nested list/blockquote mid-answer followups, missing snapshots, and interrupted/running turns all fail closed to inert', () => {
    const chatNodes = new Map<string, ReturnType<ChatSnapshotView['nodes']['get']>>()
    chatNodes.set('step-settled', {
      kind: 'assistant-step',
      data: {
        status: 'settled',
        blocks: [{ kind: 'text', text: 'List item + prose' }],
      },
    })
    chatNodes.set('step-interrupted', {
      kind: 'assistant-step',
      data: {
        status: 'interrupted',
        blocks: [{ kind: 'text', text: 'Stopped early' }],
      },
    })
    chatNodes.set('step-running', {
      kind: 'assistant-step',
      data: {
        status: 'running',
        blocks: [{ kind: 'text', text: 'Still running' }],
      },
    })
    const stableChatSnap: ChatSnapshotView = {
      order: ['step-settled', 'step-interrupted', 'step-running'],
      nodes: { get: (k) => chatNodes.get(k) },
    }
    const useChat = <T,>(sel: (s: ChatSnapshotView) => T) => sel(stableChatSnap)

    container = document.createElement('div')
    document.body.appendChild(container)
    root = createRoot(container)

    act(() => {
      root!.render(
        <StrictMode>
          <div>
            {/* 1. Nested inside a list item followed by additional answer prose */}
            <div data-chat-flow-kind="assistant-step" data-chat-group-part="response" data-chat-node-key="step-settled">
              <div data-text-interaction-source="">
                <ul>
                  <li>
                    <div className="fenceSeat">
                      <div data-slot="conversation.chat.markdown.fence">
                        <FollowupsBlock
                          lang="followups"
                          code="Nested inside list"
                          streaming={false}
                          themeOverride={LIGHT_THEME}
                          useChat={useChat}
                        />
                      </div>
                    </div>
                  </li>
                </ul>
                <p>Additional answer prose after the list</p>
              </div>
            </div>

            {/* 2. Nested inside blockquote followed by horizontal rule */}
            <div data-chat-flow-kind="assistant-step" data-chat-group-part="response" data-chat-node-key="step-settled">
              <div data-text-interaction-source="">
                <blockquote>
                  <div data-slot="conversation.chat.markdown.fence">
                    <FollowupsBlock
                      lang="followups"
                      code="Inside quote"
                      streaming={false}
                      themeOverride={LIGHT_THEME}
                      useChat={useChat}
                    />
                  </div>
                </blockquote>
                <hr />
              </div>
            </div>

            {/* 3. Missing useChat / snapshot -> MUST fail closed */}
            <div data-chat-flow-kind="assistant-step" data-chat-group-part="response" data-chat-node-key="step-settled">
              <div data-text-interaction-source="">
                <div data-slot="conversation.chat.markdown.fence">
                  <FollowupsBlock
                    lang="followups"
                    code="Missing snapshot"
                    streaming={false}
                    themeOverride={LIGHT_THEME}
                  />
                </div>
              </div>
            </div>

            {/* 4. Interrupted assistant step -> MUST fail closed */}
            <div data-chat-flow-kind="assistant-step" data-chat-group-part="response" data-chat-node-key="step-interrupted">
              <div data-text-interaction-source="">
                <div data-slot="conversation.chat.markdown.fence">
                  <FollowupsBlock
                    lang="followups"
                    code="Interrupted turn"
                    streaming={false}
                    themeOverride={LIGHT_THEME}
                    useChat={useChat}
                  />
                </div>
              </div>
            </div>

            {/* 5. Running assistant step -> MUST fail closed */}
            <div data-chat-flow-kind="assistant-step" data-chat-group-part="response" data-chat-node-key="step-running">
              <div data-text-interaction-source="">
                <div data-slot="conversation.chat.markdown.fence">
                  <FollowupsBlock
                    lang="followups"
                    code="Running turn"
                    streaming={false}
                    themeOverride={LIGHT_THEME}
                    useChat={useChat}
                  />
                </div>
              </div>
            </div>
          </div>
        </StrictMode>,
      )
    })

    const blocks = container.querySelectorAll('[data-bmd-block="followups"]')
    expect(blocks).toHaveLength(5)
    for (const block of blocks) {
      expect(block.getAttribute('data-bmd-status')).toBe('inert')
      expect(block.querySelectorAll('[data-bmd-followup-chip]')).toHaveLength(0)
    }
  })

  it('preserves forward AND reversed selections by collapsing to Math.max(start, end), never calls setDraft/submit, and falls back to Copy on stale/locked drafts', async () => {
    const insertedCalls: Array<{ text: string; span: TokenSpan }> = []
    let capturedSpan: TokenSpan = { start: 6, end: 10, draftRev: 5 }
    let insertReturns = true

    const inputActions: InputActions = {
      captureInsertion: vi.fn(() => capturedSpan),
      insertText: vi.fn((text: string, span: TokenSpan) => {
        insertedCalls.push({ text, span })
        return insertReturns
      }),
      setDraft: vi.fn(),
      submit: vi.fn(),
    }
    let inputSnap: InputStateSnapshot = { draft: 'alpha BETA gamma', draftRev: 5, phase: 'plain' }
    const useInput = <T,>(sel: (s: InputStateSnapshot) => T) => sel(inputSnap)
    const copyOverride = vi.fn(async () => {})

    container = document.createElement('div')
    document.body.appendChild(container)
    root = createRoot(container)

    const renderBlock = (streaming = false) => {
      act(() => {
        root!.render(
          <StrictMode>
            <FollowupsBlock
              lang="followups"
              meta='title="Next steps"'
              code={'Explore jitter?\nCompare backoff?'}
              streaming={streaming}
              themeOverride={LIGHT_THEME}
              isTrailingOverride={true}
              inputActions={inputActions}
              useInput={useInput}
              copyTextOverride={copyOverride}
            />
          </StrictMode>,
        )
      })
    }

    // While streaming, zero active buttons
    renderBlock(true)
    expect(container.querySelectorAll('[data-bmd-followup-chip]')).toHaveLength(0)

    // Settled: forward selection [6, 10] -> collapsed to [10, 10]
    renderBlock(false)
    const chip0 = container.querySelector('[data-bmd-followup-chip="0"]') as HTMLButtonElement
    act(() => chip0.click())
    expect(insertedCalls).toEqual([
      { text: ' Explore jitter?', span: { start: 10, end: 10, draftRev: 5 } },
    ])
    expect(inputActions.setDraft).not.toHaveBeenCalled()
    expect(inputActions.submit).not.toHaveBeenCalled()

    // Reversed selection [10, 6] -> ALSO collapsed to [10, 10]
    capturedSpan = { start: 10, end: 6, draftRev: 6 }
    act(() => chip0.click())
    expect(insertedCalls[1]).toEqual({
      text: ' Explore jitter?',
      span: { start: 10, end: 10, draftRev: 6 },
    })

    // Stale draft (insertText returns false) -> zero retry, shows Copy button
    insertReturns = false
    const callsBefore = insertedCalls.length
    act(() => chip0.click())
    expect(insertedCalls.length).toBe(callsBefore + 1)
    const copyBtn = container.querySelector('[data-bmd-action="copy-followup"]') as HTMLButtonElement
    expect(copyBtn).not.toBeNull()
    await act(async () => copyBtn.click())
    expect(copyOverride).toHaveBeenCalledWith('Explore jitter?')

    // Locked composer (phase='sending') -> skips insertText and offers Copy
    insertReturns = true
    inputSnap = { ...inputSnap, phase: 'sending' }
    renderBlock(false)
    const callsBeforeLock = insertedCalls.length
    act(() => (container!.querySelector('[data-bmd-followup-chip="1"]') as HTMLButtonElement).click())
    expect(insertedCalls.length).toBe(callsBeforeLock)
    expect(container.querySelector('[data-bmd-action="copy-followup"]')).not.toBeNull()
  })

  it('visually mutes historical turn followups while keeping the latest turn active and prominent', () => {
    container = document.createElement('div')
    document.body.appendChild(container)
    root = createRoot(container)

    const nodes = new Map([
      ['turn-1', { kind: 'assistant-step', data: { status: 'settled', blocks: [{ kind: 'text', text: 'turn 1' }] } }],
      ['turn-2', { kind: 'assistant-step', data: { status: 'settled', blocks: [{ kind: 'text', text: 'turn 2' }] } }],
    ])
    const snap: ChatSnapshotView = { order: ['turn-1', 'turn-2'], nodes }
    const useChat = <T,>(sel: (s: ChatSnapshotView) => T) => sel(snap)

    act(() => {
      root!.render(
        <StrictMode>
          <div>
            <div data-chat-flow-kind="assistant-step" data-chat-group-part="response" data-chat-node-key="turn-1">
              <div data-slot="conversation.chat.markdown.fence">
                <FollowupsBlock
                  lang="followups"
                  code={'Older suggestion'}
                  streaming={false}
                  themeOverride={LIGHT_THEME}
                  useChat={useChat}
                />
              </div>
            </div>
            <div data-chat-flow-kind="assistant-step" data-chat-group-part="response" data-chat-node-key="turn-2">
              <div data-slot="conversation.chat.markdown.fence">
                <FollowupsBlock
                  lang="followups"
                  code={'Latest suggestion'}
                  streaming={false}
                  themeOverride={LIGHT_THEME}
                  useChat={useChat}
                />
              </div>
            </div>
          </div>
        </StrictMode>,
      )
    })

    const blocks = container.querySelectorAll('[data-bmd-block="followups"]')
    expect(blocks).toHaveLength(2)
    expect(blocks[0]?.getAttribute('data-bmd-followups-stale')).toBe('true')
    expect(blocks[1]?.getAttribute('data-bmd-followups-stale')).toBe('false')
  })

  it('Review regression: separate conversation containers do not mute each other’s latest followups', () => {
    container = document.createElement('div')
    document.body.appendChild(container)
    root = createRoot(container)

    const snapA: ChatSnapshotView = {
      order: ['conv-a-1'],
      nodes: new Map([
        ['conv-a-1', { kind: 'assistant-step', data: { status: 'settled', blocks: [{ kind: 'text', text: 'A' }] } }],
      ]),
    }
    const snapB: ChatSnapshotView = {
      order: ['conv-b-1'],
      nodes: new Map([
        ['conv-b-1', { kind: 'assistant-step', data: { status: 'settled', blocks: [{ kind: 'text', text: 'B' }] } }],
      ]),
    }
    const useChatA = <T,>(sel: (s: ChatSnapshotView) => T) => sel(snapA)
    const useChatB = <T,>(sel: (s: ChatSnapshotView) => T) => sel(snapB)

    act(() => {
      root!.render(
        <StrictMode>
          <div>
            <div data-conversation="A">
              <div data-chat-flow-kind="assistant-step" data-chat-group-part="response" data-chat-node-key="conv-a-1">
                <div data-slot="conversation.chat.markdown.fence">
                  <FollowupsBlock lang="followups" code={'Next A'} streaming={false} themeOverride={LIGHT_THEME} useChat={useChatA} />
                </div>
              </div>
            </div>
            <div data-conversation="B">
              <div data-chat-flow-kind="assistant-step" data-chat-group-part="response" data-chat-node-key="conv-b-1">
                <div data-slot="conversation.chat.markdown.fence">
                  <FollowupsBlock lang="followups" code={'Next B'} streaming={false} themeOverride={LIGHT_THEME} useChat={useChatB} />
                </div>
              </div>
            </div>
          </div>
        </StrictMode>,
      )
    })

    const blocks = container.querySelectorAll('[data-bmd-block="followups"]')
    expect(blocks).toHaveLength(2)
    expect(blocks[0]?.getAttribute('data-bmd-followups-stale')).toBe('false')
    expect(blocks[1]?.getAttribute('data-bmd-followups-stale')).toBe('false')
  })
})
