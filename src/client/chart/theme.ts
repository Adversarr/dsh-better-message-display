/**
 * Topology-aware ECharts theme defaults, collision-free responsive layout, & live patch generators.
 *
 * Invariants:
 *  - Never mutates the sanitized author option.
 *  - Respects explicit valid author color/textStyle/grid overrides (including array-form `grid`).
 *  - Reserves a minimum plot height so short charts (e.g. `height=180` or Compact density) never collapse bars.
 *  - Prevents title / subtitle / legend / slider dataZoom / yAxis.name / top-gridline overlaps across narrow and wide viewports.
 *  - Recomputes responsive layout cleanly on resize and density changes (including clearing rotation when widening).
 *  - Updates every entry in xAxis/yAxis/title/legend/grid arrays by exact index.
 *  - Never synthesizes xAxis/yAxis on axis-free charts (e.g., pie charts).
 *  - Never replays dataZoom.start/end or legend.selected during a theme or layout patch so
 *    interactive zoom ranges and legend filters survive Dark <-> Light toggles and resizes in place.
 */

import type { DisplayDensityPreference } from '../preferences.ts'
import type { DshTheme } from '../theme.ts'
import type { SanitizedChartOption } from './validate.ts'

export interface ChartLayoutContext {
  readonly containerWidth?: number
  readonly chartHeight?: number
  readonly density?: DisplayDensityPreference
}

function isObj(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v)
}

function deepClonePlain<T>(value: T): T {
  if (Array.isArray(value)) {
    return value.map((item) => deepClonePlain(item)) as unknown as T
  }
  if (isObj(value)) {
    const out: Record<string, unknown> = {}
    for (const key of Object.keys(value)) {
      Object.defineProperty(out, key, {
        value: deepClonePlain(value[key]),
        enumerable: true,
        writable: true,
        configurable: true,
      })
    }
    return out as T
  }
  return value
}

/** Estimate rendered pixel width of a label, accounting for wide CJK glyphs vs Latin characters. */
function estimateTextWidthPx(text: string, fontSizePx: number): number {
  let width = 0
  for (let i = 0; i < text.length; i++) {
    const code = text.charCodeAt(i)
    const isWide =
      (code >= 0x2e80 && code <= 0x9fff) ||
      (code >= 0xac00 && code <= 0xd7af) ||
      (code >= 0xf900 && code <= 0xfaff) ||
      (code >= 0xff00 && code <= 0xffef)
    width += isWide ? fontSizePx * 1.02 : fontSizePx * 0.58
  }
  return Math.ceil(width)
}

function defaultTooltipStyle(theme: DshTheme, authorTooltip?: Record<string, unknown>): Record<string, unknown> {
  const authorText = isObj(authorTooltip?.textStyle) ? authorTooltip.textStyle : undefined
  return {
    renderMode: 'richText',
    confine: true,
    backgroundColor:
      typeof authorTooltip?.backgroundColor === 'string'
        ? authorTooltip.backgroundColor
        : theme.mode === 'dark'
          ? '#26262a'
          : '#ffffff',
    borderColor:
      typeof authorTooltip?.borderColor === 'string' ? authorTooltip.borderColor : theme.borderStrong,
    borderWidth: typeof authorTooltip?.borderWidth === 'number' ? authorTooltip.borderWidth : 1,
    textStyle: {
      ...(authorText ?? {}),
      color: typeof authorText?.color === 'string' ? authorText.color : theme.textPrimary,
      fontFamily: typeof authorText?.fontFamily === 'string' ? authorText.fontFamily : theme.fontSans,
      fontSize: typeof authorText?.fontSize === 'number' ? authorText.fontSize : 12,
    },
  }
}

function patchTitleItem(authorTitle: Record<string, unknown>, theme: DshTheme): Record<string, unknown> {
  const ts = isObj(authorTitle.textStyle) ? authorTitle.textStyle : undefined
  const sub = isObj(authorTitle.subtextStyle) ? authorTitle.subtextStyle : undefined
  return {
    textStyle: {
      ...(ts ?? {}),
      color: typeof ts?.color === 'string' ? ts.color : theme.textPrimary,
      fontFamily: typeof ts?.fontFamily === 'string' ? ts.fontFamily : theme.fontSans,
      fontSize: typeof ts?.fontSize === 'number' ? ts.fontSize : 14,
    },
    subtextStyle: {
      ...(sub ?? {}),
      color: typeof sub?.color === 'string' ? sub.color : theme.textMuted,
      fontFamily: typeof sub?.fontFamily === 'string' ? sub.fontFamily : theme.fontSans,
      fontSize: typeof sub?.fontSize === 'number' ? sub.fontSize : 12,
    },
  }
}

