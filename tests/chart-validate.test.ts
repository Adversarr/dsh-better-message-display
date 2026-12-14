import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import {
  buildChartLayoutPatch,
  buildChartThemePatch,
  buildInitialChartOption,
  inlineChartMaxWidth,
} from '../src/client/chart/theme.ts'
import {
  MAX_CHART_BYTES,
  MAX_CHART_DATA_ITEMS,
  MAX_CHART_DEPTH,
  MAX_CHART_SERIES,
  validateChartSpec,
} from '../src/client/chart/validate.ts'
import type { DshTheme } from '../src/client/theme.ts'

const ROOT = resolve(import.meta.dirname, '..')

function extractFenceFromExample(relativePath: string, lang: string): string {
  const md = readFileSync(resolve(ROOT, relativePath), 'utf8')
  const re = new RegExp('```' + lang + '\\n([\\s\\S]*?)\\n```')
  const match = re.exec(md)
  if (!match) throw new Error(`Could not find \`\`\`${lang} fence in ${relativePath}`)
  return match[1]
}

const LIGHT_THEME: DshTheme = {
  mode: 'light',
  bgBase: '#ffffff',
  bgSurface: '#fafafa',
  bgToolbar: '#f5f6f7',
  border: 'rgba(0, 0, 0, 0.12)',
  borderStrong: 'rgba(0, 0, 0, 0.2)',
  textPrimary: '#0f1115',
  textSecondary: '#43454a',
  textMuted: '#61666b',
  accent: '#4176e6',
  errorBg: '#fef2f2',
  errorBorder: '#ef4444',
  errorText: '#991b1b',
  fontSans: 'Inter, sans-serif',
  fontMono: 'monospace',
  fontSizePx: 14,
  chartPalette: ['#4176e6', '#16a34a', '#d97706'],
}

const DARK_THEME: DshTheme = {
  ...LIGHT_THEME,
  mode: 'dark',
  bgBase: '#151517',
  bgSurface: '#1b1b1c',
  bgToolbar: '#232324',
  textPrimary: '#f3f4f6',
  textSecondary: '#d1d5db',
  textMuted: '#9ca3af',
  accent: '#7aaaff',
  chartPalette: ['#7aaaff', '#4ed17e', '#f7ad31'],
}

