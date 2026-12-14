import { useEffect, useState } from 'react'

export interface DshTheme {
  readonly mode: 'light' | 'dark'
  readonly bgBase: string
  readonly bgSurface: string
  readonly bgToolbar: string
  readonly border: string
  readonly borderStrong: string
  readonly textPrimary: string
  readonly textSecondary: string
  readonly textMuted: string
  readonly accent: string
  readonly errorBg: string
  readonly errorBorder: string
  readonly errorText: string
  readonly fontSans: string
  readonly fontMono: string
  readonly fontSizePx: number
  readonly chartPalette: readonly string[]
}

const LIGHT_DEFAULTS = {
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
  errorBorder: 'rgba(236, 19, 19, 0.35)',
  errorText: '#991b1b',
  chartPalette: [
    '#4176e6',
    '#16a34a',
    '#d97706',
    '#7c3aed',
    '#db2777',
    '#0891b2',
    '#ea580c',
    '#4f46e5',
  ],
} as const

const DARK_DEFAULTS = {
  bgBase: '#151517',
  bgSurface: '#1b1b1c',
  bgToolbar: '#232324',
  border: 'rgba(255, 255, 255, 0.14)',
  borderStrong: 'rgba(255, 255, 255, 0.24)',
  textPrimary: '#f3f4f6',
  textSecondary: '#d1d5db',
  textMuted: '#9ca3af',
  accent: '#7aaaff',
  errorBg: 'rgba(242, 90, 90, 0.12)',
  errorBorder: 'rgba(242, 90, 90, 0.45)',
  errorText: '#fca5a5',
  chartPalette: [
    '#7aaaff',
    '#4ed17e',
    '#f7ad31',
    '#a78bfa',
    '#f472b6',
    '#38bdf8',
    '#fb923c',
    '#818cf8',
  ],
} as const

const FALLBACK_SANS = "system-ui, -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif"
const FALLBACK_MONO = 'ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace'

function normalizeFontStack(raw: string): string {
  // Replace double quotes with single quotes so ECharts renderToSVGString()
  // never emits unescaped double quotes inside XML style="..." attributes.
  return raw.replace(/"/g, "'")
}

function readCssVar(styles: CSSStyleDeclaration | null, name: string, fallback: string): string {
  if (!styles) return fallback
  const val = styles.getPropertyValue(name).trim()
  return val.length > 0 ? val : fallback
}

function readFontSizePx(styles: CSSStyleDeclaration | null): number {
  if (!styles) return 14
  const raw = styles.getPropertyValue('--dsh-content-font-size').trim() || styles.fontSize
  const parsed = Number.parseFloat(raw)
  if (!Number.isFinite(parsed) || parsed < 11 || parsed > 24) return 14
  return Math.round(parsed)
}

function resolveColor(styles: CSSStyleDeclaration | null, varNames: readonly string[], fallback: string): string {
  if (!styles) return fallback
  for (const name of varNames) {
    const val = styles.getPropertyValue(name).trim()
    if (val.length > 0 && val !== 'initial' && val !== 'inherit') {
      return val
    }
  }
  return fallback
}

export function readDshTheme(doc: Document | undefined = typeof document !== 'undefined' ? document : undefined): DshTheme {
  const body = doc?.body
  const dark = Boolean(body?.hasAttribute('data-ds-dark-theme'))
  const base = dark ? DARK_DEFAULTS : LIGHT_DEFAULTS

  let styles: CSSStyleDeclaration | null = null
  try {
    const win = doc?.defaultView
    if (win && body) {
      styles = win.getComputedStyle(body)
    }
  } catch {
    styles = null
  }

  const computedText = styles?.color?.trim()
  const textPrimary = computedText && computedText.length > 0 ? computedText : base.textPrimary

  return {
    mode: dark ? 'dark' : 'light',
    bgBase: resolveColor(styles, ['--dsw-alias-bg-base', '--dsh-boot-bg'], base.bgBase),
    bgSurface: resolveColor(styles, ['--dsw-alias-card-fill', '--dsw-alias-bg-layer-1'], base.bgSurface),
    bgToolbar: resolveColor(styles, ['--dsw-alias-bg-module-platform', '--dsw-alias-bg-layer-2'], base.bgToolbar),
    border: resolveColor(styles, ['--dsw-alias-border-l2'], base.border),
    borderStrong: resolveColor(styles, ['--dsw-alias-border-l3', '--dsw-alias-border-l4'], base.borderStrong),
    textPrimary,
    textSecondary: resolveColor(styles, ['--dsw-alias-label-secondary'], base.textSecondary),
    textMuted: resolveColor(styles, ['--dsw-alias-label-caption'], base.textMuted),
    accent: resolveColor(styles, ['--dsw-alias-button-info-fill', '--dsw-static-deepseek-500'], base.accent),
    errorBg: base.errorBg,
    errorBorder: base.errorBorder,
    errorText: base.errorText,
    fontSans: normalizeFontStack(readCssVar(styles, '--dsh-font-family-text', styles?.fontFamily?.trim() || FALLBACK_SANS)),
    fontMono: normalizeFontStack(readCssVar(styles, '--dsh-font-family-code', FALLBACK_MONO)),
    fontSizePx: readFontSizePx(styles),
    chartPalette: base.chartPalette,
  }
}

export function themeSignature(t: DshTheme): string {
  return JSON.stringify(t)
}

export function useDshTheme(override?: DshTheme): DshTheme {
  const [theme, setTheme] = useState<DshTheme>(() => override ?? readDshTheme())

  useEffect(() => {
    if (override) return
    if (typeof document === 'undefined' || typeof MutationObserver === 'undefined') return

    const sync = () => {
      const next = readDshTheme(document)
      setTheme((prev) => (themeSignature(prev) === themeSignature(next) ? prev : next))
    }

    sync()

    const observer = new MutationObserver(sync)
    if (document.body) {
      observer.observe(document.body, {
        attributes: true,
        attributeFilter: ['data-ds-dark-theme', 'style', 'class'],
      })
    }
    if (document.documentElement) {
      observer.observe(document.documentElement, {
        attributes: true,
        attributeFilter: ['style', 'data-ds-theme-source', 'class'],
      })
    }

    return () => {
      observer.disconnect()
    }
  }, [override])

  return override ?? theme
}