function patchLegendItem(authorLegend: Record<string, unknown>, theme: DshTheme): Record<string, unknown> {
  const ts = isObj(authorLegend.textStyle) ? authorLegend.textStyle : undefined
  return {
    textStyle: {
      ...(ts ?? {}),
      color: typeof ts?.color === 'string' ? ts.color : theme.textSecondary,
      fontFamily: typeof ts?.fontFamily === 'string' ? ts.fontFamily : theme.fontSans,
      fontSize: typeof ts?.fontSize === 'number' ? ts.fontSize : 12,
    },
    pageTextStyle: {
      color: theme.textMuted,
      fontFamily: theme.fontSans,
      fontSize: 11,
    },
    pageIconColor: theme.textSecondary,
    pageIconInactiveColor: theme.mode === 'dark' ? '#52525b' : '#cbd5e1',
    inactiveColor: theme.mode === 'dark' ? '#52525b' : '#cbd5e1',
  }
}

function patchAxisItem(authorAxis: Record<string, unknown>, theme: DshTheme): Record<string, unknown> {
  const nameTs = isObj(authorAxis.nameTextStyle) ? authorAxis.nameTextStyle : undefined
  const axisLabel = isObj(authorAxis.axisLabel) ? authorAxis.axisLabel : undefined
  const axisLine = isObj(authorAxis.axisLine) ? authorAxis.axisLine : undefined
  const axisLineStyle = isObj(axisLine?.lineStyle) ? axisLine.lineStyle : undefined
  const splitLine = isObj(authorAxis.splitLine) ? authorAxis.splitLine : undefined
  const splitLineStyle = isObj(splitLine?.lineStyle) ? splitLine.lineStyle : undefined

  const splitColor = theme.mode === 'dark' ? 'rgba(255, 255, 255, 0.1)' : 'rgba(0, 0, 0, 0.08)'
  const axisStroke = theme.mode === 'dark' ? 'rgba(255, 255, 255, 0.24)' : 'rgba(0, 0, 0, 0.22)'

  return {
    nameTextStyle: {
      ...(nameTs ?? {}),
      color: typeof nameTs?.color === 'string' ? nameTs.color : theme.textSecondary,
      fontFamily: typeof nameTs?.fontFamily === 'string' ? nameTs.fontFamily : theme.fontSans,
    },
    axisLabel: {
      ...(axisLabel ?? {}),
      color: typeof axisLabel?.color === 'string' ? axisLabel.color : theme.textSecondary,
    },
    axisLine: {
      ...(axisLine ?? {}),
      lineStyle: {
        ...(axisLineStyle ?? {}),
        color: typeof axisLineStyle?.color === 'string' ? axisLineStyle.color : axisStroke,
      },
    },
    splitLine: {
      ...(splitLine ?? {}),
      lineStyle: {
        ...(splitLineStyle ?? {}),
        color: typeof splitLineStyle?.color === 'string' ? splitLineStyle.color : splitColor,
      },
    },
  }
}

function isSliderDataZoom(zoom: Record<string, unknown>): boolean {
  if (zoom.show === false) return false
  // ECharts defaults omitted `dataZoom.type` to 'slider'
  return zoom.type === undefined || zoom.type === 'slider'
}

function patchDataZoomItem(authorZoom: Record<string, unknown>, theme: DshTheme): Record<string, unknown> {
  if (!isSliderDataZoom(authorZoom)) {
    return {}
  }
  return {
    borderColor: theme.border,
    fillerColor: theme.mode === 'dark' ? 'rgba(122, 170, 255, 0.22)' : 'rgba(65, 118, 230, 0.16)',
    textStyle: {
      color: theme.textMuted,
      fontFamily: theme.fontSans,
    },
  }
}

function mapSingleOrArray(
  raw: unknown,
  fn: (item: Record<string, unknown>, index: number) => Record<string, unknown>,
): Record<string, unknown> | Record<string, unknown>[] | undefined {
  if (Array.isArray(raw)) {
    return raw.map((entry, index) => (isObj(entry) ? fn(entry, index) : {}))
  }
  if (isObj(raw)) {
    return fn(raw, 0)
  }
  return undefined
}

function asArray<T>(raw: T | T[] | undefined): T[] {
  if (raw === undefined) return []
  return Array.isArray(raw) ? raw : [raw]
}

function hasCartesianSeries(authorOption: SanitizedChartOption): boolean {
  const series = authorOption.series
  if (!Array.isArray(series)) return false
  return series.some((s) => isObj(s) && (s.type === 'bar' || s.type === 'line'))
}

