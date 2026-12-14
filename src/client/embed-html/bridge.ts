import { msg, type DisplayText } from '../messages.ts'
import type { EmbedSemanticTokens } from './theme.ts'
import { utf8ByteLength } from './validate.ts'

export const EMBED_HTML_CHANNEL = 'bmd-embed-html' as const

export const MIN_INLINE_HEIGHT = 48
export const DEFAULT_INLINE_HEIGHT = 180
export const NARROW_BREAKPOINT_PX = 640
export const MAX_INLINE_HEIGHT_NARROW = 450
export const MAX_INLINE_HEIGHT_WIDE = 800
export const MAX_REPORTED_HEIGHT = 100_000
export const MAX_ERROR_MESSAGE_LENGTH = 240
export const RESIZE_MIN_INTERVAL_MS = 32

export const HANDSHAKE_TIMEOUT_MS = 1000
export const EXPORT_STYLES_TIMEOUT_MS = 500
export const MAX_EXPORT_CSS_BYTES = 256 * 1024 // 256 KiB UTF-8

export interface ExportedFrameStyles {
  readonly css: string
  readonly tailwindCaptured: boolean
}

export type FrameToHostMessage =
  | {
      readonly channel: typeof EMBED_HTML_CHANNEL
      readonly direction: 'frame-to-host'
      readonly token: string
      readonly type: 'ready'
    }
  | {
      readonly channel: typeof EMBED_HTML_CHANNEL
      readonly direction: 'frame-to-host'
      readonly token: string
      readonly type: 'pong'
      readonly pingId: string
    }
  | {
      readonly channel: typeof EMBED_HTML_CHANNEL
      readonly direction: 'frame-to-host'
      readonly token: string
      readonly type: 'resize'
      readonly height: number
    }
  | {
      readonly channel: typeof EMBED_HTML_CHANNEL
      readonly direction: 'frame-to-host'
      readonly token: string
      readonly type: 'error'
      readonly message: DisplayText
    }
  | {
      readonly channel: typeof EMBED_HTML_CHANNEL
      readonly direction: 'frame-to-host'
      readonly token: string
      readonly type: 'escape'
    }
  | {
      readonly channel: typeof EMBED_HTML_CHANNEL
      readonly direction: 'frame-to-host'
      readonly token: string
      readonly type: 'styles'
      readonly requestId: string
      readonly css: string
      readonly tailwindCaptured: boolean
    }

export interface HostThemeMessage {
  readonly channel: typeof EMBED_HTML_CHANNEL
  readonly direction: 'host-to-frame'
  readonly token: string
  readonly type: 'theme'
  readonly mode: 'light' | 'dark'
  readonly tokens: EmbedSemanticTokens
  readonly fontSans: string
  readonly fontMono: string
  readonly fontSizePx: number
}

export interface HostPingMessage {
  readonly channel: typeof EMBED_HTML_CHANNEL
  readonly direction: 'host-to-frame'
  readonly token: string
  readonly type: 'ping'
  readonly pingId: string
}

export interface HostExportStylesMessage {
  readonly channel: typeof EMBED_HTML_CHANNEL
  readonly direction: 'host-to-frame'
  readonly token: string
  readonly type: 'export-styles'
  readonly requestId: string
}

const CONTROL_CHARS_RE = /[\u0000-\u001F\u007F]+/g

export function createMountToken(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.getRandomValues === 'function') {
    const bytes = new Uint8Array(16)
    crypto.getRandomValues(bytes)
    return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('')
  }
  const partA = Math.random().toString(16).slice(2).padEnd(16, '0').slice(0, 16)
  const partB = Math.random().toString(16).slice(2).padEnd(16, '0').slice(0, 16)
  return `${partA}${partB}`
}

export function sanitizeFrameErrorMessage(raw: unknown): DisplayText {
  if (typeof raw !== 'string') return msg('uncaught')
  const cleaned = raw.replace(CONTROL_CHARS_RE, ' ').replace(/\s+/g, ' ').trim()
  if (cleaned.length === 0) return msg('uncaught')
  return cleaned.length > MAX_ERROR_MESSAGE_LENGTH
    ? `${cleaned.slice(0, MAX_ERROR_MESSAGE_LENGTH - 1).trimEnd()}…`
    : cleaned
}

export function getInlineHeightCap(containerWidthPx: number): number {
  if (!Number.isFinite(containerWidthPx) || containerWidthPx <= 0) {
    return MAX_INLINE_HEIGHT_WIDE
  }
  return containerWidthPx < NARROW_BREAKPOINT_PX
    ? MAX_INLINE_HEIGHT_NARROW
    : MAX_INLINE_HEIGHT_WIDE
}

