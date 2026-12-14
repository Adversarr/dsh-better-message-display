import { display, msg, useTranslation, type DisplayText } from '../messages.ts'
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import type { ReactNode } from 'react'
import type {
  ChatSnapshotView,
  FenceLayerProps,
  InputStateSnapshot,
  TokenSpan,
} from '../../types/dsh.d.ts'
import { parseFollowupsMeta } from '../meta.ts'
import { useDisplayDensity } from '../preferences.ts'
import { useDshTheme } from '../theme.ts'
import type { DshTheme } from '../theme.ts'
import { LocalBlockErrorBoundary } from '../ui/BlockShell.tsx'
import { formatFollowupInsertionText, parseFollowups } from './parse.ts'

export interface FollowupsBlockProps extends FenceLayerProps {
  readonly themeOverride?: DshTheme
  /** Test-only override for trailing assistant-answer attribution. */
  readonly isTrailingOverride?: boolean
  /** Optional clipboard writer override for deterministic unit testing. */
  readonly copyTextOverride?: (text: string) => Promise<void>
}

const REASONING_SELECTOR =
  '[data-slot="conversation.chat.reasoning.body"], [data-slot-factory="conversation.chat.reasoning.content"], [data-variant="think"]'
const ASSISTANT_RESPONSE_SELECTOR =
  '[data-chat-flow-kind="assistant-step"][data-chat-group-part="response"]'
const FENCE_SLOT_SELECTOR = '[data-slot="conversation.chat.markdown.fence"]'

const VISUAL_OR_STRUCTURAL_TAGS = new Set([
  'IMG',
  'SVG',
  'CANVAS',
  'IFRAME',
  'VIDEO',
  'AUDIO',
  'HR',
  'PRE',
  'CODE',
  'TABLE',
  'BUTTON',
  'INPUT',
])

const VISUAL_OR_STRUCTURAL_SELECTOR =
  'img, svg, canvas, iframe, video, audio, hr, pre, code, table, button, input, [data-slot]'

function hasMeaningfulTrailingNode(node: Node): boolean {
  if (node.nodeType === 3) {
    return (node.textContent ?? '').trim().length > 0
  }
  if (node.nodeType === 1) {
    const el = node as Element
    if ((el.textContent ?? '').trim().length > 0) return true
    if (VISUAL_OR_STRUCTURAL_TAGS.has(el.tagName.toUpperCase())) return true
    if (el.hasAttribute('data-slot')) return true
    if (el.querySelector(VISUAL_OR_STRUCTURAL_SELECTOR) !== null) return true
    return false
  }
  return false
}

/**
 * Positive trailing-only assistant-answer attribution verified against dsh-v0.3.0-rc.1 DOM & ChatSnapshot.
 * Ambiguous cases, missing snapshots, Reasoning blocks, running/interrupted turns, intermediate tool steps,
 * nested mid-answer blocks, and earlier duplicates fail closed (return false) and render as inert plain text.
 */