function hasPieSeries(authorOption: SanitizedChartOption): boolean {
  const series = authorOption.series
  if (!Array.isArray(series)) return false
  return series.some((s) => isObj(s) && s.type === 'pie')
}

const SPARSE_POINT_LIMIT = 6
const SLIDER_CATEGORY_THRESHOLD = 24

// Keep sparse plots centered in wide transcripts. Leave explicit layouts and
// charts with multiple series or navigation controls all the room they request.
export function inlineChartMaxWidth(option: SanitizedChartOption): number | undefined {
  if (option.grid !== undefined || option.dataZoom !== undefined) return
  if (!Array.isArray(option.series) || option.series.length !== 1) return
  const series = option.series[0]
  if (!isObj(series) || !Array.isArray(series.data) || series.data.length > SPARSE_POINT_LIMIT) return
  if (series.barWidth !== undefined || series.radius !== undefined || series.center !== undefined) return
  for (const axis of [...asArray(option.xAxis), ...asArray(option.yAxis)]) {
    if (isObj(axis) && Array.isArray(axis.data) && axis.data.length > SPARSE_POINT_LIMIT) return
  }
  return 560
}

// Stable across resizes: changing the component topology would discard the
// user's selection. A slider starts at full extent and never captures wheel.
function chartZoom(option: SanitizedChartOption): unknown {
  if (option.dataZoom !== undefined) return option.dataZoom
  const axes = asArray(option.xAxis)
  const axis = axes[0]
  if (axes.length !== 1 || !isObj(axis) || (axis.type !== undefined && axis.type !== 'category')) return
  if (!Array.isArray(axis.data) || axis.data.length < SLIDER_CATEGORY_THRESHOLD) return
  if (!hasCartesianSeries(option) || hasPieSeries(option)) return
  // Never cover a title or legend the author positioned at the bottom.
  const hasBottomContent = [...asArray(option.title), ...asArray(option.legend)].some(
    item => isObj(item) && item.show !== false && (item.bottom !== undefined || item.top === 'bottom'),
  )
  if (hasBottomContent) return
  // ECharts draws the slider handles beyond the 20px track.
  return { type: 'slider', xAxisIndex: 0, height: 20, bottom: 12 }
}

interface SliderZoomMetrics {
  readonly hasBottomSlider: boolean
  readonly bottomSliderHeight: number
  readonly bottomSliderBottom: number
  readonly hasTopSlider: boolean
  readonly topSliderHeight: number
}

function inspectSliderZoom(authorOption: SanitizedChartOption, isShortChart: boolean): SliderZoomMetrics {
  let hasBottomSlider = false
  let bottomSliderHeight = 0
  let bottomSliderBottom = 6
  let hasTopSlider = false
  let topSliderHeight = 0

  for (const raw of asArray(chartZoom(authorOption))) {
    if (!isObj(raw) || !isSliderDataZoom(raw)) continue
    // Ignore vertical yAxis-only sliders for vertical margin calculations
    if (raw.yAxisIndex !== undefined && raw.xAxisIndex === undefined) continue
    const h = typeof raw.height === 'number' ? raw.height : isShortChart ? 18 : 28
    const placedTop =
      raw.top !== undefined &&
      raw.bottom === undefined &&
      raw.top !== 'bottom'
    if (placedTop) {
      hasTopSlider = true
      topSliderHeight = Math.max(topSliderHeight, h + 10)
    } else {
      hasBottomSlider = true
      bottomSliderHeight = Math.max(bottomSliderHeight, h)
      if (typeof raw.bottom === 'number') {
        bottomSliderBottom = Math.max(bottomSliderBottom, raw.bottom)
      }
    }
  }

  return {
    hasBottomSlider,
    bottomSliderHeight,
    bottomSliderBottom,
    hasTopSlider,
    topSliderHeight,
  }
}

function extractLegendLabels(authorOption: SanitizedChartOption, legendObj: Record<string, unknown>): string[] {
  if (Array.isArray(legendObj.data)) {
    return legendObj.data.filter((d): d is string => typeof d === 'string')
  }
  const labels: string[] = []
  if (Array.isArray(authorOption.series)) {
    for (const s of authorOption.series) {
      if (!isObj(s)) continue
      if (s.type === 'pie' && Array.isArray(s.data)) {
        for (const item of s.data) {
          if (isObj(item) && typeof item.name === 'string') {
            labels.push(item.name)
          }
        }
      } else if (typeof s.name === 'string' && s.name.length > 0) {
        labels.push(s.name)
      }
    }
  }
  return labels
}

