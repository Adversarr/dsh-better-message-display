/**
 * Shared sandboxed iframe execution core for `embed-html` on both inline and right-sidebar surfaces.
 *
 * Security invariants preserved identically across surfaces:
 * - `<iframe sandbox="allow-scripts" referrerpolicy="no-referrer" srcDoc={...} />`
 * - Host-controlled `<meta CSP>` prepended before authored content
 * - First-load `ping`/`pong` bridge handshake (`1000ms` timeout after `onLoad #1`)
 * - Immediate second-load `onLoad` teardown
 * - Strict `validateFrameMessage()` checks (`source`, `origin === 'null'`, `channel`, `direction`, `token`)
 * - Single-in-flight user-initiated `export-styles` request (never mutates host DOM)
 */

import { display, msg, useTranslation, type DisplayText } from '../messages.ts'
import { useCallback, useEffect, useRef, useState } from 'react'
import type { CSSProperties, ReactNode } from 'react'
import type { DisplayDensityPreference } from '../preferences.ts'
import type { DshTheme } from '../theme.ts'
import { ActionToolbar } from '../ui/ActionToolbar.tsx'
import type { ActionToolbarItem } from '../ui/ActionToolbar.tsx'
import {
  CloseIcon,
  CodeIcon,
  DownloadIcon,
  ExitFullscreenIcon,
  ExpandIcon,
  FullscreenIcon,
  ResetIcon,
} from '../ui/Icons.tsx'
import {
  clampInlineHeight,
  createMountToken,
  createResizeRateLimiter,
  DEFAULT_INLINE_HEIGHT,
  EMBED_HTML_CHANNEL,
  EXPORT_STYLES_TIMEOUT_MS,
  HANDSHAKE_TIMEOUT_MS,
  RESIZE_MIN_INTERVAL_MS,
  validateFrameMessage,
} from './bridge.ts'
import type {
  ExportedFrameStyles,
  HostExportStylesMessage,
  HostPingMessage,
  HostThemeMessage,
} from './bridge.ts'
import { buildSandboxSrcdoc } from './document.ts'
import type { EmbedHtmlSurface } from './document.ts'
import type { EmbedThemeSnapshot } from './theme.ts'
import type { ParsedEmbedHtml } from './validate.ts'

export const COMPACT_INLINE_HEIGHT_CAP = 380

export interface SandboxExtraToolbarButton {
  readonly id: string
  readonly icon: ReactNode
  readonly tooltip: string
  readonly ariaLabel: string
  readonly active?: boolean
  readonly disabled?: boolean
  readonly onClick: () => void
}

export interface EmbedHtmlSandboxFrameProps {
  readonly surface: EmbedHtmlSurface
  readonly parsed: ParsedEmbedHtml
  readonly displayTitle: string
  readonly statusBadge?: string | null
  readonly statusBadgeTone?: 'neutral' | 'warning'
  readonly hostTheme: DshTheme
  readonly embedTheme: EmbedThemeSnapshot
  readonly embedThemeSig: string
  readonly density?: DisplayDensityPreference
  readonly rawCode: string
  readonly nativeChildren?: ReactNode
  readonly showSource: boolean
  readonly handshakeTimeoutMs?: number
  readonly exportStylesTimeoutMs?: number
  readonly onToggleSource: () => void
  readonly onReset: () => void
  readonly onDownloadWithCss: (exportedStyles: ExportedFrameStyles | null) => void
  readonly downloadNotice: DisplayText | null
  readonly onFatalError: (message: DisplayText) => void
  readonly extraButtons?: readonly SandboxExtraToolbarButton[]
  /** Sidebar-only fullscreen integration (replaces inline Expand modal). */
  readonly sidebarFullscreen?: boolean
  readonly onToggleSidebarFullscreen?: () => void
}

function getHostOrigin(): string {
  if (typeof window === 'undefined' || !window.location) return 'null'
  const origin = window.location.origin
  return typeof origin === 'string' && origin.length > 0 ? origin : 'null'
}

