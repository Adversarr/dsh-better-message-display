/**
 * Hosted `embed-html` preview components for:
 * - DSH native right-sidebar tabs (`sidebar.right.pane.tab` + `sidebar.right.pane.tab.title`)
 * - `dsh-better-sidebar` hidden bottom-workbench / fallback tabs (`BetterSidebarPreviewTabBody`)
 * - `dsh-better-sidebar` dockable floating windows (`BetterSidebarPreviewWindowBody`, v0.35+)
 */

import { display, type Translate, msg, useTranslation, type DisplayText } from '../messages.ts'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { ReactNode } from 'react'
import type {
  BetterSidebarTabComponentProps,
  ChatSnapshotView,
  SidebarRightTabSlotProps,
  UseChatHook,
} from '../../types/dsh.d.ts'
import { parseSidebarPreviewIdFromAddress } from '../dsh-services.ts'
import type { DshServiceBridge, SessionServices } from '../dsh-services.ts'
import { ReloadIcon, ReturnInlineIcon } from '../ui/Icons.tsx'
import { useDshTheme } from '../theme.ts'
import type { DshTheme } from '../theme.ts'
import type { ExportedFrameStyles } from './bridge.ts'
import { downloadStandaloneHtml, formatStandaloneDownloadNotice } from './document.ts'
import { EmbedHtmlSandboxFrame } from './EmbedHtmlSandboxFrame.tsx'
import type { SandboxExtraToolbarButton } from './EmbedHtmlSandboxFrame.tsx'
import { useCoordinatorEntryByPreviewId } from './preview-coordinator.ts'
import type {
  ActivePreviewCarrier,
  PreviewCoordinator,
  SidebarPreviewEntry,
} from './preview-coordinator.ts'
import { assessLoadedFileProvenance } from './provenance.ts'
import type { FileProvenanceAssessment } from './provenance.ts'
import { embedThemeSignature, readEmbedTheme } from './theme.ts'
import { MAX_FILE_EMBED_HTML_BYTES, validateEmbedHtmlPayload } from './validate.ts'
import type { ParsedEmbedHtml } from './validate.ts'

export interface SidebarPreviewTabProps extends SidebarRightTabSlotProps {
  readonly coordinator: PreviewCoordinator
  readonly services: DshServiceBridge
  readonly useChat?: UseChatHook
  readonly themeOverride?: DshTheme
  readonly handshakeTimeoutMs?: number
  readonly exportStylesTimeoutMs?: number
}

export interface BetterSidebarPreviewTabProps extends BetterSidebarTabComponentProps {
  readonly coordinator: PreviewCoordinator
  readonly services: DshServiceBridge
  readonly useChat?: UseChatHook
  readonly themeOverride?: DshTheme
  readonly handshakeTimeoutMs?: number
  readonly exportStylesTimeoutMs?: number
}

export interface BetterSidebarPreviewWindowProps {
  readonly previewId: string
  readonly sessionId: string
  readonly coordinator: PreviewCoordinator
  readonly sessionServices: SessionServices | null
  readonly useChat?: UseChatHook
  readonly themeOverride?: DshTheme
  readonly handshakeTimeoutMs?: number
  readonly exportStylesTimeoutMs?: number
}

interface HostedPreviewBodyProps {
  readonly previewId: string | undefined
  readonly sessionId: string | undefined
  readonly carrier: ActivePreviewCarrier
  readonly tabId?: string
  readonly tabSignal?: AbortSignal
  readonly sidebarFullscreen?: boolean
  readonly coordinator: PreviewCoordinator
  readonly sessionServices: SessionServices | null
  readonly useChat?: UseChatHook
  readonly themeOverride?: DshTheme
  readonly handshakeTimeoutMs?: number
  readonly exportStylesTimeoutMs?: number
}

interface PendingReloadUpdate {
  readonly rawCode: string
  readonly parsed: ParsedEmbedHtml
  readonly version: string
  readonly provenance: FileProvenanceAssessment
  readonly title: string
}

