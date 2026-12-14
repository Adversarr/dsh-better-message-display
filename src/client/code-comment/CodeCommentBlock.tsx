import { display, msg, useTranslation, type Translate, type DisplayText } from '../messages.ts'
import { useCallback, useMemo, useState, useSyncExternalStore } from 'react'
import type { CSSProperties, ReactNode } from 'react'
import type { FenceLayerProps } from '../../types/dsh.d.ts'
import type { ActionResult, SessionServices } from '../dsh-services.ts'
import { SafeMarkdown } from '../markdown/SafeMarkdown.tsx'
import { useDisplayDensity } from '../preferences.ts'
import { useDshTheme } from '../theme.ts'
import type { DshTheme } from '../theme.ts'
import { ActionToolbar } from '../ui/ActionToolbar.tsx'
import { BlockShell, LocalBlockErrorBoundary } from '../ui/BlockShell.tsx'
import { CodeIcon } from '../ui/Icons.tsx'
import { parseCodeComment } from './parse.ts'
import type { CodeCommentSeverity } from './parse.ts'

function formatCompactFileDisplay(full: string): string {
  if (full.length <= 44) return full
  const slashIdx = full.indexOf('/')
  const lastSlash = full.lastIndexOf('/')
  if (slashIdx > 0 && lastSlash > slashIdx + 1) {
    const head = full.slice(0, Math.min(slashIdx, 14))
    const tail = full.slice(lastSlash + 1)
    if (head.length + tail.length + 5 < full.length) {
      return `${head}/…/${tail}`
    }
  }
  return `…${full.slice(-40)}`
}

export interface CodeCommentBlockProps extends FenceLayerProps {
  readonly sessionServices?: SessionServices
  readonly openFileOverride?: (normalizedPath: string, line?: number, lineEnd?: number) => ActionResult
  readonly themeOverride?: DshTheme
}

const NOOP_SUBSCRIBE = () => () => {}

interface SeverityPalette {
  readonly label: string
  readonly accent: string
  readonly badgeBg: string
  readonly badgeText: string
  readonly badgeBorder: string
}

function getSeverityPalette(t: Translate, severity: CodeCommentSeverity, theme: DshTheme): SeverityPalette {
  const dark = theme.mode === 'dark'
  switch (severity) {
    case 'error':
      return {
        label: t('error'),
        accent: dark ? '#f87171' : '#dc2626',
        badgeBg: dark ? 'rgba(239, 68, 68, 0.18)' : 'rgba(220, 38, 38, 0.1)',
        badgeText: dark ? '#fca5a5' : '#b91c1c',
        badgeBorder: dark ? 'rgba(248, 113, 113, 0.45)' : 'rgba(220, 38, 38, 0.3)',
      }
    case 'warning':
      return {
        label: t('warning'),
        accent: dark ? '#fbbf24' : '#d97706',
        badgeBg: dark ? 'rgba(245, 158, 11, 0.18)' : 'rgba(217, 119, 6, 0.12)',
        badgeText: dark ? '#fcd34d' : '#92400e',
        badgeBorder: dark ? 'rgba(251, 191, 36, 0.45)' : 'rgba(217, 119, 6, 0.35)',
      }
    case 'nit':
      return {
        label: t('nit'),
        accent: dark ? '#9ca3af' : '#6b7280',
        badgeBg: dark ? 'rgba(156, 163, 175, 0.16)' : 'rgba(107, 114, 128, 0.1)',
        badgeText: dark ? '#d1d5db' : '#374151',
        badgeBorder: dark ? 'rgba(156, 163, 175, 0.35)' : 'rgba(107, 114, 128, 0.28)',
      }
    case 'suggestion':
    default:
      return {
        label: t('suggestion'),
        accent: theme.accent,
        badgeBg: dark ? 'rgba(65, 118, 230, 0.2)' : 'rgba(65, 118, 230, 0.1)',
        badgeText: dark ? '#93c5fd' : '#1d4ed8',
        badgeBorder: dark ? 'rgba(96, 165, 250, 0.4)' : 'rgba(65, 118, 230, 0.3)',
      }
  }
}