// Let ECharts choose ticks for crowded categories, keeping all data in the
// plot. A per-slot ellipsis often removes the only distinguishing suffix.
function categoryLabelLayout(axis: Record<string, unknown>, usableWidth: number): Record<string, unknown> {
  if (axis.type === 'value' || axis.type === 'log' || !Array.isArray(axis.data)) return {}
  const label = isObj(axis.axisLabel) ? axis.axisLabel : {}
  const font = typeof label.fontSize === 'number' ? label.fontSize : 12
  const slot = (usableWidth - 52) / Math.max(1, axis.data.length)
  const longest = axis.data.reduce((max: number, value: unknown) =>
    Math.max(max, estimateTextWidthPx(String(value), font)), 0)
  const crowded = axis.data.length > 1 && longest > slot * 0.92
  const defaults: Record<string, unknown> = {}
  if (label.interval === undefined) defaults.interval = crowded || axis.data.length > 16 ? 'auto' : 0
  if (label.rotate === undefined && label.interval === undefined) {
    defaults.rotate = crowded && slot >= 32 && longest <= slot * 2 ? 28 : 0
  }
  if (label.overflow === undefined && label.width === undefined) {
    // Only truncate outliers that could occupy most of the plot on their own.
    const limit = Math.floor(usableWidth * 0.45)
    defaults.width = longest > limit ? limit : null
    defaults.overflow = longest > limit ? 'truncate' : 'none'
  }
  return defaults
}

interface ComputedLayoutMetrics {
  readonly titleHeight: number
  readonly topLegendTop: number
  readonly topLegendHeight: number
  readonly bottomLegendBottom: number
  readonly bottomLegendHeight: number
  readonly legendPlacement: 'none' | 'top' | 'bottom' | 'side'
  readonly legendShouldScroll: boolean
  readonly xLabels: Record<string, unknown>[]
  readonly hasTopYAxisName: boolean
  readonly minGridTop: number
  readonly minGridBottom: number
  readonly effectiveSliderHeight: number | undefined
}

