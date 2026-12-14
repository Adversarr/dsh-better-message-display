import { display, useTranslation, msg, type DisplayText } from '../messages.ts'
import { Component } from 'react'
import type { CSSProperties, ErrorInfo, ReactNode } from 'react'
import type { DisplayDensityPreference } from '../preferences.ts'
import type { DshTheme } from '../theme.ts'
import { ActionToolbar } from './ActionToolbar.tsx'
import type { ActionToolbarItem } from './ActionToolbar.tsx'

export type BlockActionButton = ActionToolbarItem

const blockLabels = {
  mermaid: 'diagram',
  chart: 'chart',
  'embed-html': 'html',
  'code-comment': 'codeReview',
  followups: 'followups',
  callout: 'callout',
  details: 'details',
} as const

export type BlockLangKey = keyof typeof blockLabels

export interface BlockShellProps {
  readonly lang: BlockLangKey
  readonly statusText?: DisplayText
  readonly statusTone: 'neutral' | 'streaming' | 'error'
  readonly theme: DshTheme
  readonly density?: DisplayDensityPreference
  /** Frameless native presentation (zero window title bar in normal settled state). Default: true. */
  readonly frameless?: boolean
  readonly actions?: readonly ActionToolbarItem[]
  readonly pinToolbar?: boolean
  readonly toolbarAriaLabel?: string
  readonly notice?: string | null
  readonly errorMessage?: DisplayText | null
  readonly showSource: boolean
  readonly rawCode: string
  readonly nativeChildren?: ReactNode
  readonly sourceHeight?: string
  readonly sourceMaxHeight?: string
  readonly children?: ReactNode
}

