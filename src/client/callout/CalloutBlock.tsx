import { type Translate, useTranslation } from '../messages.ts'
import { useMemo, useState } from 'react'
import type { ReactNode } from 'react'
import type { FenceLayerProps } from '../../types/dsh.d.ts'
import type { ChartEngineAdapter } from '../chart/echarts-runtime.ts'
import type { CalloutSeverity } from '../meta.ts'
import { SafeMarkdown } from '../markdown/SafeMarkdown.tsx'
import type { MermaidRenderBackend } from '../mermaid/engine.ts'
import { useDisplayDensity } from '../preferences.ts'
import { useDshTheme } from '../theme.ts'
import type { DshTheme } from '../theme.ts'
import { ActionToolbar } from '../ui/ActionToolbar.tsx'
import { LocalBlockErrorBoundary } from '../ui/BlockShell.tsx'
import { CodeIcon } from '../ui/Icons.tsx'
import { parseCallout } from './parse.ts'

export interface CalloutBlockProps extends FenceLayerProps {
  readonly themeOverride?: DshTheme
  readonly mermaidBackend?: MermaidRenderBackend
  readonly chartEngine?: ChartEngineAdapter
}

interface CalloutStyleSpec {
  readonly label: string
  readonly accent: string
  readonly bg: string
  readonly titleColor: string
}

function getCalloutPalette(t: Translate, severity: CalloutSeverity, theme: DshTheme): CalloutStyleSpec {
  const dark = theme.mode === 'dark'
  switch (severity) {
    case 'tip':
      return {
        label: t('tip'),
        accent: dark ? '#34d399' : '#059669',
        bg: dark ? 'rgba(16, 185, 129, 0.1)' : 'rgba(5, 150, 105, 0.07)',
        titleColor: dark ? '#6ee7b7' : '#047857',
      }
    case 'important':
      return {
        label: t('important'),
        accent: dark ? '#a78bfa' : '#7c3aed',
        bg: dark ? 'rgba(139, 92, 246, 0.12)' : 'rgba(124, 58, 237, 0.07)',
        titleColor: dark ? '#c4b5fd' : '#6d28d9',
      }
    case 'warning':
      return {
        label: t('warning'),
        accent: dark ? '#fbbf24' : '#d97706',
        bg: dark ? 'rgba(245, 158, 11, 0.12)' : 'rgba(217, 119, 6, 0.08)',
        titleColor: dark ? '#fcd34d' : '#92400e',
      }
    case 'caution':
      return {
        label: t('caution'),
        accent: dark ? '#f87171' : '#dc2626',
        bg: dark ? 'rgba(239, 68, 68, 0.12)' : 'rgba(220, 38, 38, 0.08)',
        titleColor: dark ? '#fca5a5' : '#b91c1c',
      }
    case 'note':
    default:
      return {
        label: t('note'),
        accent: theme.accent,
        bg: dark ? 'rgba(65, 118, 230, 0.12)' : 'rgba(65, 118, 230, 0.07)',
        titleColor: dark ? '#93c5fd' : '#1d4ed8',
      }
  }
}

function CalloutBlockInner({
  code,
  meta,
  streaming,
  sessionId,
  themeOverride,
  mermaidBackend,
  chartEngine,
}: CalloutBlockProps): ReactNode {
  const t = useTranslation()
  const theme = useDshTheme(themeOverride)
  const density = useDisplayDensity()
  const compact = density === 'compact'
  const [showSource, setShowSource] = useState(false)

  const parsed = useMemo(() => parseCallout(code, meta), [code, meta])
  const palette = getCalloutPalette(t, parsed.severity, theme)

  const isAlert = parsed.severity === 'warning' || parsed.severity === 'caution'

  return (
    <aside
      className="bmd-widget-surface"
      data-bmd-block="callout"
      data-bmd-callout-type={parsed.severity}
      data-bmd-density={density}
      role={isAlert ? 'note' : 'note'}
      aria-label={parsed.title ? t('calloutLabel', { severity: palette.label, title: parsed.title }) : palette.label}
      style={{
        border: `1px solid ${theme.border}`,
        borderLeft: `4px solid ${palette.accent}`,
        borderRadius: '8px',
        backgroundColor: palette.bg,
        color: theme.textPrimary,
        fontFamily: theme.fontSans,
        fontSize: `${theme.fontSizePx}px`,
        padding: compact ? '7px 10px' : '10px 12px',
        maxWidth: '100%',
        boxSizing: 'border-box',
      }}
    >
      <ActionToolbar
        ariaLabel={t('calloutActions')}
        theme={theme}
        variant="floating"
        autoHide={true}
        pinned={showSource}
        compact={true}
        style={{ top: compact ? '4px' : '6px', right: compact ? '6px' : '8px' }}
        items={[
          {
            id: 'toggle-source',
            icon: <CodeIcon size={14} />,
            tooltip: showSource ? t('hideSource') : t('viewSource'),
            ariaLabel: showSource ? t('hideCallout') : t('showCallout'),
            toggle: true,
            pressed: showSource,
            onClick: () => setShowSource((v) => !v),
          },
        ]}
      />

      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          gap: '6px',
          flexWrap: 'wrap',
          paddingRight: '28px',
          marginBottom: parsed.body.length > 0 ? (compact ? '2px' : '4px') : 0,
        }}
      >
        <strong
          data-bmd-callout-label="true"
          style={{
            fontSize: '12px',
            textTransform: 'uppercase',
            letterSpacing: '0.03em',
            color: palette.titleColor,
          }}
        >
          {palette.label}
        </strong>
        {parsed.title ? (
          <span style={{ fontWeight: 600, fontSize: '13px', color: theme.textPrimary }}>
            {parsed.title}
          </span>
        ) : null}
      </div>

      {parsed.body.length > 0 ? (
        <SafeMarkdown
          markdown={parsed.body}
          theme={theme}
          density={density}
          streaming={streaming}
          allowVisualizations={true}
          sessionId={sessionId}
          visible={true}
          bodyEndsWithNewline={parsed.bodyEndsWithNewline}
          mermaidBackend={mermaidBackend}
          chartEngine={chartEngine}
        />
      ) : null}

      {showSource ? (
        <pre
          data-bmd-source="true"
          style={{
            margin: '8px 0 0',
            padding: '8px 10px',
            borderRadius: '6px',
            border: `1px solid ${theme.border}`,
            backgroundColor: theme.bgBase,
            fontFamily: theme.fontMono,
            fontSize: '12px',
            lineHeight: 1.5,
            whiteSpace: 'pre-wrap',
            wordBreak: 'break-word',
            color: theme.textPrimary,
            overflowX: 'auto',
          }}
        >
          <code className="language-callout">{code}</code>
        </pre>
      ) : null}
    </aside>
  )
}

export function CalloutBlock(props: CalloutBlockProps): ReactNode {
  const theme = useDshTheme(props.themeOverride)
  return (
    <LocalBlockErrorBoundary
      lang="callout"
      rawCode={props.code}
      nativeChildren={props.children}
      theme={theme}
    >
      <CalloutBlockInner key={props.sessionId ?? 'local'} {...props} themeOverride={theme} />
    </LocalBlockErrorBoundary>
  )
}