function computeChartLayoutMetrics(
  authorOption: SanitizedChartOption,
  ctx: ChartLayoutContext,
): ComputedLayoutMetrics {
  const containerWidth = Math.max(240, Math.round(ctx.containerWidth ?? 660))
  const chartHeight = Math.max(140, Math.round(ctx.chartHeight ?? 340))
  const isShortChart = chartHeight <= 220
  const usableWidth = Math.max(200, containerWidth - 28)

  // 1. Measure title + subtext vertical height
  let titleHeight = 0
  const titles = asArray(authorOption.title).filter((t): t is Record<string, unknown> => isObj(t))
  for (const t of titles) {
    if (t.show === false) continue
    const topCoord = t.top
    const isBottomTitle = t.bottom !== undefined || topCoord === 'bottom'
    if (isBottomTitle) continue
    const text = typeof t.text === 'string' ? t.text : ''
    const subtext = typeof t.subtext === 'string' ? t.subtext : ''
    if (!text && !subtext) continue
    const textLines = text ? Math.max(1, Math.ceil(estimateTextWidthPx(text, 14) / usableWidth)) : 0
    const subLines = subtext ? Math.max(1, Math.ceil(estimateTextWidthPx(subtext, 12) / usableWidth)) : 0
    const topOffset = typeof topCoord === 'number' ? Math.max(0, topCoord) : isShortChart ? 0 : 2
    const lineH = isShortChart ? 18 : 22
    const subLineH = isShortChart ? 14 : 17
    const h = topOffset + textLines * lineH + (subLines > 0 ? (isShortChart ? 2 : 6) + subLines * subLineH : 0) + (isShortChart ? 2 : 6)
    if (h > titleHeight) titleHeight = h
  }

  // 2. Inspect slider dataZoom (both explicit type:'slider' and omitted type default)
  const slider = inspectSliderZoom(authorOption, isShortChart)

  // 3. Inspect legend placement & width
  const legends = asArray(authorOption.legend).filter((l): l is Record<string, unknown> => isObj(l))
  const firstLegend = legends.find((l) => l.show !== false)
  let legendPlacement: 'none' | 'top' | 'bottom' | 'side' = 'none'
  let topLegendHeight = 0
  let bottomLegendHeight = 0
  let legendShouldScroll = false

  if (firstLegend) {
    const orient = firstLegend.orient === 'vertical' ? 'vertical' : 'horizontal'
    const labels = extractLegendLabels(authorOption, firstLegend)
    const estimatedTotalWidth = labels.reduce(
      (sum, label) => sum + estimateTextWidthPx(label, 12) + 38,
      0,
    )

    if (orient === 'vertical' && (firstLegend.left !== undefined || firstLegend.right !== undefined)) {
      legendPlacement = 'side'
    } else if (firstLegend.top !== undefined && firstLegend.bottom === undefined) {
      legendPlacement = 'top'
    } else if (firstLegend.bottom !== undefined) {
      legendPlacement = 'bottom'
    } else {
      // Author omitted both top and bottom: default to bottom so legend never collides with title or yAxis.name
      legendPlacement = 'bottom'
    }

    if (legendPlacement === 'top' || legendPlacement === 'bottom') {
      const estRows = Math.max(1, Math.ceil(estimatedTotalWidth / usableWidth))
      if (firstLegend.type === 'scroll' || estRows > 2 || (isShortChart && estRows > 1)) {
        legendShouldScroll = true
        const h = isShortChart ? 20 : 26
        if (legendPlacement === 'top') topLegendHeight = h
        else bottomLegendHeight = h
      } else {
        const h = estRows * (isShortChart ? 18 : 22) + (isShortChart ? 2 : 6)
        if (legendPlacement === 'top') topLegendHeight = h
        else bottomLegendHeight = h
      }
    }
  }

  // 4. Detect yAxis top name clearance
  const yAxes = asArray(authorOption.yAxis).filter((a): a is Record<string, unknown> => isObj(a))
  const hasTopYAxisName = yAxes.some(
    (a) =>
      typeof a.name === 'string' &&
      a.name.trim().length > 0 &&
      (a.nameLocation === undefined || a.nameLocation === 'end'),
  )

  // 5. Keep each axis independent, reserving room for the largest rotation.
  let xAxisRotate = 0
  const xLabels = asArray(authorOption.xAxis).map(axis => {
    if (!isObj(axis)) return {}
    const defaults = categoryLabelLayout(axis, usableWidth)
    const label = isObj(axis.axisLabel) ? axis.axisLabel : {}
    const rotation = label.rotate ?? defaults.rotate
    if (typeof rotation === 'number') xAxisRotate = Math.max(xAxisRotate, Math.abs(rotation))
    return defaults
  })
  const xAxisLabelExtraBottom = !xAxisRotate ? 0 : isShortChart ? 10 : xAxisRotate >= 25 ? 22 : 14

  const bottomSliderReserve = slider.hasBottomSlider
    ? slider.bottomSliderBottom + slider.bottomSliderHeight + 8
    : 0
  // When both a bottom slider and a bottom legend are present, stack legend cleanly above the slider
  const bottomLegendBottom = slider.hasBottomSlider ? bottomSliderReserve + 2 : 2
  const yNameExtra = hasTopYAxisName ? (isShortChart ? 16 : 26) : isShortChart ? 6 : 12
  const compactBias = ctx.density === 'compact' ? -4 : 0

  let topLegendTop = titleHeight > 0 ? titleHeight + (isShortChart ? 2 : 4) : 4
  let minGridTop = Math.max(
    16,
    titleHeight +
      (topLegendHeight > 0 ? topLegendHeight + (isShortChart ? 2 : 6) : 0) +
      slider.topSliderHeight +
      yNameExtra +
      compactBias,
  )
  let minGridBottom = Math.max(
    14,
    bottomSliderReserve +
      (bottomLegendHeight > 0 ? bottomLegendHeight + (isShortChart ? 4 : 10) : isShortChart ? 4 : 10) +
      xAxisLabelExtraBottom,
  )

  // Guarantee a minimum visible plot height so short charts (e.g. height=180 or Compact mode) never collapse bars!
  const minPlotHeight = Math.min(72, Math.max(44, Math.floor(chartHeight * 0.42)))
  const maxMarginBudget = Math.max(28, chartHeight - minPlotHeight)
  const totalMargin = minGridTop + minGridBottom

  if (totalMargin > maxMarginBudget) {
    const scale = maxMarginBudget / totalMargin
    minGridTop = Math.max(14, Math.floor(minGridTop * scale))
    minGridBottom = Math.max(14, Math.floor(maxMarginBudget - minGridTop))
    if (topLegendHeight > 0) {
      topLegendTop = Math.max(2, Math.min(topLegendTop, Math.max(2, minGridTop - topLegendHeight)))
    }
  }

  return {
    titleHeight,
    topLegendTop,
    topLegendHeight,
    bottomLegendBottom,
    bottomLegendHeight,
    legendPlacement,
    legendShouldScroll,
    xLabels,
    hasTopYAxisName,
    minGridTop,
    minGridBottom,
    effectiveSliderHeight: isShortChart && slider.hasBottomSlider ? 18 : undefined,
  }
}

