import { display, msg, useTranslation, type DisplayText } from '../messages.ts'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { ReactNode } from 'react'
import type { FenceLayerProps } from '../../types/dsh.d.ts'
import { parseChartMeta } from '../meta.ts'
import { useDisplayDensity } from '../preferences.ts'
import { themeSignature, useDshTheme } from '../theme.ts'
import type { DshTheme } from '../theme.ts'
import { BlockShell, LocalBlockErrorBoundary } from '../ui/BlockShell.tsx'
import { ExpandDialog } from '../ui/ExpandDialog.tsx'
import { CodeIcon, ExpandIcon, ImagePngIcon, VectorSvgIcon } from '../ui/Icons.tsx'
import { useStableSource } from '../use-stable-source.ts'
import { defaultChartEngine } from './echarts-runtime.ts'
import type { ChartEngineAdapter, ChartInstanceHandle } from './echarts-runtime.ts'
import { exportChartAsPng, exportChartAsSvg } from './export.ts'
import {
  buildChartLayoutPatch,
  buildChartThemePatch,
  buildInitialChartOption,
  inlineChartMaxWidth,
} from './theme.ts'
import { validateChartSpec } from './validate.ts'
import type { ChartValidationResult, SanitizedChartOption } from './validate.ts'

export const CHART_STABLE_DELAY_MS = 500
export const COMPACT_DEFAULT_CHART_HEIGHT = 260

export interface ChartBlockProps extends FenceLayerProps {
  readonly engine?: ChartEngineAdapter
  readonly validator?: (rawCode: string) => ChartValidationResult
  readonly themeOverride?: DshTheme
  /** Optional visibility hint (e.g. inside a collapsed Details disclosure). Defaults to true. */
  readonly visible?: boolean
}

function isJsonWhitespace(codeUnit: number): boolean {
  return codeUnit === 0x20 || codeUnit === 0x09 || codeUnit === 0x0a || codeUnit === 0x0d
}

/**
 * Strip only the four RFC 8259 JSON whitespace characters at the outer boundary using an O(n)
 * two-pointer scan (zero regex backtracking on long internal whitespace runs).
 * Used for stability scheduling and applied-chart identity so a trailing newline on fence
 * close never resets user zoom/legend, while raw validation still checks original bytes.
 */
export function stripJsonBoundaryWhitespace(raw: string): string {
  let start = 0
  let end = raw.length
  while (start < end && isJsonWhitespace(raw.charCodeAt(start))) {
    start += 1
  }
  while (end > start && isJsonWhitespace(raw.charCodeAt(end - 1))) {
    end -= 1
  }
  return start === 0 && end === raw.length ? raw : raw.slice(start, end)
}

/**
 * True when `normalized` is identical to `prevKey` or extends it only with JSON whitespace
 * and/or fence delimiter characters (` or ~) — e.g. when DSH streams a closing fence one
 * backtick at a time (`body\n\`` -> `body\n\`\`` -> `body`).
 */
function isTransientClosingSuffix(normalized: string, prevKey: string): boolean {
  if (normalized === prevKey) return true
  if (!normalized.startsWith(prevKey)) return false
  for (let i = prevKey.length; i < normalized.length; i += 1) {
    const ch = normalized.charCodeAt(i)
    if (!isJsonWhitespace(ch) && ch !== 0x60 && ch !== 0x7e) {
      return false
    }
  }
  return true
}

interface ScopedRuntimeError {
  readonly normalizedKey: string
  readonly message: DisplayText
}

interface LastValidChartState {
  readonly normalizedKey: string
  readonly validation: Extract<ChartValidationResult, { readonly ok: true }>
}