export function evaluateTrailingEligibility(
  rootEl: HTMLElement | null,
  chatSnapshot: ChatSnapshotView | null,
): boolean {
  if (!rootEl || !rootEl.isConnected) return false

  // 1. Exclude Reasoning ("Think") disclosures explicitly.
  if (rootEl.closest(REASONING_SELECTOR)) return false

  // 2. Positively require an enclosing assistant response flow item.
  const flowItem = rootEl.closest(ASSISTANT_RESPONSE_SELECTOR)
  if (!flowItem) return false

  // 3. Positively require ChatSnapshot attribution (fail closed if snapshot, key, or settled assistant step is absent).
  const nodeKey = flowItem.getAttribute('data-chat-node-key')
  if (!nodeKey || !chatSnapshot || !chatSnapshot.nodes || typeof chatSnapshot.nodes.get !== 'function') {
    return false
  }
  const node = chatSnapshot.nodes.get(nodeKey)
  if (!node || node.kind !== 'assistant-step') return false
  if (node.data?.interrupted === true) return false
  if (node.data?.status !== 'settled') return false
  if (!Array.isArray(node.data?.blocks)) return false

  let lastVisibleKind: string | null = null
  for (const block of node.data.blocks) {
    if (block.kind === 'reasoning') continue
    if (block.kind === 'text' && (!block.text || block.text.trim().length === 0)) continue
    lastVisibleKind = block.kind
  }
  if (lastVisibleKind !== 'text') return false

  // 4. Verify this fence is the very last followups seat inside the flow item.
  const allFollowupSeats = flowItem.querySelectorAll('[data-bmd-followups-seat="true"]')
  if (allFollowupSeats.length > 0 && allFollowupSeats[allFollowupSeats.length - 1] !== rootEl) {
    return false
  }

  // 5. Walk every ancestor from the fence slot up to the assistant response flow item to ensure
  //    no trailing prose, list items, or non-empty blocks follow (even when nested in lists/quotes).
  const fenceSlot = rootEl.closest(FENCE_SLOT_SELECTOR)
  if (!fenceSlot || !flowItem.contains(fenceSlot)) return false

  let cursor: HTMLElement | null = fenceSlot as HTMLElement
  while (cursor && cursor !== flowItem) {
    for (let sib = cursor.nextSibling; sib !== null; sib = sib.nextSibling) {
      if (hasMeaningfulTrailingNode(sib)) return false
    }
    cursor = cursor.parentElement
  }
  if (cursor !== flowItem) return false

  return true
}

/**
 * Returns true when this assistant response is followed by a newer turn in the SAME conversation
 * flow, allowing historical follow-up chips to render visually muted without cross-conversation leakage.
 */
export function evaluateIsHistoricalTurn(
  rootEl: HTMLElement | null,
  chatSnapshot: ChatSnapshotView | null = null,
): boolean {
  if (!rootEl || !rootEl.isConnected) return false
  const flowItem = rootEl.closest(ASSISTANT_RESPONSE_SELECTOR)
  if (!flowItem) return false

  // 1. Prefer session-scoped ChatSnapshot.order when available (strictly isolated to this conversation).
  const nodeKey = flowItem.getAttribute('data-chat-node-key')
  if (
    nodeKey &&
    chatSnapshot &&
    Array.isArray(chatSnapshot.order) &&
    chatSnapshot.nodes &&
    typeof chatSnapshot.nodes.get === 'function'
  ) {
    const idx = chatSnapshot.order.indexOf(nodeKey)
    if (idx !== -1) {
      for (let i = idx + 1; i < chatSnapshot.order.length; i++) {
        const laterNode = chatSnapshot.nodes.get(chatSnapshot.order[i]!)
        if (!laterNode) continue
        if (laterNode.kind === 'assistant-step' || laterNode.kind === 'user-message' || laterNode.kind === 'user') {
          return true
        }
      }
      return false
    }
  }

  // 2. Fallback: inspect only siblings inside the enclosing conversation flow container (never document-wide).
  const flowContainer = flowItem.parentElement
  if (!flowContainer) return false
  const siblingResponses = flowContainer.querySelectorAll(ASSISTANT_RESPONSE_SELECTOR)
  if (siblingResponses.length <= 1) return false
  return siblingResponses[siblingResponses.length - 1] !== flowItem
}

function InputStateObserver({
  useInput,
  onState,
}: {
  readonly useInput: NonNullable<FenceLayerProps['useInput']>
  readonly onState: (state: InputStateSnapshot | null) => void
}): null {
  const state = useInput((s) => s)
  useEffect(() => {
    onState(state)
  }, [state, onState])
  return null
}