function SidebarChatSnapshotBridge({
  useChat,
  onSnapshot,
}: {
  readonly useChat: UseChatHook
  readonly onSnapshot: (snap: ChatSnapshotView | null) => void
}): null {
  const snap = useChat((s) => s)
  useEffect(() => {
    onSnapshot(snap)
  }, [snap, onSnapshot])
  return null
}

function resolvePreviewId(
  info: ReturnType<NonNullable<SidebarRightTabSlotProps['useTabInfo']>> | undefined,
): string | undefined {
  const fromParams = info?.tab?.navigation?.params?.previewId
  if (typeof fromParams === 'string' && fromParams.length > 0) return fromParams
  return (
    parseSidebarPreviewIdFromAddress(info?.tab?.contentId) ??
    parseSidebarPreviewIdFromAddress(info?.tab?.navigation?.address)
  )
}

export function SidebarPreviewTabTitle({
  useTabInfo,
  coordinator,
}: {
  readonly useTabInfo?: SidebarRightTabSlotProps['useTabInfo']
  readonly coordinator: PreviewCoordinator
}): ReactNode {
  const t = useTranslation()
  const info = typeof useTabInfo === 'function' ? useTabInfo() : undefined
  const previewId = resolvePreviewId(info)
  const entry = useCoordinatorEntryByPreviewId(coordinator, previewId)
  return (
    <span data-bmd-sidebar-tab-title="true">
      {entry ? entry.title || t('widget') : t('preview')}
    </span>
  )
}

