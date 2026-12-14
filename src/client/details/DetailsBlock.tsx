import { useTranslation } from '../messages.ts'
import { useCallback, useId, useMemo, useState } from 'react'
import type { KeyboardEvent, ReactNode } from 'react'
import type { FenceLayerProps } from '../../types/dsh.d.ts'
import type { ChartEngineAdapter } from '../chart/echarts-runtime.ts'
import { SafeMarkdown } from '../markdown/SafeMarkdown.tsx'
import type { MermaidRenderBackend } from '../mermaid/engine.ts'
import { useDisplayDensity } from '../preferences.ts'
import { useDshTheme } from '../theme.ts'
import type { DshTheme } from '../theme.ts'
import { ActionToolbar } from '../ui/ActionToolbar.tsx'
import { LocalBlockErrorBoundary } from '../ui/BlockShell.tsx'
import { ChevronRightIcon, CodeIcon } from '../ui/Icons.tsx'
import { parseDetails } from './parse.ts'

export interface DetailsBlockProps extends FenceLayerProps {
  readonly themeOverride?: DshTheme
  readonly mermaidBackend?: MermaidRenderBackend
  readonly chartEngine?: ChartEngineAdapter
}

function DetailsBlockInner({
  code,
  meta,
  streaming,
  sessionId,
  themeOverride,
  mermaidBackend,
  chartEngine,
}: DetailsBlockProps): ReactNode {
  const t = useTranslation()
  const theme = useDshTheme(themeOverride)
  const density = useDisplayDensity()
  const compact = density === 'compact'
  const panelId = useId()

  const parsed = useMemo(() => parseDetails(code, meta), [code, meta])

  // Honor streamed defaultOpen updates (e.g., late `open: true` header) until the user toggles explicitly.
  const [userOpenOverride, setUserOpenOverride] = useState<boolean | null>(null)
  const open = userOpenOverride ?? parsed.defaultOpen
  // Keep the aria-controls target mounted. Only the panel contents wait for first expansion.
  const [hasEverOpened, setHasEverOpened] = useState<boolean>(() => open)
  if (open && !hasEverOpened) {
    setHasEverOpened(true)
  }
  const [showSource, setShowSource] = useState(false)

  const handleToggle = useCallback(() => {
    setUserOpenOverride((prev) => !(prev ?? parsed.defaultOpen))
  }, [parsed.defaultOpen])

  // Stop keydown propagation on Enter/Space so enclosing chat shortcuts never steal focus to the composer.
  const handleKeyDown = useCallback((event: KeyboardEvent<HTMLButtonElement>) => {
    if (event.key === 'Enter' || event.key === ' ') {
      event.stopPropagation()
    }
  }, [])

  return (
    <section
      className="bmd-widget-surface"
      data-bmd-block="details"
      data-bmd-open={open ? 'true' : 'false'}
      data-bmd-streaming={streaming ? 'true' : 'false'}
      data-bmd-density={density}
      style={{
        border: `1px solid ${theme.border}`,
        borderRadius: '8px',
        backgroundColor: theme.bgSurface,
        color: theme.textPrimary,
        fontFamily: theme.fontSans,
        fontSize: `${theme.fontSizePx}px`,
        overflow: 'hidden',
        maxWidth: '100%',
        boxSizing: 'border-box',
      }}
    >
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: '8px',
          padding: compact ? '5px 8px' : '7px 10px',
          backgroundColor: open ? theme.bgToolbar : 'transparent',
          borderBottom: open || showSource ? `1px solid ${theme.border}` : undefined,
        }}
      >
        <button
          type="button"
          className="bmd-toolbar-btn"
          data-bmd-action="toggle-details"
          aria-expanded={open}
          aria-controls={panelId}
          onClick={handleToggle}
          onKeyDown={handleKeyDown}
          style={{
            display: 'inline-flex',
            alignItems: 'center',
            gap: '6px',
            flex: '1 1 auto',
            minWidth: 0,
            padding: '2px 4px',
            border: 0,
            borderRadius: '6px',
            backgroundColor: 'transparent',
            color: theme.textPrimary,
            fontFamily: theme.fontSans,
            fontSize: '13px',
            fontWeight: 600,
            textAlign: 'left',
            cursor: 'pointer',
          }}
        >
          <span
            aria-hidden="true"
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              justifyContent: 'center',
              color: theme.textSecondary,
              transform: open ? 'rotate(90deg)' : 'rotate(0deg)',
              transition: 'transform 140ms ease',
              flexShrink: 0,
            }}
          >
            <ChevronRightIcon size={14} />
          </span>
          <span style={{ overflow: 'hidden', textOverflow: 'ellipsis' }}>{parsed.summary ?? t('details')}</span>
        </button>

        <ActionToolbar
          ariaLabel={t('disclosureActions')}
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
              ariaLabel: showSource ? t('hideDisclosure') : t('showDisclosure'),
              toggle: true,
              pressed: showSource,
              onClick: () => setShowSource((v) => !v),
            },
          ]}
        />
      </div>

      <div
        id={panelId}
        data-bmd-details-panel="true"
        hidden={!open}
        style={{
          padding: compact ? '7px 10px' : '10px 12px',
          display: open ? undefined : 'none',
        }}
      >
        {!hasEverOpened ? null : parsed.body.length > 0 ? (
          <SafeMarkdown
            markdown={parsed.body}
            theme={theme}
            density={density}
            streaming={streaming}
            allowVisualizations={true}
            sessionId={sessionId}
            visible={open}
            bodyEndsWithNewline={parsed.bodyEndsWithNewline}
            mermaidBackend={mermaidBackend}
            chartEngine={chartEngine}
          />
        ) : (
          <div style={{ fontSize: '12px', color: theme.textMuted }}>
            {streaming ? t('streamingDetails') : t('noDetails')}
          </div>
        )}
      </div>

      {showSource ? (
        <pre
          data-bmd-source="true"
          style={{
            margin: 0,
            padding: '10px 12px',
            borderTop: open ? `1px solid ${theme.border}` : undefined,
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
          <code className="language-details">{code}</code>
        </pre>
      ) : null}
    </section>
  )
}

export function DetailsBlock(props: DetailsBlockProps): ReactNode {
  const theme = useDshTheme(props.themeOverride)
  return (
    <LocalBlockErrorBoundary
      lang="details"
      rawCode={props.code}
      nativeChildren={props.children}
      theme={theme}
    >
      <DetailsBlockInner key={props.sessionId ?? 'local'} {...props} themeOverride={theme} />
    </LocalBlockErrorBoundary>
  )
}