function ChatStateObserver({
  useChat,
  onSnapshot,
}: {
  readonly useChat: NonNullable<FenceLayerProps['useChat']>
  readonly onSnapshot: (snap: ChatSnapshotView | null) => void
}): null {
  const snap = useChat((s) => s)
  useEffect(() => {
    onSnapshot(snap)
  }, [snap, onSnapshot])
  return null
}

function isEditablePhase(phase: InputStateSnapshot['phase'] | undefined): boolean {
  if (!phase) return true
  return phase === 'plain' || phase === 'claimed'
}

function FollowupsBlockInner({
  code,
  meta,
  streaming,
  children,
  inputActions,
  useInput,
  useChat,
  themeOverride,
  isTrailingOverride,
  copyTextOverride,
}: FollowupsBlockProps): ReactNode {
  const t = useTranslation()
  const hostTheme = useDshTheme()
  const theme = themeOverride ?? hostTheme
  const density = useDisplayDensity()
  const compact = density === 'compact'

  const rootRef = useRef<HTMLDivElement | null>(null)
  const inputStateRef = useRef<InputStateSnapshot | null>(null)
  const chatSnapshotRef = useRef<ChatSnapshotView | null>(null)

  const [inputState, setInputState] = useState<InputStateSnapshot | null>(null)
  const [chatSnapshot, setChatSnapshot] = useState<ChatSnapshotView | null>(null)
  const [trailingEligible, setTrailingEligible] = useState<boolean>(
    isTrailingOverride ?? false,
  )
  const [isHistoricalTurn, setIsHistoricalTurn] = useState(false)
  const [statusMessage, setStatusMessage] = useState<DisplayText | null>(null)
  const [fallbackCopyText, setFallbackCopyText] = useState<string | null>(null)
  const [lastCode, setLastCode] = useState(code)
  if (lastCode !== code) {
    setLastCode(code)
    if (statusMessage !== null) setStatusMessage(null)
    if (fallbackCopyText !== null) setFallbackCopyText(null)
  }

  const handleInputState = useCallback((state: InputStateSnapshot | null) => {
    inputStateRef.current = state
    setInputState(state)
  }, [])

  const handleChatSnapshot = useCallback((snap: ChatSnapshotView | null) => {
    chatSnapshotRef.current = snap
    setChatSnapshot(snap)
  }, [])

  const parsedMeta = useMemo(() => parseFollowupsMeta(meta), [meta])
  const suggestions = useMemo(() => (streaming ? [] : parseFollowups(code)), [streaming, code])

  const recheckTrailing = useCallback((): boolean => {
    if (typeof isTrailingOverride === 'boolean') return isTrailingOverride
    return evaluateTrailingEligibility(rootRef.current, chatSnapshotRef.current)
  }, [isTrailingOverride])

  useLayoutEffect(() => {
    const updateHistorical = () => {
      const stale = evaluateIsHistoricalTurn(rootRef.current, chatSnapshotRef.current)
      setIsHistoricalTurn((prev) => (prev === stale ? prev : stale))
    }
    if (typeof isTrailingOverride === 'boolean') {
      setTrailingEligible(isTrailingOverride)
      updateHistorical()
      return
    }
    const update = () => {
      const next = evaluateTrailingEligibility(rootRef.current, chatSnapshotRef.current)
      setTrailingEligible((prev) => (prev === next ? prev : next))
      updateHistorical()
    }
    update()

    const flowItem = rootRef.current?.closest(ASSISTANT_RESPONSE_SELECTOR)
    if (!flowItem || typeof MutationObserver === 'undefined') return
    const observer = new MutationObserver(update)
    observer.observe(flowItem, { childList: true, subtree: true })
    const listParent = flowItem.parentElement
    let parentObserver: MutationObserver | null = null
    if (listParent) {
      parentObserver = new MutationObserver(updateHistorical)
      parentObserver.observe(listParent, { childList: true })
    }
    return () => {
      observer.disconnect()
      parentObserver?.disconnect()
    }
  }, [isTrailingOverride, streaming, code, chatSnapshot])

  const handleCopyFallback = useCallback(
    async (text: string) => {
      try {
        if (copyTextOverride) {
          await copyTextOverride(text)
        } else if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
          await navigator.clipboard.writeText(text)
        } else {
          throw new Error('Clipboard API unavailable')
        }
        setStatusMessage(msg('copiedSuggestion'))
      } catch {
        setStatusMessage(msg('noClipboard'))
      }
    },
    [copyTextOverride],
  )

  const handleChipClick = useCallback(
    (suggestion: string) => {
      if (streaming) return
      // Recheck trailing eligibility synchronously on click (never rely solely on mount state).
      if (!recheckTrailing()) {
        setTrailingEligible(false)
        return
      }

      setFallbackCopyText(null)

      const liveInput = inputStateRef.current
      if (!inputActions || typeof inputActions.captureInsertion !== 'function' || typeof inputActions.insertText !== 'function') {
        setStatusMessage(msg('noComposer'))
        setFallbackCopyText(suggestion)
        return
      }

      if (liveInput && !isEditablePhase(liveInput.phase)) {
        setStatusMessage(msg('locked'))
        setFallbackCopyText(suggestion)
        return
      }

      let captured: TokenSpan
      try {
        captured = inputActions.captureInsertion()
      } catch {
        setStatusMessage(msg('noSelection'))
        setFallbackCopyText(suggestion)
        return
      }

      // Preserve forward AND reversed nonempty selections by collapsing to Math.max(start, end).
      const insertEnd = Math.max(captured.start, captured.end)
      const collapsedSpan: TokenSpan = {
        start: insertEnd,
        end: insertEnd,
        draftRev: captured.draftRev,
      }
      const textToInsert = formatFollowupInsertionText(suggestion, insertEnd, liveInput?.draft)

      let inserted = false
      try {
        // Perform at most one revision-guarded insertion — never retry, never setDraft, never submit!
        inserted = inputActions.insertText(textToInsert, collapsedSpan)
      } catch {
        inserted = false
      }

      if (inserted) {
        setStatusMessage(msg('inserted'))
      } else {
        setStatusMessage(
          msg('stale'),
        )
        setFallbackCopyText(suggestion)
      }
    },
    [streaming, recheckTrailing, inputActions],
  )

  const observers = (
    <>
      {useInput ? <InputStateObserver useInput={useInput} onState={handleInputState} /> : null}
      {useChat ? <ChatStateObserver useChat={useChat} onSnapshot={handleChatSnapshot} /> : null}
    </>
  )

  // 1. Streaming buffered state (zero active chips)
  if (streaming) {
    return (
      <div
        ref={rootRef}
        data-bmd-block="followups"
        data-bmd-followups-seat="true"
        data-bmd-status="streaming"
        style={{
          fontSize: '12px',
          color: theme.textMuted,
          padding: '6px 0',
          fontFamily: theme.fontSans,
        }}
      >
        {observers}
        {t('preparing')}
      </div>
    )
  }

  // 2. Empty settled block -> omit cleanly
  if (suggestions.length === 0) {
    return (
      <div ref={rootRef} data-bmd-followups-seat="true" data-bmd-followups-empty="true">
        {observers}
      </div>
    )
  }

  // 3. Non-trailing / Reasoning / ambiguous block -> remain inert plain text!
  if (!trailingEligible) {
    return (
      <div
        ref={rootRef}
        data-bmd-block="followups"
        data-bmd-followups-seat="true"
        data-bmd-status="inert"
      >
        {observers}
        {children !== undefined && children !== null ? (
          children
        ) : (
          <pre
            style={{
              margin: 0,
              padding: '8px 10px',
              borderRadius: '8px',
              border: `1px solid ${theme.border}`,
              backgroundColor: theme.bgBase,
              fontFamily: theme.fontMono,
              fontSize: '12px',
              lineHeight: 1.5,
              whiteSpace: 'pre-wrap',
              wordBreak: 'break-word',
              color: theme.textPrimary,
            }}
          >
            <code className="language-followups">{code}</code>
          </pre>
        )}
      </div>
    )
  }

  const composerLocked = Boolean(inputState && !isEditablePhase(inputState.phase))
  const heading = parsedMeta.title ?? t('suggestions')

  return (
    <div
      ref={rootRef}
      className={isHistoricalTurn ? 'bmd-followups-stale' : undefined}
      data-bmd-block="followups"
      data-bmd-followups-seat="true"
      data-bmd-status="active"
      data-bmd-followups-stale={isHistoricalTurn ? 'true' : 'false'}
      data-bmd-density={density}
      role="region"
      aria-label={heading}
      style={{
        padding: compact ? '4px 0' : '6px 0',
        color: theme.textPrimary,
        fontFamily: theme.fontSans,
        maxWidth: '100%',
        boxSizing: 'border-box',
      }}
    >
      {observers}
      <div
        style={{
          fontSize: '11px',
          fontWeight: 600,
          color: theme.textMuted,
          marginBottom: compact ? '5px' : '6px',
        }}
      >
        {heading}
      </div>

      <div
        style={{
          display: 'flex',
          flexWrap: 'wrap',
          gap: compact ? '6px' : '7px',
        }}
      >
        {suggestions.map((suggestion, idx) => (
          <button
            key={`flw-${idx}`}
            type="button"
            className="bmd-toolbar-btn"
            data-bmd-followup-chip={String(idx)}
            aria-label={t('insertSuggestion', { suggestion })}
            onClick={() => handleChipClick(suggestion)}
            style={{
              padding: compact || isHistoricalTurn ? '4px 10px' : '6px 11px',
              borderRadius: '999px',
              borderWidth: '1px',
              borderStyle: 'solid',
              borderColor: composerLocked ? theme.border : theme.borderStrong,
              backgroundColor: theme.bgSurface,
              color: theme.textPrimary,
              fontFamily: theme.fontSans,
              fontSize: compact || isHistoricalTurn ? '12px' : '13px',
              lineHeight: 1.35,
              textAlign: 'left',
              cursor: 'pointer',
              maxWidth: '100%',
              wordBreak: 'break-word',
            }}
          >
            {suggestion}
          </button>
        ))}
      </div>

      {statusMessage ? (
        <div
          role="status"
          aria-live="polite"
          data-bmd-followup-status="true"
          style={{
            marginTop: '8px',
            display: 'flex',
            flexWrap: 'wrap',
            alignItems: 'center',
            gap: '8px',
            fontSize: '12px',
            color: fallbackCopyText ? theme.errorText : theme.textMuted,
          }}
        >
          <span>{display(t, statusMessage)}</span>
          {fallbackCopyText ? (
            <button
              type="button"
              className="bmd-toolbar-btn"
              data-bmd-action="copy-followup"
              onClick={() => {
                void handleCopyFallback(fallbackCopyText)
              }}
              style={{
                padding: '2px 8px',
                borderRadius: '6px',
                borderWidth: '1px',
                borderStyle: 'solid',
                borderColor: theme.borderStrong,
                backgroundColor: theme.bgBase,
                color: theme.textPrimary,
                fontSize: '12px',
                fontFamily: theme.fontSans,
                cursor: 'pointer',
              }}
            >
              {t('copySuggestion')}
            </button>
          ) : null}
        </div>
      ) : null}
    </div>
  )
}

export function FollowupsBlock(props: FollowupsBlockProps): ReactNode {
  const hostTheme = useDshTheme()
  const theme = props.themeOverride ?? hostTheme
  return (
    <LocalBlockErrorBoundary
      lang="followups"
      rawCode={props.code}
      nativeChildren={props.children}
      theme={theme}
    >
      <FollowupsBlockInner {...props} />
    </LocalBlockErrorBoundary>
  )
}