function HostedPreviewBody({
  previewId,
  sessionId,
  carrier,
  tabId,
  tabSignal,
  sidebarFullscreen = false,
  coordinator,
  sessionServices,
  useChat,
  themeOverride,
  handshakeTimeoutMs,
  exportStylesTimeoutMs,
}: HostedPreviewBodyProps): ReactNode {
  const t = useTranslation()
  const hostTheme = useDshTheme()
  const theme = themeOverride ?? hostTheme
  const embedTheme = useMemo(() => readEmbedTheme(theme), [theme])
  const embedThemeSig = embedThemeSignature(embedTheme)

  const entry = useCoordinatorEntryByPreviewId(coordinator, previewId)

  useEffect(() => {
    if (entry && !entry.title && entry.sessionId === sessionId && entry.carrier !== 'sidebar') {
      sessionServices?.updatePreviewTitle?.(entry.previewId, tabId, carrier, t('widget'))
    }
  }, [entry, sessionId, sessionServices, tabId, carrier, t])

  const chatSnapshotRef = useRef<ChatSnapshotView | null>(null)
  const handleChatSnapshot = useCallback((snap: ChatSnapshotView | null) => {
    chatSnapshotRef.current = snap
  }, [])

  const [showSource, setShowSource] = useState(false)
  const [mountEpoch, setMountEpoch] = useState(0)
  const [fatalError, setFatalError] = useState<DisplayText | null>(null)
  const [downloadNotice, setDownloadNotice] = useState<DisplayText | null>(null)
  const [reloadBusy, setReloadBusy] = useState(false)
  const [reloadError, setReloadError] = useState<DisplayText | null>(null)
  const [pendingUpdate, setPendingUpdate] = useState<PendingReloadUpdate | null>(null)
  const reloadAbortRef = useRef<AbortController | null>(null)

  // Track which (previewId, generation) we last rendered so fatal/reload state resets cleanly.
  const entryKey = entry ? `${entry.previewId}:${entry.generation}` : 'none'
  const [lastEntryKey, setLastEntryKey] = useState(entryKey)
  if (lastEntryKey !== entryKey) {
    setLastEntryKey(entryKey)
    if (fatalError !== null) setFatalError(null)
    if (reloadError !== null) setReloadError(null)
    if (pendingUpdate !== null) setPendingUpdate(null)
    if (downloadNotice !== null) setDownloadNotice(null)
  }

  // Bind host tabId / carrier to the coordinator entry for clean programmatic close & focus.
  useEffect(() => {
    if (previewId && tabId) {
      coordinator.bindTabId(previewId, tabId, carrier)
    }
  }, [coordinator, previewId, tabId, carrier])

  // Release ownership ONLY when the native tab itself closes (tab.signal aborts), not on tab switch!
  useEffect(() => {
    if (!previewId || !tabSignal) return
    const onAbort = () => {
      reloadAbortRef.current?.abort()
      coordinator.releaseByPreviewId(previewId)
    }
    if (tabSignal.aborted) {
      onAbort()
      return
    }
    tabSignal.addEventListener('abort', onAbort, { once: true })
    return () => {
      tabSignal.removeEventListener('abort', onAbort)
    }
  }, [coordinator, previewId, tabSignal])

  useEffect(() => {
    return () => {
      reloadAbortRef.current?.abort()
    }
  }, [])

  const handleReset = useCallback(() => {
    setFatalError(null)
    setDownloadNotice(null)
    setMountEpoch((e) => e + 1)
  }, [])

  const handleDownloadWithCss = useCallback(
    (exportedStyles: ExportedFrameStyles | null) => {
      if (!entry) return
      const res = downloadStandaloneHtml(entry.parsed, entry.title, {
        capturedCss: exportedStyles?.css ?? null,
        tailwindCaptured: exportedStyles?.tailwindCaptured ?? false,
      })
      setDownloadNotice(formatStandaloneDownloadNotice(res))
    },
    [entry],
  )

  const handleReturnInline = useCallback(() => {
    if (!entry) return
    coordinator.requestReturnInline(entry.previewId, (id, activeCarrier, pid) =>
      sessionServices?.closeSidebarTab(id, activeCarrier, pid),
    )
  }, [coordinator, entry, sessionServices])

  const handleToggleFullscreen = useCallback(() => {
    if (!sessionServices) return
    sessionServices.setSidebarFullscreen(!sidebarFullscreen)
  }, [sessionServices, sidebarFullscreen])

  const handleReloadFile = useCallback(async () => {
    if (!entry || entry.sourceKind !== 'file' || !entry.filePath || !sessionServices) return
    reloadAbortRef.current?.abort()
    const controller = new AbortController()
    reloadAbortRef.current = controller
    setReloadBusy(true)
    setReloadError(null)
    setPendingUpdate(null)

    const readRes = await sessionServices.readSessionHtmlFile(entry.filePath, controller.signal)
    if (controller.signal.aborted) return
    setReloadBusy(false)

    if (!readRes.ok) {
      setReloadError(readRes.reason)
      return
    }

    const validated = validateEmbedHtmlPayload(readRes.text, {
      maxBytes: MAX_FILE_EMBED_HTML_BYTES,
      rejectFileDirective: false,
    })
    if (!validated.ok) {
      setReloadError(validated.reason)
      return
    }

    const cwd = sessionServices.getSessionCwd()
    const assessment = assessLoadedFileProvenance(
      chatSnapshotRef.current,
      cwd,
      entry.filePath,
      readRes.text,
      readRes.version,
      entry.fileVersion ? { version: entry.fileVersion, content: entry.rawCode } : null,
    )

    if (entry.fileVersion === readRes.version && entry.rawCode === readRes.text) {
      setDownloadNotice(msg('unchanged'))
      return
    }

    // File changed on disk: never auto-run silently — require explicit user confirmation.
    setPendingUpdate({
      rawCode: readRes.text,
      parsed: validated.parsed,
      version: readRes.version,
      provenance: assessment,
      title: validated.parsed.title ?? entry.title,
    })
  }, [entry, sessionServices])

  const handleConfirmPendingUpdate = useCallback(() => {
    if (!entry || !pendingUpdate) return
    coordinator.updateFileEntry(entry.previewId, {
      rawCode: pendingUpdate.rawCode,
      parsed: pendingUpdate.parsed,
      fileVersion: pendingUpdate.version,
      provenance: pendingUpdate.provenance,
      title: pendingUpdate.title,
    })
    sessionServices?.updatePreviewTitle?.(entry.previewId, tabId, carrier, pendingUpdate.title)
    setPendingUpdate(null)
    setFatalError(null)
    setMountEpoch((e) => e + 1)
  }, [coordinator, entry, pendingUpdate, sessionServices, tabId, carrier])

  if (!entry) {
    return (
      <div
        data-bmd-sidebar-empty="true"
        data-bmd-preview-carrier={carrier}
        style={{
          padding: '20px',
          height: '100%',
          boxSizing: 'border-box',
          backgroundColor: theme.bgBase,
          color: theme.textPrimary,
          fontFamily: theme.fontSans,
          fontSize: '13px',
          lineHeight: 1.5,
        }}
      >
        <div style={{ fontWeight: 600, marginBottom: '6px' }}>{t('ended')}</div>
        <div style={{ color: theme.textMuted }}>
          {t('transient')}
        </div>
      </div>
    )
  }

  // Enforce session scoping: never render another session's bytes.
  if (sessionId && entry.sessionId !== sessionId) {
    return (
      <div
        role="alert"
        data-bmd-sidebar-error="cross-session"
        data-bmd-preview-carrier={carrier}
        style={{
          padding: '20px',
          height: '100%',
          boxSizing: 'border-box',
          backgroundColor: theme.bgBase,
          color: theme.errorText,
          fontFamily: theme.fontSans,
          fontSize: '13px',
        }}
      >
        {t('mismatch')}
      </div>
    )
  }

  const provenanceBadge = buildProvenanceBadge(t, entry)

  const extraButtons: SandboxExtraToolbarButton[] = []
  if (entry.sourceKind === 'file') {
    extraButtons.push({
      id: 'reload-file',
      icon: <ReloadIcon />,
      tooltip: reloadBusy ? t('checking') : t('reloadFile'),
      ariaLabel: t('checkReload'),
      disabled: reloadBusy,
      onClick: () => {
        void handleReloadFile()
      },
    })
  }
  extraButtons.push({
    id: 'return-inline',
    icon: <ReturnInlineIcon />,
    tooltip: t('returnRestart'),
    ariaLabel: t('closeReturn'),
    onClick: handleReturnInline,
  })

  return (
    <div
      data-bmd-sidebar-preview="true"
      data-bmd-preview-carrier={carrier}
      data-bmd-preview-id={entry.previewId}
      style={{
        width: '100%',
        height: '100%',
        minHeight: 0,
        display: 'flex',
        flexDirection: 'column',
        backgroundColor: theme.bgBase,
        color: theme.textPrimary,
        fontFamily: theme.fontSans,
      }}
    >
      {useChat && entry.sourceKind === 'file' ? (
        <SidebarChatSnapshotBridge useChat={useChat} onSnapshot={handleChatSnapshot} />
      ) : null}

      {pendingUpdate ? (
        <div
          role="alert"
          data-bmd-file-modified-banner="true"
          style={{
            padding: '10px 12px',
            backgroundColor: theme.errorBg,
            color: theme.errorText,
            borderBottom: `1px solid ${theme.errorBorder}`,
            display: 'flex',
            flexWrap: 'wrap',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: '8px',
            fontSize: '12px',
          }}
        >
          <span>{display(t, pendingUpdate.provenance.reason)}</span>
          <div style={{ display: 'flex', gap: '6px' }}>
            <button
              type="button"
              className="bmd-toolbar-btn"
              data-bmd-action="confirm-reload"
              onClick={handleConfirmPendingUpdate}
              style={{
                padding: '3px 9px',
                borderRadius: '6px',
                border: `1px solid ${theme.accent}`,
                backgroundColor: theme.accent,
                color: '#ffffff',
                fontSize: '12px',
                cursor: 'pointer',
              }}
            >
              {t('confirmReload')}
            </button>
            <button
              type="button"
              className="bmd-toolbar-btn"
              data-bmd-action="dismiss-reload"
              onClick={() => setPendingUpdate(null)}
              style={{
                padding: '3px 9px',
                borderRadius: '6px',
                border: `1px solid ${theme.borderStrong}`,
                backgroundColor: theme.bgBase,
                color: theme.textPrimary,
                fontSize: '12px',
                cursor: 'pointer',
              }}
            >
              {t('keep')}
            </button>
          </div>
        </div>
      ) : null}

      {reloadError ? (
        <div
          role="alert"
          data-bmd-file-reload-error="true"
          style={{
            padding: '8px 12px',
            backgroundColor: theme.errorBg,
            color: theme.errorText,
            borderBottom: `1px solid ${theme.errorBorder}`,
            fontSize: '12px',
          }}
        >
          {display(t, reloadError)}
        </div>
      ) : null}

      {fatalError ? (
        <div
          style={{
            padding: '16px',
            display: 'flex',
            flexDirection: 'column',
            gap: '10px',
            flex: '1 1 auto',
            overflow: 'auto',
          }}
        >
          <div
            role="alert"
            data-bmd-error="true"
            style={{
              padding: '10px 12px',
              borderRadius: '8px',
              backgroundColor: theme.errorBg,
              color: theme.errorText,
              border: `1px solid ${theme.errorBorder}`,
              fontSize: '13px',
            }}
          >
            <strong>{t('previewStopped')}</strong> {display(t, fatalError)}
          </div>
          <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
            <button
              type="button"
              className="bmd-toolbar-btn"
              data-bmd-action="retry"
              onClick={handleReset}
              style={{
                padding: '4px 10px',
                borderRadius: '6px',
                border: `1px solid ${theme.accent}`,
                backgroundColor: theme.accent,
                color: '#ffffff',
                fontSize: '12px',
                cursor: 'pointer',
              }}
            >
              {t('retry')}
            </button>
            <button
              type="button"
              className="bmd-toolbar-btn"
              data-bmd-action="return-inline"
              onClick={handleReturnInline}
              style={{
                padding: '4px 10px',
                borderRadius: '6px',
                border: `1px solid ${theme.borderStrong}`,
                backgroundColor: theme.bgBase,
                color: theme.textPrimary,
                fontSize: '12px',
                cursor: 'pointer',
              }}
            >
              {t('returnInline')}
            </button>
          </div>
          <pre
            data-bmd-source="true"
            style={{
              margin: 0,
              padding: '10px 12px',
              borderRadius: '8px',
              border: `1px solid ${theme.border}`,
              backgroundColor: theme.bgSurface,
              fontFamily: theme.fontMono,
              fontSize: '12px',
              whiteSpace: 'pre-wrap',
              wordBreak: 'break-word',
            }}
          >
            <code>{entry.rawCode}</code>
          </pre>
        </div>
      ) : (
        <EmbedHtmlSandboxFrame
          key={`${entry.previewId}:${entry.generation}:${mountEpoch}`}
          surface="sidebar"
          parsed={entry.parsed}
          displayTitle={entry.title || t('widget')}
          statusBadge={provenanceBadge?.label ?? null}
          statusBadgeTone={provenanceBadge?.tone ?? 'neutral'}
          hostTheme={theme}
          embedTheme={embedTheme}
          embedThemeSig={embedThemeSig}
          rawCode={entry.rawCode}
          showSource={showSource}
          handshakeTimeoutMs={handshakeTimeoutMs}
          exportStylesTimeoutMs={exportStylesTimeoutMs}
          onToggleSource={() => setShowSource((v) => !v)}
          onReset={handleReset}
          onDownloadWithCss={handleDownloadWithCss}
          downloadNotice={downloadNotice}
          onFatalError={(msg) => setFatalError(msg)}
          extraButtons={extraButtons}
          sidebarFullscreen={carrier === 'sidebar' ? sidebarFullscreen : undefined}
          onToggleSidebarFullscreen={carrier === 'sidebar' ? handleToggleFullscreen : undefined}
        />
      )}
    </div>
  )
}