describe('validateChartSpec (CHT-1 affirmative validation & limits)', () => {
  it('accepts the repository examples/charts.md bar chart verbatim and forces richText tooltip', () => {
    const code = extractFenceFromExample('examples/charts.md', 'chart')
    const res = validateChartSpec(code)
    expect(res.ok).toBe(true)
    if (!res.ok) return
    expect(res.summary.seriesCount).toBe(1)
    expect(res.summary.totalDataItems).toBe(3)
    expect(res.summary.titleText).toBe('Example request latency by stage')
    expect((res.option.tooltip as Record<string, unknown>).renderMode).toBe('richText')
    expect((res.option.tooltip as Record<string, unknown>).confine).toBe(true)
    expect((res.option.tooltip as Record<string, unknown>).formatter).toBe('{b}: {c} ms')
  })

  it('accepts a two-series line chart with legend + dataZoom and a pie chart, allowing => in normal titles', () => {
    const lineSpec = JSON.stringify({
      title: { text: 'Throughput => latency tradeoff' },
      tooltip: { trigger: 'axis' },
      legend: { data: ['P50', 'P95'] },
      dataZoom: [{ type: 'inside', start: 0, end: 100 }, { type: 'slider', start: 0, end: 100 }],
      xAxis: { type: 'category', data: ['T1', 'T2', 'T3', 'T4'] },
      yAxis: [{ type: 'value', name: 'ms' }, { type: 'value', name: 'req/s' }],
      series: [
        { name: 'P50', type: 'line', smooth: true, data: [12, 14, 13, 15] },
        { name: 'P95', type: 'line', yAxisIndex: 1, data: [42, 48, 45, 51] },
      ],
    })
    expect(validateChartSpec(lineSpec).ok).toBe(true)

    const pieSpec = JSON.stringify({
      title: { text: 'Error budget split' },
      tooltip: { trigger: 'item', formatter: '{b}: {c} ({d}%)' },
      legend: { bottom: 0 },
      series: [
        {
          name: 'Share',
          type: 'pie',
          radius: ['40%', '70%'],
          data: [
            { name: 'Read', value: 15 },
            { name: 'Transform', value: 25 },
            { name: 'Render', value: 60 },
          ],
        },
      ],
    })
    expect(validateChartSpec(pieSpec).ok).toBe(true)

    // Inert display text labels may include protocols, prose colons, and math/generics
    const engineeringLabelsSpec = JSON.stringify({
      title: { text: 'Backend latency over unix:// (Profile: web)' },
      xAxis: {
        type: 'category',
        data: ['http://localhost:3080', 'https://api.example.com', 'Metadata: v2', 'p<0.05'],
      },
      yAxis: { type: 'value', name: 'ms (Channel<Frame>)' },
      series: [{ name: 'HTTP: 200', type: 'bar', data: [12, 24, 18, 9] }],
    })
    expect(validateChartSpec(engineeringLabelsSpec).ok).toBe(true)
  })

  it('independently rejects malformed, unsafe, prototype-polluting, CSS-URI, and HTML-tooltip inputs', () => {
    const adversarialCases: Array<[string, string]> = [
      ['malformed JSON', '{"series": [{"type": "bar", "data": [1, 2'],
      ['non-object root (array)', '[{"type":"bar","data":[1]}]'],
      ['__proto__ key', '{"__proto__":{"polluted":true},"series":[{"type":"bar","data":[1]}]}'],
      ['constructor key', '{"constructor":{"prototype":{}},"series":[{"type":"bar","data":[1]}]}'],
      ['prototype key', '{"title":{"prototype":"bad"},"series":[{"type":"bar","data":[1]}]}'],
      ['function string formatter', '{"tooltip":{"formatter":"function(p){return p.value}"},"series":[{"type":"bar","data":[1]}]}'],
      ['arrow string formatter', '{"tooltip":{"formatter":"(p) => p.value"},"series":[{"type":"bar","data":[1]}]}'],
      ['tooltip.renderMode html', '{"tooltip":{"renderMode":"html"},"series":[{"type":"bar","data":[1]}]}'],
      ['HTML markup in tooltip formatter', '{"tooltip":{"formatter":"<b>{b}</b>: <img src=x onerror=alert(1)>"},"series":[{"type":"bar","data":[1]}]}'],
      ['nested series tooltip html', '{"series":[{"type":"bar","data":[1],"tooltip":{"renderMode":"html"}}]}'],
      ['tooltip extraCssText', '{"tooltip":{"extraCssText":"background:url(http://127.0.0.1/x)"},"series":[{"type":"bar","data":[1]}]}'],
      ['remote URL in textStyle.fontFamily', '{"title":{"text":"Safe","textStyle":{"fontFamily":"url(http://127.0.0.1/font.woff)"}},"series":[{"type":"bar","data":[1]}]}'],
      ['image:// line symbol', '{"series":[{"type":"line","symbol":"image://http://127.0.0.1/x.png","data":[1,2]}]}'],
      ['image object color', '{"color":[{"image":"http://127.0.0.1/x.png"}],"series":[{"type":"bar","data":[1]}]}'],
      ['disallowed graphic top-level key', '{"graphic":[{"type":"image"}],"series":[{"type":"bar","data":[1]}]}'],
      ['disallowed toolbox top-level key', '{"toolbox":{"feature":{"saveAsImage":{}}},"series":[{"type":"bar","data":[1]}]}'],
      ['unsupported series type (map)', '{"series":[{"type":"map","data":[1]}]}'],
      ['missing series', '{"title":{"text":"Empty"}}'],
    ]

    for (const [label, json] of adversarialCases) {
      const res = validateChartSpec(json)
      expect(res.ok, `Expected rejection for: ${label}`).toBe(false)
    }
  })

  it('enforces exact below/at/above complexity limits with linear-time rejection', () => {
    // Data items limit: 1999 (ok), 2000 (ok), 2001 (reject)
    const makeDataSpec = (n: number) =>
      JSON.stringify({
        xAxis: { type: 'category', data: ['A'] },
        yAxis: { type: 'value' },
        series: [{ type: 'bar', data: Array.from({ length: n }, () => 1) }],
      })
    expect(validateChartSpec(makeDataSpec(MAX_CHART_DATA_ITEMS - 1)).ok).toBe(true)
    expect(validateChartSpec(makeDataSpec(MAX_CHART_DATA_ITEMS)).ok).toBe(true)
    expect(validateChartSpec(makeDataSpec(MAX_CHART_DATA_ITEMS + 1)).ok).toBe(false)

    // Series count limit: 12 (ok), 13 (reject)
    const makeSeriesSpec = (n: number) =>
      JSON.stringify({
        series: Array.from({ length: n }, (_, i) => ({ name: `S${i}`, type: 'bar', data: [1] })),
      })
    expect(validateChartSpec(makeSeriesSpec(MAX_CHART_SERIES)).ok).toBe(true)
    expect(validateChartSpec(makeSeriesSpec(MAX_CHART_SERIES + 1)).ok).toBe(false)

    // Byte cap: > 64 KiB rejected immediately
    const overBytes = JSON.stringify({
      title: { text: 'x'.repeat(MAX_CHART_BYTES) },
      series: [{ type: 'bar', data: [1] }],
    })
    expect(validateChartSpec(overBytes).ok).toBe(false)

    // Nesting depth cap (> MAX_CHART_DEPTH)
    let nested: unknown = 1
    for (let i = 0; i < MAX_CHART_DEPTH + 3; i++) nested = { a: nested }
    expect(validateChartSpec(JSON.stringify({ title: nested, series: [{ type: 'bar', data: [1] }] })).ok).toBe(false)

    // Adversarial performance test (< 50 ms)
    const start = performance.now()
    const badPerf = JSON.stringify({
      tooltip: { formatter: `${'a'.repeat(400)}<img src=x>` },
      series: [{ type: 'bar', data: [1] }],
    })
    const perfRes = validateChartSpec(badPerf)
    expect(perfRes.ok).toBe(false)
    expect(performance.now() - start).toBeLessThan(50)
  })
})