function ExpandedChartCanvas({
  normalizedKey,
  option,
  theme,
  engine,
  onChartReady,
}: {
  readonly normalizedKey: string
  readonly option: SanitizedChartOption
  readonly theme: DshTheme
  readonly engine: ChartEngineAdapter
  readonly onChartReady: (chart: ChartInstanceHandle | null) => void
}): ReactNode {
  const hostRef = useRef<HTMLDivElement | null>(null)
  const chartRef = useRef<ChartInstanceHandle | null>(null)
  const themeSig = themeSignature(theme)
  const appliedKeyRef = useRef<string | null>(null)
  const appliedThemeSigRef = useRef<string | null>(null)
  const lastSizeRef = useRef<{ width: number; height: number } | null>(null)
  const latestOptionRef = useRef<SanitizedChartOption>(option)
  latestOptionRef.current = option

  useEffect(() => {
    const el = hostRef.current
    if (!el) return

    const rect = el.getBoundingClientRect()
    const width =
      rect.width > 0
        ? Math.round(rect.width)
        : typeof window !== 'undefined'
          ? Math.round(Math.min(window.innerWidth * 0.9, 1360))
          : 1100
    const height =
      rect.height > 0
        ? Math.round(rect.height)
        : typeof window !== 'undefined'
          ? Math.round(Math.min(window.innerHeight * 0.78, 800))
          : 640

    let chart = chartRef.current
    if (!chart) {
      chart = engine.init(el)
      chartRef.current = chart
      onChartReady(chart)
      appliedKeyRef.current = null
      appliedThemeSigRef.current = null
    }

    if (appliedKeyRef.current !== normalizedKey) {
      const built = buildInitialChartOption(option, theme, {
        containerWidth: width,
        chartHeight: height,
        density: 'standard',
      })
      chart.setOption(built, { notMerge: true })
      appliedKeyRef.current = normalizedKey
      appliedThemeSigRef.current = themeSig
      lastSizeRef.current = { width, height }
    } else if (appliedThemeSigRef.current !== themeSig) {
      const patch = buildChartThemePatch(option, theme)
      chart.setOption(patch, { notMerge: false })
      appliedThemeSigRef.current = themeSig
    }
  }, [normalizedKey, option, theme, themeSig, engine, onChartReady])

  useEffect(() => {
    const el = hostRef.current
    if (!el || typeof ResizeObserver === 'undefined') return
    const observer = new ResizeObserver((entries) => {
      const rect = entries[0]?.contentRect
      if (!rect || rect.width <= 0) return
      const chart = chartRef.current
      if (!chart) return
      const nextW = Math.round(rect.width)
      const nextH = Math.round(rect.height > 0 ? rect.height : 600)
      const prev = lastSizeRef.current
      try {
        if (!prev || Math.abs(prev.width - nextW) >= 8 || Math.abs(prev.height - nextH) >= 8) {
          lastSizeRef.current = { width: nextW, height: nextH }
          const layoutPatch = buildChartLayoutPatch(latestOptionRef.current, {
            containerWidth: nextW,
            chartHeight: nextH,
            density: 'standard',
          })
          chart.setOption(layoutPatch, { notMerge: false })
        }
        chart.resize()
      } catch {
        // ignore
      }
    })
    observer.observe(el)
    return () => observer.disconnect()
  }, [])

  useEffect(() => {
    return () => {
      const inst = chartRef.current
      chartRef.current = null
      appliedKeyRef.current = null
      appliedThemeSigRef.current = null
      onChartReady(null)
      if (inst) {
        try {
          inst.dispose()
        } catch {
          // ignore
        }
      }
    }
  }, [onChartReady])

  return (
    <div
      ref={hostRef}
      data-bmd-chart-expand-canvas="true"
      style={{
        width: '100%',
        flex: '1 1 auto',
        minHeight: '320px',
        padding: '12px 16px',
        boxSizing: 'border-box',
      }}
    />
  )
}