export function SidebarPreviewTabBody({
  sessionId,
  useTabInfo,
  coordinator,
  services,
  useChat,
  themeOverride,
  handshakeTimeoutMs,
  exportStylesTimeoutMs,
}: SidebarPreviewTabProps): ReactNode {
  const info = typeof useTabInfo === 'function' ? useTabInfo() : undefined
  const tabId = info?.tab?.id
  const tabSignal = info?.tab?.signal
  const sidebarFullscreen = Boolean(info?.sidebar?.fullscreen)
  const previewId = resolvePreviewId(info)

  const entry = useCoordinatorEntryByPreviewId(coordinator, previewId)
  const effectiveSessionId = entry?.sessionId ?? sessionId ?? ''
  const sessionServices: SessionServices | null = useMemo(
    () => (effectiveSessionId ? services.forSession(effectiveSessionId) : null),
    [services, effectiveSessionId],
  )

  return (
    <HostedPreviewBody
      previewId={previewId}
      sessionId={sessionId}
      carrier="sidebar"
      tabId={tabId}
      tabSignal={tabSignal}
      sidebarFullscreen={sidebarFullscreen}
      coordinator={coordinator}
      sessionServices={sessionServices}
      useChat={useChat}
      themeOverride={themeOverride}
      handshakeTimeoutMs={handshakeTimeoutMs}
      exportStylesTimeoutMs={exportStylesTimeoutMs}
    />
  )
}