function buildGridLayoutEntry(
  authorGrid: Record<string, unknown> | undefined,
  metrics: ComputedLayoutMetrics,
  chartHeight: number,
): Record<string, unknown> {
  const minPlotHeight = Math.min(72, Math.max(44, Math.floor(chartHeight * 0.42)))
  const maxMarginBudget = Math.max(28, chartHeight - minPlotHeight)

  if (!authorGrid) {
    return {
      left: 12,
      right: 16,
      top: metrics.minGridTop,
      bottom: metrics.minGridBottom,
      containLabel: true,
    }
  }

  const out: Record<string, unknown> = { ...authorGrid }
  if (out.containLabel === undefined) {
    out.containLabel = true
  }

  let top = typeof out.top === 'number' ? Math.max(out.top, metrics.minGridTop) : out.top === undefined ? metrics.minGridTop : out.top
  let bottom =
    typeof out.bottom === 'number'
      ? Math.max(out.bottom, metrics.minGridBottom)
      : out.bottom === undefined
        ? metrics.minGridBottom
        : out.bottom

  if (typeof top === 'number' && typeof bottom === 'number' && top + bottom > maxMarginBudget) {
    const scale = maxMarginBudget / (top + bottom)
    const scaledTop = Math.max(14, Math.floor(top * scale))
    const scaledBottom = Math.max(14, Math.floor(maxMarginBudget - scaledTop))
    top = scaledTop
    bottom = scaledBottom
  }

  out.top = top
  out.bottom = bottom
  return out
}

function applyResponsiveLayoutToOption(
  option: Record<string, unknown>,
  authorOption: SanitizedChartOption,
  ctx: ChartLayoutContext,
): void {
  const metrics = computeChartLayoutMetrics(authorOption, ctx)
  const chartHeight = Math.max(140, Math.round(ctx.chartHeight ?? 340))

  // Ensure title defaults to top: 2 when omitted so top calculation is deterministic
  if (option.title !== undefined) {
    for (const t of asArray(option.title)) {
      if (isObj(t) && t.top === undefined && t.bottom === undefined) {
        t.top = chartHeight <= 220 ? 0 : 2
      }
    }
  }

  // Position legends cleanly with zero title/subtitle/slider/axis overlap
  if (option.legend !== undefined) {
    for (const l of asArray(option.legend)) {
      if (!isObj(l) || l.show === false) continue
      if (metrics.legendPlacement === 'bottom' && l.bottom === undefined && l.top === undefined) {
        l.bottom = metrics.bottomLegendBottom
        if (l.left === undefined && l.right === undefined) {
          l.left = 'center'
        }
      } else if (metrics.legendPlacement === 'top') {
        if (typeof l.top === 'number') {
          l.top = Math.min(Math.max(l.top, metrics.topLegendTop), Math.max(4, metrics.minGridTop - 18))
        } else if (l.top === 'top') {
          l.top = metrics.topLegendTop
        }
      }
      if (metrics.legendShouldScroll && l.type === undefined) {
        l.type = 'scroll'
      }
    }
  }

  // Compress default slider height slightly on very short charts when author didn't specify an explicit height
  if (metrics.effectiveSliderHeight !== undefined && option.dataZoom !== undefined) {
    for (const z of asArray(option.dataZoom)) {
      if (isObj(z) && isSliderDataZoom(z) && z.height === undefined) {
        z.height = metrics.effectiveSliderHeight
        if (z.bottom === undefined && z.top === undefined) {
          z.bottom = 4
        }
      }
    }
  }

  // Guarantee non-overlapping cartesian grid padding (preserving BOTH object AND array topologies!) & readable xAxis labels
  if (hasCartesianSeries(authorOption)) {
    if (Array.isArray(option.grid)) {
      option.grid = option.grid.map((entry) =>
        isObj(entry) ? buildGridLayoutEntry(entry, metrics, chartHeight) : buildGridLayoutEntry(undefined, metrics, chartHeight),
      )
    } else if (isObj(option.grid)) {
      option.grid = buildGridLayoutEntry(option.grid, metrics, chartHeight)
    } else {
      option.grid = buildGridLayoutEntry(undefined, metrics, chartHeight)
    }

    asArray(option.xAxis).forEach((axis, index) => {
      if (isObj(axis) && isObj(axis.axisLabel)) Object.assign(axis.axisLabel, metrics.xLabels[index])
    })
  }

  // Ensure pie charts clear titles/subtitles and bottom legends
  if (hasPieSeries(authorOption) && Array.isArray(option.series)) {
    const topReserve = metrics.titleHeight + metrics.topLegendHeight
    const bottomReserve = metrics.bottomLegendHeight
    for (const s of option.series) {
      if (!isObj(s) || s.type !== 'pie') continue
      if (s.center === undefined && (topReserve > 0 || bottomReserve > 0)) {
        const shiftPct = Math.round(((topReserve - bottomReserve) / Math.max(160, chartHeight)) * 42)
        const centerY = Math.max(44, Math.min(62, 50 + shiftPct))
        s.center = ['50%', `${centerY}%`]
      }
      if (s.radius === undefined && (topReserve > 32 || bottomReserve > 24)) {
        s.radius = '58%'
      }
    }
  }
}

