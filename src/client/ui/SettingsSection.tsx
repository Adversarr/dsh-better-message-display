import { type Translate, useTranslation } from '../messages.ts'
import { useSyncExternalStore } from 'react'
import type { CSSProperties, ReactNode } from 'react'
import type { SettingsSectionProps } from '../../types/dsh.d.ts'
import { resolveEffectivePreviewSurface } from '../dsh-services.ts'
import type { DshServiceBridge, ServiceAvailabilitySnapshot } from '../dsh-services.ts'
import { usePreferences } from '../preferences.ts'
import type { DisplayDensityPreference, MermaidSizingPreference, PreviewSurfacePreference } from '../preferences.ts'
import { useDshTheme } from '../theme.ts'

export interface MessageDisplaySettingsProps extends SettingsSectionProps {
  readonly services?: DshServiceBridge
}

const DEFAULT_AVAILABILITY: ServiceAvailabilitySnapshot = {
  sidebar: true,
  nativeSidebar: true,
  betterSidebarBottom: false,
  betterSidebarWindow: false,
  fileOpen: true,
  workspaceFiles: false,
}

const NOOP_SUBSCRIBE = () => () => {}
const GET_DEFAULT_AVAILABILITY = () => DEFAULT_AVAILABILITY

function describeEffectiveSurface(t: Translate, surface: 'sidebar' | 'bottom' | 'window' | null): string {
  if (surface === 'window') return t('window')
  if (surface === 'bottom') return t('bottom')
  if (surface === 'sidebar') return t('sidebar')
  return t('inlineOnly')
}