export function BetterSidebarPreviewTabBody({
  scope,
  tab,
  coordinator,
  services,
  useChat,
  themeOverride,
  handshakeTimeoutMs,
  exportStylesTimeoutMs,
}: BetterSidebarPreviewTabProps): ReactNode {
  const meta = tab.meta as { previewId?: unknown } | undefined
  const previewId =
    typeof meta?.previewId === 'string' && meta.previewId.length > 0 ? meta.previewId : undefined
  const entry = useCoordinatorEntryByPreviewId(coordinator, previewId)
  const effectiveSessionId = entry?.sessionId ?? scope.sessionId ?? ''
  const sessionServices: SessionServices | null = useMemo(
    () => (effectiveSessionId ? services.forSession(effectiveSessionId) : null),
    [services, effectiveSessionId],
  )

  return (
    <HostedPreviewBody
      previewId={previewId}
      sessionId={scope.sessionId}
      carrier="bottom"
      tabId={tab.id}
      coordinator={coordinator}
      sessionServices={sessionServices}
      useChat={useChat}
      themeOverride={themeOverride}
      handshakeTimeoutMs={handshakeTimeoutMs}
      exportStylesTimeoutMs={exportStylesTimeoutMs}
    />
  )
}

export function BetterSidebarPreviewWindowBody({
  previewId,
  sessionId,
  coordinator,
  sessionServices,
  useChat,
  themeOverride,
  handshakeTimeoutMs,
  exportStylesTimeoutMs,
}: BetterSidebarPreviewWindowProps): ReactNode {
  return (
    <HostedPreviewBody
      previewId={previewId}
      sessionId={sessionId}
      carrier="window"
      tabId={previewId}
      coordinator={coordinator}
      sessionServices={sessionServices}
      useChat={useChat}
      themeOverride={themeOverride}
      handshakeTimeoutMs={handshakeTimeoutMs}
      exportStylesTimeoutMs={exportStylesTimeoutMs}
    />
  )
}

function buildProvenanceBadge(
  t: Translate,
  entry: SidebarPreviewEntry,
): { readonly label: string; readonly tone: 'neutral' | 'warning' } | null {
  if (entry.sourceKind !== 'file') return null
  const status = entry.provenance?.status ?? 'unverified'
  if (status === 'verified') {
    return { label: t('verifiedBadge', { path: entry.filePath ?? t('file') }), tone: 'neutral' }
  }
  if (status === 'modified') {
    return { label: t('modifiedBadge', { path: entry.filePath ?? t('file') }), tone: 'warning' }
  }
  return { label: t('unverifiedBadge', { path: entry.filePath ?? t('file') }), tone: 'warning' }
}
