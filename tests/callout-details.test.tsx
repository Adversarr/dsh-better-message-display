// @vitest-environment jsdom
import { act, StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, describe, expect, it } from 'vitest'
import { CalloutBlock } from '../src/client/callout/CalloutBlock.tsx'
import { DetailsBlock } from '../src/client/details/DetailsBlock.tsx'
import { DARK_THEME, LIGHT_THEME } from './test-themes.ts'

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

describe('CalloutBlock & DetailsBlock (CALL-1)', () => {
  let container: HTMLDivElement | null = null
  let root: ReturnType<typeof createRoot> | null = null

  afterEach(() => {
    if (root) {
      act(() => root!.unmount())
      root = null
    }
    container?.remove()
    container = null
  })

  it('renders callout severities (note..caution) in both text and color with progressive Markdown', () => {
    container = document.createElement('div')
    document.body.appendChild(container)
    root = createRoot(container)

    const severities = [
      { type: 'note', label: 'Note' },
      { type: 'tip', label: 'Tip' },
      { type: 'important', label: 'Important' },
      { type: 'warning', label: 'Warning' },
      { type: 'caution', label: 'Caution' },
    ] as const

    for (const s of severities) {
      act(() => {
        root!.render(
          <StrictMode>
            <CalloutBlock
              lang="callout"
              meta={`type=${s.type} title="Check duplicates"`}
              code="Confirm **idempotency** before retrying."
              streaming={false}
              themeOverride={LIGHT_THEME}
            />
          </StrictMode>,
        )
      })
      expect(container.querySelector(`[data-bmd-callout-type="${s.type}"]`)).not.toBeNull()
      expect(container.querySelector('[data-bmd-callout-label="true"]')?.textContent).toBe(s.label)
      expect(container.querySelector('strong')?.textContent).toBeTruthy()
      expect(container.textContent).toContain('Check duplicates')
      expect(container.textContent).toContain('idempotency')
    }
  })

  it('toggles DetailsBlock via click/keyboard with aria-expanded and preserves user-toggled state across streaming chunks', () => {
    container = document.createElement('div')
    document.body.appendChild(container)
    root = createRoot(container)

    const renderStreaming = (code: string, streaming: boolean) => {
      act(() => {
        root!.render(
          <StrictMode>
            <DetailsBlock
              lang="details"
              meta='summary="Why does the second retry wait longer?"'
              code={code}
              streaming={streaming}
              themeOverride={DARK_THEME}
            />
          </StrictMode>,
        )
      })
    }

    renderStreaming('First chunk...', true)
    const toggleBtn = container.querySelector('[data-bmd-action="toggle-details"]') as HTMLButtonElement
    expect(toggleBtn).not.toBeNull()
    expect(toggleBtn.getAttribute('aria-expanded')).toBe('false')
    const panel = document.getElementById(toggleBtn.getAttribute('aria-controls')!)
    expect(panel?.hidden).toBe(true)
    expect(panel?.childNodes).toHaveLength(0)

    // User opens disclosure while streaming
    act(() => {
      toggleBtn.click()
    })
    expect(toggleBtn.getAttribute('aria-expanded')).toBe('true')
    expect(document.getElementById(toggleBtn.getAttribute('aria-controls')!)).toBe(panel)
    expect(panel?.hidden).toBe(false)
    expect(panel?.textContent).toContain('First chunk...')

    // Subsequent streaming chunks AND settlement preserve user-opened state
    renderStreaming('First chunk... and exponential backoff `2^n`.', true)
    expect(toggleBtn.getAttribute('aria-expanded')).toBe('true')
    expect(container.querySelector('[data-bmd-details-panel="true"]')?.textContent).toContain('2^n')

    renderStreaming('First chunk... and exponential backoff `2^n` settled.', false)
    expect(toggleBtn.getAttribute('aria-expanded')).toBe('true')
    expect(container.querySelector('[data-bmd-details-panel="true"]')?.textContent).toContain('settled.')
  })

  it('Regression #7: honors streamed open: true default arriving in a later chunk until the user toggles explicitly', () => {
    container = document.createElement('div')
    document.body.appendChild(container)
    root = createRoot(container)

    const renderChunk = (code: string, streaming: boolean) => {
      act(() => {
        root!.render(
          <StrictMode>
            <DetailsBlock
              lang="details"
              code={code}
              streaming={streaming}
              themeOverride={LIGHT_THEME}
            />
          </StrictMode>,
        )
      })
    }

    // Chunk 1 arrives before `open: true` header -> starts collapsed
    renderChunk('summary: Streamed header\n', true)
    const toggleBtn = container.querySelector('[data-bmd-action="toggle-details"]') as HTMLButtonElement
    expect(toggleBtn.getAttribute('aria-expanded')).toBe('false')
    expect(container.querySelector('[data-bmd-details-panel="true"]')?.childNodes).toHaveLength(0)

    // Chunk 2 delivers `open: true` -> automatically expands because user has not toggled yet
    renderChunk('summary: Streamed header\nopen: true\n\nExpanded body text.', true)
    expect(toggleBtn.getAttribute('aria-expanded')).toBe('true')
    expect(container.querySelector('[data-bmd-details-panel="true"]')?.textContent).toContain(
      'Expanded body text.',
    )

    // User explicitly collapses it -> subsequent chunks & settlement preserve user's collapsed choice
    act(() => {
      toggleBtn.click()
    })
    expect(toggleBtn.getAttribute('aria-expanded')).toBe('false')

    renderChunk('summary: Streamed header\nopen: true\n\nExpanded body text. More.', false)
    expect(toggleBtn.getAttribute('aria-expanded')).toBe('false')
  })

  it('Details lazily mounts nested chart on first expand, preserves chart instance across collapse/re-expand, and Callout renders nested Mermaid', async () => {
    container = document.createElement('div')
    document.body.appendChild(container)
    root = createRoot(container)

    let initCount = 0
    let disposeCount = 0
    let resizeCount = 0
    const chartEngine = {
      init: () => {
        initCount += 1
        return {
          setOption: () => {},
          getOption: () => ({}),
          resize: () => {
            resizeCount += 1
          },
          renderToSVGString: () => '<svg xmlns="http://www.w3.org/2000/svg"></svg>',
          getWidth: () => 400,
          getHeight: () => 240,
          dispose: () => {
            disposeCount += 1
          },
        }
      },
    }
    const mermaidBackend = {
      render: async () =>
        '<svg id="callout-m1" xmlns="http://www.w3.org/2000/svg"><text>Callout Diagram</text></svg>',
    }

    const chartJson = JSON.stringify({
      xAxis: { type: 'category', data: ['P1', 'P2'] },
      yAxis: { type: 'value' },
      series: [{ type: 'line', data: [12, 24] }],
    })
    const detailsCode = ['Intro note.', '', '```chart height=240', chartJson, '```', ''].join('\n')

    // 1. Collapsed Details defers mounting nested chart (0 init calls)
    act(() => {
      root!.render(
        <DetailsBlock
          lang="details"
          meta='summary="Latency breakdown"'
          code={detailsCode}
          streaming={true}
          themeOverride={LIGHT_THEME}
          chartEngine={chartEngine}
        />,
      )
    })
    expect(initCount).toBe(0)
    expect(container.querySelector('[data-bmd-details-panel="true"]')?.childNodes).toHaveLength(0)

    // 2. First expand mounts and initializes nested chart even while parent is still streaming
    const toggleBtn = container.querySelector('[data-bmd-action="toggle-details"]') as HTMLButtonElement
    act(() => {
      toggleBtn.click()
    })
    expect(initCount).toBe(1)
    expect(disposeCount).toBe(0)
    const panel = container.querySelector('[data-bmd-details-panel="true"]') as HTMLElement
    expect(panel.hidden).toBe(false)

    // 3. Collapse hides panel WITHOUT disposing mounted chart instance
    act(() => {
      toggleBtn.click()
    })
    expect(panel.hidden).toBe(true)
    expect(disposeCount).toBe(0)

    // 4. Re-expand shows panel and resizes preserved chart instance (zero re-init!)
    const resizeBefore = resizeCount
    act(() => {
      toggleBtn.click()
    })
    expect(panel.hidden).toBe(false)
    expect(initCount).toBe(1)
    expect(disposeCount).toBe(0)
    expect(resizeCount).toBeGreaterThan(resizeBefore)

    // 5. Callout renders nested closed Mermaid diagram directly
    const calloutCode = ['Important flow:', '', '```mermaid', 'flowchart LR', '  A --> B', '```', ''].join('\n')
    await act(async () => {
      root!.render(
        <CalloutBlock
          lang="callout"
          meta='type=tip title="Flow"'
          code={calloutCode}
          streaming={true}
          themeOverride={LIGHT_THEME}
          mermaidBackend={mermaidBackend}
        />,
      )
      await Promise.resolve()
      await Promise.resolve()
      await Promise.resolve()
    })
    const diagram = container.querySelector('[data-bmd-nested-viz="mermaid"] [data-bmd-mermaid-viewport] svg')
    expect(diagram?.textContent).toContain('Callout Diagram')
  })

  it('Review regression: Callout preserves nested chart instance across split outer closing fences', () => {
    container = document.createElement('div')
    document.body.appendChild(container)
    root = createRoot(container)

    let initCount = 0
    let disposeCount = 0
    const chartEngine = {
      init: () => {
        initCount += 1
        return {
          setOption: () => {},
          getOption: () => ({}),
          resize: () => {},
          renderToSVGString: () => '<svg xmlns="http://www.w3.org/2000/svg"></svg>',
          getWidth: () => 400,
          getHeight: () => 240,
          dispose: () => {
            disposeCount += 1
          },
        }
      },
    }

    const inner = ['```chart', '{"series":[{"type":"pie","data":[1]}]}', '```'].join('\n')
    const sequence = [inner, `${inner}\n\``, `${inner}\n\`\``, `${inner}\n\`\`\``, inner]

    let originalCanvas: Element | null = null
    for (const code of sequence) {
      act(() => {
        root!.render(
          <CalloutBlock
            lang="callout"
            code={code}
            streaming={true}
            themeOverride={LIGHT_THEME}
            chartEngine={chartEngine}
          />,
        )
      })
      const canvas = container.querySelector('[data-bmd-chart-canvas]')
      if (!originalCanvas && canvas) {
        originalCanvas = canvas
      }
      if (originalCanvas) {
        expect(canvas).toBe(originalCanvas)
      }
    }

    act(() => {
      root!.render(
        <CalloutBlock
          lang="callout"
          code={inner}
          streaming={false}
          themeOverride={LIGHT_THEME}
          chartEngine={chartEngine}
        />,
      )
    })
    expect(originalCanvas).not.toBeNull()
    expect(container.querySelector('[data-bmd-chart-canvas]')).toBe(originalCanvas)
    expect(initCount).toBe(1)
    expect(disposeCount).toBe(0)
  })
})