interface PendingStyleExport {
  readonly requestId: string
  readonly timer: ReturnType<typeof setTimeout>
  readonly resolve: (styles: ExportedFrameStyles | null) => void
}

export function EmbedHtmlSandboxFrame({
  surface,
  parsed,
  displayTitle,
  statusBadge,
  statusBadgeTone = 'neutral',
  hostTheme,
  embedTheme,
  embedThemeSig,
  density = 'standard',
  rawCode,
  nativeChildren,
  showSource,
  handshakeTimeoutMs = HANDSHAKE_TIMEOUT_MS,
  exportStylesTimeoutMs = EXPORT_STYLES_TIMEOUT_MS,
  onToggleSource,
  onReset,
  onDownloadWithCss,
  downloadNotice,
  onFatalError,
  extraButtons = [],
  sidebarFullscreen = false,
  onToggleSidebarFullscreen,
}: EmbedHtmlSandboxFrameProps): ReactNode {
  const t = useTranslation()

  const wrapperRef = useRef<HTMLDivElement | null>(null)
  const iframeRef = useRef<HTMLIFrameElement | null>(null)
  const expandBtnRef = useRef<HTMLButtonElement | null>(null)
  const closeBtnRef = useRef<HTMLButtonElement | null>(null)

  const loadCountRef = useRef(0)
  const handshakeVerifiedRef = useRef(false)
  const pendingPingIdRef = useRef<string | null>(null)
  const handshakeTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const pendingStyleExportRef = useRef<PendingStyleExport | null>(null)

  const mountedThemeSigRef = useRef(embedThemeSig)
  const latestEmbedThemeRef = useRef(embedTheme)
  latestEmbedThemeRef.current = embedTheme

  const onFatalErrorRef = useRef(onFatalError)
  onFatalErrorRef.current = onFatalError

  const onDownloadWithCssRef = useRef(onDownloadWithCss)
  onDownloadWithCssRef.current = onDownloadWithCss

  // Generate token & srcDoc once per mount of this keyed frame (never rebuilt on theme, source, or expand changes).
  const [{ token, srcDoc }] = useState(() => {
    const mountToken = createMountToken()
    const html = buildSandboxSrcdoc(parsed, embedTheme, mountToken, getHostOrigin(), { surface })
    return { token: mountToken, srcDoc: html }
  })

  const [expanded, setExpanded] = useState(false)
  const expandedRef = useRef(false)
  expandedRef.current = expanded
  const wasExpandedRef = useRef(false)

  const [reportedHeight, setReportedHeight] = useState<number>(DEFAULT_INLINE_HEIGHT)
  const [containerWidth, setContainerWidth] = useState<number>(() =>
    typeof window !== 'undefined' && Number.isFinite(window.innerWidth) && window.innerWidth > 0
      ? window.innerWidth
      : 800,
  )

  const clearHandshakeTimer = useCallback(() => {
    if (handshakeTimerRef.current !== null) {
      clearTimeout(handshakeTimerRef.current)
      handshakeTimerRef.current = null
    }
    pendingPingIdRef.current = null
  }, [])

  const cancelPendingStyleExport = useCallback((fallbackResolve: boolean) => {
    const pending = pendingStyleExportRef.current
    if (!pending) return
    pendingStyleExportRef.current = null
    clearTimeout(pending.timer)
    if (fallbackResolve) {
      pending.resolve(null)
    }
  }, [])

  const postThemeToFrame = useCallback(
    (snapshot: EmbedThemeSnapshot) => {
      const target = iframeRef.current?.contentWindow
      if (!target) return
      const msg: HostThemeMessage = {
        channel: EMBED_HTML_CHANNEL,
        direction: 'host-to-frame',
        token,
        type: 'theme',
        mode: snapshot.mode,
        tokens: snapshot.tokens,
        fontSans: snapshot.fontSans,
        fontMono: snapshot.fontMono,
        fontSizePx: snapshot.fontSizePx,
      }
      try {
        target.postMessage(msg, '*')
      } catch {
        // ignore detached iframe post errors
      }
    },
    [token],
  )

  const closeExpand = useCallback(() => {
    setExpanded(false)
  }, [])

  // Observe inline container width (skipped for sidebar full-pane surface).
  useEffect(() => {
    if (surface !== 'inline' || expanded) return
    const el = wrapperRef.current
    if (!el) return

    const updateFromEl = () => {
      const rect = el.getBoundingClientRect()
      if (rect.width > 0) {
        setContainerWidth(Math.round(rect.width))
      } else if (typeof window !== 'undefined' && window.innerWidth > 0) {
        setContainerWidth(window.innerWidth)
      }
    }

    updateFromEl()

    if (typeof ResizeObserver !== 'undefined') {
      const observer = new ResizeObserver((entries) => {
        const width = entries[0]?.contentRect.width
        if (typeof width === 'number' && width > 0) {
          setContainerWidth(Math.round(width))
        }
      })
      observer.observe(el)
      return () => observer.disconnect()
    }

    if (typeof window !== 'undefined') {
      window.addEventListener('resize', updateFromEl)
      return () => window.removeEventListener('resize', updateFromEl)
    }
    return undefined
  }, [surface, expanded])

  // Receive strictly validated messages from this iframe only.
  useEffect(() => {
    if (typeof window === 'undefined') return
    const limiter = createResizeRateLimiter(RESIZE_MIN_INTERVAL_MS)
    let flushTimer: ReturnType<typeof setTimeout> | null = null

    const clearFlushTimer = () => {
      if (flushTimer !== null) {
        clearTimeout(flushTimer)
        flushTimer = null
      }
    }

    const handleMessage = (event: MessageEvent) => {
      const expectedSource = iframeRef.current?.contentWindow ?? null
      const msg = validateFrameMessage(event, expectedSource, token)
      if (!msg) return

      switch (msg.type) {
        case 'ready':
          postThemeToFrame(latestEmbedThemeRef.current)
          break
        case 'pong':
          if (pendingPingIdRef.current !== null && msg.pingId === pendingPingIdRef.current) {
            handshakeVerifiedRef.current = true
            clearHandshakeTimer()
          }
          break
        case 'resize': {
          if (surface !== 'inline') break
          const accepted = limiter.accept(msg.height)
          if (accepted !== null) {
            clearFlushTimer()
            setReportedHeight(accepted)
          } else if (flushTimer === null) {
            flushTimer = setTimeout(() => {
              flushTimer = null
              const pending = limiter.flushPending()
              if (pending !== null) {
                setReportedHeight(pending)
              }
            }, RESIZE_MIN_INTERVAL_MS)
          }
          break
        }
        case 'styles': {
          const pending = pendingStyleExportRef.current
          if (!pending || pending.requestId !== msg.requestId) {
            break
          }
          pendingStyleExportRef.current = null
          clearTimeout(pending.timer)
          pending.resolve(
            msg.css.length > 0
              ? { css: msg.css, tailwindCaptured: msg.tailwindCaptured }
              : null,
          )
          break
        }
        case 'error':
          clearFlushTimer()
          clearHandshakeTimer()
          cancelPendingStyleExport(false)
          onFatalErrorRef.current(msg.message)
          break
        case 'escape':
          if (expandedRef.current) {
            closeExpand()
          }
          break
      }
    }

    window.addEventListener('message', handleMessage)
    return () => {
      clearFlushTimer()
      clearHandshakeTimer()
      cancelPendingStyleExport(false)
      limiter.reset()
      window.removeEventListener('message', handleMessage)
    }
  }, [token, surface, postThemeToFrame, closeExpand, clearHandshakeTimer, cancelPendingStyleExport])

  // Sync live DSH theme changes into the running iframe without rebuilding srcDoc.
  useEffect(() => {
    if (mountedThemeSigRef.current === embedThemeSig) return
    mountedThemeSigRef.current = embedThemeSig
    postThemeToFrame(latestEmbedThemeRef.current)
  }, [embedThemeSig, postThemeToFrame])

  // Manage Expand modal post-commit focus entry/restoration, inert background siblings, Tab wrap, and Escape
  // (non-reparenting wrapper preserves live iframe state; inert + scroll-container overscroll containment
  // prevent focus and wheel scroll from escaping to background controls without mutating body.style.overflow).
  useEffect(() => {
    if (!expanded) {
      if (wasExpandedRef.current) {
        wasExpandedRef.current = false
        expandBtnRef.current?.focus()
      }
      return
    }

    wasExpandedRef.current = true

    // Mark all sibling subtrees outside wrapperRef's ancestor chain `inert` so neither Shift+Tab
    // nor Tab exiting the sandboxed iframe can ever escape into background page controls.
    const inerted: HTMLElement[] = []
    if (typeof document !== 'undefined' && document.body && wrapperRef.current) {
      let current: HTMLElement | null = wrapperRef.current
      while (current && current !== document.body && current.parentElement) {
        const parent: HTMLElement = current.parentElement
        for (const child of Array.from(parent.children)) {
          if (child !== current && child instanceof HTMLElement && !child.inert) {
            child.inert = true
            inerted.push(child)
          }
        }
        current = parent
      }
    }

    closeBtnRef.current?.focus()

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault()
        closeExpand()
        return
      }
      if (event.key === 'Tab') {
        const container = wrapperRef.current
        if (!container) return
        const focusables = Array.from(
          container.querySelectorAll<HTMLElement>(
            'button:not([disabled]):not([tabindex="-1"]), [href]:not([tabindex="-1"]), input:not([disabled]):not([tabindex="-1"]), select:not([disabled]):not([tabindex="-1"]), textarea:not([disabled]):not([tabindex="-1"]), iframe:not([tabindex="-1"]), [tabindex]:not([tabindex="-1"])',
          ),
        )
        if (focusables.length === 0) return
        const first = focusables[0]!
        const last = focusables[focusables.length - 1]!
        const active = document.activeElement as HTMLElement | null
        if (!active || !container.contains(active)) {
          event.preventDefault()
          first.focus()
          return
        }
        if (event.shiftKey && active === first) {
          event.preventDefault()
          last.focus()
        } else if (!event.shiftKey && active === last) {
          event.preventDefault()
          first.focus()
        }
      }
    }

    if (typeof window !== 'undefined') {
      window.addEventListener('keydown', handleKeyDown)
    }

    return () => {
      if (typeof window !== 'undefined') {
        window.removeEventListener('keydown', handleKeyDown)
      }
      for (const el of inerted) {
        el.inert = false
      }
    }
  }, [expanded, closeExpand])

  // First-load bridge ping/pong confirmation + second-load immediate teardown.
  const handleIframeLoad = useCallback(() => {
    if (loadCountRef.current >= 1) {
      clearHandshakeTimer()
      cancelPendingStyleExport(false)
      onFatalErrorRef.current(
        msg('navigation'),
      )
      return
    }
    loadCountRef.current = 1

    const target = iframeRef.current?.contentWindow
    if (!target) {
      onFatalErrorRef.current(
        msg('verification'),
      )
      return
    }

    clearHandshakeTimer()
    const pingId = createMountToken()
    pendingPingIdRef.current = pingId
    const pingMsg: HostPingMessage = {
      channel: EMBED_HTML_CHANNEL,
      direction: 'host-to-frame',
      token,
      type: 'ping',
      pingId,
    }
    try {
      target.postMessage(pingMsg, '*')
    } catch {
      clearHandshakeTimer()
      onFatalErrorRef.current(
        msg('verification'),
      )
      return
    }

    handshakeTimerRef.current = setTimeout(() => {
      if (pendingPingIdRef.current === pingId) {
        clearHandshakeTimer()
        cancelPendingStyleExport(false)
        onFatalErrorRef.current(
          msg('verification'),
        )
      }
    }, handshakeTimeoutMs)
  }, [token, handshakeTimeoutMs, clearHandshakeTimer, cancelPendingStyleExport])

  // User-initiated download: captures live generated CSS if handshake-verified (max 1 in-flight request).
  const handleDownloadClick = useCallback(() => {
    const target = iframeRef.current?.contentWindow
    if (!target || !handshakeVerifiedRef.current) {
      onDownloadWithCssRef.current(null)
      return
    }
    if (pendingStyleExportRef.current) return

    const requestId = createMountToken()
    const timer = setTimeout(() => {
      if (pendingStyleExportRef.current?.requestId === requestId) {
        pendingStyleExportRef.current = null
        onDownloadWithCssRef.current(null)
      }
    }, exportStylesTimeoutMs)

    pendingStyleExportRef.current = {
      requestId,
      timer,
      resolve: (styles) => {
        onDownloadWithCssRef.current(styles)
      },
    }

    const reqMsg: HostExportStylesMessage = {
      channel: EMBED_HTML_CHANNEL,
      direction: 'host-to-frame',
      token,
      type: 'export-styles',
      requestId,
    }
    try {
      target.postMessage(reqMsg, '*')
    } catch {
      cancelPendingStyleExport(true)
    }
  }, [token, exportStylesTimeoutMs, cancelPendingStyleExport])

  const baseClamped = clampInlineHeight(reportedHeight, containerWidth)
  const compact = density === 'compact'
  const effectiveCap = compact ? Math.min(baseClamped.cap, COMPACT_INLINE_HEIGHT_CAP) : baseClamped.cap
  const effectiveHeight = Math.min(baseClamped.height, effectiveCap)
  const overflowing = reportedHeight > effectiveCap

  const isSidebar = surface === 'sidebar'

  const toolbarItems: ActionToolbarItem[] = [
    {
      id: 'reset',
      icon: <ResetIcon />,
      tooltip: t('reset'),
      ariaLabel: t('resetWidget'),
      onClick: onReset,
    },
    {
      id: 'toggle-source',
      icon: <CodeIcon />,
      tooltip: showSource ? (isSidebar ? t('showPreview') : t('hideSource')) : t('viewSource'),
      ariaLabel: showSource ? (isSidebar ? t('showPreview') : t('hideHtml')) : t('showHtml'),
      toggle: true,
      pressed: showSource,
      onClick: onToggleSource,
    },
    {
      id: 'download',
      icon: <DownloadIcon />,
      tooltip: t('downloadHtml'),
      ariaLabel: t('standalone'),
      onClick: handleDownloadClick,
    },
    ...extraButtons.map((btn): ActionToolbarItem => ({
      id: btn.id,
      icon: btn.icon,
      tooltip: btn.tooltip,
      ariaLabel: btn.ariaLabel,
      toggle: btn.active !== undefined,
      pressed: btn.active,
      disabled: btn.disabled,
      onClick: btn.onClick,
    })),
  ]

  if (isSidebar) {
    if (onToggleSidebarFullscreen) {
      toolbarItems.push({
        id: 'sidebar-fullscreen',
        icon: sidebarFullscreen ? <ExitFullscreenIcon /> : <FullscreenIcon />,
        tooltip: sidebarFullscreen ? t('exitFullscreen') : t('fullscreen'),
        ariaLabel: sidebarFullscreen ? t('exitPreview') : t('fullscreenPreview'),
        toggle: true,
        pressed: sidebarFullscreen,
        onClick: onToggleSidebarFullscreen,
      })
    }
  } else if (expanded) {
    toolbarItems.push({
      id: 'collapse',
      icon: <CloseIcon />,
      tooltip: t('close'),
      ariaLabel: t('closeExpanded'),
      buttonRef: closeBtnRef,
      onClick: closeExpand,
    })
  } else {
    toolbarItems.push({
      id: 'expand',
      icon: <ExpandIcon />,
      tooltip: overflowing ? t('expandLimit', { effectiveCap }) : t('expandWidget'),
      ariaLabel: t('expandWidgetView'),
      highlight: overflowing,
      buttonRef: expandBtnRef,
      onClick: () => setExpanded(true),
    })
  }

  const wrapperStyle: CSSProperties = expanded
    ? {
        position: 'fixed',
        inset: 0,
        zIndex: 2147483000,
        backgroundColor: hostTheme.bgBase,
        color: hostTheme.textPrimary,
        fontFamily: hostTheme.fontSans,
        display: 'flex',
        flexDirection: 'column',
        padding: '12px 16px',
        boxSizing: 'border-box',
        gap: '10px',
        // Establishing a scroll container makes `overscroll-behavior: contain` trap wheel/touch
        // scroll gestures over the expanded header and padding so the background page never scrolls.
        overflow: 'auto',
        overscrollBehavior: 'contain',
      }
    : isSidebar
      ? {
          width: '100%',
          height: '100%',
          minHeight: 0,
          display: 'flex',
          flexDirection: 'column',
          boxSizing: 'border-box',
          backgroundColor: hostTheme.bgBase,
          color: hostTheme.textPrimary,
          fontFamily: hostTheme.fontSans,
        }
      : {
          width: '100%',
          maxWidth: '100%',
          boxSizing: 'border-box',
          backgroundColor: 'transparent',
          color: hostTheme.textPrimary,
          fontFamily: hostTheme.fontSans,
        }

  const hideIframeForSidebarSource = isSidebar && showSource

  return (
    <div
      ref={wrapperRef}
      className={isSidebar || expanded ? undefined : 'bmd-widget-surface'}
      data-bmd-block="embed-html"
      data-bmd-surface={surface}
      data-bmd-status="running"
      data-bmd-density={density}
      data-bmd-expanded={expanded ? 'true' : 'false'}
      data-bmd-height-cap={isSidebar ? 'none' : String(effectiveCap)}
      data-bmd-overflowing={!isSidebar && overflowing ? 'true' : 'false'}
      role={expanded ? 'dialog' : undefined}
      aria-modal={expanded ? true : undefined}
      aria-label={expanded ? t('expandedTitle', { title: displayTitle }) : displayTitle}
      style={wrapperStyle}
    >
      {/* Inline mode: dedicated non-overlapping auto-hiding icon strip outside the iframe rectangle */}
      {!isSidebar && !expanded ? (
        <div
          data-bmd-embed-inline-bar="true"
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: '8px',
            minHeight: compact ? '26px' : '30px',
            marginBottom: '2px',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: '6px', minWidth: 0 }}>
            {statusBadge && statusBadgeTone === 'warning' ? (
              <span
                data-bmd-provenance-badge={statusBadgeTone}
                style={{
                  display: 'inline-block',
                  fontSize: '11px',
                  padding: '1px 7px',
                  borderRadius: '999px',
                  border: `1px solid ${hostTheme.errorBorder}`,
                  backgroundColor: hostTheme.errorBg,
                  color: hostTheme.errorText,
                }}
              >
                {statusBadge}
              </span>
            ) : null}
            {downloadNotice ? (
              <span
                data-bmd-notice-toast="true"
                style={{
                  fontSize: '11px',
                  color: hostTheme.textMuted,
                  whiteSpace: 'nowrap',
                  overflow: 'hidden',
                  textOverflow: 'ellipsis',
                }}
              >
                {downloadNotice && display(t, downloadNotice)}
              </span>
            ) : null}
          </div>
          <ActionToolbar
            ariaLabel={t('controls', { title: displayTitle })}
            items={toolbarItems}
            theme={hostTheme}
            variant="inline"
            autoHide={true}
            pinned={showSource || overflowing}
            compact={compact}
            statusAnnouncement={downloadNotice && display(t, downloadNotice)}
          />
        </div>
      ) : (
        /* Sidebar or Expanded modal: clean single-row top bar with title + icon-only controls */
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: '8px',
            padding: isSidebar ? '6px 10px' : '2px 0 8px',
            borderBottom: `1px solid ${hostTheme.border}`,
            fontSize: '12px',
            lineHeight: 1.4,
            backgroundColor: isSidebar ? hostTheme.bgToolbar : undefined,
            flexShrink: 0,
          }}
        >
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: '8px',
              minWidth: 0,
              flex: '1 1 auto',
            }}
          >
            <span
              data-bmd-embed-title="true"
              style={{
                fontWeight: 600,
                color: hostTheme.textPrimary,
                overflow: 'hidden',
                textOverflow: 'ellipsis',
                whiteSpace: 'nowrap',
              }}
            >
              {displayTitle}
            </span>
            {statusBadge ? (
              <span
                data-bmd-provenance-badge={statusBadgeTone}
                style={{
                  fontSize: '11px',
                  padding: '1px 6px',
                  borderRadius: '999px',
                  border: `1px solid ${statusBadgeTone === 'warning' ? hostTheme.errorBorder : hostTheme.border}`,
                  backgroundColor: statusBadgeTone === 'warning' ? hostTheme.errorBg : hostTheme.bgSurface,
                  color: statusBadgeTone === 'warning' ? hostTheme.errorText : hostTheme.textMuted,
                  flexShrink: 0,
                }}
              >
                {statusBadge}
              </span>
            ) : null}
            {downloadNotice ? (
              <span style={{ color: hostTheme.textMuted, fontSize: '11px', whiteSpace: 'nowrap' }}>
                {downloadNotice && display(t, downloadNotice)}
              </span>
            ) : null}
          </div>

          <ActionToolbar
            ariaLabel={t('controls', { title: displayTitle })}
            items={toolbarItems}
            theme={hostTheme}
            variant="inline"
            autoHide={false}
            pinned={true}
            compact={compact}
            statusAnnouncement={downloadNotice && display(t, downloadNotice)}
          />
        </div>
      )}

      {/* In sidebar mode, keep the iframe mounted while viewing Source (display: none) to preserve live state! */}
      <iframe
        ref={iframeRef}
        data-bmd-embed-iframe="true"
        title={displayTitle}
        sandbox="allow-scripts"
        referrerPolicy="no-referrer"
        srcDoc={srcDoc}
        onLoad={handleIframeLoad}
        style={
          expanded || isSidebar
            ? {
                display: hideIframeForSidebarSource ? 'none' : 'block',
                width: '100%',
                flex: '1 1 auto',
                minHeight: 0,
                height: '100%',
                border: 0,
                backgroundColor: isSidebar ? hostTheme.bgBase : 'transparent',
                colorScheme: hostTheme.mode,
              }
            : {
                display: 'block',
                width: '100%',
                height: `${effectiveHeight}px`,
                border: 0,
                backgroundColor: 'transparent',
                colorScheme: hostTheme.mode,
              }
        }
      />

      {showSource ? (
        <div
          data-bmd-source="true"
          className="bmd-scroll-pane"
          style={
            isSidebar
              ? {
                  flex: '1 1 auto',
                  minHeight: 0,
                  overflow: 'auto',
                  padding: '12px',
                  backgroundColor: hostTheme.bgBase,
                }
              : {
                  marginTop: compact ? '6px' : '8px',
                  padding: compact ? '8px 10px' : '10px 12px',
                  borderRadius: '8px',
                  border: `1px solid ${hostTheme.border}`,
                  backgroundColor: hostTheme.bgBase,
                  overflowX: 'auto',
                  maxHeight: expanded ? '35vh' : undefined,
                  overflowY: expanded ? 'auto' : undefined,
                }
          }
        >
          {!isSidebar && nativeChildren !== undefined && nativeChildren !== null ? (
            nativeChildren
          ) : (
            <pre
              style={{
                margin: 0,
                fontFamily: hostTheme.fontMono,
                fontSize: '12px',
                lineHeight: 1.5,
                whiteSpace: 'pre-wrap',
                wordBreak: 'break-word',
                color: hostTheme.textPrimary,
              }}
            >
              <code className="language-embed-html">{rawCode}</code>
            </pre>
          )}
        </div>
      ) : null}
    </div>
  )
}