export function clampInlineHeight(
  reportedHeight: number,
  containerWidthPx: number,
): { readonly height: number; readonly cap: number; readonly overflowing: boolean } {
  const cap = getInlineHeightCap(containerWidthPx)
  const rounded = Math.ceil(reportedHeight)
  const clamped = Math.min(cap, Math.max(MIN_INLINE_HEIGHT, rounded))
  return {
    height: clamped,
    cap,
    overflowing: rounded > cap,
  }
}

export function validateFrameMessage(
  event: Pick<MessageEvent, 'source' | 'origin' | 'data'>,
  expectedSource: MessageEventSource | null,
  expectedToken: string,
): FrameToHostMessage | null {
  if (!expectedSource || event.source !== expectedSource) return null
  if (event.origin !== 'null') return null
  if (!event.data || typeof event.data !== 'object' || Array.isArray(event.data)) return null

  const payload = event.data as Record<string, unknown>
  if (payload.channel !== EMBED_HTML_CHANNEL) return null
  if (payload.direction !== 'frame-to-host') return null
  if (typeof payload.token !== 'string' || payload.token !== expectedToken) return null

  switch (payload.type) {
    case 'ready':
      return {
        channel: EMBED_HTML_CHANNEL,
        direction: 'frame-to-host',
        token: expectedToken,
        type: 'ready',
      }
    case 'escape':
      return {
        channel: EMBED_HTML_CHANNEL,
        direction: 'frame-to-host',
        token: expectedToken,
        type: 'escape',
      }
    case 'pong': {
      const pingId = payload.pingId
      if (typeof pingId !== 'string' || pingId.length === 0 || pingId.length > 64) {
        return null
      }
      return {
        channel: EMBED_HTML_CHANNEL,
        direction: 'frame-to-host',
        token: expectedToken,
        type: 'pong',
        pingId,
      }
    }
    case 'resize': {
      const h = payload.height
      if (typeof h !== 'number' || !Number.isFinite(h) || h <= 0 || h > MAX_REPORTED_HEIGHT) {
        return null
      }
      return {
        channel: EMBED_HTML_CHANNEL,
        direction: 'frame-to-host',
        token: expectedToken,
        type: 'resize',
        height: h,
      }
    }
    case 'error': {
      if (typeof payload.message !== 'string' || payload.message.trim().length === 0) {
        return null
      }
      return {
        channel: EMBED_HTML_CHANNEL,
        direction: 'frame-to-host',
        token: expectedToken,
        type: 'error',
        message: sanitizeFrameErrorMessage(payload.message),
      }
    }
    case 'styles': {
      const requestId = payload.requestId
      const css = payload.css
      const tailwindCapturedRaw = payload.tailwindCaptured
      if (typeof requestId !== 'string' || requestId.length === 0 || requestId.length > 64) {
        return null
      }
      if (typeof css !== 'string') {
        return null
      }
      if (tailwindCapturedRaw !== undefined && typeof tailwindCapturedRaw !== 'boolean') {
        return null
      }
      if (utf8ByteLength(css) > MAX_EXPORT_CSS_BYTES) {
        return null
      }
      return {
        channel: EMBED_HTML_CHANNEL,
        direction: 'frame-to-host',
        token: expectedToken,
        type: 'styles',
        requestId,
        css,
        tailwindCaptured: tailwindCapturedRaw === true,
      }
    }
    default:
      return null
  }
}

export interface ResizeRateLimiter {
  accept(height: number, now?: number): number | null
  flushPending(): number | null
  reset(): void
}

export function createResizeRateLimiter(
  minIntervalMs: number = RESIZE_MIN_INTERVAL_MS,
): ResizeRateLimiter {
  let lastAcceptedAt = -Infinity
  let pendingHeight: number | null = null

  return {
    accept(height: number, now: number = Date.now()): number | null {
      if (now - lastAcceptedAt >= minIntervalMs) {
        lastAcceptedAt = now
        pendingHeight = null
        return height
      }
      pendingHeight = height
      return null
    },
    flushPending(): number | null {
      const next = pendingHeight
      pendingHeight = null
      if (next !== null) {
        lastAcceptedAt = Date.now()
      }
      return next
    },
    reset(): void {
      lastAcceptedAt = -Infinity
      pendingHeight = null
    },
  }
}
