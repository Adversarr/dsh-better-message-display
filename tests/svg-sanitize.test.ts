// @vitest-environment jsdom
import { display, english } from '../src/client/messages.ts'
import { describe, expect, it, vi } from 'vitest'
import { prepareValidatedExportSvg } from '../src/client/chart/export.ts'
import { isValidCssColor, MAX_SVG_ELEMENTS, sanitizeSvgDocument } from '../src/client/svg-sanitize.ts'
import type { DomWindowLike } from '../src/client/svg-sanitize.ts'

function createWindow(): DomWindowLike {
  return window as unknown as DomWindowLike
}

describe('Positive SVG sanitizer (MER-1 & CHT-1 export security)', () => {
  it('validates safe CSS colors and rejects url()/scripted colors', () => {
    expect(isValidCssColor('#fff')).toBe(true)
    expect(isValidCssColor('#151517')).toBe(true)
    expect(isValidCssColor('rgb(65, 118, 230)')).toBe(true)
    expect(isValidCssColor('rgba(0, 0, 0, 0.12)')).toBe(true)
    expect(isValidCssColor('hsl(210, 50%, 40%)')).toBe(true)
    expect(isValidCssColor('transparent')).toBe(true)

    expect(isValidCssColor('url(https://evil.test/x.png)')).toBe(false)
    expect(isValidCssColor('expression(alert(1))')).toBe(false)
    expect(isValidCssColor('red; background:url(https://evil.test)')).toBe(false)
  })

  it('preserves valid flowchart markers and rewrites owned IDs into an isolated instance scope', () => {
    const win = createWindow()
    const raw = `
      <svg id="mmd-1" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 200 100">
        <style>
          #mmd-1 .node rect { fill: #eaf1fe; stroke: #4176e6; }
          body { display: none; }
          @import url("https://evil.test/a.css");
          .edge { stroke: #333; background-image: url(https://evil.test/bg.png); }
        </style>
        <defs>
          <marker id="arrow" viewBox="0 0 10 10" refX="5" refY="5" markerWidth="6" markerHeight="6" orient="auto">
            <path d="M 0 0 L 10 5 L 0 10 z" fill="#333" />
          </marker>
        </defs>
        <path d="M 10 50 L 180 50" stroke="#333" marker-end="url(#arrow)" />
        <text x="20" y="30">Send request</text>
      </svg>
    `
    const res = sanitizeSvgDocument(raw, {
      allowScopedStyle: true,
      window: win,
      scopePrefix: 'scopeA',
    })
    expect(res.ok).toBe(true)
    if (!res.ok) return

    expect(res.scopedRootId).toBe('scopeA-mmd-1')
    expect(res.svgString).toContain('id="scopeA-arrow"')
    expect(res.svgString).toContain('marker-end="url(#scopeA-arrow)"')
    // Host CSS isolation: every selector in <style> is anchored under #scopeA-mmd-1
    expect(res.svgString).not.toContain('@import')
    expect(res.svgString).not.toContain('evil.test')
    expect(res.svgString).not.toContain('background-image')
    expect(res.svgString).toContain('#scopeA-mmd-1 body{display:none}')
    expect(res.svgString).toContain('#scopeA-mmd-1 .node rect{fill:#eaf1fe;stroke:#4176e6}')
  })

  it('strips active elements, foreignObject, links, use/image/filter, event handlers, and unowned fragment URLs', () => {
    const win = createWindow()
    const malicious = `
      <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100" onload="alert(1)">
        <script>alert(1)</script>
        <foreignObject width="100" height="100"><div xmlns="http://www.w3.org/1999/xhtml"><img src="http://127.0.0.1/leak"/></div></foreignObject>
        <a href="javascript:alert(1)"><rect width="10" height="10" onclick="alert(2)"/></a>
        <image href="http://127.0.0.1/img.png" width="10" height="10" />
        <use href="http://127.0.0.1/sprite.svg#icon" />
        <rect width="40" height="40" fill="url(#external-or-missing)" style="fill:#111;background:url(http://127.0.0.1/css)"/>
        <text x="5" y="20">Safe text</text>
      </svg>
    `
    const res = sanitizeSvgDocument(malicious, { allowScopedStyle: false, window: win })
    expect(res.ok).toBe(true)
    if (!res.ok) return

    expect(res.svgString).not.toContain('<script')
    expect(res.svgString).not.toContain('foreignObject')
    expect(res.svgString).not.toContain('<a')
    expect(res.svgString).not.toContain('<image')
    expect(res.svgString).not.toContain('<use')
    expect(res.svgString).not.toContain('onload')
    expect(res.svgString).not.toContain('onclick')
    expect(res.svgString).not.toContain('javascript:')
    expect(res.svgString).not.toContain('127.0.0.1')
    expect(res.svgString).not.toContain('external-or-missing')
    expect(res.svgString).toContain('Safe text')
  })

  it('fails closed when DOMPurify / DOM window is unavailable or malformed XML', () => {
    const missingWin = sanitizeSvgDocument('<svg></svg>', {
      allowScopedStyle: false,
      window: {} as unknown as DomWindowLike,
    })
    expect(missingWin.ok).toBe(false)

    const win = createWindow()
    const nonSvg = sanitizeSvgDocument('<div>not svg</div>', {
      allowScopedStyle: false,
      window: win,
    })
    expect(nonSvg.ok).toBe(false)
  })

  it('enforces element count budget', () => {
    const win = createWindow()
    const rects = '<rect width="1" height="1"/>'.repeat(MAX_SVG_ELEMENTS + 5)
    const huge = `<svg xmlns="http://www.w3.org/2000/svg">${rects}</svg>`
    const res = sanitizeSvgDocument(huge, { allowScopedStyle: false, window: win })
    expect(res.ok).toBe(false)
  })

  it('produces a validated standalone export SVG with solid background rect and zero <style> tags', () => {
    const win = createWindow()
    const rawChartSvg = `
      <svg xmlns="http://www.w3.org/2000/svg" width="500" height="300">
        <g><rect x="20" y="20" width="80" height="120" fill="#4176e6"/></g>
      </svg>
    `
    const res = prepareValidatedExportSvg(rawChartSvg, '#1b1b1c', 500, 300, win)
    expect(res.ok).toBe(true)
    if (!res.ok) return
    expect(res.width).toBe(500)
    expect(res.height).toBe(300)
    expect(res.svgString).toContain('fill="#1b1b1c"')
    expect(res.svgString).toContain('width="100%"')
    expect(res.svgString).not.toContain('<style')
    expect(res.svgString).not.toContain('<script')
  })

  it('handles real ECharts 6 renderToSVGString boilerplate (xmlns:xlink, xml:space, <style> CDATA)', async ({ onTestFinished }) => {
    // jsdom has no 2D canvas. Let the SVG renderer use its text measurement fallback.
    const context = vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null)
    onTestFinished(() => { context.mockRestore() })
    const echarts = await import('echarts/core')
    const { BarChart } = await import('echarts/charts')
    const { TitleComponent, TooltipComponent, GridComponent } = await import('echarts/components')
    const { SVGRenderer } = await import('echarts/renderers')
    echarts.use([BarChart, TitleComponent, TooltipComponent, GridComponent, SVGRenderer])

    const chart = echarts.init(null, null, { renderer: 'svg', ssr: true, width: 500, height: 300 })
    onTestFinished(() => chart.dispose())
    chart.setOption({
      textStyle: { fontFamily: "system-ui, -apple-system, 'Segoe UI', sans-serif" },
      title: { text: 'Example request latency by stage' },
      xAxis: { type: 'category', data: ['Read', 'Transform', 'Render'] },
      yAxis: { type: 'value', name: 'Time (ms)' },
      series: [{ type: 'bar', data: [15, 25, 60] }],
    })
    const rawSvg = chart.renderToSVGString()

    const win = createWindow()
    const res = prepareValidatedExportSvg(rawSvg, '#ffffff', 500, 300, win)
    expect(res.ok).toBe(true)
    if (!res.ok) return
    expect(res.svgString).toContain('Example request latency by stage')
    expect(res.svgString).toContain('fill="#ffffff"')
    expect(res.svgString).not.toContain('<style')
    expect(res.svgString).not.toContain('xmlns:xlink')
    expect(res.svgString).not.toContain('xml:space')
  })

  it('renders Mermaid 12.4.1 URL-like labels and markdown strings strictly as inert SVG text (zero active elements)', async () => {
    const svgProto = (window.SVGElement?.prototype ?? window.Element.prototype) as unknown as {
      getBBox?: () => { x: number; y: number; width: number; height: number }
      getComputedTextLength?: () => number
    }
    if (typeof svgProto.getBBox !== 'function') {
      svgProto.getBBox = () => ({ x: 0, y: 0, width: 120, height: 24 })
    }
    if (typeof svgProto.getComputedTextLength !== 'function') {
      svgProto.getComputedTextLength = () => 120
    }

    const { renderMermaidSafely } = await import('../src/client/mermaid/engine.ts')
    const { DARK_THEME } = await import('./test-themes.ts')

    const flowchartSource = [
      'flowchart TB',
      '  A["Client<br/>(unix:// gRPC)"] -->|"over unix://"| B["Visit http://127.0.0.1/p"]',
      '  B --> C["javascript:alert(1) | Profile: web | Metadata: v2"]',
      '  C --> D["`![img](http://127.0.0.1/x.png) [link](http://127.0.0.1/y)`"]',
      '  D -- "step 1; click next" --> E["Channel<Frame>"]',
      '  E <--> F["RingBuffer<Image>"]',
      '  F --> G["Vec<u8> & Arc<Mutex<T>>"]',
      '  G --> H["x<a and p<0.05"]',
    ].join('\n')

    const { promise: flowPromise } = renderMermaidSafely('mmd-test-flow', 1, flowchartSource, DARK_THEME)
    const flowResult = await flowPromise
    expect(flowResult?.ok, flowResult && !flowResult.ok ? display(english, flowResult.reason) : '').toBe(true)
    if (!flowResult || !flowResult.ok) return

    const flowText = flowResult.svgElement.textContent ?? ''
    expect(flowText).toContain('unix://')
    expect(flowText).toContain('step 1; click next')
    expect(flowText).toContain('Channel<Frame>')
    expect(flowText).toContain('RingBuffer<Image>')
    expect(flowText).toContain('Vec<u8> & Arc<Mutex<T>>')
    expect(flowText).toContain('x<a and p<0.05')
    expect(flowText).not.toContain('<img>')
    expect(flowResult.svgString).not.toMatch(/<(?:a|img|image|script|foreignObject)\b/i)
    expect(flowResult.svgString).not.toMatch(/\b(?:xlink:href|href|src|onload|onclick)=/i)

    const seqSource = [
      'sequenceDiagram',
      '  participant C as Client',
      '  participant B as Backend (unix:// gRPC)',
      '  C<<->>B: Channel<Frame> | RingBuffer<Image> | Vec<u8> | x<a and p<0.05',
      '  C->>B: Stream over unix:// (https://api.example.com)',
    ].join('\n')

    const { promise: seqPromise } = renderMermaidSafely('mmd-test-seq', 1, seqSource, DARK_THEME)
    const seqResult = await seqPromise
    expect(seqResult?.ok, seqResult && !seqResult.ok ? display(english, seqResult.reason) : '').toBe(true)
    if (!seqResult || !seqResult.ok) return

    const seqText = seqResult.svgElement.textContent ?? ''
    expect(seqText).toContain('unix://')
    expect(seqText).toContain('Channel<Frame>')
    expect(seqText).toContain('RingBuffer<Image>')
    expect(seqText).toContain('Vec<u8>')
    expect(seqText).toContain('x<a and p<0.05')
    expect(seqResult.svgString).not.toMatch(/<(?:a|img|image|script|foreignObject)\b/i)
    expect(seqResult.svgString).not.toMatch(/\b(?:xlink:href|href|src|onload|onclick)=/i)
  })
})
