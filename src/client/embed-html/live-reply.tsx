import { createContext, useContext, useLayoutEffect, useRef } from 'react'
import type { ChatAssistantBlock, UseChatHook } from '../../types/dsh.d.ts'
import { matchFenceOpen, matchesFenceClose } from '../markdown/fence.ts'
import type { FenceOpenMatch } from '../markdown/fence.ts'
import { MAX_EMBED_HTML_BYTES } from './validate.ts'

const RESPONSE = '[data-chat-flow-kind="assistant-step"][data-chat-group-part="response"]'
const REASONING = '[data-slot="conversation.chat.reasoning.body"], [data-variant="think"], [data-slot-factory="conversation.chat.reasoning.content"]'
const SEAT = '[data-bmd-html-seat]'

export interface LiveReply {
  readonly nodeKey: string
  readonly status: string
  readonly firstSidebar: boolean
  readonly closedCode: string | null
  readonly markerLength: number
}

interface FenceEvidence {
  readonly opening: FenceOpenMatch
  readonly body: string | null
}

interface FenceScan {
  fences: FenceEvidence[]
  ambiguous: boolean
}

// DSH publishes a new blocks array per text delta. Share the narrow boundary
// check across seats, and never use snapshot HTML as the execution payload.
type Evidence = WeakMap<readonly ChatAssistantBlock[], FenceScan>
export const EvidenceContext = createContext<Evidence | null>(null)

function readFences(evidence: Evidence | null, blocks: readonly ChatAssistantBlock[]): FenceScan {
  const cached = evidence?.get(blocks)
  if (cached !== undefined) return cached
  const fences: FenceEvidence[] = []
  let ambiguous = false
  for (const block of blocks) {
    if (block.kind !== 'text' || !block.text) continue
    const text = block.text.replace(/\r\n?/g, '\n')
    // Visit possible delimiters and HTML block starts without splitting the growing script.
    // A list or quote can start a literal example that contains top-level-looking
    // fences. In that case the seat count, metadata and text can all match by accident.
    let opening: FenceOpenMatch | null = null
    let start = 0
    let indent = 0
    for (const match of text.matchAll(/(?:^|\n)([ \t>+*\d().-]*)(`{3,}[^\n]*|~{3,}[^\n]*|<[!?/a-zA-Z])/g)) {
      const line = match[2]!
      if (!/^ {0,3}$/.test(match[1]!) || line.startsWith('<')) {
        // Keep scanning for opener widths so an existing document can survive
        // a split closer. Ambiguous structure can never confirm a fragment.
        if (!opening) ambiguous = true
        continue
      }
      const end = match.index + match[0].length
      if (!opening) {
        opening = matchFenceOpen(line)
        start = end + 1
        indent = match[1]!.length
        continue
      }
      if (!matchesFenceClose(line, opening)) continue
      // DSH bypasses empty bodies. A final line can still grow into something
      // other than a closing fence, so require its line break while streaming.
      if (opening.lang === 'embed-html' && match.index > start) {
        const raw = text.slice(start, match.index)
        const body = indent ? raw.replace(new RegExp('^ {0,' + indent + '}', 'gm'), '') : raw
        if (body) {
          fences.push({ opening, body: end < text.length && body.length <= MAX_EMBED_HTML_BYTES ? body : null })
        }
      }
      opening = null
    }
    if (opening?.lang === 'embed-html' && start < text.length) {
      fences.push({ opening, body: null })
    }
  }
  const scan = { fences, ambiguous }
  evidence?.set(blocks, scan)
  return scan
}

interface ObserverProps {
  readonly useChat: UseChatHook
  readonly code: string
  readonly meta?: string
  readonly sidebar: boolean
  readonly streaming: boolean
  readonly onReply: (reply: LiveReply | null) => void
}

/** Only mounted for opt-in live seats. No document-wide search, history parsing or polling. */
export function LiveReplyObserver({ useChat, code, meta, sidebar, streaming, onReply }: ObserverProps) {
  const evidence = useContext(EvidenceContext)
  const marker = useRef<HTMLSpanElement>(null)
  // Prefer DSH's narrow node subscription, but follow snapshot replacements
  // when a host only offers the get() reader.
  const reader = useChat(s => s.nodes?.source ? s.nodes : s)
  useLayoutEffect(() => {
    const nodes = 'nodes' in reader ? reader.nodes : reader
    const el = marker.current
    const flow = el?.closest(RESPONSE)
    const nodeKey = flow?.getAttribute('data-chat-node-key')
    if (!el || !flow || !nodeKey || el.closest(REASONING) || !nodes?.get) {
      onReply(null)
      return
    }

    const source = nodes.source?.(nodeKey)
    let waitForSeats: MutationObserver | undefined
    let confirmed = false
    const update = () => {
      // Appended prose and new siblings cannot un-close a verified block.
      // A different code prop starts a new check, as does settlement.
      if (confirmed) return
      const node = source ? source.getSnapshot() : nodes.get(nodeKey)
      if (!el.isConnected || node?.kind !== 'assistant-step' || !node.data?.blocks) {
        onReply(null)
        return
      }
      const seats = Array.from(flow.querySelectorAll(SEAT)).filter(
        seat => seat.closest(RESPONSE) === flow && !seat.closest(REASONING),
      )
      const index = seats.indexOf(el)
      const { fences, ambiguous } = streaming
        ? readFences(evidence, node.data.blocks)
        : { fences: [], ambiguous: false }
      // The node reader can publish the next fence before React commits its
      // seat. Reconcile after that insertion even if our own props froze.
      if (streaming && !ambiguous && fences.length !== seats.length && !waitForSeats) {
        waitForSeats = new MutationObserver(update)
        waitForSeats.observe(flow, { childList: true, subtree: true })
      }
      const fence = fences.length === seats.length ? fences[index] : undefined
      const matches = fence && fence.opening.meta === (meta?.trim() || undefined)
      confirmed = !ambiguous && !!matches && fence.body === code.replace(/\r\n?/g, '\n')
      if (confirmed) waitForSeats?.disconnect()
      onReply({
        nodeKey,
        status: node.data.interrupted ? 'interrupted' : node.data.status ?? '',
        firstSidebar: sidebar && seats.find(seat => seat.getAttribute('data-bmd-html-seat') === 'sidebar') === el,
        closedCode: confirmed ? code : null,
        markerLength: matches ? fence.opening.markerLen : 3,
      })
    }
    const unsubscribe = streaming ? source?.subscribe(update) : undefined
    update()
    return () => {
      unsubscribe?.()
      waitForSeats?.disconnect()
    }
  }, [evidence, reader, code, meta, sidebar, streaming, onReply])

  return <span ref={marker} data-bmd-html-seat={sidebar ? 'sidebar' : 'inline'} hidden />
}