function CodeCommentBlockInner({
  code,
  streaming,
  children,
  sessionServices,
  openFileOverride,
  themeOverride,
}: CodeCommentBlockProps): ReactNode {
  const t = useTranslation()
  const hostTheme = useDshTheme()
  const theme = themeOverride ?? hostTheme
  const density = useDisplayDensity()
  const compact = density === 'compact'

  const [showSource, setShowSource] = useState(false)
  const [openError, setOpenError] = useState<DisplayText | null>(null)
  const [lastCode, setLastCode] = useState(code)
  if (lastCode !== code) {
    setLastCode(code)
    if (openError !== null) setOpenError(null)
  }

  const parsed = useMemo(() => parseCodeComment(code, streaming), [code, streaming])
  const palette = getSeverityPalette(t, parsed.severity, theme)

  const subscribeServices = sessionServices?.subscribeAvailability ?? NOOP_SUBSCRIBE
  const getServiceFileOpenable = useCallback(
    () =>
      Boolean(
        sessionServices &&
          (sessionServices.canOpenSessionFile
            ? sessionServices.canOpenSessionFile()
            : sessionServices.isSidebarAvailable()),
      ),
    [sessionServices],
  )
  const serviceCanOpenFile = useSyncExternalStore(
    subscribeServices,
    getServiceFileOpenable,
    getServiceFileOpenable,
  )

  const canOpenFile = Boolean(parsed.file && (openFileOverride || serviceCanOpenFile))

  const handleOpenFile = useCallback(() => {
    if (!parsed.file) return
    setOpenError(null)
    const line = parsed.lines ? parsed.lines.start : undefined
    const lineEnd =
      parsed.lines && parsed.lines.end > parsed.lines.start ? parsed.lines.end : undefined
    const res: ActionResult = openFileOverride
      ? openFileOverride(parsed.file, line, lineEnd)
      : sessionServices
        ? sessionServices.openSessionFile(parsed.file, line, lineEnd)
        : { ok: false, reason: msg('noFilePreview') }
    if (!res.ok) {
      setOpenError(res.reason)
    }
  }, [parsed.file, parsed.lines, openFileOverride, sessionServices])

  if (!parsed.headerReady) {
    return (
      <BlockShell
        lang="code-comment"
        statusText={t('streamingReview')}
        statusTone="streaming"
        theme={theme}
        showSource={false}
        rawCode={code}
        nativeChildren={children}
      >
        <div
          style={{
            padding: '10px 12px',
            fontSize: '13px',
            color: theme.textMuted,
          }}
        >
          {t('reviewHeader')}
        </div>
      </BlockShell>
    )
  }

  const fileDisplay = parsed.file
    ? parsed.lines
      ? `${parsed.file}:${parsed.lines.display}`
      : parsed.file
    : t('unknownFile')
  const fileChipText = parsed.file ? formatCompactFileDisplay(fileDisplay) : fileDisplay

  const cardStyle: CSSProperties = {
    border: `1px solid ${theme.border}`,
    borderLeft: `4px solid ${palette.accent}`,
    borderRadius: compact ? '8px' : '10px',
    backgroundColor: theme.bgSurface,
    color: theme.textPrimary,
    fontFamily: theme.fontSans,
    fontSize: `${theme.fontSizePx}px`,
    overflow: 'hidden',
    maxWidth: '100%',
    boxSizing: 'border-box',
  }

  const headerStyle: CSSProperties = {
    display: 'flex',
    flexWrap: 'wrap',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: compact ? '6px' : '8px',
    padding: compact ? '6px 10px' : '8px 12px',
    backgroundColor: theme.bgToolbar,
    borderBottom: `1px solid ${theme.border}`,
  }

  const buttonStyle: CSSProperties = {
    padding: compact ? '2px 7px' : '3px 8px',
    borderRadius: '6px',
    borderWidth: '1px',
    borderStyle: 'solid',
    borderColor: theme.borderStrong,
    backgroundColor: theme.bgBase,
    color: theme.textPrimary,
    fontSize: '12px',
    fontFamily: theme.fontSans,
    lineHeight: 1.25,
    cursor: 'pointer',
    maxWidth: '100%',
    overflow: 'hidden',
    textOverflow: 'ellipsis',
    whiteSpace: 'nowrap',
  }

  return (
    <section
      className="bmd-widget-surface"
      data-bmd-block="code-comment"
      data-bmd-severity={parsed.severity}
      data-bmd-streaming={streaming ? 'true' : 'false'}
      data-bmd-density={density}
      aria-label={t('reviewLabel', { severity: palette.label.toLowerCase(), title: parsed.title ?? t('reviewComment') })}
      style={cardStyle}
    >
      <div style={headerStyle}>
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: '8px',
            flexWrap: 'wrap',
            minWidth: 0,
            flex: '1 1 auto',
          }}
        >
          <span
            data-bmd-severity-badge={parsed.severity}
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              padding: '2px 7px',
              borderRadius: '999px',
              fontSize: '11px',
              fontWeight: 600,
              backgroundColor: palette.badgeBg,
              color: palette.badgeText,
              border: `1px solid ${palette.badgeBorder}`,
            }}
          >
            {palette.label}
          </span>
          <span
            data-bmd-comment-title="true"
            style={{
              fontWeight: 600,
              fontSize: '13px',
              color: theme.textPrimary,
              wordBreak: 'break-word',
            }}
          >
            {parsed.title ?? t('reviewComment')}
          </span>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: '6px', flexWrap: 'wrap' }}>
          {parsed.file ? (
            canOpenFile ? (
              <button
                type="button"
                className="bmd-toolbar-btn"
                data-bmd-action="open-file"
                data-bmd-file-path={parsed.file}
                data-bmd-file-line={parsed.lines ? String(parsed.lines.start) : ''}
                aria-label={
                  parsed.lines
                    ? t('openLine', { file: parsed.file, line: parsed.lines.start })
                    : t('openFile', { file: parsed.file })
                }
                title={
                  parsed.linesInvalid
                    ? t('invalidRange', { fileDisplay })
                    : parsed.lines
                      ? t('openFile', { file: fileDisplay })
                      : t('openFile', { file: parsed.file })
                }
                onClick={handleOpenFile}
                style={{
                  ...buttonStyle,
                  fontFamily: theme.fontMono,
                  color: theme.accent,
                  borderColor: theme.borderStrong,
                }}
              >
                {fileChipText}
              </button>
            ) : (
              <span
                data-bmd-file-label="true"
                data-bmd-file-path={parsed.file}
                title={fileDisplay}
                style={{
                  fontFamily: theme.fontMono,
                  fontSize: '12px',
                  color: theme.textMuted,
                }}
              >
                {fileChipText}
              </span>
            )
          ) : (
            <span
              data-bmd-file-label="unknown"
              title={parsed.fileError ? display(t, parsed.fileError) : t('noPath')}
              style={{
                fontFamily: theme.fontMono,
                fontSize: '12px',
                color: theme.textMuted,
                padding: '2px 6px',
                borderRadius: '6px',
                border: `1px dashed ${theme.borderStrong}`,
              }}
            >
              {t('unknownFile')}
            </span>
          )}

          <ActionToolbar
            ariaLabel={t('reviewActions')}
            theme={theme}
            variant="inline"
            autoHide={true}
            pinned={showSource}
            compact={true}
            items={[
              {
                id: 'toggle-source',
                icon: <CodeIcon size={14} />,
                tooltip: showSource ? t('hideSource') : t('viewSource'),
                ariaLabel: showSource ? t('hideReview') : t('showReview'),
                toggle: true,
                pressed: showSource,
                onClick: () => setShowSource((v) => !v),
              },
            ]}
          />
        </div>
      </div>

      {openError ? (
        <div
          role="alert"
          data-bmd-file-open-error="true"
          style={{
            padding: '8px 12px',
            backgroundColor: theme.errorBg,
            color: theme.errorText,
            borderBottom: `1px solid ${theme.errorBorder}`,
            fontSize: '12px',
          }}
        >
          {t('fileError', { file: parsed.file ?? '', detail: openError })}
        </div>
      ) : null}

      {parsed.linesInvalid && parsed.file ? (
        <div
          data-bmd-lines-warning="true"
          style={{
            padding: '4px 12px',
            backgroundColor: theme.bgToolbar,
            color: theme.textMuted,
            borderBottom: `1px solid ${theme.border}`,
            fontSize: '11px',
          }}
        >
          {t('ignoreRange')}
        </div>
      ) : null}

      <div
        data-bmd-comment-body="true"
        style={{
          padding: compact ? '7px 10px' : '10px 12px',
        }}
      >
        {parsed.body.length > 0 ? (
          <SafeMarkdown markdown={parsed.body} theme={theme} density={density} streaming={streaming} />
        ) : (
          <div style={{ fontSize: '12px', color: theme.textMuted }}>
            {streaming ? t('streamingBody') : t('noDetails')}
          </div>
        )}
      </div>

      {showSource ? (
        <div
          data-bmd-source="true"
          style={{
            padding: '10px 12px',
            borderTop: `1px solid ${theme.border}`,
            backgroundColor: theme.bgBase,
            overflowX: 'auto',
          }}
        >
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
            <code className="language-code-comment">{code}</code>
          </pre>
        </div>
      ) : null}
    </section>
  )
}

export function CodeCommentBlock(props: CodeCommentBlockProps): ReactNode {
  const hostTheme = useDshTheme()
  const theme = props.themeOverride ?? hostTheme
  return (
    <LocalBlockErrorBoundary
      lang="code-comment"
      rawCode={props.code}
      nativeChildren={props.children}
      theme={theme}
    >
      <CodeCommentBlockInner {...props} />
    </LocalBlockErrorBoundary>
  )
}
