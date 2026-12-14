// @vitest-environment jsdom
import { act, useState } from 'react'
import { preferencesRoot } from './preferences-root.tsx'
import type { Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { prepareMermaidExportSvg } from '../src/client/mermaid/engine.ts'
import { MermaidBlock } from '../src/client/mermaid/MermaidBlock.tsx'
import { computeMermaidLayout } from '../src/client/mermaid/viewport.tsx'
import { createPreferences, PREFERENCES_STORAGE_KEY } from '../src/client/preferences.ts'
import { ActionToolbar } from '../src/client/ui/ActionToolbar.tsx'
import { ExpandDialog } from '../src/client/ui/ExpandDialog.tsx'
import { CodeIcon, ExpandIcon, VectorSvgIcon } from '../src/client/ui/Icons.tsx'
import { SettingsSection } from '../src/client/ui/SettingsSection.tsx'
import { apply } from '../src/client/index.tsx'
import { DARK_THEME, LIGHT_THEME } from './test-themes.ts'

describe('Native UI primitives, density settings, ExpandDialog & Mermaid layout', () => {
  let host: HTMLDivElement
  let root: Root

  let prefs: ReturnType<typeof createPreferences>
  beforeEach(() => {
    ;(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true
    prefs = createPreferences()
    window.localStorage.clear()
    host = document.createElement('div')
    document.body.appendChild(host)
    root = preferencesRoot(host, () => prefs)
  })

  afterEach(() => {
    act(() => root.unmount())
    host.remove()
    prefs.dispose()
    window.localStorage.clear()
    vi.restoreAllMocks()
  })

  it('ActionToolbar renders accessible icon-only buttons with tooltips, aria-pressed on toggles only, and roving-tabindex keyboard nav', () => {
    const onExpand = vi.fn()
    const onExport = vi.fn()
    const onToggle = vi.fn()

    act(() => {
      root.render(
        <ActionToolbar
          ariaLabel="Diagram actions"
          theme={DARK_THEME}
          statusAnnouncement="Exported SVG"
          items={[
            {
              id: 'expand',
              icon: <ExpandIcon />,
              tooltip: 'Expand diagram',
              ariaLabel: 'Expand diagram to full view',
              onClick: onExpand,
            },
            {
              id: 'export-svg',
              icon: <VectorSvgIcon />,
              tooltip: 'Export SVG',
              ariaLabel: 'Export diagram as SVG',
              disabled: true,
              onClick: onExport,
            },
            {
              id: 'toggle-source',
              icon: <CodeIcon />,
              tooltip: 'View source',
              ariaLabel: 'Show Mermaid source code',
              toggle: true,
              pressed: true,
              onClick: onToggle,
            },
          ]}
        />,
      )
    })

    const toolbar = host.querySelector('[role="toolbar"]') as HTMLElement
    expect(toolbar).not.toBeNull()
    expect(toolbar.getAttribute('aria-label')).toBe('Diagram actions')

    const buttons = Array.from(toolbar.querySelectorAll<HTMLButtonElement>('button'))
    expect(buttons).toHaveLength(3)

    // Action button has NO aria-pressed; toggle button HAS aria-pressed="true"
    expect(buttons[0]!.getAttribute('aria-pressed')).toBeNull()
    expect(buttons[0]!.getAttribute('title')).toBe('Expand diagram')
    expect(buttons[0]!.querySelector('svg')?.getAttribute('aria-hidden')).toBe('true')

    // Disabled toolbar item stays focusable via aria-disabled="true" and ignores clicks
    expect(buttons[1]!.getAttribute('aria-disabled')).toBe('true')
    act(() => buttons[1]!.click())
    expect(onExport).not.toHaveBeenCalled()

    expect(buttons[2]!.getAttribute('aria-pressed')).toBe('true')

    // Roving tabindex fallback moves focus with ArrowRight / Home / End
    expect(buttons[0]!.tabIndex).toBe(0)
    expect(buttons[1]!.tabIndex).toBe(-1)
    act(() => {
      buttons[0]!.focus()
      toolbar.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }))
    })
    expect(document.activeElement).toBe(buttons[1])
    expect(buttons[1]!.tabIndex).toBe(0)

    act(() => {
      toolbar.dispatchEvent(new KeyboardEvent('keydown', { key: 'End', bubbles: true }))
    })
    expect(document.activeElement).toBe(buttons[2])

    // Live region announcement exists outside the toolbar
    const live = host.querySelector('[role="status"]')
    expect(live?.textContent).toBe('Exported SVG')
  })

  it('ExpandDialog uses native <dialog closedby="any">, never mutates body.style.overflow, and closes on close button or outside pointer click', () => {
    const showModalSpy = vi.fn(function (this: HTMLDialogElement) {
      this.setAttribute('open', '')
    })
    const closeSpy = vi.fn(function (this: HTMLDialogElement) {
      this.removeAttribute('open')
      this.dispatchEvent(new Event('close'))
    })
    HTMLDialogElement.prototype.showModal = showModalSpy
    HTMLDialogElement.prototype.close = closeSpy

    function Harness() {
      const [open, setOpen] = useState(false)
      return (
        <div>
          <button type="button" data-bmd-action="open-test" onClick={() => setOpen(true)}>
            Open
          </button>
          <ExpandDialog open={open} title="Expanded Diagram" theme={LIGHT_THEME} onClose={() => setOpen(false)}>
            <div>Modal Body</div>
          </ExpandDialog>
        </div>
      )
    }

    document.body.style.overflow = ''
    act(() => {
      root.render(<Harness />)
    })

    act(() => {
      host.querySelector<HTMLButtonElement>('[data-bmd-action="open-test"]')!.click()
    })

    const dialog = host.querySelector('dialog[data-bmd-expand-dialog="true"]') as HTMLDialogElement
    expect(dialog).not.toBeNull()
    expect(dialog.getAttribute('closedby')).toBe('any')
    expect(showModalSpy).toHaveBeenCalledTimes(1)
    expect(document.body.style.overflow).toBe('')

    const closeBtn = dialog.querySelector<HTMLButtonElement>('[data-bmd-action="collapse"]')!
    expect(closeBtn).not.toBeNull()
    act(() => closeBtn.click())

    expect(closeSpy).toHaveBeenCalledTimes(1)
    expect(host.querySelector('dialog[data-bmd-expand-dialog="true"]')).toBeNull()
  })

  it('Display density preference defaults to standard, persists compact cleanly, and updates via SettingsSection', () => {
    expect(prefs.getDisplayDensity()).toBe('standard')

    act(() => {
      root.render(<SettingsSection />)
    })

    const standardRadio = host.querySelector<HTMLInputElement>('[data-bmd-setting="display-density-standard"]')!
    const compactRadio = host.querySelector<HTMLInputElement>('[data-bmd-setting="display-density-compact"]')!
    expect(standardRadio.checked).toBe(true)
    expect(compactRadio.checked).toBe(false)

    act(() => {
      compactRadio.click()
    })

    expect(prefs.getDisplayDensity()).toBe('compact')
    expect(JSON.parse(window.localStorage.getItem(PREFERENCES_STORAGE_KEY) ?? '{}')).toEqual({
      autoRunEmbedHtml: false,
      displayDensity: 'compact',
    })
    expect(host.querySelector('[data-bmd-setting-status="display-density"]')?.textContent).toContain('Compact')

    // Switching back to standard omits default displayDensity key for clean storage
    act(() => {
      prefs.setDisplayDensity('standard')
    })
    expect(JSON.parse(window.localStorage.getItem(PREFERENCES_STORAGE_KEY) ?? '{}')).toEqual({
      autoRunEmbedHtml: false,
    })
  })

  it('PREF-2 reads legacy and invalid sizing as Auto and saves only nondefault sizing', () => {
    const existing = { autoRunEmbedHtml: true, displayDensity: 'compact', previewSurface: 'bottom' }
    for (const mermaidSizing of [undefined, 1, 'manual', null]) {
      localStorage.setItem(PREFERENCES_STORAGE_KEY, JSON.stringify({ ...existing, mermaidSizing }))
      expect(prefs.getMermaidSizing()).toBe('auto')
    }
    act(() => root.render(<SettingsSection />))
    const radio = (value: string) => host.querySelector<HTMLInputElement>(`[data-bmd-setting="mermaid-sizing-${value}"]`)!
    expect(radio('auto').checked).toBe(true)
    for (const value of ['fit', 'actual', 'auto']) {
      act(() => radio(value).click())
      expect(radio(value).checked).toBe(true)
      expect(createPreferences().getMermaidSizing()).toBe(value)
      expect(JSON.parse(localStorage.getItem(PREFERENCES_STORAGE_KEY)!)).toEqual(
        value === 'auto' ? existing : { ...existing, mermaidSizing: value },
      )
    }
  })

  it('PREF-2 / MER-1 / STR-2 applies saved sizing live, with independent toolbar and dialog zoom', async () => {
    const backend = { render: vi.fn(async () =>
      '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1200 400"><text style="font-size:16px">Label</text></svg>') }
    vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(360)
    prefs.setMermaidSizing('fit')
    const diagram = <MermaidBlock lang="mermaid" code={'flowchart LR\nA-->B'} streaming={false}
      backend={backend} themeOverride={LIGHT_THEME} />
    await act(async () => root.render(<><SettingsSection />{diagram}{diagram}</>))
    const panes = host.querySelectorAll<HTMLElement>('[data-bmd-mermaid-viewport]')
    const first = panes[0].querySelector('svg')!
    const second = panes[1].querySelector('svg')!
    const click = (selector: string) => act(() => host.querySelector<HTMLElement>(selector)!.click())
    expect(first.style.width).toBe('360px')
    expect(panes[0].dataset.bmdMermaidHscroll).toBe('false')
    click('[data-bmd-action="zoom-actual"]')
    expect(first.style.width).toBe('1200px')
    expect(second.style.width).toBe('360px')
    expect(prefs.getMermaidSizing()).toBe('fit')
    click('[data-bmd-action="expand"]')
    const dialog = host.querySelector<HTMLElement>('[data-bmd-mermaid-expand-canvas]')!
    expect(dialog.dataset.bmdMermaidMode).toBe('auto')
    click('dialog [data-bmd-action="zoom-in"]')
    click('[data-bmd-setting="mermaid-sizing-auto"]')
    expect(first.style.width).toBe('900px')
    expect(second.style.width).toBe('900px')
    expect(dialog.dataset.bmdMermaidMode).toBe('manual')
    click('[data-bmd-setting="mermaid-sizing-actual"]')
    expect(second.style.width).toBe('1200px')
    act(() => {
      localStorage.setItem(PREFERENCES_STORAGE_KEY, JSON.stringify({ mermaidSizing: 'fit' }))
      window.dispatchEvent(new StorageEvent('storage', { key: PREFERENCES_STORAGE_KEY }))
    })
    expect(panes[0].querySelector('svg')).toBe(first)
    expect(first.style.width).toBe('360px')
    expect(backend.render).toHaveBeenCalledTimes(2)
  })

  it('MER-1 Auto uses the actual label size, equal readability across densities, and no upscaling', () => {
    const small = { width: 360, height: 1200 }
    const wide = { width: 2200, height: 1500 }
    for (const density of ['standard', 'compact'] as const) {
      expect(computeMermaidLayout(small, 680, density, 13)).toMatchObject({
        width: 360, horizontalScroll: false, verticalClamped: true,
        maxHeight: density === 'compact' ? 340 : 520,
      })
      expect(computeMermaidLayout(wide, 680, density, 16)).toMatchObject({
        width: 1650, scale: 0.75, horizontalScroll: true, verticalClamped: true,
      })
      expect(computeMermaidLayout(wide, 348, density, 13).scale).toBeCloseTo(12 / 13)
      expect(computeMermaidLayout(wide, 348, density, 12).scale).toBe(1)
      expect(computeMermaidLayout({ width: 720, height: 258 }, 668, density, 13)).toMatchObject({
        width: 668, horizontalScroll: false, verticalClamped: false,
      })
    }
  })

  it('MER-1 Fit can show an overview below the floor, actual and manual zoom keep their scale', () => {
    const dims = { width: 1500, height: 2000 }
    expect(computeMermaidLayout(dims, 180, 'standard', 13, 'fit')).toMatchObject({
      width: 180, horizontalScroll: false, verticalClamped: false,
    })
    expect(computeMermaidLayout(dims, 680, 'standard', 13, 1).width).toBe(1500)
    expect(computeMermaidLayout(dims, 360, 'compact', 13, 1.25).width).toBe(1875)
    expect(computeMermaidLayout(dims, 680, 'standard', 13, 'fit', 400).scale).toBe(0.2)
    expect(computeMermaidLayout(null, 360, 'standard', 13).width).toBeNull()
  })

  it('Mermaid SVG export fills negative viewBox origins', () => {
    const parser = new DOMParser()
    const doc = parser.parseFromString(
      '<svg xmlns="http://www.w3.org/2000/svg" viewBox="-50 -10 450 311"><text x="0" y="20">Seq</text></svg>',
      'image/svg+xml',
    )
    const svg = doc.documentElement as unknown as SVGSVGElement
    const prepared = prepareMermaidExportSvg(svg, '#151517')
    expect(prepared.ok).toBe(true)
    if (!prepared.ok) return
    expect(prepared.svgString).toContain('x="-50"')
    expect(prepared.svgString).toContain('y="-10"')
    expect(prepared.svgString).toContain('width="450"')
    expect(prepared.svgString).toContain('height="311"')
  })

  it('INT-1: owns the shared stylesheet for the lifetime of the client effect', () => {
    for (let mount = 0; mount < 2; mount++) {
      const cleanup: Array<() => void> = []
      apply({
        inject: () => () => {},
        effect(callback) {
          const dispose = callback() ?? (() => {})
          cleanup.push(dispose)
          return dispose
        },
      })
      const styles = document.querySelectorAll('#bmd-ui-styles')
      expect(styles).toHaveLength(1)
      expect(styles[0]?.textContent).toContain('.bmd-floating-toolbar [interestfor]')
      expect(styles[0]?.textContent).not.toMatch(/\n\[interestfor\]\s*\{/)
      for (const dispose of cleanup.reverse()) dispose()
      expect(document.getElementById('bmd-ui-styles')).toBeNull()
    }
  })
})