export function BlockShell({
  lang,
  statusText,
  statusTone,
  theme,
  density = 'standard',
  frameless = true,
  actions = [],
  pinToolbar = false,
  toolbarAriaLabel,
  notice,
  errorMessage,
  showSource,
  rawCode,
  nativeChildren,
  sourceHeight,
  sourceMaxHeight,
  children,
}: BlockShellProps): ReactNode {

  const t = useTranslation()
  const label = t(blockLabels[lang])
  const compact = density === 'compact'
  const isError = statusTone === 'error' || Boolean(errorMessage)
  const isStreamingOnly = statusTone === 'streaming' && !children

  const shellStyle: CSSProperties = isError
    ? {
        border: `1px solid ${theme.errorBorder}`,
        borderRadius: compact ? '8px' : '10px',
        backgroundColor: theme.bgSurface,
        color: theme.textPrimary,
        fontFamily: theme.fontSans,
        fontSize: `${theme.fontSizePx}px`,
        overflow: 'hidden',
        maxWidth: '100%',
        boxSizing: 'border-box',
      }
    : frameless && !isStreamingOnly
      ? {
          borderRadius: compact ? '8px' : '10px',
          backgroundColor: 'transparent',
          color: theme.textPrimary,
          fontFamily: theme.fontSans,
          fontSize: `${theme.fontSizePx}px`,
          maxWidth: '100%',
          boxSizing: 'border-box',
        }
      : {
          border: `1px solid ${theme.border}`,
          borderRadius: compact ? '8px' : '10px',
          backgroundColor: theme.bgSurface,
          color: theme.textPrimary,
          fontFamily: theme.fontSans,
          fontSize: `${theme.fontSizePx}px`,
          overflow: 'hidden',
          maxWidth: '100%',
          boxSizing: 'border-box',
        }

  return (
    <section
      className="bmd-widget-surface"
      data-bmd-block={lang}
      data-bmd-status={statusTone}
      data-bmd-density={density}
      aria-label={t('blockLabel', { kind: label })}
      style={shellStyle}
    >
      {/* Minimal streaming status line (only while waiting for preview/settlement with no visual mounted yet) */}
      {isStreamingOnly && statusText ? (
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: '8px',
            padding: compact ? '5px 10px' : '6px 12px',
            backgroundColor: theme.bgToolbar,
            borderBottom: `1px solid ${theme.border}`,
            fontSize: '12px',
            color: theme.textMuted,
          }}
        >
          <span>{display(t, statusText)}</span>
        </div>
      ) : null}

      {/* Concise error alert strip */}
      {errorMessage ? (
        <div
          role="alert"
          data-bmd-error="true"
          style={{
            padding: compact ? '8px 10px' : '10px 12px',
            paddingRight: actions.length > 0 ? '48px' : undefined,
            backgroundColor: theme.errorBg,
            color: theme.errorText,
            borderBottom: `1px solid ${theme.errorBorder}`,
            fontSize: '13px',
            lineHeight: 1.45,
          }}
        >
          <strong>{t('renderError', { kind: label.toLowerCase() })}</strong> {display(t, errorMessage)}
        </div>
      ) : null}

      {children}

      {/* Floating auto-hiding icon toolbar placed after main content in DOM order for natural reading order */}
      {actions.length > 0 && !isStreamingOnly ? (
        <ActionToolbar
          ariaLabel={toolbarAriaLabel ?? t('actions', { kind: label })}
          items={actions}
          theme={theme}
          variant="floating"
          autoHide={true}
          pinned={pinToolbar || showSource || isError}
          compact={compact}
          statusAnnouncement={notice}
        />
      ) : null}

      {/* Transient toast pill for export/download notices */}
      {notice && !isError ? (
        <div
          data-bmd-notice-toast="true"
          style={{
            position: 'absolute',
            bottom: '8px',
            right: '8px',
            zIndex: 4,
            padding: '3px 8px',
            borderRadius: '6px',
            border: `1px solid ${theme.borderStrong}`,
            backgroundColor: theme.mode === 'dark' ? 'rgba(28, 28, 32, 0.92)' : 'rgba(255, 255, 255, 0.94)',
            color: theme.textSecondary,
            fontSize: '11px',
            lineHeight: 1.35,
            pointerEvents: 'none',
            boxShadow: '0 2px 8px rgba(0, 0, 0, 0.16)',
          }}
        >
          {notice}
        </div>
      ) : null}

      {showSource ? (
        <div
          data-bmd-source="true"
          data-bmd-source-clamped={sourceHeight || sourceMaxHeight ? 'true' : undefined}
          className="bmd-scroll-pane"
          style={{
            marginTop: frameless && children && !isError ? (compact ? '6px' : '8px') : undefined,
            padding: compact ? '8px 10px' : '10px 12px',
            borderRadius: frameless && !isError ? '8px' : undefined,
            borderWidth: frameless && !isError ? '1px' : !frameless && children ? '1px 0 0 0' : '0',
            borderStyle: 'solid',
            borderColor: theme.border,
            backgroundColor: theme.bgBase,
            height: sourceHeight,
            maxHeight: sourceMaxHeight,
            boxSizing: 'border-box',
            overflowY: sourceHeight || sourceMaxHeight ? 'auto' : undefined,
            overflowX: 'auto',
          }}
        >
          {nativeChildren !== undefined && nativeChildren !== null ? (
            nativeChildren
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
              <code className={`language-${lang}`}>{rawCode}</code>
            </pre>
          )}
        </div>
      ) : null}
    </section>
  )
}

interface BoundaryProps {
  readonly lang: BlockLangKey
  readonly rawCode: string
  readonly nativeChildren?: ReactNode
  readonly theme: DshTheme
  readonly children: ReactNode
}

interface BoundaryState {
  readonly errorMessage: DisplayText | null
  readonly failedCode: string | null
}

export class LocalBlockErrorBoundary extends Component<BoundaryProps, BoundaryState> {
  override state: BoundaryState = { errorMessage: null, failedCode: null }

  static getDerivedStateFromError(error: unknown): BoundaryState {
    const message = error instanceof Error ? error.message : msg('unexpected')
    return { errorMessage: message, failedCode: null }
  }

  override componentDidCatch(_error: Error, _info: ErrorInfo): void {
    this.setState((prev) => ({ ...prev, failedCode: this.props.rawCode }))
  }

  override componentDidUpdate(prevProps: BoundaryProps): void {
    if (this.state.errorMessage && prevProps.rawCode !== this.props.rawCode) {
      this.setState({ errorMessage: null, failedCode: null })
    }
  }

  override render(): ReactNode {
    if (this.state.errorMessage) {
      return (
        <BlockShell
          lang={this.props.lang}
          statusText={msg('fallback')}
          statusTone="error"
          theme={this.props.theme}
          errorMessage={this.state.errorMessage}
          showSource={true}
          rawCode={this.props.rawCode}
          nativeChildren={this.props.nativeChildren}
        />
      )
    }
    return this.props.children
  }
}
