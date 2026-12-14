import { TranslationContext, display, DisplayError, msg, type Translate, useTranslation, type DisplayText } from '../messages.ts'
import { createElement, useContext, useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react'
import type { ReactNode } from 'react'
import type { ChatSnapshotView, FenceLayerProps } from '../../types/dsh.d.ts'
import type { SessionServices } from '../dsh-services.ts'
import { parseEmbedHtmlMeta } from '../meta.ts'
import {
  useAutoRunEmbedHtml,
  useDisplayDensity,
  usePreviewSurfacePreference,
} from '../preferences.ts'
import { useDshTheme } from '../theme.ts'
import type { DshTheme } from '../theme.ts'
import { ActionToolbar } from '../ui/ActionToolbar.tsx'
import type { ActionToolbarItem } from '../ui/ActionToolbar.tsx'
import { BlockShell, LocalBlockErrorBoundary } from '../ui/BlockShell.tsx'
import {
  CodeIcon,
  DownloadIcon,
  FocusWindowIcon,
  PlayIcon,
  ResetIcon,
  ReturnInlineIcon,
  ShieldIcon,
  SidebarIcon,
} from '../ui/Icons.tsx'
import { useStableSource } from '../use-stable-source.ts'
import {
  createMountToken,
  EXPORT_STYLES_TIMEOUT_MS,
  HANDSHAKE_TIMEOUT_MS,
} from './bridge.ts'
import type { ExportedFrameStyles } from './bridge.ts'
import { downloadStandaloneHtml, formatStandaloneDownloadNotice } from './document.ts'
import { EmbedHtmlSandboxFrame } from './EmbedHtmlSandboxFrame.tsx'
import type { SandboxExtraToolbarButton } from './EmbedHtmlSandboxFrame.tsx'
import { LiveReplyObserver } from './live-reply.tsx'
import type { LiveReply } from './live-reply.tsx'
import {
  useCoordinatorEntryBySeatId,
  usePendingInlineReturnBySeatId,
} from './preview-coordinator.ts'
import type { ActivePreviewCarrier, PreviewCoordinator } from './preview-coordinator.ts'
import { BetterSidebarPreviewWindowBody } from './SidebarPreviewTab.tsx'
import {
  assessLoadedFileProvenance,
  assessPreReadProvenance,
} from './provenance.ts'
import type {
  FileContentBaseline,
  FileProvenanceAssessment,
  PreReadProvenanceAssessment,
} from './provenance.ts'
import { embedThemeSignature, readEmbedTheme } from './theme.ts'
import {
  endsWithHtmlClose,
  MAX_EMBED_HTML_BYTES,
  MAX_FILE_EMBED_HTML_BYTES,
  parseEmbedHtmlFileDirective,
  preflightEmbedHtmlPayload,
  utf8ByteLength,
  validateEmbedHtmlPayload,
} from './validate.ts'
import type {
  EmbedHtmlPreflightResult,
  EmbedHtmlValidationOptions,
  EmbedHtmlValidationResult,
  ParsedEmbedHtml,
} from './validate.ts'

const HTML_STABLE_DELAY_MS = 500

/** DSH temporarily includes a partial closing delimiter in the fence body. */
function isSplitFenceClose(raw: string, previous: string, markerLength: number): boolean {
  if (!raw.endsWith('`') && !raw.endsWith('~')) return false
  const prefix = previous.trimEnd()
  if (!raw.startsWith(prefix)) return false
  const suffix = /^[\t\n\f\r ]*[\r\n] {0,3}(`+|~+)$/.exec(raw.slice(prefix.length))
  return !!suffix && suffix[1]!.length < markerLength
}

export interface EmbedHtmlBlockProps extends FenceLayerProps {
  readonly sessionServices?: SessionServices
  readonly previewCoordinator?: PreviewCoordinator
  readonly preflightValidator?: (
    rawCode: string,
    options?: EmbedHtmlValidationOptions,
  ) => EmbedHtmlPreflightResult
  readonly validator?: (
    rawCode: string,
    options?: EmbedHtmlValidationOptions,
  ) => EmbedHtmlValidationResult
  readonly themeOverride?: DshTheme
  readonly autoRunOverride?: boolean
  readonly handshakeTimeoutMs?: number
  readonly exportStylesTimeoutMs?: number
}

interface SeatIdentity {
  readonly sessionId: string | undefined
  readonly code: string
}

interface ScopedFatalError {
  readonly sessionId: string | undefined
  readonly code: string
  readonly epoch: number
  readonly message: DisplayText
}

interface LoadedFileState {
  readonly phase: 'pending-confirm' | 'running-inline'
  readonly sessionId: string | undefined
  readonly normalizedPath: string
  readonly rawText: string
  readonly parsed: ParsedEmbedHtml
  readonly version: string
  readonly loadSeq: number
  readonly provenance: FileProvenanceAssessment
  readonly title: string | null
  readonly targetSurface: 'inline' | 'sidebar'
}

/** Non-conditional hook adapter for optional `useChat` prop (React 19 strict hook order safe). */
function ChatProvenanceObserver({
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

function EmbedHtmlBlockInner({
  code: rawCode,
  meta,
  streaming,
  sessionId,
  children,
  useChat,
  sessionServices,
  previewCoordinator,
  preflightValidator = preflightEmbedHtmlPayload,
  validator = validateEmbedHtmlPayload,
  themeOverride,
  autoRunOverride,
  handshakeTimeoutMs = HANDSHAKE_TIMEOUT_MS,
  exportStylesTimeoutMs = EXPORT_STYLES_TIMEOUT_MS,
}: EmbedHtmlBlockProps): ReactNode {
  const t = useTranslation()
  const translations = useContext(TranslationContext)
  const hostTheme = useDshTheme()
  const theme = themeOverride ?? hostTheme
  const embedTheme = useMemo(() => readEmbedTheme(theme), [theme])
  const embedThemeSig = embedThemeSignature(embedTheme)

  const prefAutoRun = useAutoRunEmbedHtml()
  const autoRun = autoRunOverride ?? prefAutoRun
  const preferredSurface = usePreviewSurfacePreference()
  const density = useDisplayDensity()
  const compact = density === 'compact'

  const subscribeServices = sessionServices?.subscribeAvailability ?? NOOP_SUBSCRIBE
  const getServiceSidebarAvailable = useCallback(
    () => Boolean(sessionServices && sessionServices.isSidebarAvailable()),
    [sessionServices],
  )
  const serviceSidebarAvailable = useSyncExternalStore(
    subscribeServices,
    getServiceSidebarAvailable,
    getServiceSidebarAvailable,
  )

  const parsedMeta = useMemo(() => parseEmbedHtmlMeta(meta), [meta])
  const [seatId] = useState(() => createMountToken())
  // Remember live participation through finalization. Enabling auto-run on an
  // already settled reply uses the same inline path as reopening history.
  const [live, setLive] = useState(streaming && autoRun)
  if (streaming && autoRun && !live) setLive(true)
  if (!streaming && !autoRun && live) setLive(false)
  const [reply, setReply] = useState<LiveReply | null>(null)
  const onReply = useCallback((next: LiveReply | null) => {
    setReply(prev =>
      prev?.nodeKey === next?.nodeKey &&
      prev?.status === next?.status &&
      prev?.firstSidebar === next?.firstSidebar &&
      prev?.closedCode === next?.closedCode &&
      prev?.markerLength === next?.markerLength ? prev : next,
    )
  }, [])
  // Placement survives trailing whitespace under auto-run. Manual consent
  // still belongs exclusively to the exact payload the user approved.
  const [returnedInline, setReturnedInline] = useState(false)
  const [authorizedTarget, setAuthorizedTarget] = useState<SeatIdentity | null>(null)
  const directive = /^\s*(?:file|title|placement)\s*:/i.test(rawCode)
  const sidebar = parsedMeta.placement === 'sidebar' && !directive
  const autoSidebar = autoRun && live && sidebar && reply?.firstSidebar === true
  const autoInline = autoRun && (
    parsedMeta.placement === 'inline' || !live || (sidebar && reply?.firstSidebar === false)
  )
  const autoValidate = autoInline || autoSidebar
  const fenceClosed = autoValidate && live && !directive && reply?.closedCode === rawCode
  const [previewCode, setPreviewCode] = useState<string | null>(null)
  // Retain only a previously validated document across a split delimiter. Never
  // start a new preview from a stripped prefix or normalize click authorization.
  const code =
    streaming && previewCode !== null && isSplitFenceClose(rawCode, previewCode, reply?.markerLength ?? 3)
      ? previewCode
      : rawCode
  const manuallyAuthorized = authorizedTarget !== null &&
    authorizedTarget.sessionId === sessionId && authorizedTarget.code === code
  const eligible =
    autoValidate &&
    code.length <= MAX_EMBED_HTML_BYTES &&
    endsWithHtmlClose(code) &&
    !directive
  const stableKey = eligible ? code.trimEnd() : ''
  const { candidate } = useStableSource({
    source: stableKey,
    streaming: streaming && !fenceClosed && !manuallyAuthorized,
    delayMs: HTML_STABLE_DELAY_MS,
    eligible,
  })
  const ready = candidate !== null

  const [showSource, setShowSource] = useState(false)
  const [mountEpoch, setMountEpoch] = useState(0)
  const [seatIdentity, setSeatIdentity] = useState<SeatIdentity>(() => ({ sessionId, code }))
  const [seatRevision, setSeatRevision] = useState(0)
  const [fatalError, setFatalError] = useState<ScopedFatalError | null>(null)
  const [downloadNotice, setDownloadNotice] = useState<DisplayText | null>(null)
  const [sidebarError, setSidebarError] = useState<DisplayText | null>(null)

  // File-backed state (never auto-run; strictly scoped to seatIdentity + exact bytes)
  const [fileBusy, setFileBusy] = useState(false)
  const [fileError, setFileError] = useState<DisplayText | null>(null)
  const [loadedFile, setLoadedFile] = useState<LoadedFileState | null>(null)
  const lastFileBaselineRef = useRef<FileContentBaseline | null>(null)
  const fileAbortRef = useRef<AbortController | null>(null)
  const fileRequestSeqRef = useRef(0)

  const [chatSnapshot, setChatSnapshot] = useState<ChatSnapshotView | null>(null)
  const chatSnapshotRef = useRef<ChatSnapshotView | null>(null)
  const handleChatSnapshot = useCallback((snap: ChatSnapshotView | null) => {
    chatSnapshotRef.current = snap
    setChatSnapshot(snap)
  }, [])

  const activeSidebarEntry = useCoordinatorEntryBySeatId(previewCoordinator, seatId)
  const pendingInlineReturn = usePendingInlineReturnBySeatId(previewCoordinator, seatId)
  const automaticPreviewId = useRef<string | undefined>(undefined)

  // Synchronously wipe click authorization, fatal errors, and loaded file state on (sessionId, code) change.
  const seatChanged = seatIdentity.sessionId !== sessionId || seatIdentity.code !== code
  if (seatChanged) {
    setSeatIdentity({ sessionId, code })
    const trailingWhitespaceOnly = autoValidate && !directive &&
      seatIdentity.code.trimEnd() === code.trimEnd() && utf8ByteLength(code) <= MAX_EMBED_HTML_BYTES
    if (!trailingWhitespaceOnly) {
      setSeatRevision((r) => r + 1)
      if (returnedInline) setReturnedInline(false)
    }
    if (authorizedTarget !== null) setAuthorizedTarget(null)
    if (fatalError !== null) setFatalError(trailingWhitespaceOnly ? { ...fatalError, code } : null)
    if (downloadNotice !== null) setDownloadNotice(null)
    if (sidebarError !== null) setSidebarError(null)
    if (fileError !== null) setFileError(null)
    if (loadedFile !== null) setLoadedFile(null)
    if (fileBusy) setFileBusy(false)
  }

  // Auto-mount inline when the user explicitly clicked "Return inline" in the sidebar tab toolbar.
  useEffect(() => {
    if (!previewCoordinator || !pendingInlineReturn) return
    if (pendingInlineReturn.sessionId !== sessionId) return
    const handoff = previewCoordinator.consumePendingInlineReturn(seatId)
    if (!handoff) return
    if (handoff.sourceKind === 'file' && handoff.filePath && handoff.fileVersion) {
      lastFileBaselineRef.current = {
        version: handoff.fileVersion,
        content: handoff.rawCode,
      }
      setLoadedFile({
        phase: 'running-inline',
        sessionId,
        normalizedPath: handoff.filePath,
        rawText: handoff.rawCode,
        parsed: handoff.parsed,
        version: handoff.fileVersion,
        loadSeq: ++fileRequestSeqRef.current,
        provenance: handoff.provenance ?? {
          status: 'unverified',
          reason: msg('returned'),
        },
        title: handoff.title,
        targetSurface: 'inline',
      })
      setMountEpoch((e) => e + 1)
    } else if (handoff.sourceKind === 'inline' && (
      handoff.rawCode === code ||
      (autoValidate && !directive && handoff.rawCode.trimEnd() === code.trimEnd())
    )) {
      setReturnedInline(true)
      setAuthorizedTarget({ sessionId, code })
      setMountEpoch((e) => e + 1)
    }
  }, [previewCoordinator, pendingInlineReturn, sessionId, seatId, code, autoValidate, directive])

  // Keep baseline synchronized if the sidebar reloads a file to a newer confirmed version.
  useEffect(() => {
    if (
      activeSidebarEntry &&
      activeSidebarEntry.sourceKind === 'file' &&
      activeSidebarEntry.fileVersion
    ) {
      lastFileBaselineRef.current = {
        version: activeSidebarEntry.fileVersion,
        content: activeSidebarEntry.rawCode,
      }
    }
  }, [activeSidebarEntry])

  // Auto-clear transient download toast
  useEffect(() => {
    if (!downloadNotice) return
    const timer = setTimeout(() => setDownloadNotice(null), 2600)
    return () => clearTimeout(timer)
  }, [downloadNotice])

  // Release only on an actual revision. A split closer, trailing whitespace or
  // a fresh session adapter for the same seat must not close the hosted frame.
  const servicesRef = useRef(sessionServices)
  useEffect(() => { servicesRef.current = sessionServices }, [sessionServices])
  useEffect(() => {
    lastFileBaselineRef.current = null
    return () => {
      fileRequestSeqRef.current += 1
      fileAbortRef.current?.abort()
      fileAbortRef.current = null
      if (previewCoordinator) {
        previewCoordinator.releaseBySeatId(seatId, (tabId, carrier, pid) =>
          servicesRef.current?.closeSidebarTab(tabId, carrier, pid),
        )
      }
    }
  }, [seatRevision, seatId, previewCoordinator])

  // Defer full directive parsing and preflight until the block is ready.
  const fileDirective = useMemo(
    () => (ready ? parseEmbedHtmlFileDirective(code) : null),
    [ready, code],
  )
  const isFileMode = Boolean(fileDirective && fileDirective.isFileDirective)

  const effectivePlacement =
    (fileDirective && fileDirective.isFileDirective && fileDirective.ok && fileDirective.directive.placement) ||
    parsedMeta.placement

  const preflight = useMemo<EmbedHtmlPreflightResult | null>(
    () => (ready && !isFileMode ? preflightValidator(code) : null),
    [ready, isFileMode, code, preflightValidator],
  )

  const isInlineAuthorized = !isFileMode && (autoInline || (autoSidebar && returnedInline) || manuallyAuthorized)

  const activeFatalError =
    fatalError !== null &&
    fatalError.sessionId === sessionId &&
    fatalError.code === code &&
    fatalError.epoch === mountEpoch
      ? fatalError.message
      : null

  // A hosted preview and the inline view share validation, never execution.
  const shouldValidate = isInlineAuthorized || autoSidebar
  const inlineValidation = useMemo<EmbedHtmlValidationResult | null>(
    () =>
      preflight?.ok && shouldValidate && activeFatalError === null
        ? validator(code)
        : null,
    [preflight, shouldValidate, activeFatalError, code, validator],
  )

  const canPreview = inlineValidation?.ok && (
    inlineValidation.documentClosed || (fenceClosed && !endsWithHtmlClose(code)) || manuallyAuthorized
  )
  const nextPreview = streaming && ready && (canPreview || activeFatalError !== null) ? code : null
  if (previewCode !== nextPreview) setPreviewCode(nextPreview)

  const authoredTitle =
    parsedMeta.title ??
    (fileDirective && fileDirective.isFileDirective && fileDirective.ok
      ? fileDirective.directive.title
      : null) ??
    (loadedFile ? loadedFile.title : null) ??
    (inlineValidation && inlineValidation.ok ? inlineValidation.parsed.title : null) ??
    (preflight && preflight.ok ? preflight.preflight.title : null) ??
    (fileDirective && fileDirective.isFileDirective && fileDirective.ok
      ? fileDirective.directive.normalizedPath
      : null)
  const displayTitle = authoredTitle ?? t('widget')

  const sidebarAvailable = Boolean(previewCoordinator && serviceSidebarAvailable)

  const preReadProvenance = useMemo<PreReadProvenanceAssessment | null>(() => {
    if (!fileDirective || !fileDirective.isFileDirective || !fileDirective.ok) return null
    const cwd = sessionServices?.getSessionCwd()
    return assessPreReadProvenance(chatSnapshot, cwd, fileDirective.directive.normalizedPath)
  }, [fileDirective, chatSnapshot, sessionServices])

  const openEntryInSidebar = useCallback(
    (entryInput: {
      readonly title: string
      readonly sourceKind: 'inline' | 'file'
      readonly rawCode: string
      readonly parsed: ParsedEmbedHtml
      readonly filePath?: string
      readonly fileVersion?: string
      readonly provenance?: FileProvenanceAssessment
    }) => {
      if (!previewCoordinator || !sessionServices) {
        setSidebarError(msg('noPreview'))
        return false
      }
      if (!sessionId) {
        setSidebarError(msg('noSession'))
        return false
      }
      setSidebarError(null)
      const claimed = previewCoordinator.claimSidebar(
        {
          seatId,
          sessionId,
          title: entryInput.title,
          sourceKind: entryInput.sourceKind,
          rawCode: entryInput.rawCode,
          parsed: entryInput.parsed,
          filePath: entryInput.filePath,
          fileVersion: entryInput.fileVersion,
          provenance: entryInput.provenance,
        },
        (previewId, resolvedTitle) => {
          const res = sessionServices.openSidebarPreview(previewId, {
            preferredSurface,
            title: resolvedTitle || translations.snapshot()('widget'),
            renderWindowContent: () =>
              createElement(TranslationContext.Provider, { value: translations }, createElement(BetterSidebarPreviewWindowBody, {
                previewId,
                sessionId,
                coordinator: previewCoordinator,
                sessionServices,
                useChat,
                themeOverride,
                handshakeTimeoutMs,
                exportStylesTimeoutMs,
              })),
            onWindowClose: () => {
              previewCoordinator.releaseByPreviewId(previewId)
            },
          })
          if (!res.ok) throw new DisplayError(res.reason)
          if ('carrier' in res) {
            return { carrier: res.carrier, tabId: res.tabId }
          }
          return { carrier: 'sidebar' }
        },
        (tabId, carrier, pid) => sessionServices.closeSidebarTab(tabId, carrier, pid),
      )
      if (!claimed.ok) {
        setSidebarError(claimed.reason)
        return false
      }
      return true
    },
    [
      translations,
      previewCoordinator,
      sessionServices,
      sessionId,
      seatId,
      preferredSurface,
      useChat,
      themeOverride,
      handshakeTimeoutMs,
      exportStylesTimeoutMs,
    ],
  )

  const handleRunInline = useCallback(() => {
    setDownloadNotice(null)
    setSidebarError(null)
    setFatalError(null)
    if (previewCoordinator) {
      previewCoordinator.releaseBySeatId(seatId, (tabId, carrier, pid) =>
        sessionServices?.closeSidebarTab(tabId, carrier, pid),
      )
    }
    setAuthorizedTarget({ sessionId, code })
    setMountEpoch((e) => e + 1)
  }, [sessionId, code, previewCoordinator, seatId, sessionServices])

  const handleOpenInlineInSidebar = useCallback(() => {
    const parsedResult =
      inlineValidation && inlineValidation.ok ? inlineValidation : validator(code)
    if (!parsedResult.ok) {
      setSidebarError(parsedResult.reason)
      return
    }
    setDownloadNotice(null)
    setFatalError(null)
    const opened = openEntryInSidebar({
      title: parsedMeta.title ?? parsedResult.parsed.title ?? '',
      sourceKind: 'inline',
      rawCode: code,
      parsed: parsedResult.parsed,
    })
    if (opened) {
      // Relinquish inline authorization once sidebar ownership is established so closing returns to placeholder.
      setReturnedInline(false)
      setAuthorizedTarget(null)
    }
  }, [inlineValidation, validator, code, parsedMeta.title, openEntryInSidebar])

  useEffect(() => {
    if (!autoRun && activeSidebarEntry && activeSidebarEntry.previewId === automaticPreviewId.current) {
      previewCoordinator?.releaseBySeatId(seatId, (tabId, carrier, pid) =>
        sessionServices?.closeSidebarTab(tabId, carrier, pid),
      )
      return
    }
    if (
      !autoSidebar || !reply || !sessionId || !previewCoordinator ||
      activeSidebarEntry || pendingInlineReturn || isInlineAuthorized ||
      !inlineValidation?.ok || (streaming && !canPreview) ||
      reply.status !== (streaming ? 'running' : 'settled')
    ) return
    // Consume the opportunity before opening. A close, failed host call or
    // Return inline must never cause a second automatic activation.
    if (!previewCoordinator.tryAutoOpen(sessionId, reply.nodeKey) || !sidebarAvailable) return
    handleOpenInlineInSidebar()
    automaticPreviewId.current = previewCoordinator.getBySeatId(seatId)?.previewId
  }, [
    autoRun, autoSidebar, reply, sessionId, previewCoordinator, activeSidebarEntry,
    pendingInlineReturn, isInlineAuthorized, inlineValidation, streaming, canPreview,
    sidebarAvailable, handleOpenInlineInSidebar, seatId, sessionServices,
  ])

  const handleFatalError = useCallback(
    (message: DisplayText) => {
      setFatalError({ sessionId, code, epoch: mountEpoch, message })
    },
    [sessionId, code, mountEpoch],
  )

  const handleDownloadInline = useCallback(
    (exportedStyles: ExportedFrameStyles | null) => {
      const parsedResult =
        inlineValidation && inlineValidation.ok ? inlineValidation : validator(code)
      if (!parsedResult.ok) {
        setDownloadNotice(msg('downloadFailed', { detail: parsedResult.reason }))
        return
      }
      const res = downloadStandaloneHtml(parsedResult.parsed, displayTitle, {
        capturedCss: exportedStyles?.css ?? null,
        tailwindCaptured: exportedStyles?.tailwindCaptured ?? false,
      })
      setDownloadNotice(formatStandaloneDownloadNotice(res))
    },
    [inlineValidation, validator, code, displayTitle],
  )

  // File-backed click handler: reads workspace .html via session-scoped remote, checks provenance & changes.
  const handleLoadWorkspaceFile = useCallback(
    async (targetSurface: 'inline' | 'sidebar') => {
      if (!fileDirective || !fileDirective.isFileDirective || !fileDirective.ok) return
      if (!sessionServices) {
        setFileError(msg('readUnavailable'))
        return
      }
      const normalizedPath = fileDirective.directive.normalizedPath
      const seq = ++fileRequestSeqRef.current
      fileAbortRef.current?.abort()
      const controller = new AbortController()
      fileAbortRef.current = controller

      // Clear any previously loaded/crashed file state synchronously so stale bytes can never
      // remount while a fresh read/retry is in flight or after a failed read.
      setLoadedFile(null)
      setFileBusy(true)
      setFileError(null)
      setSidebarError(null)
      setFatalError(null)

      const readRes = await sessionServices.readSessionHtmlFile(normalizedPath, controller.signal)
      if (controller.signal.aborted || seq !== fileRequestSeqRef.current) return
      setFileBusy(false)

      if (!readRes.ok) {
        setFileError(readRes.reason)
        return
      }

      const validated = validator(readRes.text, {
        maxBytes: MAX_FILE_EMBED_HTML_BYTES,
        rejectFileDirective: false,
      })
      if (!validated.ok) {
        setFileError(validated.reason)
        return
      }

      const cwd = sessionServices.getSessionCwd()
      const assessment = assessLoadedFileProvenance(
        chatSnapshotRef.current,
        cwd,
        normalizedPath,
        readRes.text,
        readRes.version,
        lastFileBaselineRef.current,
      )

      const resolvedTitle =
        parsedMeta.title ??
        fileDirective.directive.title ??
        validated.parsed.title ??
        normalizedPath

      // Require an explicit second confirmation whenever loaded bytes are modified OR unverified.
      if (assessment.status !== 'verified') {
        setLoadedFile({
          phase: 'pending-confirm',
          sessionId,
          normalizedPath,
          rawText: readRes.text,
          parsed: validated.parsed,
          version: readRes.version,
          loadSeq: seq,
          provenance: assessment,
          title: resolvedTitle,
          targetSurface,
        })
        return
      }

      // Verified against settled same-session write: bind baseline & open on requested surface.
      if (targetSurface === 'sidebar' && sidebarAvailable) {
        const opened = openEntryInSidebar({
          title: resolvedTitle,
          sourceKind: 'file',
          rawCode: readRes.text,
          parsed: validated.parsed,
          filePath: normalizedPath,
          fileVersion: readRes.version,
          provenance: assessment,
        })
        if (opened) {
          lastFileBaselineRef.current = { version: readRes.version, content: readRes.text }
          setLoadedFile(null)
        }
      } else {
        if (previewCoordinator) {
          previewCoordinator.releaseBySeatId(seatId, (tabId, carrier, pid) =>
            sessionServices.closeSidebarTab(tabId, carrier, pid),
          )
        }
        lastFileBaselineRef.current = { version: readRes.version, content: readRes.text }
        setLoadedFile({
          phase: 'running-inline',
          sessionId,
          normalizedPath,
          rawText: readRes.text,
          parsed: validated.parsed,
          version: readRes.version,
          loadSeq: seq,
          provenance: assessment,
          title: resolvedTitle,
          targetSurface: 'inline',
        })
        setMountEpoch((e) => e + 1)
      }
    },
    [
      fileDirective,
      sessionServices,
      validator,
      parsedMeta.title,
      sessionId,
      sidebarAvailable,
      openEntryInSidebar,
      previewCoordinator,
      seatId,
    ],
  )

  const handleConfirmPendingFile = useCallback(() => {
    if (!loadedFile || loadedFile.phase !== 'pending-confirm' || loadedFile.sessionId !== sessionId) {
      return
    }
    const resolvedTitle = loadedFile.title ?? loadedFile.normalizedPath
    if (loadedFile.targetSurface === 'sidebar' && sidebarAvailable) {
      const opened = openEntryInSidebar({
        title: resolvedTitle,
        sourceKind: 'file',
        rawCode: loadedFile.rawText,
        parsed: loadedFile.parsed,
        filePath: loadedFile.normalizedPath,
        fileVersion: loadedFile.version,
        provenance: loadedFile.provenance,
      })
      if (opened) {
        lastFileBaselineRef.current = {
          version: loadedFile.version,
          content: loadedFile.rawText,
        }
        // Clear pending confirmation state so closing the sidebar returns to Idle and forces a fresh disk read.
        setLoadedFile(null)
      }
    } else {
      lastFileBaselineRef.current = {
        version: loadedFile.version,
        content: loadedFile.rawText,
      }
      setLoadedFile({ ...loadedFile, phase: 'running-inline', targetSurface: 'inline' })
      setMountEpoch((e) => e + 1)
    }
  }, [loadedFile, sessionId, sidebarAvailable, openEntryInSidebar])

  const handleReturnFromSidebar = useCallback(() => {
    if (!previewCoordinator) return
    const entry = activeSidebarEntry
    previewCoordinator.releaseBySeatId(seatId, (tabId, carrier, pid) =>
      sessionServices?.closeSidebarTab(tabId, carrier, pid),
    )
    if (isFileMode && entry && entry.sourceKind === 'file' && entry.filePath && entry.fileVersion) {
      lastFileBaselineRef.current = {
        version: entry.fileVersion,
        content: entry.rawCode,
      }
      setLoadedFile({
        phase: 'running-inline',
        sessionId,
        normalizedPath: entry.filePath,
        rawText: entry.rawCode,
        parsed: entry.parsed,
        version: entry.fileVersion,
        loadSeq: ++fileRequestSeqRef.current,
        provenance: entry.provenance ?? {
          status: 'unverified',
          reason: msg('returned'),
        },
        title: entry.title,
        targetSurface: 'inline',
      })
      setMountEpoch((e) => e + 1)
    } else if (!isFileMode) {
      setReturnedInline(true)
      setAuthorizedTarget({ sessionId, code })
      setMountEpoch((e) => e + 1)
    }
  }, [previewCoordinator, activeSidebarEntry, seatId, sessionServices, isFileMode, sessionId, code])

  const chatObserverNode =
    isFileMode && useChat ? (
      <ChatProvenanceObserver useChat={useChat} onSnapshot={handleChatSnapshot} />
    ) : autoRun && live && useChat && sessionId ? (
      <LiveReplyObserver
        useChat={useChat}
        code={rawCode}
        meta={meta}
        sidebar={sidebar}
        streaming={streaming}
        onReply={onReply}
      />
    ) : null

  // Keep speculative failures silent. A running frame's fatal error still stops it immediately.
  if (streaming && nextPreview === null && !activeSidebarEntry) {
    return (
      <>
        {chatObserverNode}
        <BlockShell
          lang="embed-html"
          statusText={t('streamingHtml')}
          statusTone="streaming"
          theme={theme}
          density={density}
          showSource={true}
          rawCode={rawCode}
          nativeChildren={children}
          sourceMaxHeight={compact ? '160px' : '220px'}
        />
      </>
    )
  }

  // 2. Single live instance currently open in hosted surface (right sidebar, bottom workbench, or floating window) -> zero inline iframe!
  if (activeSidebarEntry) {
    const carrierMeta = describeActiveCarrier(t, activeSidebarEntry.carrier)
    const focusTargetId =
      activeSidebarEntry.tabId ??
      (activeSidebarEntry.carrier === 'window' ? activeSidebarEntry.previewId : undefined)

    const hostedActions: ActionToolbarItem[] = [
      ...(focusTargetId
        ? [
            {
              id: 'focus-sidebar',
              icon: <FocusWindowIcon />,
              tooltip: carrierMeta.focusLabel,
              ariaLabel: carrierMeta.focusAriaLabel,
              onClick: () => {
                sessionServices?.focusSidebarTab(
                  focusTargetId,
                  activeSidebarEntry.carrier,
                  activeSidebarEntry.previewId,
                )
              },
            },
          ]
        : []),
      {
        id: 'return-inline',
        icon: <ReturnInlineIcon />,
        tooltip: t('returnRestart'),
        ariaLabel: t('returnClose'),
        onClick: handleReturnFromSidebar,
      },
      {
        id: 'toggle-source',
        icon: <CodeIcon />,
        tooltip: showSource ? t('hideSource') : t('viewSource'),
        ariaLabel: showSource ? t('hideSource') : t('showSource'),
        toggle: true,
        pressed: showSource,
        onClick: () => setShowSource((v) => !v),
      },
    ]

    return (
      <>
        {chatObserverNode}
        <section
          className="bmd-widget-surface"
          data-bmd-block="embed-html"
          data-bmd-status="neutral"
          data-bmd-density={density}
          aria-label={t('hostedPreview', { title: activeSidebarEntry.title || t('widget') })}
          style={{
            border: `1px solid ${theme.border}`,
            borderRadius: compact ? '8px' : '10px',
            backgroundColor: theme.bgSurface,
            color: theme.textPrimary,
            fontFamily: theme.fontSans,
            overflow: 'hidden',
          }}
        >
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: '8px',
              padding: compact ? '6px 10px' : '8px 12px',
              fontSize: '13px',
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: '8px', minWidth: 0 }}>
              <SidebarIcon size={14} />
              <span
                style={{
                  fontWeight: 600,
                  overflow: 'hidden',
                  textOverflow: 'ellipsis',
                  whiteSpace: 'nowrap',
                }}
              >
                {activeSidebarEntry.title || t('widget')}
              </span>
              <span style={{ fontSize: '12px', color: theme.textMuted, whiteSpace: 'nowrap' }}>
                · {carrierMeta.viewingPrefix}
              </span>
            </div>
            <ActionToolbar
              ariaLabel={t('previewActions')}
              items={hostedActions}
              theme={theme}
              variant="inline"
              autoHide={false}
              pinned={true}
              compact={compact}
            />
          </div>
          {showSource ? (
            <div
              data-bmd-source="true"
              className="bmd-scroll-pane"
              style={{
                padding: compact ? '8px 10px' : '10px 12px',
                borderTop: `1px solid ${theme.border}`,
                backgroundColor: theme.bgBase,
                overflowX: 'auto',
              }}
            >
              {children !== undefined && children !== null ? (
                children
              ) : (
                <pre
                  style={{
                    margin: 0,
                    fontFamily: theme.fontMono,
                    fontSize: '12px',
                    lineHeight: 1.5,
                    whiteSpace: 'pre-wrap',
                    wordBreak: 'break-word',
                    color: theme.textPrimary,
                  }}
                >
                  <code className="language-embed-html">{code}</code>
                </pre>
              )}
            </div>
          ) : null}
        </section>
      </>
    )
  }

  // 3. File-backed workspace .html mode (SIDE-2; NEVER auto-runs!)
  if (isFileMode && fileDirective && fileDirective.isFileDirective) {
    if (!fileDirective.ok) {
      return (
        <>
          {chatObserverNode}
          <BlockShell
            lang="embed-html"
            statusText={t('invalidFile')}
            statusTone="error"
            theme={theme}
            density={density}
            errorMessage={fileDirective.reason}
            showSource={true}
            rawCode={code}
            nativeChildren={children}
          />
        </>
      )
    }

    const normalizedPath = fileDirective.directive.normalizedPath

    if (activeFatalError !== null) {
      return (
        <>
          {chatObserverNode}
          <BlockShell
            lang="embed-html"
            statusText={t('stopped')}
            statusTone="error"
            theme={theme}
            density={density}
            errorMessage={activeFatalError}
            showSource={true}
            rawCode={loadedFile?.rawText ?? code}
            nativeChildren={loadedFile ? undefined : children}
            actions={[
              {
                id: 'retry',
                icon: <ResetIcon />,
                tooltip: t('retryFile'),
                ariaLabel: t('retryFile'),
                onClick: () => {
                  void handleLoadWorkspaceFile(effectivePlacement)
                },
              },
            ]}
          />
        </>
      )
    }

    // Running file-backed inline (only after explicit user confirmation on exact bytes)
    if (
      loadedFile &&
      loadedFile.phase === 'running-inline' &&
      loadedFile.sessionId === sessionId &&
      loadedFile.normalizedPath === normalizedPath
    ) {
      const badgeLabel =
        loadedFile.provenance.status === 'verified'
          ? t('verifiedBadge', { path: normalizedPath })
          : loadedFile.provenance.status === 'modified'
            ? t('modifiedBadge', { path: normalizedPath })
            : t('unverifiedBadge', { path: normalizedPath })

      const extraButtons: SandboxExtraToolbarButton[] = []
      if (sidebarAvailable) {
        extraButtons.push({
          id: 'open-sidebar',
          icon: <SidebarIcon />,
          tooltip: t('sidebarRestart'),
          ariaLabel: t('moveSidebar'),
          onClick: () => {
            const opened = openEntryInSidebar({
              title: loadedFile.title ?? normalizedPath,
              sourceKind: 'file',
              rawCode: loadedFile.rawText,
              parsed: loadedFile.parsed,
              filePath: normalizedPath,
              fileVersion: loadedFile.version,
              provenance: loadedFile.provenance,
            })
            if (opened) {
              setLoadedFile(null)
            }
          },
        })
      }

      return (
        <>
          {chatObserverNode}
          <EmbedHtmlSandboxFrame
            key={`file:${seatId}:${loadedFile.version}:${loadedFile.loadSeq}:${mountEpoch}`}
            surface="inline"
            parsed={loadedFile.parsed}
            displayTitle={loadedFile.title ?? normalizedPath}
            statusBadge={badgeLabel}
            statusBadgeTone={loadedFile.provenance.status === 'verified' ? 'neutral' : 'warning'}
            hostTheme={theme}
            embedTheme={embedTheme}
            embedThemeSig={embedThemeSig}
            density={density}
            rawCode={loadedFile.rawText}
            showSource={showSource}
            handshakeTimeoutMs={handshakeTimeoutMs}
            exportStylesTimeoutMs={exportStylesTimeoutMs}
            onToggleSource={() => setShowSource((v) => !v)}
            onReset={() => setMountEpoch((e) => e + 1)}
            onDownloadWithCss={(exportedStyles) => {
              const res = downloadStandaloneHtml(loadedFile.parsed, loadedFile.title ?? normalizedPath, {
                capturedCss: exportedStyles?.css ?? null,
                tailwindCaptured: exportedStyles?.tailwindCaptured ?? false,
              })
              setDownloadNotice(formatStandaloneDownloadNotice(res))
            }}
            downloadNotice={downloadNotice}
            onFatalError={handleFatalError}
            extraButtons={extraButtons}
          />
        </>
      )
    }

    // Waiting for modified/unverified explicit confirmation OR initial click-to-open compact bar
    const awaitingFileConfirm =
      loadedFile !== null &&
      loadedFile.phase === 'pending-confirm' &&
      loadedFile.sessionId === sessionId

    const primaryIsSidebar = sidebarAvailable && effectivePlacement === 'sidebar'
    const fileSecondaryActions: ActionToolbarItem[] = [
      ...(!awaitingFileConfirm
        ? primaryIsSidebar
          ? [
              {
                id: 'run',
                icon: <PlayIcon size={14} />,
                tooltip: fileBusy ? t('loading') : t('runInline'),
                ariaLabel: t('runSandbox', { path: normalizedPath }),
                disabled: fileBusy,
                onClick: () => {
                  void handleLoadWorkspaceFile('inline')
                },
              },
            ]
          : sidebarAvailable
            ? [
                {
                  id: 'open-preview',
                  icon: <SidebarIcon />,
                  tooltip: fileBusy ? t('loading') : t('openSidebar'),
                  ariaLabel: t('sidebarFile', { path: normalizedPath }),
                  disabled: fileBusy,
                  onClick: () => {
                    void handleLoadWorkspaceFile('sidebar')
                  },
                },
              ]
            : []
        : []),
      {
        id: 'toggle-source',
        icon: <CodeIcon />,
        tooltip: showSource ? t('hideSource') : t('viewSource'),
        ariaLabel: showSource ? t('hideSource') : t('showSource'),
        toggle: true,
        pressed: showSource,
        onClick: () => setShowSource((v) => !v),
      },
    ]

    const provenanceText = awaitingFileConfirm
      ? loadedFile.provenance.reason
      : preReadProvenance?.reason ??
        t('fileManual')

    return (
      <>
        {chatObserverNode}
        <section
          className="bmd-widget-surface"
          data-bmd-block="embed-html"
          data-bmd-status={fileError || sidebarError ? 'error' : 'neutral'}
          data-bmd-density={density}
          aria-label={t('htmlFile', { title: displayTitle })}
          style={{
            border: `1px solid ${fileError || sidebarError || awaitingFileConfirm ? theme.errorBorder : theme.border}`,
            borderRadius: compact ? '8px' : '10px',
            backgroundColor: awaitingFileConfirm ? theme.errorBg : theme.bgSurface,
            color: theme.textPrimary,
            fontFamily: theme.fontSans,
            overflow: 'hidden',
          }}
        >
          {fileError || sidebarError ? (
            <div
              role="alert"
              data-bmd-error="true"
              style={{
                padding: compact ? '6px 10px' : '8px 12px',
                backgroundColor: theme.errorBg,
                color: theme.errorText,
                borderBottom: `1px solid ${theme.errorBorder}`,
                fontSize: '12px',
              }}
            >
              <strong>{t('htmlFailed')}</strong> {display(t, fileError ?? sidebarError ?? '')}
            </div>
          ) : null}

          <div
            data-bmd-file-placeholder="true"
            data-bmd-file-path={normalizedPath}
            data-bmd-provenance={
              awaitingFileConfirm ? loadedFile.provenance.status : preReadProvenance?.status ?? 'unverified'
            }
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: '8px',
              padding: compact ? '6px 10px' : '8px 12px',
              flexWrap: 'wrap',
              overflowWrap: 'anywhere',
            }}
          >
            {awaitingFileConfirm ? (
              <>
                <div style={{ fontSize: '12px', color: theme.errorText, flex: '1 1 240px', minWidth: 0 }}>
                  <strong style={{ color: theme.textPrimary }}>{displayTitle}</strong>
                  {displayTitle !== normalizedPath && ` (${normalizedPath})`} —{' '}
                  {display(t, provenanceText)}
                </div>
                <div style={{ display: 'flex', alignItems: 'center', gap: '6px', flexWrap: 'wrap' }}>
                  <button
                    type="button"
                    className="bmd-toolbar-btn"
                    data-bmd-action="confirm-file"
                    aria-label={t('confirmFile', {
                      status: t(loadedFile.provenance.status === 'modified' ? 'modifiedStatus' : 'unverifiedStatus'),
                      path: normalizedPath,
                    })}
                    onClick={handleConfirmPendingFile}
                    style={{
                      padding: '4px 10px',
                      borderRadius: '6px',
                      border: `1px solid ${theme.accent}`,
                      backgroundColor: theme.accent,
                      color: '#ffffff',
                      fontSize: '12px',
                      fontWeight: 500,
                      cursor: 'pointer',
                    }}
                  >
                    {t('confirmRun')}
                  </button>
                  <button
                    type="button"
                    className="bmd-toolbar-btn"
                    data-bmd-action="cancel-confirm"
                    aria-label={t('cancelFile', { path: normalizedPath })}
                    onClick={() => {
                      setLoadedFile(null)
                      setSidebarError(null)
                    }}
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
                    {t('cancel')}
                  </button>
                  <ActionToolbar
                    ariaLabel={t('fileActions')}
                    items={fileSecondaryActions}
                    theme={theme}
                    variant="inline"
                    autoHide={false}
                    pinned={true}
                    compact={compact}
                  />
                </div>
              </>
            ) : (
              <>
                <button
                  type="button"
                  className="bmd-toolbar-btn"
                  data-bmd-action={primaryIsSidebar ? 'open-preview' : 'run'}
                  disabled={fileBusy}
                  aria-label={
                    primaryIsSidebar
                      ? t('sidebarFile', { path: normalizedPath })
                      : t('runSandbox', { path: normalizedPath })
                  }
                  title={display(t, provenanceText)}
                  onClick={() => {
                    void handleLoadWorkspaceFile(primaryIsSidebar ? 'sidebar' : 'inline')
                  }}
                  style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: '8px',
                    minWidth: 0,
                    flexWrap: 'wrap',
                    flex: '1 1 200px',
                    padding: '2px 4px',
                    border: 0,
                    background: 'transparent',
                    color: theme.textPrimary,
                    fontFamily: theme.fontSans,
                    fontSize: '13px',
                    textAlign: 'left',
                    cursor: fileBusy ? 'wait' : 'pointer',
                    opacity: fileBusy ? 0.6 : 1,
                  }}
                >
                  <span
                    style={{
                      display: 'inline-flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      width: compact ? '22px' : '24px',
                      height: compact ? '22px' : '24px',
                      borderRadius: '6px',
                      backgroundColor: theme.accent,
                      color: '#ffffff',
                      flexShrink: 0,
                    }}
                  >
                    {primaryIsSidebar ? <SidebarIcon size={13} /> : <PlayIcon size={12} />}
                  </span>
                  <span
                    style={{
                      fontWeight: 600,
                      overflow: 'hidden',
                      textOverflow: 'ellipsis',
                      whiteSpace: 'nowrap',
                    }}
                  >
                    {displayTitle}
                  </span>
                  <span
                    style={{
                      fontSize: '11px',
                      fontFamily: theme.fontMono,
                      color: theme.textMuted,
                      overflow: 'hidden',
                      textOverflow: 'ellipsis',
                      whiteSpace: 'nowrap',
                    }}
                  >
                    {displayTitle !== normalizedPath && normalizedPath}
                  </span>
                  <span
                    style={{
                      fontSize: '11px',
                      color: theme.textMuted,
                      overflowWrap: 'anywhere',
                    }}
                  >
                    {preReadProvenance?.status === 'session-written'
                      ? t('written')
                      : t('unverifiedFile')}
                  </span>
                </button>

                <ActionToolbar
                  ariaLabel={t('htmlActions')}
                  items={fileSecondaryActions}
                  theme={theme}
                  variant="inline"
                  autoHide={true}
                  pinned={showSource}
                  compact={compact}
                />
              </>
            )}
          </div>

          {showSource ? (
            <div
              data-bmd-source="true"
              className="bmd-scroll-pane"
              style={{
                padding: compact ? '8px 10px' : '10px 12px',
                borderTop: `1px solid ${theme.border}`,
                backgroundColor: theme.bgBase,
                overflowX: 'auto',
              }}
            >
              {!awaitingFileConfirm && children !== undefined && children !== null ? (
                children
              ) : (
                <pre
                  style={{
                    margin: 0,
                    fontFamily: theme.fontMono,
                    fontSize: '12px',
                    lineHeight: 1.5,
                    whiteSpace: 'pre-wrap',
                    wordBreak: 'break-word',
                    color: theme.textPrimary,
                  }}
                >
                  <code className="language-embed-html">
                    {awaitingFileConfirm ? loadedFile.rawText : code}
                  </code>
                </pre>
              )}
            </div>
          ) : null}
        </section>
      </>
    )
  }

  // 4. Invalid inline preflight -> fail locally with raw source (zero DOMParser, zero iframes)
  if (!preflight || !preflight.ok) {
    return (
      <>
        {chatObserverNode}
        <BlockShell
          lang="embed-html"
          statusText={t('fallback')}
          statusTone="error"
          theme={theme}
          density={density}
          errorMessage={preflight ? preflight.reason : t('invalidHtml')}
          showSource={true}
          rawCode={code}
          nativeChildren={children}
        />
      </>
    )
  }

  // 5. Runtime / navigation fatal error -> fail closed with Retry + Source
  if (activeFatalError !== null) {
    return (
      <>
        {chatObserverNode}
        <BlockShell
          lang="embed-html"
          statusText={t('stopped')}
          statusTone="error"
          theme={theme}
          density={density}
          errorMessage={activeFatalError}
          showSource={true}
          rawCode={code}
          nativeChildren={children}
          actions={[
            {
              id: 'retry',
              icon: <ResetIcon />,
              tooltip: t('retryWidget'),
              ariaLabel: t('retryInteractive'),
              onClick: handleRunInline,
            },
          ]}
        />
      </>
    )
  }

  // 6. Manual action, including after closing a hosted preview or a failed open.
  if (!isInlineAuthorized && inlineValidation?.ok !== false) {
    const isSidebarPlacement = effectivePlacement === 'sidebar'
    const primaryIsSidebar = isSidebarPlacement && sidebarAvailable

    const secondaryActions: ActionToolbarItem[] = [
      ...(primaryIsSidebar
        ? [
            {
              id: 'run',
              icon: <PlayIcon size={13} />,
              tooltip: t('runInline'),
              ariaLabel: t('runInlineTitle', { title: displayTitle }),
              onClick: handleRunInline,
            },
          ]
        : sidebarAvailable
          ? [
              {
                id: 'open-sidebar',
                icon: <SidebarIcon />,
                tooltip: t('openSidebar'),
                ariaLabel: t('sidebarTitle', { title: displayTitle }),
                onClick: handleOpenInlineInSidebar,
              },
            ]
          : []),
      {
        id: 'toggle-source',
        icon: <CodeIcon />,
        tooltip: showSource ? t('hideSource') : t('viewSource'),
        ariaLabel: showSource ? t('hideHtml') : t('showHtml'),
        toggle: true,
        pressed: showSource,
        onClick: () => setShowSource((v) => !v),
      },
      {
        id: 'download',
        icon: <DownloadIcon />,
        tooltip: t('downloadHtml'),
        ariaLabel: t('standalone'),
        onClick: () => handleDownloadInline(null),
      },
    ]

    return (
      <>
        {chatObserverNode}
        <section
          className="bmd-widget-surface"
          data-bmd-block="embed-html"
          data-bmd-status={sidebarError ? 'error' : 'neutral'}
          data-bmd-density={density}
          aria-label={authoredTitle ? t('widgetTitle', { title: authoredTitle }) : t('widget')}
          style={{
            border: `1px solid ${sidebarError ? theme.errorBorder : theme.border}`,
            borderRadius: compact ? '8px' : '10px',
            backgroundColor: theme.bgSurface,
            color: theme.textPrimary,
            fontFamily: theme.fontSans,
            overflow: 'hidden',
          }}
        >
          {sidebarError ? (
            <div
              role="alert"
              data-bmd-error="true"
              style={{
                padding: compact ? '6px 10px' : '8px 12px',
                backgroundColor: theme.errorBg,
                color: theme.errorText,
                borderBottom: `1px solid ${theme.errorBorder}`,
                fontSize: '12px',
              }}
            >
              <strong>{t('previewFailed')}</strong> {display(t, sidebarError)}
            </div>
          ) : null}

          <div
            data-bmd-embed-placeholder="true"
            data-bmd-placement={effectivePlacement}
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: '8px',
              padding: compact ? '6px 10px' : '8px 12px',
            }}
          >
            <button
              type="button"
              className="bmd-toolbar-btn"
              data-bmd-action={primaryIsSidebar ? 'open-preview' : 'run'}
              aria-label={
                primaryIsSidebar
                  ? t('sidebarTitle', { title: displayTitle })
                  : authoredTitle ? t('runWidget', { title: authoredTitle }) : t('runDefault')
              }
              title={
                primaryIsSidebar
                  ? t('openIsolated')
                  : t('runIsolated')
              }
              onClick={primaryIsSidebar ? handleOpenInlineInSidebar : handleRunInline}
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: '8px',
                minWidth: 0,
                flex: '1 1 auto',
                padding: '2px 4px',
                border: 0,
                background: 'transparent',
                color: theme.textPrimary,
                fontFamily: theme.fontSans,
                fontSize: '13px',
                textAlign: 'left',
                cursor: 'pointer',
              }}
            >
              <span
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  width: compact ? '22px' : '24px',
                  height: compact ? '22px' : '24px',
                  borderRadius: '6px',
                  backgroundColor: theme.accent,
                  color: '#ffffff',
                  flexShrink: 0,
                }}
              >
                {primaryIsSidebar ? <SidebarIcon size={13} /> : <PlayIcon size={12} />}
              </span>
              <span
                style={{
                  fontWeight: 600,
                  overflow: 'hidden',
                  textOverflow: 'ellipsis',
                  whiteSpace: 'nowrap',
                }}
              >
                {displayTitle}
              </span>
              <span
                title={t('isolation')}
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  color: theme.textMuted,
                  flexShrink: 0,
                }}
              >
                <ShieldIcon size={13} />
              </span>
              {downloadNotice ? (
                <span style={{ fontSize: '11px', color: theme.textMuted, whiteSpace: 'nowrap' }}>
                  {downloadNotice && display(t, downloadNotice)}
                </span>
              ) : null}
            </button>

            <ActionToolbar
              ariaLabel={t('actions', { kind: displayTitle })}
              items={secondaryActions}
              theme={theme}
              variant="inline"
              autoHide={true}
              pinned={showSource}
              compact={compact}
              statusAnnouncement={downloadNotice && display(t, downloadNotice)}
            />
          </div>

          {showSource ? (
            <div
              data-bmd-source="true"
              className="bmd-scroll-pane"
              style={{
                padding: compact ? '8px 10px' : '10px 12px',
                borderTop: `1px solid ${theme.border}`,
                backgroundColor: theme.bgBase,
                overflowX: 'auto',
              }}
            >
              {children !== undefined && children !== null ? (
                children
              ) : (
                <pre
                  style={{
                    margin: 0,
                    fontFamily: theme.fontMono,
                    fontSize: '12px',
                    lineHeight: 1.5,
                    whiteSpace: 'pre-wrap',
                    wordBreak: 'break-word',
                    color: theme.textPrimary,
                  }}
                >
                  <code className="language-embed-html">{code}</code>
                </pre>
              )}
            </div>
          ) : null}
        </section>
      </>
    )
  }

  // 7. Full DOMParser validation failed after Run/auto-run -> fail locally with raw source
  if (!inlineValidation || !inlineValidation.ok) {
    return (
      <>
        {chatObserverNode}
        <BlockShell
          lang="embed-html"
          statusText={t('fallback')}
          statusTone="error"
          theme={theme}
          density={density}
          errorMessage={
            inlineValidation ? inlineValidation.reason : t('invalidHtml')
          }
          showSource={true}
          rawCode={code}
          nativeChildren={children}
        />
      </>
    )
  }

  // 8. Live inline sandboxed iframe (with optional Open in sidebar icon button)
  const extraButtons: SandboxExtraToolbarButton[] = sidebarAvailable
    ? [
        {
          id: 'open-sidebar',
          icon: <SidebarIcon />,
          tooltip: t('sidebarRestart'),
          ariaLabel: t('rightRestart'),
          onClick: handleOpenInlineInSidebar,
        },
      ]
    : []

  return (
    <>
      {chatObserverNode}
      <EmbedHtmlSandboxFrame
        key={`inline:${seatId}:${seatRevision}:${mountEpoch}`}
        surface="inline"
        parsed={inlineValidation.parsed}
        displayTitle={displayTitle}
        hostTheme={theme}
        embedTheme={embedTheme}
        embedThemeSig={embedThemeSig}
        density={density}
        rawCode={code}
        nativeChildren={children}
        showSource={showSource}
        handshakeTimeoutMs={handshakeTimeoutMs}
        exportStylesTimeoutMs={exportStylesTimeoutMs}
        onToggleSource={() => setShowSource((v) => !v)}
        onReset={handleRunInline}
        onDownloadWithCss={handleDownloadInline}
        downloadNotice={downloadNotice}
        onFatalError={handleFatalError}
        extraButtons={extraButtons}
      />
    </>
  )
}

const NOOP_SUBSCRIBE = () => () => {}

function describeActiveCarrier(t: Translate, carrier: ActivePreviewCarrier): {
  readonly viewingPrefix: string
  readonly focusLabel: string
  readonly focusAriaLabel: string
} {
  if (carrier === 'window') {
    return {
      viewingPrefix: t('inWindow'),
      focusLabel: t('focusWindow'),
      focusAriaLabel: t('focusPreviewWindow'),
    }
  }
  if (carrier === 'bottom') {
    return {
      viewingPrefix: t('inBottom'),
      focusLabel: t('focusBottom'),
      focusAriaLabel: t('focusBottomTab'),
    }
  }
  return {
    viewingPrefix: t('inSidebar'),
    focusLabel: t('focusSidebar'),
    focusAriaLabel: t('focusSidebarTab'),
  }
}

export function EmbedHtmlBlock(props: EmbedHtmlBlockProps): ReactNode {
  const hostTheme = useDshTheme()
  const theme = props.themeOverride ?? hostTheme
  return (
    <LocalBlockErrorBoundary
      lang="embed-html"
      rawCode={props.code}
      nativeChildren={props.children}
      theme={theme}
    >
      <EmbedHtmlBlockInner key={props.sessionId} {...props} />
    </LocalBlockErrorBoundary>
  )
}
