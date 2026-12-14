// @vitest-environment jsdom
import { act, StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  CHART_STABLE_DELAY_MS,
  ChartBlock,
  stripJsonBoundaryWhitespace,
} from '../src/client/chart/ChartBlock.tsx'
import type { ChartEngineAdapter, ChartInstanceHandle } from '../src/client/chart/echarts-runtime.ts'
import { validateChartSpec } from '../src/client/chart/validate.ts'
import { EmbedHtmlBlock } from '../src/client/embed-html/EmbedHtmlBlock.tsx'
import { MERMAID_STABLE_DELAY_MS, MermaidBlock } from '../src/client/mermaid/MermaidBlock.tsx'
import type { MermaidRenderBackend } from '../src/client/mermaid/engine.ts'
import type { DshTheme } from '../src/client/theme.ts'

// Enable React 19 act() support in jsdom
;(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true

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

interface FakeChartState {
  initCount: number
  disposeCount: number
  resizeCount: number
  setOptionCalls: Array<{ option: Record<string, unknown>; notMerge?: boolean }>
  zoomStart: number
  zoomEnd: number
  legendSelected: Record<string, boolean>
  throwOnSetOption?: boolean
}

function createFakeChartEngine(state: FakeChartState): ChartEngineAdapter {
  return {
    init(): ChartInstanceHandle {
      state.initCount += 1
      return {
        setOption(option, opts) {
          state.setOptionCalls.push({ option, notMerge: opts?.notMerge })
          if (state.throwOnSetOption) {
            throw new Error('Simulated ECharts runtime error')
          }
          if (opts?.notMerge) {
            state.zoomStart = 0
            state.zoomEnd = 100
            state.legendSelected = { A: true, B: true }
          } else {
            const dz = Array.isArray(option.dataZoom) ? (option.dataZoom[0] as Record<string, unknown>) : undefined
            if (dz && (dz.start !== undefined || dz.end !== undefined)) {
              state.zoomStart = Number(dz.start)
              state.zoomEnd = Number(dz.end)
            }
          }
        },
        getOption() {
          return {
            dataZoom: [{ start: state.zoomStart, end: state.zoomEnd }],
            legend: [{ selected: { ...state.legendSelected } }],
          }
        },
        resize() {
          state.resizeCount += 1
        },
        renderToSVGString() {
          return '<svg xmlns="http://www.w3.org/2000/svg" width="400" height="300"><rect x="10" y="10" width="50" height="50" fill="#4176e6"/></svg>'
        },
        getWidth: () => 400,
        getHeight: () => 300,
        dispose() {
          state.disposeCount += 1
        },
      }
    },
  }
}

const VALID_CHART_JSON = JSON.stringify({
  title: { text: 'Latency' },
  tooltip: { trigger: 'axis' },
  legend: { data: ['A', 'B'] },
  dataZoom: [{ type: 'slider', start: 0, end: 100 }],
  xAxis: { type: 'category', data: ['T1', 'T2'] },
  yAxis: { type: 'value' },
  series: [
    { name: 'A', type: 'line', data: [10, 20] },
    { name: 'B', type: 'line', data: [30, 40] },
  ],
})

const VALID_CHART_JSON_2 = JSON.stringify({
  title: { text: 'Replaced Chart' },
  xAxis: { type: 'category', data: ['X1', 'X2'] },
  yAxis: { type: 'value' },
  series: [{ name: 'C', type: 'bar', data: [5, 8] }],
})

async function flushMicrotasks(): Promise<void> {
  await Promise.resolve()
  await Promise.resolve()
  await Promise.resolve()
}

describe('Streaming, identity, theme sync & failure containment (STR-1, STR-2, MER-1, CHT-1)', () => {
  let host: HTMLDivElement
  let root: ReturnType<typeof createRoot>

  beforeEach(() => {
    host = document.createElement('div')
    document.body.appendChild(host)
    root = createRoot(host)
  })

  afterEach(async () => {
    await act(async () => {
      root.unmount()
    })
    host.remove()
    vi.useRealTimers()
    vi.restoreAllMocks()
  })

  it('STR-1 + STR-2 (Chart): zero parses while receiving, early preview after 500ms, preserves zoom/legend across trailing newline, zero-char finalization, height meta, source toggle & theme switch', async () => {
    vi.useFakeTimers()
    const chartState: FakeChartState = {
      initCount: 0,
      disposeCount: 0,
      resizeCount: 0,
      setOptionCalls: [],
      zoomStart: 0,
      zoomEnd: 100,
      legendSelected: { A: true, B: true },
    }
    const engine = createFakeChartEngine(chartState)
    const validatorSpy = vi.fn(validateChartSpec)

    // 1. Streaming incomplete JSON -> ZERO validator or ECharts calls + height-clamped source box
    await act(async () => {
      root.render(
        <ChartBlock
          lang="chart"
          code='{"series": [{"type":'
          meta="height=100"
          streaming={true}
          engine={engine}
          validator={validatorSpy}
          themeOverride={LIGHT_THEME}
        />,
      )
    })
    expect(validatorSpy).toHaveBeenCalledTimes(0)
    expect(chartState.initCount).toBe(0)
    expect(host.textContent).toContain('Streaming chart')
    const streamingSource = host.querySelector('[data-bmd-source="true"]') as HTMLElement | null
    expect(streamingSource?.textContent).toContain('{"series"')
    expect(streamingSource?.getAttribute('data-bmd-source-clamped')).toBe('true')
    // Clamped height 100 -> 180 + 20px vertical padding = 200px
    expect(streamingSource?.style.height).toBe('200px')

    // 2. Complete JSON arrives while streaming -> still 0 calls before debounce expires
    await act(async () => {
      root.render(
        <ChartBlock
          lang="chart"
          code={VALID_CHART_JSON}
          meta="height=100"
          streaming={true}
          engine={engine}
          validator={validatorSpy}
          themeOverride={LIGHT_THEME}
        />,
      )
    })
    expect(validatorSpy).toHaveBeenCalledTimes(0)
    expect(chartState.initCount).toBe(0)

    // 3. Advance 500ms while STILL streaming -> early validated chart renders with immediate export controls
    await act(async () => {
      vi.advanceTimersByTime(CHART_STABLE_DELAY_MS)
    })
    expect(validatorSpy).toHaveBeenCalledTimes(1)
    expect(chartState.initCount).toBe(1)
    expect(chartState.setOptionCalls).toHaveLength(1)
    expect(chartState.setOptionCalls[0].notMerge).toBe(true)
    expect(host.querySelector('[data-bmd-chart-canvas]')).not.toBeNull()
    expect(host.textContent).not.toContain('ECharts SVG')
    expect(host.querySelector('[data-bmd-action="expand"]')).not.toBeNull()
    expect(host.querySelector('[data-bmd-action="export-svg"]')).not.toBeNull()
    expect(host.querySelector('[data-bmd-action="export-png"]')).not.toBeNull()
    expect(host.querySelector('[data-bmd-chart-viewport]')?.getAttribute('data-bmd-chart-height')).toBe('180')

    // Simulate user zooming chart & toggling legend B off DURING streaming
    chartState.zoomStart = 25
    chartState.zoomEnd = 75
    chartState.legendSelected.B = false

    // 4. Trailing newline added while streaming -> raw byte re-check runs, ECharts NOT reset, zoom/legend survive!
    await act(async () => {
      root.render(
        <ChartBlock
          lang="chart"
          code={`${VALID_CHART_JSON}\n`}
          meta="height=100"
          streaming={true}
          engine={engine}
          validator={validatorSpy}
          themeOverride={LIGHT_THEME}
        />,
      )
    })
    expect(chartState.initCount).toBe(1)
    expect(chartState.disposeCount).toBe(0)
    expect(chartState.setOptionCalls).toHaveLength(1)
    expect(chartState.zoomStart).toBe(25)
    expect(chartState.legendSelected.B).toBe(false)

    const validatorCallsBeforeSettle = validatorSpy.mock.calls.length

    // 5. Zero-char finalization (streaming: true -> false) -> 0 extra parses, 0 dispose, zoom survives
    await act(async () => {
      root.render(
        <ChartBlock
          lang="chart"
          code={`${VALID_CHART_JSON}\n`}
          meta="height=100"
          streaming={false}
          engine={engine}
          validator={validatorSpy}
          themeOverride={LIGHT_THEME}
        />,
      )
    })
    expect(validatorSpy).toHaveBeenCalledTimes(validatorCallsBeforeSettle)
    expect(chartState.initCount).toBe(1)
    expect(chartState.disposeCount).toBe(0)
    expect(chartState.setOptionCalls).toHaveLength(1)
    expect(host.querySelector('[data-bmd-chart-canvas]')).not.toBeNull()
    expect(host.querySelector('[data-bmd-block="chart"]')?.getAttribute('data-bmd-status')).toBe('neutral')
    expect(host.textContent).not.toContain('Preview')
    expect(chartState.zoomStart).toBe(25)

    // 6. Metadata-only height change (180 -> 720) -> updates responsive layout in-place and resizes without disposing or resetting zoom
    await act(async () => {
      root.render(
        <ChartBlock
          lang="chart"
          code={`${VALID_CHART_JSON}\n`}
          meta="height=900"
          streaming={false}
          engine={engine}
          validator={validatorSpy}
          themeOverride={LIGHT_THEME}
        />,
      )
    })
    expect(host.querySelector('[data-bmd-chart-viewport]')?.getAttribute('data-bmd-chart-height')).toBe('720')
    expect(chartState.disposeCount).toBe(0)
    expect(chartState.resizeCount).toBeGreaterThanOrEqual(1)
    expect(chartState.setOptionCalls).toHaveLength(2)
    expect(chartState.setOptionCalls[1].notMerge).toBe(false)
    expect(chartState.zoomStart).toBe(25)

    // 7. Toggle Source on/off -> chart stays mounted and zoom survives
    const toggleBtn = host.querySelector('[data-bmd-action="toggle-source"]') as HTMLButtonElement
    expect(toggleBtn.getAttribute('aria-pressed')).toBe('false')
    await act(async () => {
      toggleBtn.click()
    })
    expect(toggleBtn.getAttribute('aria-pressed')).toBe('true')
    expect(host.querySelector('[data-bmd-source="true"]')).not.toBeNull()
    expect(chartState.disposeCount).toBe(0)

    // 8. Light -> Dark theme toggle -> patches in-place (notMerge: false), preserves zoom & legend
    await act(async () => {
      root.render(
        <ChartBlock
          lang="chart"
          code={`${VALID_CHART_JSON}\n`}
          meta="height=900"
          streaming={false}
          engine={engine}
          validator={validatorSpy}
          themeOverride={DARK_THEME}
        />,
      )
    })
    expect(chartState.initCount).toBe(1)
    expect(chartState.disposeCount).toBe(0)
    expect(chartState.setOptionCalls).toHaveLength(3)
    expect(chartState.setOptionCalls[2].notMerge).toBe(false)
    expect(chartState.zoomStart).toBe(25)
    expect(chartState.zoomEnd).toBe(75)
    expect(chartState.legendSelected.B).toBe(false)

    // 9. Earlier-text replacement -> revalidates and applies notMerge: true cleanly
    await act(async () => {
      root.render(
        <ChartBlock
          lang="chart"
          code={VALID_CHART_JSON_2}
          meta="height=900"
          streaming={false}
          engine={engine}
          validator={validatorSpy}
          themeOverride={DARK_THEME}
        />,
      )
    })
    expect(chartState.setOptionCalls).toHaveLength(4)
    expect(chartState.setOptionCalls[3].notMerge).toBe(true)
    expect(chartState.zoomStart).toBe(0)
  })

  it('CHT-1 silent speculative failure while streaming reveals single final diagnostic without re-parsing, and runtime error recovers on valid replacement', async () => {
    vi.useFakeTimers()
    const chartState: FakeChartState = {
      initCount: 0,
      disposeCount: 0,
      resizeCount: 0,
      setOptionCalls: [],
      zoomStart: 0,
      zoomEnd: 100,
      legendSelected: {},
      throwOnSetOption: true,
    }
    const engine = createFakeChartEngine(chartState)
    const validatorSpy = vi.fn(validateChartSpec)

    // Part A: Invalid JSON ending in '}' stays silent while streaming, then reveals error on settle without re-parsing
    await act(async () => {
      root.render(
        <StrictMode>
          <ChartBlock
            lang="chart"
            code='{"series": [}'
            streaming={true}
            engine={engine}
            validator={validatorSpy}
            themeOverride={LIGHT_THEME}
          />
        </StrictMode>,
      )
    })
    await act(async () => {
      vi.advanceTimersByTime(CHART_STABLE_DELAY_MS)
    })
    expect(host.querySelector('[data-bmd-error="true"]')).toBeNull()
    expect(host.textContent).toContain('Streaming chart')
    const callsDuringSpeculation = validatorSpy.mock.calls.length
    expect(callsDuringSpeculation).toBeGreaterThanOrEqual(1)

    // Settle with unchanged invalid JSON -> reveals error with 0 extra validator calls
    await act(async () => {
      root.render(
        <StrictMode>
          <ChartBlock
            lang="chart"
            code='{"series": [}'
            streaming={false}
            engine={engine}
            validator={validatorSpy}
            themeOverride={LIGHT_THEME}
          />
        </StrictMode>,
      )
    })
    expect(validatorSpy.mock.calls.length).toBe(callsDuringSpeculation)
    expect(host.querySelector('[data-bmd-error="true"]')).not.toBeNull()

    // Part B: Runtime ECharts error on Chart A -> no auto-retry on same payload -> recovers cleanly on valid Chart B!
    await act(async () => {
      root.render(
        <StrictMode>
          <ChartBlock
            lang="chart"
            code={VALID_CHART_JSON}
            streaming={false}
            engine={engine}
            themeOverride={LIGHT_THEME}
          />
        </StrictMode>,
      )
    })
    expect(host.querySelector('[data-bmd-error="true"]')?.textContent).toContain('Simulated ECharts runtime error')
    expect(host.querySelector('[data-bmd-source="true"]')).not.toBeNull()
    const callsAfterFail = chartState.setOptionCalls.length

    // Re-render identical failing code -> MUST NOT auto-retry
    await act(async () => {
      root.render(
        <StrictMode>
          <ChartBlock
            lang="chart"
            code={VALID_CHART_JSON}
            streaming={false}
            engine={engine}
            themeOverride={LIGHT_THEME}
          />
        </StrictMode>,
      )
    })
    expect(chartState.setOptionCalls.length).toBe(callsAfterFail)

    // Recover when engine succeeds on a new valid chart payload (regression for missed container ref!)
    chartState.throwOnSetOption = false
    await act(async () => {
      root.render(
        <StrictMode>
          <ChartBlock
            lang="chart"
            code={VALID_CHART_JSON_2}
            streaming={false}
            engine={engine}
            themeOverride={LIGHT_THEME}
          />
        </StrictMode>,
      )
    })
    expect(host.querySelector('[data-bmd-error="true"]')).toBeNull()
    expect(host.querySelector('[data-bmd-chart-canvas="true"]')).not.toBeNull()
    expect(chartState.setOptionCalls.length).toBeGreaterThan(callsAfterFail)
  })

  it('STR-1 + MER-1 (Mermaid): early preview after 1.5s, stale-while-revalidate preserves SVG DOM node on append, zero-char finalization does not duplicate in-flight render, malformed final reveals single error', async () => {
    vi.useFakeTimers()
    const resolvers: Array<{ resolve: (svg: string) => void; reject: (err: Error) => void; source: string }> = []
    const renderSpy = vi.fn((source: string) => {
      return new Promise<string>((resolve, reject) => {
        resolvers.push({ resolve, reject, source })
      })
    })
    const backend: MermaidRenderBackend = { render: renderSpy }

    // 1. Streaming -> zero Mermaid calls before 1.5s + height-clamped source box (220px)
    await act(async () => {
      root.render(
        <MermaidBlock
          lang="mermaid"
          code={'flowchart LR\n  A[Start] --> B[Step 1]'}
          streaming={true}
          backend={backend}
          themeOverride={LIGHT_THEME}
        />,
      )
    })
    expect(renderSpy).toHaveBeenCalledTimes(0)
    expect(host.textContent).toContain('Streaming diagram')
    const streamSrc = host.querySelector('[data-bmd-source="true"]') as HTMLElement | null
    expect(streamSrc?.style.maxHeight).toBe('220px')

    // 2. Advance 1.5s while still streaming -> speculative preview enqueues & renders
    await act(async () => {
      vi.advanceTimersByTime(MERMAID_STABLE_DELAY_MS)
      await flushMicrotasks()
    })
    expect(renderSpy).toHaveBeenCalledTimes(1)

    await act(async () => {
      resolvers[0].resolve('<svg id="m1" xmlns="http://www.w3.org/2000/svg"><text>Preview 1</text></svg>')
      await flushMicrotasks()
    })
    const firstSvgNode = host.querySelector('[data-bmd-mermaid-viewport] svg')
    expect(firstSvgNode?.textContent).toContain('Preview 1')
    expect(host.querySelector('[data-bmd-block="mermaid"]')?.getAttribute('data-bmd-status')).toBe('neutral')
    expect(host.textContent).not.toContain('Mermaid SVG')

    // 3. Append more Mermaid lines while streaming -> preserves exact SVG DOM node with updating status!
    await act(async () => {
      root.render(
        <MermaidBlock
          lang="mermaid"
          code={'flowchart LR\n  A[Start] --> B[Step 1]\n  B --> C[Step 2]'}
          streaming={true}
          backend={backend}
          themeOverride={LIGHT_THEME}
        />,
      )
    })
    expect(host.querySelector('[data-bmd-mermaid-viewport] svg')).toBe(firstSvgNode)
    expect(host.querySelector('[data-bmd-mermaid-viewport]')?.getAttribute('data-bmd-mermaid-updating')).toBe('true')
    expect(host.textContent).toContain('Updating diagram preview')

    // 4. Advance 1.5s -> second render starts in-flight; then zero-char finalization arrives BEFORE it resolves!
    await act(async () => {
      vi.advanceTimersByTime(MERMAID_STABLE_DELAY_MS)
      await flushMicrotasks()
    })
    expect(renderSpy).toHaveBeenCalledTimes(2)

    await act(async () => {
      root.render(
        <MermaidBlock
          lang="mermaid"
          code={'flowchart LR\n  A[Start] --> B[Step 1]\n  B --> C[Step 2]'}
          streaming={false}
          backend={backend}
          themeOverride={LIGHT_THEME}
        />,
      )
      await flushMicrotasks()
    })
    // MUST NOT cancel and duplicate the matching in-flight backend call!
    expect(renderSpy).toHaveBeenCalledTimes(2)

    await act(async () => {
      resolvers[1].resolve('<svg id="m2" xmlns="http://www.w3.org/2000/svg"><text>Final Diagram</text></svg>')
      await flushMicrotasks()
    })
    expect(host.querySelector('[data-bmd-error="true"]')).toBeNull()
    expect(host.querySelector('[data-bmd-mermaid-viewport] svg')?.textContent).toContain('Final Diagram')
    expect(host.querySelector('[data-bmd-action="expand"]')).not.toBeNull()
    expect(host.querySelector('[data-bmd-action="export-svg"]')).not.toBeNull()
    expect(host.querySelector('[data-bmd-action="toggle-source"]')).not.toBeNull()
    expect(host.textContent).not.toContain('Preview')

    // 5. Toggle Source ON, switch theme -> showSource stays ON
    const srcBtn = host.querySelector('[data-bmd-action="toggle-source"]') as HTMLButtonElement
    await act(async () => {
      srcBtn.click()
    })
    expect(srcBtn.getAttribute('aria-pressed')).toBe('true')

    await act(async () => {
      root.render(
        <MermaidBlock
          lang="mermaid"
          code={'flowchart LR\n  A[Start] --> B[Step 1]\n  B --> C[Step 2]'}
          streaming={false}
          backend={backend}
          themeOverride={DARK_THEME}
        />,
      )
      await flushMicrotasks()
    })
    expect(renderSpy).toHaveBeenCalledTimes(3)
    await act(async () => {
      resolvers[2].resolve('<svg id="m3" xmlns="http://www.w3.org/2000/svg"><text>Final Dark</text></svg>')
      await flushMicrotasks()
    })
    expect(host.querySelector('[data-bmd-mermaid-viewport] svg')?.textContent).toContain('Final Dark')
    expect((host.querySelector('[data-bmd-action="toggle-source"]') as HTMLButtonElement).getAttribute('aria-pressed')).toBe('true')
  })

  it('MER-1 stale async rejection & silent speculative failure reveal single final diagnostic without re-render', async () => {
    vi.useFakeTimers()
    const resolvers: Array<{ resolve: (svg: string) => void; reject: (err: Error) => void; source: string }> = []
    const renderSpy = vi.fn((source: string) => {
      return new Promise<string>((resolve, reject) => {
        resolvers.push({ resolve, reject, source })
      })
    })
    const backend: MermaidRenderBackend = { render: renderSpy }

    // 1. Speculative render fails while streaming -> remains silent placeholder
    await act(async () => {
      root.render(
        <MermaidBlock
          lang="mermaid"
          code={'flowchart LR\n  A -->'}
          streaming={true}
          backend={backend}
          themeOverride={LIGHT_THEME}
        />,
      )
    })
    await act(async () => {
      vi.advanceTimersByTime(MERMAID_STABLE_DELAY_MS)
      await flushMicrotasks()
    })
    expect(renderSpy).toHaveBeenCalledTimes(1)

    await act(async () => {
      resolvers[0].reject(new Error('Parse error near arrow'))
      await flushMicrotasks()
    })
    expect(host.querySelector('[data-bmd-error="true"]')).toBeNull()
    expect(host.textContent).toContain('Streaming diagram')

    // 2. Zero-char finalization reveals retained error with ZERO duplicate backend render
    await act(async () => {
      root.render(
        <MermaidBlock
          lang="mermaid"
          code={'flowchart LR\n  A -->'}
          streaming={false}
          backend={backend}
          themeOverride={LIGHT_THEME}
        />,
      )
      await flushMicrotasks()
    })
    expect(renderSpy).toHaveBeenCalledTimes(1)
    expect(host.querySelector('[data-bmd-error="true"]')?.textContent).toContain('Parse error near arrow')
  })

  it('STR-2 duplicate identical blocks keep independent state and EmbedHtmlBlock clamps streaming source height without parsing', async () => {
    const state1: FakeChartState = {
      initCount: 0,
      disposeCount: 0,
      resizeCount: 0,
      setOptionCalls: [],
      zoomStart: 0,
      zoomEnd: 100,
      legendSelected: {},
    }
    const state2: FakeChartState = {
      initCount: 0,
      disposeCount: 0,
      resizeCount: 0,
      setOptionCalls: [],
      zoomStart: 0,
      zoomEnd: 100,
      legendSelected: {},
    }

    await act(async () => {
      root.render(
        <div>
          <ChartBlock lang="chart" code={VALID_CHART_JSON} streaming={false} engine={createFakeChartEngine(state1)} themeOverride={LIGHT_THEME} />
          <ChartBlock lang="chart" code={VALID_CHART_JSON} streaming={false} engine={createFakeChartEngine(state2)} themeOverride={LIGHT_THEME} />
          <EmbedHtmlBlock
            lang="embed-html"
            code="<!DOCTYPE html><html><body><div>Streaming HTML</div></body></html>"
            streaming={true}
            autoRunOverride={true}
            themeOverride={LIGHT_THEME}
          />
        </div>,
      )
    })

    const buttons = Array.from(host.querySelectorAll('[data-bmd-action="toggle-source"]')) as HTMLButtonElement[]
    expect(buttons).toHaveLength(2)
    await act(async () => {
      buttons[0].click()
    })
    expect(buttons[0].getAttribute('aria-pressed')).toBe('true')
    expect(buttons[1].getAttribute('aria-pressed')).toBe('false')

    // The source stays clamped until the auto-run stability timer expires.
    const embedBlock = host.querySelector('[data-bmd-block="embed-html"]')
    const embedSrc = embedBlock?.querySelector('[data-bmd-source="true"]') as HTMLElement | null
    expect(embedSrc?.style.maxHeight).toBe('220px')
    expect(host.querySelector('iframe')).toBeNull()
  })

  it('Review regressions: linear chart whitespace strip (65 KiB), split closing fence chart preservation, A(fail)->B->A retry, Mermaid indented append & zero-char settlement pending preview', async () => {
    vi.useFakeTimers()

    // 1. P1: Linear-time boundary whitespace stripping on 65 KiB chart with huge internal whitespace run
    const hugeWhitespaceChart = `  {"title":{"text":"${' '.repeat(64_000)}"},"series":[{"type":"pie","data":[1]}]}\n`
    const t0 = performance.now()
    const stripped = stripJsonBoundaryWhitespace(hugeWhitespaceChart)
    const elapsedMs = performance.now() - t0
    expect(stripped.startsWith('{')).toBe(true)
    expect(stripped.endsWith('}')).toBe(true)
    expect(elapsedMs).toBeLessThan(100)

    // 2. P2: Split closing fence (body -> body\n` -> body\n`` -> body -> settled) preserves chart instance
    const splitState: FakeChartState = {
      initCount: 0,
      disposeCount: 0,
      resizeCount: 0,
      setOptionCalls: [],
      zoomStart: 0,
      zoomEnd: 100,
      legendSelected: { A: true, B: true },
    }
    const splitEngine = createFakeChartEngine(splitState)
    const tickChar = '`'
    const splitSequence = [
      VALID_CHART_JSON,
      `${VALID_CHART_JSON}\n${tickChar}`,
      `${VALID_CHART_JSON}\n${tickChar.repeat(2)}`,
      VALID_CHART_JSON,
    ]
    await act(async () => {
      root.render(
        <ChartBlock
          lang="chart"
          code={splitSequence[0]!}
          streaming={true}
          engine={splitEngine}
          themeOverride={LIGHT_THEME}
        />,
      )
    })
    await act(async () => {
      vi.advanceTimersByTime(CHART_STABLE_DELAY_MS)
    })
    const originalCanvas = host.querySelector('[data-bmd-chart-canvas]')
    expect(originalCanvas).not.toBeNull()
    splitState.zoomStart = 30
    splitState.zoomEnd = 70

    for (const seqCode of splitSequence.slice(1)) {
      await act(async () => {
        root.render(
          <ChartBlock
            lang="chart"
            code={seqCode}
            streaming={true}
            engine={splitEngine}
            themeOverride={LIGHT_THEME}
          />,
        )
      })
      expect(host.querySelector('[data-bmd-chart-canvas]')).toBe(originalCanvas)
    }
    await act(async () => {
      root.render(
        <ChartBlock
          lang="chart"
          code={VALID_CHART_JSON}
          streaming={false}
          engine={splitEngine}
          themeOverride={LIGHT_THEME}
        />,
      )
    })
    expect(host.querySelector('[data-bmd-chart-canvas]')).toBe(originalCanvas)
    expect(splitState.initCount).toBe(1)
    expect(splitState.disposeCount).toBe(0)
    expect(splitState.zoomStart).toBe(30)

    // 3. P3: Transient runtime failure on A -> valid B -> returning to A retries and succeeds
    const retryState: FakeChartState = {
      initCount: 0,
      disposeCount: 0,
      resizeCount: 0,
      setOptionCalls: [],
      zoomStart: 0,
      zoomEnd: 100,
      legendSelected: {},
      throwOnSetOption: true,
    }
    const retryEngine = createFakeChartEngine(retryState)
    await act(async () => {
      root.render(
        <ChartBlock key="retry" sessionId="s-retry" lang="chart" code={VALID_CHART_JSON} streaming={false} engine={retryEngine} themeOverride={LIGHT_THEME} />,
      )
    })
    expect(host.querySelector('[data-bmd-error="true"]')).not.toBeNull()

    retryState.throwOnSetOption = false
    await act(async () => {
      root.render(
        <ChartBlock key="retry" sessionId="s-retry" lang="chart" code={VALID_CHART_JSON_2} streaming={false} engine={retryEngine} themeOverride={LIGHT_THEME} />,
      )
    })
    expect(host.querySelector('[data-bmd-chart-canvas]')).not.toBeNull()

    await act(async () => {
      root.render(
        <ChartBlock key="retry" sessionId="s-retry" lang="chart" code={VALID_CHART_JSON} streaming={false} engine={retryEngine} themeOverride={LIGHT_THEME} />,
      )
    })
    expect(host.querySelector('[data-bmd-error="true"]')).toBeNull()
    expect(host.querySelector('[data-bmd-chart-canvas]')).not.toBeNull()

    // 4. P2: Mermaid keeps indented preview on append AND retains preview across zero-char settlement while pending
    const resolvers: Array<{ resolve: (svg: string) => void }> = []
    const mmdSpy = vi.fn(
      () =>
        new Promise<string>((resolve) => {
          resolvers.push({ resolve })
        }),
    )
    const mmdBackend: MermaidRenderBackend = { render: mmdSpy }
    const indentedFirst = '  flowchart LR\n  A --> B'
    const indentedAppended = `${indentedFirst}\n  B --> C`

    await act(async () => {
      root.render(
        <MermaidBlock lang="mermaid" code={indentedFirst} streaming={true} backend={mmdBackend} themeOverride={LIGHT_THEME} />,
      )
    })
    await act(async () => {
      vi.advanceTimersByTime(MERMAID_STABLE_DELAY_MS)
      await flushMicrotasks()
    })
    await act(async () => {
      resolvers[0]!.resolve('<svg id="ind1" xmlns="http://www.w3.org/2000/svg"><text>Indented</text></svg>')
      await flushMicrotasks()
    })
    const previewSvg = host.querySelector('[data-bmd-mermaid-viewport] svg')
    expect(previewSvg).not.toBeNull()

    // Append indented lines -> retains exact SVG node
    await act(async () => {
      root.render(
        <MermaidBlock lang="mermaid" code={indentedAppended} streaming={true} backend={mmdBackend} themeOverride={LIGHT_THEME} />,
      )
    })
    expect(host.querySelector('[data-bmd-mermaid-viewport] svg')).toBe(previewSvg)

    // Start replacement render, then settle with zero chars while replacement is STILL pending
    await act(async () => {
      vi.advanceTimersByTime(MERMAID_STABLE_DELAY_MS)
      await flushMicrotasks()
    })
    expect(mmdSpy).toHaveBeenCalledTimes(2)
    await act(async () => {
      root.render(
        <MermaidBlock lang="mermaid" code={indentedAppended} streaming={false} backend={mmdBackend} themeOverride={LIGHT_THEME} />,
      )
    })
    expect(host.querySelector('[data-bmd-mermaid-viewport] svg')).toBe(previewSvg)
    expect(mmdSpy).toHaveBeenCalledTimes(2)

    await act(async () => {
      resolvers[1]!.resolve('<svg id="ind2" xmlns="http://www.w3.org/2000/svg"><text>Final</text></svg>')
      await flushMicrotasks()
    })
    expect(host.querySelector('[data-bmd-mermaid-viewport] svg')?.textContent).toContain('Final')
  })

  it('Chart Expand updates live canvas and exports fresh SVG when chart source changes while expanded (P1 #1)', async () => {
    const instanceSvgByIndex: string[] = []
    const instanceSetOptionCalls: Array<Array<{ option: Record<string, unknown>; notMerge?: boolean }>> = []

    const trackingEngine: ChartEngineAdapter = {
      init(): ChartInstanceHandle {
        const idx = instanceSvgByIndex.length
        instanceSvgByIndex.push('<svg xmlns="http://www.w3.org/2000/svg"><text>unset</text></svg>')
        const calls: Array<{ option: Record<string, unknown>; notMerge?: boolean }> = []
        instanceSetOptionCalls.push(calls)
        return {
          setOption(option, opts) {
            calls.push({ option, notMerge: opts?.notMerge })
            if (opts?.notMerge) {
              const titleText =
                option.title && typeof option.title === 'object' && !Array.isArray(option.title)
                  ? String((option.title as Record<string, unknown>).text ?? '')
                  : ''
              instanceSvgByIndex[idx] = `<svg xmlns="http://www.w3.org/2000/svg"><text>${titleText}</text></svg>`
            }
          },
          getOption: () => ({}),
          resize: () => {},
          renderToSVGString: () => instanceSvgByIndex[idx]!,
          getWidth: () => 600,
          getHeight: () => 400,
          dispose: () => {},
        }
      },
    }

    const exportedBlobs: Blob[] = []
    const origCreateObjectUrl = URL.createObjectURL
    const origRevokeObjectUrl = URL.revokeObjectURL
    URL.createObjectURL = vi.fn((blob: Blob) => {
      exportedBlobs.push(blob)
      return 'blob:mock-chart-svg'
    })
    URL.revokeObjectURL = vi.fn()
    const anchorClickSpy = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {})

    try {
      await act(async () => {
        root.render(
          <ChartBlock
            lang="chart"
            code={VALID_CHART_JSON}
            streaming={false}
            engine={trackingEngine}
            themeOverride={LIGHT_THEME}
          />,
        )
      })

      // Open Expand modal (creates expanded instance #1 with Chart One)
      const expandBtn = host.querySelector<HTMLButtonElement>('[data-bmd-action="expand"]')!
      await act(async () => {
        expandBtn.click()
      })
      expect(instanceSetOptionCalls).toHaveLength(2)
      expect(instanceSvgByIndex[1]).toContain('Latency')

      // Replace chart source while Expand dialog remains open
      await act(async () => {
        root.render(
          <ChartBlock
            lang="chart"
            code={VALID_CHART_JSON_2}
            streaming={false}
            engine={trackingEngine}
            themeOverride={LIGHT_THEME}
          />,
        )
      })

      // Expanded instance must receive notMerge: true with Chart Two
      const expandedCalls = instanceSetOptionCalls[1]!
      const lastExpandedCall = expandedCalls[expandedCalls.length - 1]!
      expect(lastExpandedCall.notMerge).toBe(true)
      expect(instanceSvgByIndex[1]).toContain('Replaced Chart')

      // Export SVG from inside the Expand dialog and verify the blob contains Chart Two (not Chart One)
      const dialog = host.querySelector<HTMLElement>('[data-bmd-expand-dialog="true"]')!
      const dialogExportSvgBtn = dialog.querySelector<HTMLButtonElement>('[data-bmd-action="export-svg"]')!
      await act(async () => {
        dialogExportSvgBtn.click()
      })
      expect(exportedBlobs).toHaveLength(1)
      const exportedText = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader()
        reader.onload = () => resolve(String(reader.result ?? ''))
        reader.onerror = () => reject(reader.error)
        reader.readAsText(exportedBlobs[0]!)
      })
      expect(exportedText).toContain('Replaced Chart')
      expect(exportedText).not.toContain('Latency')
    } finally {
      URL.createObjectURL = origCreateObjectUrl
      URL.revokeObjectURL = origRevokeObjectUrl
      anchorClickSpy.mockRestore()
    }
  })

  it('MER-1 + STR-2 measures the smallest label and keeps inline controls local across resize, source and theme', async () => {
    const render = vi.fn(async () =>
      '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1200 400">' +
      '<text style="font-size:20px">Title</text><text style="font-size:16px">Message</text></svg>')
    const backend = { render }
    let width = 360
    vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockImplementation(() => width)
    const observers = new Set<() => void>()
    vi.stubGlobal('ResizeObserver', class {
      constructor(readonly notify: () => void) {}
      observe() { observers.add(this.notify) }
      disconnect() { observers.delete(this.notify) }
    })
    const show = async (theme: DshTheme, sessionId = 'first') => {
      await act(async () => {
        root.render(<MermaidBlock lang="mermaid" code={'flowchart LR\nA --> B'} streaming={false}
          backend={backend} themeOverride={theme} sessionId={sessionId} />)
        await flushMicrotasks()
      })
    }
    const click = (id: string) => act(() => host.querySelector<HTMLButtonElement>(`[data-bmd-action="${id}"]`)!.click())
    const diagram = () => host.querySelector<SVGSVGElement>('[data-bmd-mermaid-viewport] svg')!
    try {
      await show(LIGHT_THEME)
      const viewport = host.querySelector<HTMLElement>('[data-bmd-mermaid-viewport]')!
      const first = diagram()
      expect(first.style.width).toBe('900px')
      expect(viewport.tabIndex).toBe(0)
      expect(viewport.dataset.bmdMermaidHscroll).toBe('true')
      expect(host.textContent).toContain('Scroll sideways')
      click('zoom-fit')
      expect(first.style.width).toBe('360px')
      expect(viewport.dataset.bmdMermaidHscroll).toBe('false')
      width = 540
      act(() => observers.forEach(notify => notify()))
      expect(first.style.width).toBe('540px')
      click('zoom-actual')
      expect(first.style.width).toBe('1200px')
      click('zoom-in')
      expect(first.style.width).toBe('1500px')
      click('zoom-out')
      const wheel = (metaKey: boolean) => {
        const event = new WheelEvent('wheel', { metaKey, deltaY: -80, cancelable: true })
        act(() => { viewport.dispatchEvent(event) })
        return event.defaultPrevented
      }
      expect(wheel(false)).toBe(false)
      expect(wheel(true)).toBe(true)
      expect(first.style.width).toBe('1380px')
      click('toggle-source')
      expect(diagram()).toBe(first)
      expect(render).toHaveBeenCalledTimes(1)
      await show(DARK_THEME)
      expect(diagram().style.width).toBe('1380px')
      click('zoom-auto')
      expect(diagram().style.width).toBe('900px')
      click('zoom-actual')
      await show(DARK_THEME, 'second')
      expect(diagram().style.width).toBe('900px')
      act(() => root.render(null))
      expect(observers.size).toBe(0)
    } finally {
      vi.unstubAllGlobals()
    }
  })

  it('Mermaid Expand handles Ctrl+wheel via non-passive listener and leaves plain wheel unprevented (P2 #7)', async () => {
    const mmdBackend: MermaidRenderBackend = {
      render: vi.fn(async () =>
        '<svg id="flow" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 200 100">' +
        '<defs><marker id="arrow"><path d="M0 0L5 5" /></marker></defs>' +
        '<path d="M10 10L180 10" marker-end="url(#arrow)"/><text>Flow</text></svg>'),
    }

    await act(async () => {
      root.render(
        <MermaidBlock
          lang="mermaid"
          code={'flowchart LR\n  A --> B'}
          streaming={false}
          backend={mmdBackend}
          themeOverride={LIGHT_THEME}
        />,
      )
      await flushMicrotasks()
    })

    const expandBtn = host.querySelector<HTMLButtonElement>('[data-bmd-action="expand"]')!
    await act(async () => {
      expandBtn.click()
    })

    const expandCanvas = host.querySelector<HTMLElement>('[data-bmd-mermaid-expand-canvas="true"]')!
    expect(expandCanvas).not.toBeNull()
    const inlineSvg = host.querySelector<SVGSVGElement>('[data-bmd-mermaid-viewport] svg')!
    const expandedSvg = expandCanvas.querySelector('svg')!
    expect(expandedSvg.id).not.toBe(inlineSvg.id)
    expect(expandedSvg.querySelector('marker')!.id).not.toBe(inlineSvg.querySelector('marker')!.id)
    for (const svg of [inlineSvg, expandedSvg]) {
      expect(svg.querySelector('[marker-end]')?.getAttribute('marker-end')).toBe(`url(#${svg.querySelector('marker')!.id})`)
      expect(svg.querySelector('style')?.textContent).toContain(`#${svg.id} `)
    }
    expect(host.querySelector('[data-bmd-mermaid-zoom]')?.textContent).toBe('100%')

    // Plain wheel should NOT call preventDefault()
    const plainWheel = new WheelEvent('wheel', { deltaY: -100, cancelable: true, bubbles: true })
    act(() => {
      expandCanvas.dispatchEvent(plainWheel)
    })
    expect(plainWheel.defaultPrevented).toBe(false)
    expect(host.querySelector('[data-bmd-mermaid-zoom]')?.textContent).toBe('100%')

    // Ctrl+wheel MUST call preventDefault() and zoom in (15% wheel step)
    const ctrlWheel = new WheelEvent('wheel', { deltaY: -100, ctrlKey: true, cancelable: true, bubbles: true })
    act(() => {
      expandCanvas.dispatchEvent(ctrlWheel)
    })
    expect(ctrlWheel.defaultPrevented).toBe(true)
    expect(host.querySelector('[data-bmd-mermaid-zoom]')?.textContent).toBe('115%')
    expect(expandCanvas.querySelector('svg')).toBe(expandedSvg)
    expect(host.querySelector('[data-bmd-mermaid-viewport] svg')).toBe(inlineSvg)
  })
})