/**
 * Builds the complete initial option for a new or replaced chart specification,
 * layering DSH theme defaults and collision-free responsive layout cleanly underneath
 * explicit valid author options.
 */
export function buildInitialChartOption(
  authorOption: SanitizedChartOption,
  theme: DshTheme,
  layoutCtx: ChartLayoutContext = {},
): Record<string, unknown> {
  const option = deepClonePlain(authorOption)

  option.backgroundColor = 'transparent'
  option.textStyle = {
    color: theme.textPrimary,
    fontFamily: theme.fontSans,
    fontSize: Math.max(12, theme.fontSizePx - 1),
  }

  if (!Array.isArray(option.color)) {
    option.color = [...theme.chartPalette]
  }

  // Always configure non-HTML tooltip styling (defaulting to item/axis trigger if omitted)
  const authorTooltip = isObj(option.tooltip) ? option.tooltip : undefined
  const defaultTrigger = hasCartesianSeries(authorOption) ? 'axis' : 'item'
  option.tooltip = {
    trigger: typeof authorTooltip?.trigger === 'string' ? authorTooltip.trigger : defaultTrigger,
    ...(authorTooltip ?? {}),
    ...defaultTooltipStyle(theme, authorTooltip),
  }

  // Layer component theme styles matching author topology
  const mergeComponent = (
    orig: unknown,
    patch: Record<string, unknown> | Record<string, unknown>[] | undefined,
  ): unknown => {
    if (patch === undefined) return orig
    if (Array.isArray(orig) && Array.isArray(patch)) {
      return orig.map((item, i) => (isObj(item) ? { ...item, ...patch[i] } : item))
    }
    if (isObj(orig) && isObj(patch)) {
      return { ...orig, ...patch }
    }
    return orig
  }

  if (option.title !== undefined) {
    option.title = mergeComponent(option.title, mapSingleOrArray(option.title, (t) => patchTitleItem(t, theme)))
  }
  if (option.legend !== undefined) {
    option.legend = mergeComponent(option.legend, mapSingleOrArray(option.legend, (l) => patchLegendItem(l, theme)))
  }
  if (option.xAxis !== undefined) {
    option.xAxis = mergeComponent(option.xAxis, mapSingleOrArray(option.xAxis, (a) => patchAxisItem(a, theme)))
  }
  if (option.yAxis !== undefined) {
    option.yAxis = mergeComponent(option.yAxis, mapSingleOrArray(option.yAxis, (a) => patchAxisItem(a, theme)))
  }
  if (Array.isArray(option.series)) {
    for (const series of option.series) {
      if (isObj(series) && series.type === 'bar' && series.barWidth === undefined && series.barMaxWidth === undefined) {
        series.barMaxWidth = 64
      }
    }
  }
  const zoom = chartZoom(option)
  if (zoom !== undefined) {
    option.dataZoom = mergeComponent(zoom, mapSingleOrArray(zoom, z => patchDataZoomItem(z, theme)))
  }

  // Apply collision-free responsive layout (title/legend/slider/grid/xAxis/pie clearance)
  applyResponsiveLayoutToOption(option, authorOption, layoutCtx)

  return option
}

/**
 * Builds a layout-only responsive patch for an already-mounted ECharts instance when container
 * width, height, or density changes. Preserves `dataZoom.start/end` and `legend.selected` in place,
 * and clears previously added label rotation/truncation when the pane widens back out.
 */
