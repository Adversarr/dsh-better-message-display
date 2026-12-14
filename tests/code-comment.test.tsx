// @vitest-environment jsdom
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { act, StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { CodeCommentBlock } from '../src/client/code-comment/CodeCommentBlock.tsx'
import { parseCodeComment } from '../src/client/code-comment/parse.ts'
import { LIGHT_THEME } from './test-themes.ts'

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const ROOT = resolve(import.meta.dirname, '..')

function extractCodeReviewExample(): string {
  const md = readFileSync(resolve(ROOT, 'examples/code-review.md'), 'utf8')
  const match = /````code-comment\n([\s\S]*?)\n````/.exec(md)
  if (!match) throw new Error('Missing code-comment example in examples/code-review.md')
  return match[1]
}

describe('CodeCommentBlock & parser (REV-1)', () => {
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

  it('holds incomplete header lines while streaming until the blank-line separator arrives', () => {
    const partial = 'title: Preserve timeout\nfile: src/work'
    const streamingParsed = parseCodeComment(partial, true)
    expect(streamingParsed.headerReady).toBe(false)

    const withSep = 'title: Preserve timeout\nfile: src/worker.py\nlines: 18-21\nseverity: warning\n\nBody starts'
    const readyParsed = parseCodeComment(withSep, true)
    expect(readyParsed.headerReady).toBe(true)
    expect(readyParsed.file).toBe('src/worker.py')
    expect(readyParsed.lines).toEqual({ start: 18, end: 21, display: '18-21' })
  })

  it('renders examples/code-review.md with nested diff and opens line 18 without auto-applying edits', () => {
    const sample = extractCodeReviewExample()
    const openFile = vi.fn(() => ({ ok: true as const }))

    container = document.createElement('div')
    document.body.appendChild(container)
    root = createRoot(container)
    act(() => {
      root!.render(
        <StrictMode>
          <CodeCommentBlock
            lang="code-comment"
            code={sample}
            streaming={false}
            sessionId="s1"
            themeOverride={LIGHT_THEME}
            openFileOverride={openFile}
          />
        </StrictMode>,
      )
    })

    expect(container.querySelector('[data-bmd-severity-badge="warning"]')?.textContent).toBe('Warning')
    expect(container.querySelector('[data-bmd-comment-title="true"]')?.textContent).toBe(
      'Preserve the timeout signal',
    )
    const fileBtn = container.querySelector('[data-bmd-action="open-file"]') as HTMLButtonElement
    expect(fileBtn).not.toBeNull()
    expect(fileBtn.textContent).toBe('src/worker.py:18-21')

    // Nested diff lines rendered cleanly
    expect(container.querySelectorAll('[data-bmd-diff-line="del"]').length).toBeGreaterThan(0)
    expect(container.querySelectorAll('[data-bmd-diff-line="add"]').length).toBeGreaterThan(0)

    // Zero auto-apply button
    expect(container.textContent?.toLowerCase()).not.toContain('apply edit')

    act(() => {
      fileBtn.click()
    })
    expect(openFile).toHaveBeenCalledWith('src/worker.py', 18, 21)
  })

  it('falls back to file-only navigation on reversed line ranges (21-18) and surfaces open errors cleanly', () => {
    const code = 'title: Reversed range\nfile: src/worker.py\nlines: 21-18\nseverity: error\n\nCheck lines.'
    const openFile = vi.fn(() => ({ ok: false as const, reason: 'Access denied' }))

    container = document.createElement('div')
    document.body.appendChild(container)
    root = createRoot(container)
    act(() => {
      root!.render(
        <StrictMode>
          <CodeCommentBlock
            lang="code-comment"
            code={code}
            streaming={false}
            sessionId="s1"
            themeOverride={LIGHT_THEME}
            openFileOverride={openFile}
          />
        </StrictMode>,
      )
    })

    const fileBtn = container.querySelector('[data-bmd-action="open-file"]') as HTMLButtonElement
    expect(fileBtn.textContent).toBe('src/worker.py')
    expect(container.querySelector('[data-bmd-lines-warning="true"]')).not.toBeNull()

    act(() => {
      fileBtn.click()
    })
    expect(openFile).toHaveBeenCalledWith('src/worker.py', undefined, undefined)
    expect(container.querySelector('[data-bmd-file-open-error="true"]')?.textContent).toContain(
      'Access denied',
    )
    // Comment body remains readable after failure
    expect(container.textContent).toContain('Check lines.')
  })

  it('renders Unknown file with disabled navigation for missing, ../ traversal, and absolute paths', () => {
    const cases = [
      'title: Missing file\nseverity: nit\n\nStill readable.',
      'title: Traversal\nfile: ../secrets.env\nlines: 1\n\nStill readable.',
      'title: Absolute\nfile: /etc/passwd\nlines: 1\n\nStill readable.',
    ]

    container = document.createElement('div')
    document.body.appendChild(container)
    root = createRoot(container)

    for (const c of cases) {
      act(() => {
        root!.render(
          <StrictMode>
            <CodeCommentBlock
              lang="code-comment"
              code={c}
              streaming={false}
              sessionId="s1"
              themeOverride={LIGHT_THEME}
              openFileOverride={() => ({ ok: true })}
            />
          </StrictMode>,
        )
      })
      expect(container.querySelector('[data-bmd-action="open-file"]')).toBeNull()
      expect(container.querySelector('[data-bmd-file-label="unknown"]')?.textContent).toBe('Unknown file')
      expect(container.textContent).toContain('Still readable.')
    }
  })

  it('forwards single line without lineEnd when opening a single-line code-comment', () => {
    const code = 'title: Single line\nfile: src/worker.py\nlines: 18\nseverity: suggestion\n\nCheck line 18.'
    const openFile = vi.fn(() => ({ ok: true as const }))

    container = document.createElement('div')
    document.body.appendChild(container)
    root = createRoot(container)
    act(() => {
      root!.render(
        <StrictMode>
          <CodeCommentBlock
            lang="code-comment"
            code={code}
            streaming={false}
            sessionId="s1"
            themeOverride={LIGHT_THEME}
            openFileOverride={openFile}
          />
        </StrictMode>,
      )
    })

    act(() => {
      ;(container!.querySelector('[data-bmd-action="open-file"]') as HTMLButtonElement).click()
    })
    expect(openFile).toHaveBeenCalledWith('src/worker.py', 18, undefined)
  })
})