function ChartBlockInner({
  code,
  meta,
  streaming,
  children,
  engine = defaultChartEngine,
  validator = validateChartSpec,
  themeOverride,
  visible = true,
}: ChartBlockProps): ReactNode {
  const t = useTranslation()
  const theme = useDshTheme(themeOverride)
  const density = useDisplayDensity()
  const compact = density === 'compact'
  const currentThemeSig = themeSignature(theme)
  const parsedMeta = useMemo(() => parseChartMeta(meta), [meta])
  const effectiveHeight =
    parsedMeta.explicitHeight ? parsedMeta.height : compact ? COMPACT_DEFAULT_CHART_HEIGHT : parsedMeta.height

  const normalizedCode = useMemo(() => stripJsonBoundaryWhitespace(code), [code])
  const isJsonObjectCandidate =
    normalizedCode.length >= 2 &&
    normalizedCode.startsWith('{') &&
    normalizedCode.endsWith('}')

  const { candidate } = useStableSource({
    source: normalizedCode,
    streaming,
    delayMs: CHART_STABLE_DELAY_MS,
    eligible: isJsonObjectCandidate,
  })

  const [showSource, setShowSource] = useState(false)
  const [expanded, setExpanded] = useState(false)
  const [lastNormalizedKey, setLastNormalizedKey] = useState(normalizedCode)
  const [runtimeError, setRuntimeError] = useState<ScopedRuntimeError | null>(null)
  const [lastValid, setLastValid] = useState<LastValidChartState | null>(null)
  const [exportNotice, setExportNotice] = useState<DisplayText | null>(null)
  const [exportingPng, setExportingPng] = useState(false)

  // Auto-clear transient export toast
  useEffect(() => {
    if (!exportNotice) return
    const timer = setTimeout(() => setExportNotice(null), 2600)
    return () => clearTimeout(timer)
  }, [exportNotice])

  // Synchronously reset runtime errors when normalized source changes so A (fail) -> B -> A retries cleanly.
  if (lastNormalizedKey !== normalizedCode) {
    setLastNormalizedKey(normalizedCode)
    if (runtimeError !== null) {
      setRuntimeError(null)
    }
    if (lastValid !== null && !isTransientClosingSuffix(normalizedCode, lastValid.normalizedKey)) {
      setLastValid(null)
    }
  }

  // Always run full validation on original raw bytes (preserves 64 KiB raw-byte budget).
  const shouldValidate = candidate !== null
  const validation = useMemo<ChartValidationResult | null>(
    () => (shouldValidate ? validator(code) : null),
    [shouldValidate, code, validator],
  )

  const activeRuntimeError =
    runtimeError !== null && runtimeError.normalizedKey === normalizedCode
      ? runtimeError.message
      : null

  // Record the latest validated chart so transient split closing fences while streaming do not dispose ECharts.
  if (
    validation &&
    validation.ok &&
    activeRuntimeError === null &&
    (lastValid === null ||
      lastValid.normalizedKey !== normalizedCode ||
      lastValid.validation !== validation)
  ) {
    setLastValid({ normalizedKey: normalizedCode, validation })
  }

  const retainLastValid =
    streaming &&
    candidate === null &&
    activeRuntimeError === null &&
    lastValid !== null &&
    isTransientClosingSuffix(normalizedCode, lastValid.normalizedKey)

  const effectiveValidation: ChartValidationResult | null =
    validation !== null ? validation : retainLastValid ? lastValid.validation : null
  const effectiveNormalizedKey =
    validation !== null ? normalizedCode : retainLastValid ? lastValid.normalizedKey : normalizedCode

  const containerRef = useRef<HTMLDivElement | null>(null)
  const chartRef = useRef<ChartInstanceHandle | null>(null)
  const expandedChartRef = useRef<ChartInstanceHandle | null>(null)
  const appliedKeyRef = useRef<string | null>(null)
  const appliedThemeSigRef = useRef<string | null>(null)
  const appliedLayoutSigRef = useRef<string | null>(null)
  const measuredWidthRef = useRef<number>(660)
  const failedKeyRef = useRef<string | null>(null)
  const latestNormalizedKeyRef = useRef<string>(normalizedCode)
  latestNormalizedKeyRef.current = normalizedCode
  const latestOptionRef = useRef<SanitizedChartOption | null>(null)
  latestOptionRef.current = effectiveValidation && effectiveValidation.ok ? effectiveValidation.option : null
  const latestHeightRef = useRef<number>(effectiveHeight)
  latestHeightRef.current = effectiveHeight
  const latestDensityRef = useRef(density)
  latestDensityRef.current = density
  const themeRef = useRef<DshTheme>(theme)
  themeRef.current = theme

  const handleExpandedChartReady = useCallback((inst: ChartInstanceHandle | null) => {
    expandedChartRef.current = inst
  }, [])

  const disposeChart = useCallback(() => {
    const inst = chartRef.current
    chartRef.current = null
    appliedKeyRef.current = null
    appliedThemeSigRef.current = null
    appliedLayoutSigRef.current = null
    if (inst) {
      try {
        inst.dispose()
      } catch {
        // ignore dispose errors on teardown
      }
    }
  }, [])

  // Manage ECharts lifecycle: init once, apply option on normalized payload change, patch theme in-place
  useEffect(() => {
    if (failedKeyRef.current !== null && failedKeyRef.current !== effectiveNormalizedKey) {
      failedKeyRef.current = null
    }

    if (!effectiveValidation || !effectiveValidation.ok) {
      disposeChart()
      return
    }

    // Never automatically retry a runtime failure for the same unchanged payload
    if (activeRuntimeError !== null || failedKeyRef.current === effectiveNormalizedKey) {
      disposeChart()
      return
    }

    // Defer first ECharts initialization while inside a hidden ancestor (e.g. collapsed Details)
    if (!visible && !chartRef.current) {
      return
    }

    const container = containerRef.current
    if (!container) return

    try {
      let chart = chartRef.current
      if (!chart) {
        chart = engine.init(container)
        chartRef.current = chart
        appliedKeyRef.current = null
        appliedThemeSigRef.current = null
      }

      if (appliedKeyRef.current !== effectiveNormalizedKey) {
        const measuredWidth = Math.round(container.getBoundingClientRect().width)
        const width = measuredWidth > 0 ? measuredWidth : measuredWidthRef.current
        measuredWidthRef.current = width
        const initialOption = buildInitialChartOption(effectiveValidation.option, themeRef.current, {
          containerWidth: width,
          chartHeight: effectiveHeight,
          density,
        })
        chart.setOption(initialOption, { notMerge: true })
        appliedKeyRef.current = effectiveNormalizedKey
        appliedThemeSigRef.current = currentThemeSig
        appliedLayoutSigRef.current = `${width}|${effectiveHeight}|${density}`
        setExportNotice(null)
      } else {
        if (appliedThemeSigRef.current !== currentThemeSig) {
          const patch = buildChartThemePatch(effectiveValidation.option, themeRef.current)
          chart.setOption(patch, { notMerge: false })
          appliedThemeSigRef.current = currentThemeSig
        }
        const measuredWidth = Math.round(container.getBoundingClientRect().width)
        const width = measuredWidth > 0 ? measuredWidth : measuredWidthRef.current
        const nextLayoutSig = `${width}|${effectiveHeight}|${density}`
        if (appliedLayoutSigRef.current !== nextLayoutSig) {
          measuredWidthRef.current = width
          const layoutPatch = buildChartLayoutPatch(effectiveValidation.option, {
            containerWidth: width,
            chartHeight: effectiveHeight,
            density,
          })
          chart.setOption(layoutPatch, { notMerge: false })
          appliedLayoutSigRef.current = nextLayoutSig
        }
      }
    } catch (err) {
      const message = err instanceof Error ? err.message : msg('chartRender')
      failedKeyRef.current = effectiveNormalizedKey
      disposeChart()
      setRuntimeError({ normalizedKey: effectiveNormalizedKey, message })
    }
  }, [
    effectiveValidation,
    effectiveNormalizedKey,
    activeRuntimeError,
    currentThemeSig,
    visible,
    effectiveHeight,
    density,
    engine,
    disposeChart,
  ])

  // Resize existing chart cleanly when height metadata, density, or container visibility changes
  useEffect(() => {
    if (!visible) return
    const chart = chartRef.current
    if (!chart) return
    try {
      chart.resize()
    } catch {
      // ignore transient resize error
    }
  }, [effectiveHeight, visible])

  const canShowChart = Boolean(
    effectiveValidation && effectiveValidation.ok && activeRuntimeError === null,
  )
  const rawErrorMessage =
    activeRuntimeError ?? (validation && !validation.ok ? validation.reason : null)
  const showFinalError = !streaming && rawErrorMessage !== null

  // Observe container width changes (responsive panes & zero-width initial mounts)
  useEffect(() => {
    const el = containerRef.current
    if (!el || typeof ResizeObserver === 'undefined') return

    const observer = new ResizeObserver((entries) => {
      const entry = entries[0]
      if (!entry || entry.contentRect.width <= 0) return
      const chart = chartRef.current
      if (!chart) return
      const nextWidth = Math.round(entry.contentRect.width)
      const prevWidth = measuredWidthRef.current
      const opt = latestOptionRef.current
      try {
        if (opt && Math.abs(nextWidth - prevWidth) >= 8) {
          measuredWidthRef.current = nextWidth
          const h = latestHeightRef.current
          const d = latestDensityRef.current
          const layoutPatch = buildChartLayoutPatch(opt, {
            containerWidth: nextWidth,
            chartHeight: h,
            density: d,
          })
          chart.setOption(layoutPatch, { notMerge: false })
          appliedLayoutSigRef.current = `${nextWidth}|${h}|${d}`
        }
        chart.resize()
      } catch {
        // ignore resize errors
      }
    })
    observer.observe(el)

    return () => {
      observer.disconnect()
    }
  }, [canShowChart, showFinalError])

  // Dispose ECharts instance cleanly on unmount (StrictMode safe)
  useEffect(() => {
    return () => {
      disposeChart()
    }
  }, [disposeChart])

  const handleExportSvg = useCallback(() => {
    const chart = (expanded ? expandedChartRef.current : null) ?? chartRef.current
    if (!chart || !effectiveValidation || !effectiveValidation.ok) return
    const res = exportChartAsSvg(chart, themeRef.current.bgBase, effectiveValidation.summary.titleText)
    if (!res.ok) {
      setExportNotice(msg('svgFailed', { detail: res.reason }))
    } else {
      setExportNotice(msg('svgExported'))
    }
  }, [effectiveValidation, expanded])

  const handleExportPng = useCallback(async () => {
    const chart = (expanded ? expandedChartRef.current : null) ?? chartRef.current
    if (!chart || !effectiveValidation || !effectiveValidation.ok || exportingPng) return
    const targetKey = latestNormalizedKeyRef.current
    setExportingPng(true)
    try {
      const res = await exportChartAsPng(chart, themeRef.current.bgBase, effectiveValidation.summary.titleText)
      if (latestNormalizedKeyRef.current !== targetKey) return
      if (!res.ok) {
        setExportNotice(msg('pngFailed', { detail: res.reason }))
      } else {
        setExportNotice(msg('pngExported'))
      }
    } finally {
      setExportingPng(false)
    }
  }, [effectiveValidation, exportingPng, expanded])

  // Streaming placeholder (receiving, debouncing, or silently failed speculative validation/runtime)
  if (!canShowChart && !showFinalError) {
    return (
      <BlockShell
        lang="chart"
        statusText={t('streamingChart')}
        statusTone="streaming"
        theme={theme}
        density={density}
        showSource={true}
        rawCode={code}
        nativeChildren={children}
        sourceHeight={`${effectiveHeight + (compact ? 12 : 20)}px`}
      />
    )
  }

  const chartTitle =
    effectiveValidation && effectiveValidation.ok && effectiveValidation.summary.titleText
      ? effectiveValidation.summary.titleText
      : t('chart')

  return (
    <>
      <BlockShell
        lang="chart"
        statusTone={showFinalError ? 'error' : 'neutral'}
        theme={theme}
        density={density}
        frameless={true}
        toolbarAriaLabel={t('chartActions')}
        notice={exportNotice && display(t, exportNotice)}
        errorMessage={showFinalError ? rawErrorMessage : null}
        showSource={showFinalError || showSource}
        rawCode={code}
        nativeChildren={children}
        actions={
          showFinalError
            ? []
            : [
                {
                  id: 'expand',
                  icon: <ExpandIcon />,
                  tooltip: t('expandChart'),
                  ariaLabel: t('expandChartView'),
                  onClick: () => setExpanded(true),
                },
                {
                  id: 'export-svg',
                  icon: <VectorSvgIcon />,
                  tooltip: t('exportSvg'),
                  ariaLabel: t('chartSvg'),
                  onClick: handleExportSvg,
                },
                {
                  id: 'export-png',
                  icon: <ImagePngIcon />,
                  tooltip: exportingPng ? t('exportingPng') : t('exportPng'),
                  ariaLabel: t('chartPng'),
                  disabled: exportingPng,
                  onClick: () => {
                    void handleExportPng()
                  },
                },
                {
                  id: 'toggle-source',
                  icon: <CodeIcon />,
                  tooltip: showSource ? t('hideSource') : t('viewSource'),
                  ariaLabel: showSource ? t('hideChart') : t('showChart'),
                  toggle: true,
                  pressed: showSource,
                  onClick: () => setShowSource((v) => !v),
                },
              ]
        }
      >
        {canShowChart ? (
          <div
            data-bmd-chart-viewport="true"
            data-bmd-chart-height={String(effectiveHeight)}
            style={{
              padding: compact ? '4px 4px' : '8px 6px',
              backgroundColor: 'transparent',
              width: '100%',
              boxSizing: 'border-box',
            }}
          >
            <div
              ref={containerRef}
              data-bmd-chart-canvas="true"
              style={{
                width: '100%',
                maxWidth: effectiveValidation?.ok ? inlineChartMaxWidth(effectiveValidation.option) : undefined,
                marginInline: 'auto',
                height: `${effectiveHeight}px`,
                minWidth: 0,
              }}
            />
          </div>
        ) : null}
      </BlockShell>

      {canShowChart && effectiveValidation && effectiveValidation.ok ? (
        <ExpandDialog
          open={expanded}
          title={chartTitle}
          theme={theme}
          onClose={() => setExpanded(false)}
          toolbarAriaLabel={t('expandedChart')}
          statusAnnouncement={exportNotice && display(t, exportNotice)}
          toolbarItems={[
            {
              id: 'export-svg',
              icon: <VectorSvgIcon />,
              tooltip: t('exportSvg'),
              ariaLabel: t('chartSvg'),
              onClick: handleExportSvg,
            },
            {
              id: 'export-png',
              icon: <ImagePngIcon />,
              tooltip: exportingPng ? t('exportingPng') : t('exportPng'),
              ariaLabel: t('chartPng'),
              disabled: exportingPng,
              onClick: () => {
                void handleExportPng()
              },
            },
            {
              id: 'toggle-source',
              icon: <CodeIcon />,
              tooltip: showSource ? t('hideSource') : t('viewSource'),
              ariaLabel: showSource ? t('hideChart') : t('showChart'),
              toggle: true,
              pressed: showSource,
              onClick: () => setShowSource((v) => !v),
            },
          ]}
        >
          <ExpandedChartCanvas
            normalizedKey={effectiveNormalizedKey}
            option={effectiveValidation.option}
            theme={theme}
            engine={engine}
            onChartReady={handleExpandedChartReady}
          />
          {showSource ? (
            <pre
              data-bmd-expand-source="true"
              className="bmd-scroll-pane"
              style={{
                margin: 0,
                padding: '10px 14px',
                borderTop: `1px solid ${theme.border}`,
                backgroundColor: theme.bgSurface,
                fontFamily: theme.fontMono,
                fontSize: '12px',
                lineHeight: 1.5,
                maxHeight: '30vh',
                overflow: 'auto',
                whiteSpace: 'pre-wrap',
                wordBreak: 'break-word',
                color: theme.textPrimary,
                flexShrink: 0,
              }}
            >
              <code>{code}</code>
            </pre>
          ) : null}
        </ExpandDialog>
      ) : null}
    </>
  )
}

export function ChartBlock(props: ChartBlockProps): ReactNode {
  const theme = useDshTheme(props.themeOverride)
  return (
    <LocalBlockErrorBoundary
      lang="chart"
      rawCode={props.code}
      nativeChildren={props.children}
      theme={theme}
    >
      <ChartBlockInner key={props.sessionId ?? 'local'} {...props} themeOverride={theme} />
    </LocalBlockErrorBoundary>
  )
}