export function SettingsSection({ services }: MessageDisplaySettingsProps): ReactNode {
  const t = useTranslation()
  const theme = useDshTheme()
  const store = usePreferences()
  const autoRun = useSyncExternalStore(store.subscribe, store.getAutoRunEmbedHtml, () => false)
  const previewSurface = useSyncExternalStore(store.subscribe, store.getPreviewSurfacePreference, () => 'sidebar' as const)
  const displayDensity = useSyncExternalStore(store.subscribe, store.getDisplayDensity, () => 'standard' as const)
  const mermaidSizing = useSyncExternalStore(store.subscribe, store.getMermaidSizing, () => 'auto' as const)
  const { setAutoRunEmbedHtml, setDisplayDensity, setMermaidSizing, setPreviewSurfacePreference } = store
  const writeError = useSyncExternalStore(store.subscribe, store.getError, () => null)

  const availability = useSyncExternalStore(
    services ? services.subscribe : NOOP_SUBSCRIBE,
    services ? services.getAvailabilitySnapshot : GET_DEFAULT_AVAILABILITY,
    services ? services.getAvailabilitySnapshot : GET_DEFAULT_AVAILABILITY,
  )

  const effectiveSurface = resolveEffectivePreviewSurface(previewSurface, availability)

  const containerStyle: CSSProperties = {
    overflowWrap: 'anywhere',
    display: 'flex',
    flexDirection: 'column',
    gap: '16px',
    padding: '16px 20px',
    color: theme.textPrimary,
    fontFamily: theme.fontSans,
    fontSize: `${theme.fontSizePx}px`,
    lineHeight: 1.5,
    maxWidth: '640px',
    boxSizing: 'border-box',
  }

  const cardStyle: CSSProperties = {
    display: 'flex',
    flexDirection: 'column',
    gap: '10px',
    padding: '14px 16px',
    borderRadius: '10px',
    border: `1px solid ${theme.border}`,
    backgroundColor: theme.bgSurface,
  }

  function reportError(field: NonNullable<typeof writeError>['field'], id: string) {
    if (!writeError || field !== writeError.field) return null
    return (
      <div
        role="alert"
        data-bmd-setting-error={id}
        style={{
          padding: '8px 10px',
          borderRadius: '6px',
          backgroundColor: theme.errorBg,
          border: `1px solid ${theme.errorBorder}`,
          color: theme.errorText,
          fontSize: '12px',
        }}
      >
        {t(writeError.key)}
      </div>
    )
  }

  const rowStyle: CSSProperties = {
    display: 'flex',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    gap: '12px',
    cursor: 'pointer',
  }

  type Choice<T> = {
    readonly value: T
    readonly label: string
    readonly description: string
    readonly enabled?: boolean
    readonly unavailableHint?: string
  }

  const surfaceOptions: readonly Choice<PreviewSurfacePreference>[] = [
    {
      value: 'sidebar',
      label: t('sidebarDefault'),
      description:
        t('sidebarHelp'),
      enabled: true,
    },
    {
      value: 'bottom',
      label: t('bottom'),
      description:
        t('bottomHelp'),
      enabled: availability.betterSidebarBottom,
      unavailableHint: t('bottomRequires'),
    },
    {
      value: 'window',
      label: t('window'),
      description:
        t('windowHelp'),
      enabled: availability.betterSidebarWindow,
      unavailableHint: t('windowRequires'),
    },
  ]

  const densityOptions: readonly Choice<DisplayDensityPreference>[] = [
    {
      value: 'standard',
      label: t('standard'),
      description:
        t('standardHelp'),
    },
    {
      value: 'compact',
      label: t('compact'),
      description:
        t('compactHelp'),
    },
  ]

  const sizingOptions: readonly Choice<MermaidSizingPreference>[] = [
    { value: 'auto', label: t('mermaidAuto'), description: t('mermaidAutoHelp') },
    { value: 'fit', label: t('fitWidth'), description: t('mermaidFitHelp') },
    { value: 'actual', label: '100%', description: t('mermaidActualHelp') },
  ]

  function renderChoices<T extends string>(
    id: 'display-density' | 'mermaid-sizing' | 'preview-surface',
    options: readonly Choice<T>[],
    selected: T,
    onChange: (value: T) => void,
  ) {
    return (
      <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
        {options.map((option) => {
          const checked = selected === option.value
          const disabled = option.enabled === false && !checked
          return (
            <label
              key={option.value}
              data-bmd-density-option={id === 'display-density' ? option.value : undefined}
              data-bmd-surface-option={id === 'preview-surface' ? option.value : undefined}
              style={{
                display: 'flex',
                alignItems: 'flex-start',
                gap: '10px',
                padding: '8px 10px',
                borderRadius: '8px',
                border: `1px solid ${checked ? theme.accent : theme.border}`,
                backgroundColor: theme.bgBase,
                opacity: option.enabled === false ? 0.6 : 1,
                cursor: disabled ? 'not-allowed' : 'pointer',
              }}
            >
              <input
                type="radio"
                name={`bmd-${id}`}
                value={option.value}
                data-bmd-setting={`${id}-${option.value}`}
                checked={checked}
                disabled={disabled}
                onChange={() => {
                  if (option.enabled !== false) onChange(option.value)
                }}
                style={{
                  marginTop: '3px',
                  accentColor: theme.accent,
                  cursor: disabled ? 'not-allowed' : 'pointer',
                }}
              />
              <span style={{ display: 'flex', flexDirection: 'column', gap: '2px', minWidth: 0 }}>
                <span style={{ fontWeight: 600, fontSize: '13px' }}>{option.label}</span>
                <span style={{ fontSize: '12px', color: theme.textMuted }}>
                  {option.description}
                  {option.enabled === false && option.unavailableHint ? <span style={{ display: 'block' }}>{option.unavailableHint}</span> : null}
                </span>
              </span>
            </label>
          )
        })}
      </div>
    )
  }

  return (
    <section
      data-bmd-settings-section="true"
      aria-label={t('settingsLabel')}
      style={containerStyle}
    >
      <div>
        <h2 style={{ margin: '0 0 4px', fontSize: '16px', fontWeight: 600 }}>
          {t('settings')}
        </h2>
        <p style={{ margin: 0, fontSize: '13px', color: theme.textMuted }}>
          {t('settingsIntro')}
        </p>
      </div>

      <div style={cardStyle} role="radiogroup" aria-label={t('density')}>
        <div style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
          <span style={{ fontWeight: 600, fontSize: '14px' }}>
            {t('density')}
          </span>
          <span style={{ fontSize: '12px', color: theme.textMuted }}>
            {t('densityHelp')}
          </span>
        </div>

        {renderChoices('display-density', densityOptions, displayDensity, setDisplayDensity)}

        <div
          data-bmd-setting-status="display-density"
          style={{ fontSize: '12px', color: theme.textSecondary }}
        >
          {t('currentDensity', { density: displayDensity === 'compact' ? t('compact') : t('standard') })}
        </div>
        {reportError('displayDensity', 'display-density')}
      </div>

      <div style={cardStyle} role="radiogroup" aria-label={t('mermaidSizing')}>
        <div style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
          <span style={{ fontWeight: 600, fontSize: '14px' }}>{t('mermaidSizing')}</span>
          <span style={{ fontSize: '12px', color: theme.textMuted }}>{t('mermaidSizingHelp')}</span>
        </div>
        {renderChoices('mermaid-sizing', sizingOptions, mermaidSizing, setMermaidSizing)}
        {reportError('mermaidSizing', 'mermaid-sizing')}
      </div>

      <div style={cardStyle}>
        <label style={rowStyle}>
          <span style={{ display: 'flex', flexDirection: 'column', gap: '4px', minWidth: 0 }}>
            <span style={{ fontWeight: 600, fontSize: '14px' }}>
              {t('autoRun')}
            </span>
            <span style={{ fontSize: '12px', color: theme.textMuted }}>
              {t('autoRunHelp')}
            </span>
          </span>
          <input
            type="checkbox"
            data-bmd-setting="auto-run-embed-html"
            checked={autoRun}
            onChange={(event) => setAutoRunEmbedHtml(event.target.checked)}
            style={{
              width: '18px',
              height: '18px',
              marginTop: '2px',
              flexShrink: 0,
              accentColor: theme.accent,
              cursor: 'pointer',
            }}
          />
        </label>
        <div
          data-bmd-setting-status="auto-run-embed-html"
          style={{ fontSize: '12px', color: theme.textSecondary }}
        >
          {t('currentMode', { mode: autoRun ? t('enabled') : t('manual') })}
        </div>
        {reportError('autoRunEmbedHtml', 'auto-run-embed-html')}
      </div>

      <div style={cardStyle} role="radiogroup" aria-label={t('destination')}>
        <div style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
          <span style={{ fontWeight: 600, fontSize: '14px' }}>
            {t('destination')}
          </span>
          <span style={{ fontSize: '12px', color: theme.textMuted }}>
            {t('destinationHelp')}
          </span>
        </div>

        {renderChoices('preview-surface', surfaceOptions, previewSurface, setPreviewSurfacePreference)}

        <div
          data-bmd-setting-status="preview-surface"
          style={{ fontSize: '12px', color: theme.textSecondary }}
        >
          {t('effective', { destination: describeEffectiveSurface(t, effectiveSurface) })}
        </div>
        {reportError('previewSurface', 'preview-surface')}
      </div>
    </section>
  )
}
