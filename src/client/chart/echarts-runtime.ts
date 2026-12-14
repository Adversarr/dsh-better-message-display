/**
 * Minimal modular ECharts SVG-only runtime.
 * Registers ONLY bar, line, pie charts + title, tooltip, grid, legend, dataZoom + SVGRenderer.
 */

import * as echarts from 'echarts/core'
import { BarChart, LineChart, PieChart } from 'echarts/charts'
import {
  DataZoomComponent,
  GridComponent,
  LegendComponent,
  TitleComponent,
  TooltipComponent,
} from 'echarts/components'
import { SVGRenderer } from 'echarts/renderers'

let registered = false

function ensureRegistered(): void {
  if (registered) return
  echarts.use([
    BarChart,
    LineChart,
    PieChart,
    TitleComponent,
    TooltipComponent,
    GridComponent,
    LegendComponent,
    DataZoomComponent,
    SVGRenderer,
  ])
  registered = true
}

export interface ChartInstanceHandle {
  setOption(option: Record<string, unknown>, opts?: { notMerge?: boolean }): void
  getOption(): Record<string, unknown>
  resize(): void
  renderToSVGString(): string
  getWidth(): number
  getHeight(): number
  dispose(): void
}

export interface ChartEngineAdapter {
  init(container: HTMLElement): ChartInstanceHandle
}

export const defaultChartEngine: ChartEngineAdapter = {
  init(container: HTMLElement): ChartInstanceHandle {
    ensureRegistered()
    const instance = echarts.init(container, undefined, { renderer: 'svg' })
    return {
      setOption(option, opts) {
        instance.setOption(option as Parameters<typeof instance.setOption>[0], opts)
      },
      getOption() {
        return instance.getOption() as Record<string, unknown>
      },
      resize() {
        instance.resize()
      },
      renderToSVGString() {
        return instance.renderToSVGString()
      },
      getWidth() {
        return instance.getWidth()
      },
      getHeight() {
        return instance.getHeight()
      },
      dispose() {
        instance.dispose()
      },
    }
  },
}
