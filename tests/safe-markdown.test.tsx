// @vitest-environment jsdom
import { act, StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  MAX_SAFE_MARKDOWN_CHARS,
  SafeMarkdown,
} from '../src/client/markdown/SafeMarkdown.tsx'
import { LIGHT_THEME } from './test-themes.ts'

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

describe('SafeMarkdown (progressive Markdown + unified diff + XSS isolation)', () => {
  let container: HTMLDivElement | null = null
  let root: ReturnType<typeof createRoot> | null = null

  afterEach(() => {
    vi.unstubAllGlobals()
    if (root) {
      act(() => root!.unmount())
      root = null
    }
    container?.remove()
    container = null
  })

  function mount(markdown: string, streaming = false) {
    container = document.createElement('div')
    document.body.appendChild(container)
    root = createRoot(container)
    act(() => {
      root!.render(
        <StrictMode>
          <SafeMarkdown markdown={markdown} theme={LIGHT_THEME} streaming={streaming} />
        </StrictMode>,
      )
    })
    return container
  }

  it('renders headings, lists, inline formatting, safe https links, and unified diff rows', () => {
    const md = [
      '## Summary',
      '',
      'Use `query()` directly with **retry** and [docs](https://example.com/retry).',
      '',
      '- Item one',
      '- Item two',
      '',
      '```diff',
      '@@ -18,4 +18,1 @@',
      '-    except TimeoutError:',
      '-        return []',
      '+    return await query()',
      '```',
    ].join('\n')

    const el = mount(md, false)
    expect(el.textContent).toContain('Summary')
    expect(el.querySelector('strong')?.textContent).toBe('retry')
    expect(el.querySelector('code')?.textContent).toBe('query()')
    const link = el.querySelector('a')
    expect(link?.getAttribute('href')).toBe('https://example.com/retry')
    expect(link?.getAttribute('rel')).toBe('noopener noreferrer')
    expect(el.querySelectorAll('[data-bmd-diff-line="del"]').length).toBe(2)
    expect(el.querySelectorAll('[data-bmd-diff-line="add"]').length).toBe(1)
    expect(el.querySelectorAll('[data-bmd-diff-line="hunk"]').length).toBe(1)
  })

  it('escapes raw HTML tags and strips unsafe javascript:/data: link schemes', () => {
    const md =
      '<img src=x onerror=alert(1)> <script>evil()</script> [click me](javascript:alert(1)) [data](data:text/html,hi)'
    const el = mount(md, false)
    expect(el.querySelector('img')).toBeNull()
    expect(el.querySelector('script')).toBeNull()
    expect(el.querySelector('a')).toBeNull()
    expect(el.textContent).toContain('<img src=x onerror=alert(1)>')
    expect(el.textContent).toContain('click me')
  })

  it('handles unclosed streaming diff fences and marks incomplete once settled', () => {
    const partial = 'Intro\n\n```diff\n-old\n+new'
    const el = mount(partial, true)
    expect(el.querySelector('[data-bmd-diff-block="true"]')?.getAttribute('data-bmd-incomplete')).toBe('false')

    act(() => {
      root!.render(
        <StrictMode>
          <SafeMarkdown markdown={partial} theme={LIGHT_THEME} streaming={false} />
        </StrictMode>,
      )
    })
    expect(el.querySelector('[data-bmd-diff-block="true"]')?.getAttribute('data-bmd-incomplete')).toBe('true')
    expect(el.textContent).toContain('Incomplete diff')
  })

  it.each(['unavailable', 'denied'])('reports clipboard access as %s and clears the error on retry', async failure => {
    const writeText = vi.fn().mockRejectedValueOnce(new Error('Permission denied'))
    vi.stubGlobal('navigator', failure === 'denied' ? { clipboard: { writeText } } : {})
    const el = mount('```diff\n-old\n+new\n```')
    const copy = el.querySelector<HTMLButtonElement>('[data-bmd-action="copy-diff"]')!
    await act(async () => copy.click())

    const notice = el.querySelector('[data-bmd-copy-error]')
    expect(notice?.textContent).toContain('copy it manually')
    expect(el.querySelector('[role="status"]')?.textContent).toBe(notice?.textContent)
    expect(el.querySelector('pre')?.textContent).toContain('+new')

    const retry = vi.fn().mockResolvedValue(undefined)
    vi.stubGlobal('navigator', { clipboard: { writeText: retry } })
    await act(async () => copy.click())
    expect(retry).toHaveBeenCalledWith('-old\n+new')
    expect(el.querySelector('[data-bmd-copy-error]')).toBeNull()
    expect(el.querySelector('[role="status"]')?.textContent).toContain('Copied diff')
  })

  it('bounds excessively large markdown payloads cleanly', () => {
    const huge = 'a'.repeat(MAX_SAFE_MARKDOWN_CHARS + 500)
    const el = mount(huge, false)
    expect(el.querySelector('[data-bmd-markdown-truncated="true"]')).not.toBeNull()
  })

  it('renders up to 2 explicitly closed nested visualizations with metadata, rejects mixed markers/unclosed/unsupported fences, and preserves earlier closed charts across later truncation', async () => {
    let initCount = 0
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
          dispose: () => {},
        }
      },
    }
    const mermaidBackend = {
      render: async () =>
        '<svg id="nested-m1" xmlns="http://www.w3.org/2000/svg"><text>Nested Flow</text></svg>',
    }

    const chartJson = JSON.stringify({
      xAxis: { type: 'category', data: ['A', 'B'] },
      yAxis: { type: 'value' },
      series: [{ type: 'bar', data: [1, 2] }],
    })

    // 1. Streaming tail closer without newline waits; adding bodyEndsWithNewline enables render!
    const tailFence = ['```chart height=240', chartJson, '```'].join('\n')
    container = document.createElement('div')
    document.body.appendChild(container)
    root = createRoot(container)

    act(() => {
      root!.render(
        <StrictMode>
          <SafeMarkdown
            markdown={tailFence}
            theme={LIGHT_THEME}
            streaming={true}
            allowVisualizations={true}
            bodyEndsWithNewline={false}
            chartEngine={chartEngine}
          />
        </StrictMode>,
      )
    })
    expect(container.querySelector('[data-bmd-nested-viz="chart"]')).toBeNull()

    act(() => {
      root!.render(
        <StrictMode>
          <SafeMarkdown
            markdown={tailFence}
            theme={LIGHT_THEME}
            streaming={true}
            allowVisualizations={true}
            bodyEndsWithNewline={true}
            chartEngine={chartEngine}
          />
        </StrictMode>,
      )
    })
    expect(container.querySelector('[data-bmd-nested-viz="chart"]')).not.toBeNull()
    expect(
      container.querySelector('[data-bmd-chart-viewport]')?.getAttribute('data-bmd-chart-height'),
    ).toBe('240')
    expect(initCount).toBeGreaterThanOrEqual(1)

    // 2. Cap at 2 visualizations (mermaid + chart render; 3rd chart stays literal; embed-html/details/followups stay literal; unclosed stays literal even when settled)
    const composite = [
      '```mermaid',
      'flowchart LR',
      '  A --> B',
      '```',
      '',
      '```chart height=220',
      chartJson,
      '```',
      '',
      '```chart height=260',
      chartJson,
      '```',
      '',
      '```embed-html',
      '<div>nope</div>',
      '```',
      '',
      '```details summary="No recursion"',
      'body',
      '```',
      '',
      '```followups',
      'Nope',
      '```',
      '',
      '```mermaid',
      'flowchart LR',
      '  Unclosed --> Node',
    ].join('\n')

    await act(async () => {
      root!.render(
        <StrictMode>
          <SafeMarkdown
            markdown={composite}
            theme={LIGHT_THEME}
            streaming={false}
            allowVisualizations={true}
            chartEngine={chartEngine}
            mermaidBackend={mermaidBackend}
          />
        </StrictMode>,
      )
      await Promise.resolve()
      await Promise.resolve()
      await Promise.resolve()
    })
    expect(container.querySelectorAll('[data-bmd-nested-viz="mermaid"]')).toHaveLength(1)
    expect(container.querySelectorAll('[data-bmd-nested-viz="chart"]')).toHaveLength(1)
    expect(container.querySelector('iframe')).toBeNull()
    expect(container.querySelector('[data-bmd-block="details"]')).toBeNull()
    expect(container.querySelector('[data-bmd-block="followups"]')).toBeNull()

    // 3. Earlier closed chart stays rendered even when later lines trigger MAX_SAFE_MARKDOWN_LINES truncation!
    const longTrailingLines = Array.from({ length: 1600 }, (_, i) => `Line ${i}`).join('\n')
    const truncatedMd = ['```chart height=250', chartJson, '```', '', longTrailingLines].join('\n')
    act(() => {
      root!.render(
        <StrictMode>
          <SafeMarkdown
            markdown={truncatedMd}
            theme={LIGHT_THEME}
            streaming={false}
            allowVisualizations={true}
            chartEngine={chartEngine}
          />
        </StrictMode>,
      )
    })
    expect(container.querySelector('[data-bmd-markdown-truncated="true"]')).not.toBeNull()
    expect(container.querySelector('[data-bmd-nested-viz="chart"]')).not.toBeNull()
  })

  it('Review regression: preserves ordinary c++/c# fences before diffs and keeps chart examples inside tilde fences literal', () => {
    const md = [
      '```c++',
      'int a = 1;',
      '```',
      '',
      'More notes:',
      '```diff',
      '-old',
      '+new',
      '```',
      '',
      '~~~c#',
      '```chart',
      '{"series":[{"type":"pie","data":[1]}]}',
      '```',
      '~~~',
    ].join('\n')

    container = document.createElement('div')
    document.body.appendChild(container)
    root = createRoot(container)
    act(() => {
      root!.render(
        <StrictMode>
          <SafeMarkdown
            markdown={md}
            theme={LIGHT_THEME}
            streaming={false}
            allowVisualizations={true}
          />
        </StrictMode>,
      )
    })

    expect(container.querySelector('[data-bmd-diff-block="true"]')).not.toBeNull()
    expect(container.querySelector('[data-bmd-nested-viz]')).toBeNull()
  })

  it('renders GFM pipe tables with alignment & inline formatting and supports diff line-wrap toggle', () => {
    const md = [
      '| 领域 | 规范文档 | 对应代码入口 |',
      '| --- | :---: | ---: |',
      '| 双线面 | `wire-protocol.md` | **wire/README.md** |',
      '| 失败语义 | [docs](https://example.com/fail) | `<script>x</script>` |',
      '',
      '```diff',
      '+very_long_diff_line_that_previously_clipped_on_narrow_panes(alpha, beta, gamma)',
      '```',
    ].join('\n')

    const el = mount(md, false)
    const tableWrap = el.querySelector('[data-bmd-markdown-table="true"]')
    expect(tableWrap).not.toBeNull()
    const headers = Array.from(el.querySelectorAll<HTMLTableCellElement>('thead th'))
    expect(headers.map((th) => th.textContent)).toEqual(['领域', '规范文档', '对应代码入口'])
    expect(headers[1]!.style.textAlign).toBe('center')
    expect(headers[2]!.style.textAlign).toBe('right')
    expect(el.querySelectorAll('tbody tr')).toHaveLength(2)
    expect(el.querySelector('tbody code')?.textContent).toBe('wire-protocol.md')
    expect(el.querySelector('script')).toBeNull()

    const diffBlock = el.querySelector('[data-bmd-diff-block="true"]') as HTMLElement
    expect(diffBlock.getAttribute('data-bmd-diff-wrapped')).toBe('false')
    const wrapBtn = diffBlock.querySelector<HTMLButtonElement>('[data-bmd-action="toggle-wrap"]')!
    expect(wrapBtn).not.toBeNull()
    act(() => wrapBtn.click())
    expect(diffBlock.getAttribute('data-bmd-diff-wrapped')).toBe('true')
    expect(wrapBtn.getAttribute('aria-pressed')).toBe('true')
  })

  it('Review regression: pipe tables exceeding 20 columns fall back to literal Markdown without silently dropping columns', () => {
    const cols = Array.from({ length: 21 }, (_, i) => `Col${i + 1}`)
    const delims = cols.map(() => '---')
    const vals = Array.from({ length: 21 }, (_, i) => `Val${i + 1}`)
    const md = [`| ${cols.join(' | ')} |`, `| ${delims.join(' | ')} |`, `| ${vals.join(' | ')} |`].join('\n')

    const el = mount(md, false)
    expect(el.querySelector('[data-bmd-markdown-table="true"]')).toBeNull()
    expect(el.textContent).toContain('Col21')
    expect(el.textContent).toContain('Val21')
  })
})