describe('Topology-aware ECharts theme builder & patcher (STR-2)', () => {
  it('patches every axis index, preserves author color overrides, omits axes on pie, and never replays zoom/legend state', () => {
    const multiAxisRes = validateChartSpec(
      JSON.stringify({
        color: ['#ff0000', '#00aa00'],
        title: { text: 'Dual axis' },
        legend: { data: ['A', 'B'], selected: { A: true, B: false } },
        dataZoom: [{ type: 'slider', start: 20, end: 80 }],
        xAxis: { type: 'category', data: ['Q1', 'Q2'] },
        yAxis: [
          { type: 'value', axisLabel: { color: '#ff0000' } },
          { type: 'value' },
        ],
        series: [
          { name: 'A', type: 'line', data: [1, 2] },
          { name: 'B', type: 'line', yAxisIndex: 1, data: [3, 4] },
        ],
      }),
    )
    expect(multiAxisRes.ok).toBe(true)
    if (!multiAxisRes.ok) return

    const initial = buildInitialChartOption(multiAxisRes.option, LIGHT_THEME)
    expect(initial.color).toEqual(['#ff0000', '#00aa00'])

    const darkPatch = buildChartThemePatch(multiAxisRes.option, DARK_THEME)
    // Author explicit palette is NOT overwritten by theme patch
    expect(darkPatch.color).toBeUndefined()
    // Dual yAxis array patched at both indices while preserving explicit axisLabel.color on index 0
    const yAxes = darkPatch.yAxis as Array<Record<string, Record<string, unknown>>>
    expect(Array.isArray(yAxes)).toBe(true)
    expect(yAxes).toHaveLength(2)
    expect(yAxes[0].axisLabel.color).toBe('#ff0000')
    expect(yAxes[1].axisLabel.color).toBe(DARK_THEME.textSecondary)
    // Legend patch NEVER replays `selected`
    expect((darkPatch.legend as Record<string, unknown>).selected).toBeUndefined()
    // DataZoom patch NEVER replays `start` / `end`
    const zoomPatch = (darkPatch.dataZoom as Array<Record<string, unknown>>)[0]
    expect(zoomPatch.start).toBeUndefined()
    expect(zoomPatch.end).toBeUndefined()
    // Tooltip keeps non-HTML richText mode
    expect((darkPatch.tooltip as Record<string, unknown>).renderMode).toBe('richText')

    // Axis-free pie chart NEVER gets synthetic xAxis/yAxis
    const pieRes = validateChartSpec(
      JSON.stringify({
        series: [{ type: 'pie', data: [{ name: 'A', value: 10 }] }],
      }),
    )
    expect(pieRes.ok).toBe(true)
    if (!pieRes.ok) return
    const piePatch = buildChartThemePatch(pieRes.option, DARK_THEME)
    expect(piePatch.xAxis).toBeUndefined()
    expect(piePatch.yAxis).toBeUndefined()
  })

  it('accepts safe axis options (minInterval, alignTicks, axisLabel.overflow) and auto-prevents title/legend/axis collisions', () => {
    const res = validateChartSpec(
      JSON.stringify({
        title: { text: 'Eden 14B QAD 训练在 80GB 显存上的每卡常驻显存拆解 (GiB)' },
        legend: {},
        xAxis: {
          type: 'category',
          data: [
            'nvdec (PyAV)',
            'preprocess',
            'encode',
            'DiT Compute',
            'decode (LightTAE)',
            'commit',
            'encode_media (重叠)',
          ],
          axisLabel: { overflow: 'truncate', width: 96, hideOverlap: false },
        },
        yAxis: { type: 'value', name: 'GiB / Rank', minInterval: 1, maxInterval: 50, alignTicks: true },
        series: [
          { name: 'Student 状态', type: 'bar', data: [25, 25, 25, 4, 2, 1, 1] },
          { name: 'Teacher 权重', type: 'bar', data: [26, 3, 0, 2, 1, 1, 1] },
          { name: 'Teacher+Student KV 缓存', type: 'bar', data: [26, 26, 13, 26, 10, 5, 5] },
        ],
      }),
    )
    expect(res.ok).toBe(true)
    if (!res.ok) return

    const opt = buildInitialChartOption(res.option, DARK_THEME, { containerWidth: 640, chartHeight: 340 })
    const legend = opt.legend as Record<string, unknown>
    const grid = opt.grid as Record<string, unknown>
    const xAxis = opt.xAxis as Record<string, Record<string, unknown>>

    // Legend with omitted top/bottom automatically defaults to bottom (zero title collision!)
    expect(legend.bottom).toBeDefined()
    expect(legend.top).toBeUndefined()
    // Grid reserves ample top space for title + yAxis name and bottom space for legend + xAxis labels
    expect(grid.top as number).toBeGreaterThanOrEqual(52)
    expect(grid.bottom as number).toBeGreaterThanOrEqual(42)
    // Tick sampling is independent of explicit overflow and width.
    expect(xAxis.axisLabel).toMatchObject({ interval: 'auto', width: 96, overflow: 'truncate', hideOverlap: false })

    // Explicit top legend is pushed safely below title + subtitle, and grid.top clears both + yAxis name
    const topLegendRes = validateChartSpec(
      JSON.stringify({
        title: { text: 'Title', subtext: 'Subtitle detail' },
        legend: { top: 0 },
        xAxis: { type: 'category', data: ['A', 'B'] },
        yAxis: { type: 'value', name: 'ms' },
        series: [
          { name: 'Turn 0 (Cold Eager, wall 758.9ms)', type: 'bar', data: [10, 20] },
          { name: 'Turns 2-5 (Eager KV Fill, wall 446.7ms)', type: 'bar', data: [15, 25] },
          { name: 'Turns 6-13 (CUDA Graph, wall 288.1ms)', type: 'bar', data: [5, 12] },
        ],
      }),
    )
    expect(topLegendRes.ok).toBe(true)
    if (!topLegendRes.ok) return
    const topOpt = buildInitialChartOption(topLegendRes.option, DARK_THEME, { containerWidth: 640 })
    expect((topOpt.legend as Record<string, unknown>).top as number).toBeGreaterThanOrEqual(50)
    expect((topOpt.grid as Record<string, unknown>).top as number).toBeGreaterThanOrEqual(100)
  })

  it('Review regressions: short 180px chart reserves plot height, array grid is preserved, default dataZoom clears legend, and resize layout patch rotates/unrotates labels cleanly', () => {
    // 1. Short 180px chart with title+subtext+top legend+named yAxis+7 categories+slider NEVER collapses plot height
    const shortRes = validateChartSpec(
      JSON.stringify({
        title: { text: 'Chart Three', subtext: 'Countdown' },
        legend: { top: 0 },
        xAxis: {
          type: 'category',
          data: ['Loading 1', 'Loading 2', 'Loading 3', 'Loading 4', 'Loading 5', 'Loading 6', 'Loading 7'],
        },
        yAxis: { type: 'value', name: 'Speed' },
        dataZoom: [{ type: 'slider', start: 0, end: 100 }],
        series: [{ name: 'Cars', type: 'bar', data: [1, 2, 3, 4, 5, 6, 7] }],
      }),
    )
    expect(shortRes.ok).toBe(true)
    if (!shortRes.ok) return
    const shortOpt = buildInitialChartOption(shortRes.option, LIGHT_THEME, {
      containerWidth: 360,
      chartHeight: 180,
    })
    const shortGrid = shortOpt.grid as Record<string, number>
    expect(shortGrid.top + shortGrid.bottom).toBeLessThanOrEqual(180 - 72)

    // 2. Array-form grid preserves exact topology & custom author fields
    const arrGridRes = validateChartSpec(
      JSON.stringify({
        grid: [{ left: 82, show: true, backgroundColor: '#f3f3f3' }],
        xAxis: { type: 'category', data: ['A', 'B'] },
        yAxis: { type: 'value' },
        series: [{ type: 'bar', data: [1, 2] }],
      }),
    )
    expect(arrGridRes.ok).toBe(true)
    if (!arrGridRes.ok) return
    const arrInitial = buildInitialChartOption(arrGridRes.option, LIGHT_THEME, { containerWidth: 500 })
    expect(Array.isArray(arrInitial.grid)).toBe(true)
    const arrEntry = (arrInitial.grid as Array<Record<string, unknown>>)[0]!
    expect(arrEntry.left).toBe(82)
    expect(arrEntry.show).toBe(true)
    expect(arrEntry.backgroundColor).toBe('#f3f3f3')

    const arrPatch = buildChartLayoutPatch(arrGridRes.option, { containerWidth: 360, chartHeight: 260 })
    expect(Array.isArray(arrPatch.grid)).toBe(true)
    expect((arrPatch.grid as Array<Record<string, unknown>>)[0]!.left).toBe(82)

    // 3. Default dataZoom (omitted type -> ECharts slider) reserves clearance below legend
    const defaultZoomRes = validateChartSpec(
      JSON.stringify({
        legend: {},
        xAxis: { type: 'category', data: ['A', 'B', 'C'] },
        yAxis: { type: 'value' },
        dataZoom: { start: 0, end: 100 },
        series: [{ name: 'Cars', type: 'bar', data: [1, 2, 3] }],
      }),
    )
    expect(defaultZoomRes.ok).toBe(true)
    if (!defaultZoomRes.ok) return
    const dzOpt = buildInitialChartOption(defaultZoomRes.option, LIGHT_THEME, {
      containerWidth: 500,
      chartHeight: 340,
    })
    expect((dzOpt.legend as Record<string, number>).bottom).toBeGreaterThanOrEqual(40)
    expect((dzOpt.grid as Record<string, number>).bottom).toBeGreaterThanOrEqual(72)

    // 4. Resize layout patch rotates labels when shrinking 1000 -> 360 and clears rotation when widening 360 -> 1000
    const resizeRes = validateChartSpec(
      JSON.stringify({
        legend: { selected: { Cars: true } },
        dataZoom: [{ type: 'slider', start: 10, end: 90 }],
        xAxis: {
          type: 'category',
          data: ['Loading 1', 'Loading 2', 'Loading 3', 'Loading 4', 'Loading 5', 'Loading 6', 'Loading 7'],
        },
        yAxis: { type: 'value' },
        series: [{ name: 'Cars', type: 'bar', data: [1, 2, 3, 4, 5, 6, 7] }],
      }),
    )
    expect(resizeRes.ok).toBe(true)
    if (!resizeRes.ok) return

    const narrowPatch = buildChartLayoutPatch(resizeRes.option, { containerWidth: 360, chartHeight: 340 })
    expect((narrowPatch.xAxis as Record<string, Record<string, unknown>>).axisLabel.rotate).toBeGreaterThan(0)
    expect((narrowPatch.xAxis as Record<string, Record<string, unknown>>).axisLabel).toMatchObject({
      interval: 'auto', overflow: 'none', width: null,
    })
    // Must NEVER replay legend.selected or dataZoom.start/end
    expect((narrowPatch.legend as Record<string, unknown>).selected).toBeUndefined()
    expect(narrowPatch.dataZoom).toBeUndefined()

    const widePatch = buildChartLayoutPatch(resizeRes.option, { containerWidth: 1000, chartHeight: 340 })
    expect((widePatch.xAxis as Record<string, Record<string, unknown>>).axisLabel.rotate).toBe(0)
    expect((widePatch.xAxis as Record<string, Record<string, unknown>>).axisLabel.overflow).toBe('none')
  })

  it('CHT-1 centers sparse charts and respects explicit geometry and bar width options', () => {
    const data = [15, 25, 60]
    const spec = { series: [{ type: 'bar', data }] }
    expect(inlineChartMaxWidth(spec)).toBe(560)
    expect(inlineChartMaxWidth({ series: [{ type: 'pie', data }] })).toBe(560)
    expect(inlineChartMaxWidth({ ...spec, grid: { left: 80 } })).toBeUndefined()
    expect(inlineChartMaxWidth({ series: [...spec.series, ...spec.series] })).toBeUndefined()
    expect(buildInitialChartOption(spec, LIGHT_THEME).series).toMatchObject([{ barMaxWidth: 64 }])
    expect(spec.series[0]).not.toHaveProperty('barMaxWidth')
    const series = [{ type: 'bar', data, barWidth: 72 }, { type: 'bar', data, barMaxWidth: 32 }]
    expect(buildInitialChartOption({ series }, LIGHT_THEME).series).toEqual(series)
  })

  it('CHT-1 + STR-2 samples crowded ticks without truncating category suffixes or rewriting other axes', () => {
    const data = Array.from({ length: 12 }, (_, i) => 'Category ' + (i + 1))
    const authored = { interval: 0, rotate: -45, width: 96, overflow: 'break' }
    const spec = {
      xAxis: [{ type: 'category', data }, { type: 'category', data, axisLabel: authored }],
      series: [{ type: 'bar', data: data.map((_, i) => i) }],
    }
    const narrow = { containerWidth: 348 }
    const initial = buildInitialChartOption(spec, LIGHT_THEME, narrow)
    const axisLabel = { interval: 'auto', overflow: 'none', width: null, rotate: 0 }
    expect(initial.xAxis).toMatchObject([{ axisLabel }, { axisLabel: authored }])
    expect(initial.series).toMatchObject([{ data: spec.series[0].data }])
    expect(buildChartLayoutPatch(spec, narrow).xAxis).toEqual([{ axisLabel }, {}])
    expect(buildChartLayoutPatch(spec, { containerWidth: 1100 }).xAxis)
      .toMatchObject([{ axisLabel: { interval: 0 } }, {}])
    expect(inlineChartMaxWidth(spec)).toBeUndefined()
  })

  it('CHT-1 keeps both automatic slider handles inside the SVG', async () => {
    const { init } = await import('echarts')
    const chart = init(null, undefined, { renderer: 'svg', ssr: true, width: 348, height: 340 })
    try {
      const data = Array.from({ length: 24 }, (_, i) => i)
      const spec = { xAxis: { type: 'category', data }, yAxis: { type: 'value' }, series: [{ type: 'line', data }] }
      chart.setOption(buildInitialChartOption(spec, LIGHT_THEME, { containerWidth: 348, chartHeight: 340 }))
      const handles = chart.getZr().storage.getDisplayList(true).filter(el => el.cursor === 'ew-resize')
      expect(handles).toHaveLength(2)
      for (const handle of handles) {
        const bounds = handle.getBoundingRect().clone()
        bounds.applyTransform(handle.getComputedTransform())
        expect(bounds.y + bounds.height).toBeLessThanOrEqual(chart.getHeight())
      }
    } finally {
      chart.dispose()
    }
  })

  it('CHT-1 leaves authored bottom legends and titles clear of automatic sliders', () => {
    const data = Array.from({ length: 24 }, (_, i) => i)
    const spec = { xAxis: { type: 'category', data }, yAxis: { type: 'value' }, series: [{ type: 'bar', data }] }
    for (const placement of [
      { legend: { bottom: 0 } },
      { title: [{ text: 'Overview' }, { text: 'Units', bottom: '2%' }] },
      { legend: [{ top: 'bottom' }] },
      { title: { text: 'Overview', top: 'bottom' } },
    ]) {
      const authored = { ...spec, ...placement }
      expect(buildInitialChartOption(authored, LIGHT_THEME).dataZoom).toBeUndefined()
      expect(buildChartThemePatch(authored, DARK_THEME).dataZoom).toBeUndefined()
      const dataZoom = { type: 'slider', bottom: 48, start: 25, end: 75 }
      expect(buildInitialChartOption({ ...authored, dataZoom }, LIGHT_THEME).dataZoom).toMatchObject(dataZoom)
    }
    const hidden = { ...spec, legend: { show: false, bottom: 0 } }
    expect(buildInitialChartOption(hidden, LIGHT_THEME).dataZoom).toHaveProperty('type', 'slider')
  })

  it('CHT-1 + STR-2 keeps a full-range slider on dense category plots without replaying zoom', () => {
    const makeSpec = (count: number) => ({
      xAxis: { type: 'category', data: Array.from({ length: count }, (_, i) => String(i)) },
      series: [{ type: 'line', data: Array.from({ length: count }, (_, i) => i) }],
    })
    const spec = makeSpec(24)
    const opt = buildInitialChartOption(spec, LIGHT_THEME)
    expect(opt.dataZoom).toMatchObject({ type: 'slider', xAxisIndex: 0 })
    expect(opt.dataZoom).not.toHaveProperty('start')
    expect((opt.grid as Record<string, number>).bottom).toBeGreaterThan(24)
    expect(buildChartLayoutPatch(spec, { containerWidth: 360 }).dataZoom).toBeUndefined()
    const patch = buildChartThemePatch(spec, DARK_THEME)
    expect(patch.dataZoom).toHaveProperty('borderColor')
    expect(patch.dataZoom).not.toHaveProperty('start')
    expect(patch.dataZoom).not.toHaveProperty('end')
    expect(buildInitialChartOption(makeSpec(23), LIGHT_THEME).dataZoom).toBeUndefined()
    const dataZoom = [{ type: 'inside', start: 20, end: 40 }]
    expect(buildInitialChartOption({ ...spec, dataZoom }, LIGHT_THEME).dataZoom).toEqual(dataZoom)
  })
})