export function buildChartLayoutPatch(
  authorOption: SanitizedChartOption,
  layoutCtx: ChartLayoutContext,
): Record<string, unknown> {
  const metrics = computeChartLayoutMetrics(authorOption, layoutCtx)
  const chartHeight = Math.max(140, Math.round(layoutCtx.chartHeight ?? 340))
  const patch: Record<string, unknown> = {}

  if (authorOption.legend !== undefined) {
    const legendPatch = mapSingleOrArray(authorOption.legend, (orig) => {
      if (orig.show === false) return {}
      const out: Record<string, unknown> = {}
      if (metrics.legendPlacement === 'bottom' && orig.bottom === undefined && orig.top === undefined) {
        out.bottom = metrics.bottomLegendBottom
        if (orig.left === undefined && orig.right === undefined) out.left = 'center'
      } else if (metrics.legendPlacement === 'top') {
        if (typeof orig.top === 'number') {
          out.top = Math.min(Math.max(orig.top, metrics.topLegendTop), Math.max(4, metrics.minGridTop - 18))
        } else if (orig.top === 'top') {
          out.top = metrics.topLegendTop
        }
      }
      if (orig.type === undefined) {
        out.type = metrics.legendShouldScroll ? 'scroll' : 'plain'
      }
      return out
    })
    if (legendPatch !== undefined) patch.legend = legendPatch
  }

  if (hasCartesianSeries(authorOption)) {
    if (Array.isArray(authorOption.grid)) {
      patch.grid = authorOption.grid.map((entry) =>
        isObj(entry)
          ? buildGridLayoutEntry(deepClonePlain(entry), metrics, chartHeight)
          : buildGridLayoutEntry(undefined, metrics, chartHeight),
      )
    } else if (isObj(authorOption.grid)) {
      patch.grid = buildGridLayoutEntry(deepClonePlain(authorOption.grid), metrics, chartHeight)
    } else {
      patch.grid = buildGridLayoutEntry(undefined, metrics, chartHeight)
    }

    const xAxisPatch = mapSingleOrArray(authorOption.xAxis, (_, index) => {
      const defaults = metrics.xLabels[index]
      return defaults && Object.keys(defaults).length ? { axisLabel: defaults } : {}
    })
    if (xAxisPatch !== undefined) patch.xAxis = xAxisPatch
  }

  if (hasPieSeries(authorOption) && Array.isArray(authorOption.series)) {
    const topReserve = metrics.titleHeight + metrics.topLegendHeight
    const bottomReserve = metrics.bottomLegendHeight
    const seriesPatches = authorOption.series.map((s) => {
      if (!isObj(s) || s.type !== 'pie') return {}
      const out: Record<string, unknown> = {}
      if (s.center === undefined) {
        const shiftPct = Math.round(((topReserve - bottomReserve) / Math.max(160, chartHeight)) * 42)
        const centerY = Math.max(44, Math.min(62, 50 + shiftPct))
        out.center = ['50%', `${centerY}%`]
      }
      if (s.radius === undefined) {
        out.radius = topReserve > 32 || bottomReserve > 24 ? '58%' : '68%'
      }
      return out
    })
    if (seriesPatches.some((p) => Object.keys(p).length > 0)) {
      patch.series = seriesPatches
    }
  }

  return patch
}

/**
 * Builds a minimal, topology-matched theme patch for an already-mounted ECharts instance.
 * Applied via `chart.setOption(patch, { notMerge: false })` so user `dataZoom` bounds
 * and `legend.selected` toggles survive Light <-> Dark theme transitions untouched.
 */
export function buildChartThemePatch(
  authorOption: SanitizedChartOption,
  theme: DshTheme,
): Record<string, unknown> {
  const patch: Record<string, unknown> = {
    textStyle: {
      color: theme.textPrimary,
      fontFamily: theme.fontSans,
      fontSize: Math.max(12, theme.fontSizePx - 1),
    },
    tooltip: defaultTooltipStyle(theme, isObj(authorOption.tooltip) ? authorOption.tooltip : undefined),
  }

  if (!Array.isArray(authorOption.color)) {
    patch.color = [...theme.chartPalette]
  }

  const titlePatch = mapSingleOrArray(authorOption.title, (t) => patchTitleItem(t, theme))
  if (titlePatch !== undefined) patch.title = titlePatch

  const legendPatch = mapSingleOrArray(authorOption.legend, (l) => patchLegendItem(l, theme))
  if (legendPatch !== undefined) patch.legend = legendPatch

  const xAxisPatch = mapSingleOrArray(authorOption.xAxis, (a) => patchAxisItem(a, theme))
  if (xAxisPatch !== undefined) patch.xAxis = xAxisPatch

  const yAxisPatch = mapSingleOrArray(authorOption.yAxis, (a) => patchAxisItem(a, theme))
  if (yAxisPatch !== undefined) patch.yAxis = yAxisPatch

  const zoomPatch = mapSingleOrArray(chartZoom(authorOption), (z) => patchDataZoomItem(z, theme))
  if (zoomPatch !== undefined) patch.dataZoom = zoomPatch

  return patch
}
