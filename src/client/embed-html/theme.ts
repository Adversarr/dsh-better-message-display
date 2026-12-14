import type { DshTheme } from '../theme.ts'

export const EMBED_SEMANTIC_TOKEN_NAMES = [
  '--background',
  '--content',
  '--card',
  '--sidebar',
  '--border',
  '--card-border',
  '--foreground',
  '--muted-foreground',
  '--placeholder',
  '--code-foreground',
  '--primary',
  '--primary-foreground',
  '--secondary',
  '--secondary-foreground',
  '--accent',
  '--link',
  '--success',
  '--warning',
  '--error',
  '--chart-1',
  '--chart-2',
  '--chart-3',
  '--chart-4',
  '--chart-5',
  '--chart-6',
] as const

export type EmbedSemanticTokenName = (typeof EMBED_SEMANTIC_TOKEN_NAMES)[number]
export type EmbedSemanticTokens = Readonly<Record<EmbedSemanticTokenName, string>>

export interface EmbedThemeSnapshot {
  readonly mode: 'light' | 'dark'
  readonly tokens: EmbedSemanticTokens
  readonly fontSans: string
  readonly fontMono: string
  readonly fontSizePx: number
}

export const LIGHT_SEMANTIC_TOKENS: EmbedSemanticTokens = {
  '--background': '#ffffff',
  '--content': '#ffffff',
  '--card': '#fafafa',
  '--sidebar': '#f5f6f7',
  '--border': 'rgba(0, 0, 0, 0.14)',
  '--card-border': 'rgba(0, 0, 0, 0.10)',
  '--foreground': '#0f1115',
  '--muted-foreground': '#5a6069',
  '--placeholder': '#767d87',
  '--code-foreground': '#1f2328',
  '--primary': '#4176e6',
  '--primary-foreground': '#ffffff',
  '--secondary': '#eef1f6',
  '--secondary-foreground': '#1f2328',
  '--accent': '#e7eefc',
  '--link': '#2563eb',
  '--success': '#16a34a',
  '--warning': '#d97706',
  '--error': '#dc2626',
  '--chart-1': '#4176e6',
  '--chart-2': '#16a34a',
  '--chart-3': '#d97706',
  '--chart-4': '#7c3aed',
  '--chart-5': '#db2777',
  '--chart-6': '#0891b2',
}

export const DARK_SEMANTIC_TOKENS: EmbedSemanticTokens = {
  '--background': '#151517',
  '--content': '#151517',
  '--card': '#1f2023',
  '--sidebar': '#1b1b1d',
  '--border': 'rgba(255, 255, 255, 0.16)',
  '--card-border': 'rgba(255, 255, 255, 0.11)',
  '--foreground': '#f3f4f6',
  '--muted-foreground': '#9ca3af',
  '--placeholder': '#7b828e',
  '--code-foreground': '#e5e7eb',
  '--primary': '#7aaaff',
  '--primary-foreground': '#0b1020',
  '--secondary': '#2a2b30',
  '--secondary-foreground': '#e5e7eb',
  '--accent': '#24324c',
  '--link': '#7aaaff',
  '--success': '#4ed17e',
  '--warning': '#f7ad31',
  '--error': '#f87171',
  '--chart-1': '#7aaaff',
  '--chart-2': '#4ed17e',
  '--chart-3': '#f7ad31',
  '--chart-4': '#a78bfa',
  '--chart-5': '#f472b6',
  '--chart-6': '#38bdf8',
}

function resolveCssColor(
  styles: CSSStyleDeclaration | null,
  varNames: readonly string[],
  fallback: string,
): string {
  if (!styles) return fallback
  for (const name of varNames) {
    const val = styles.getPropertyValue(name).trim()
    if (val.length > 0 && val !== 'initial' && val !== 'inherit') {
      return val
    }
  }
  return fallback
}

export function readEmbedTheme(
  dshTheme: DshTheme,
  doc: Document | undefined = typeof document !== 'undefined' ? document : undefined,
): EmbedThemeSnapshot {
  const defaults = dshTheme.mode === 'dark' ? DARK_SEMANTIC_TOKENS : LIGHT_SEMANTIC_TOKENS

  let styles: CSSStyleDeclaration | null = null
  try {
    const win = doc?.defaultView
    if (win && doc?.body) {
      styles = win.getComputedStyle(doc.body)
    }
  } catch {
    styles = null
  }

  const palette = dshTheme.chartPalette

  const tokens: EmbedSemanticTokens = {
    '--background': dshTheme.bgBase || defaults['--background'],
    '--content': dshTheme.bgBase || defaults['--content'],
    '--card': dshTheme.bgSurface || defaults['--card'],
    '--sidebar': resolveCssColor(
      styles,
      ['--dsw-alias-bg-sidebar', '--dsw-alias-bg-module-platform'],
      dshTheme.bgToolbar || defaults['--sidebar'],
    ),
    '--border': dshTheme.borderStrong || defaults['--border'],
    '--card-border': dshTheme.border || defaults['--card-border'],
    '--foreground': dshTheme.textPrimary || defaults['--foreground'],
    '--muted-foreground': dshTheme.textMuted || defaults['--muted-foreground'],
    '--placeholder': resolveCssColor(
      styles,
      ['--dsw-alias-label-placeholder', '--dsw-alias-label-tertiary'],
      defaults['--placeholder'],
    ),
    '--code-foreground': dshTheme.textPrimary || defaults['--code-foreground'],
    '--primary': dshTheme.accent || defaults['--primary'],
    '--primary-foreground': defaults['--primary-foreground'],
    '--secondary': resolveCssColor(
      styles,
      ['--dsw-alias-button-secondary-fill', '--dsw-alias-bg-layer-2'],
      defaults['--secondary'],
    ),
    '--secondary-foreground': dshTheme.textPrimary || defaults['--secondary-foreground'],
    '--accent': resolveCssColor(
      styles,
      ['--dsw-alias-bg-hover', '--dsw-alias-bg-layer-2'],
      defaults['--accent'],
    ),
    '--link': dshTheme.accent || defaults['--link'],
    '--success': resolveCssColor(styles, ['--dsw-alias-status-success'], defaults['--success']),
    '--warning': resolveCssColor(styles, ['--dsw-alias-status-warning'], defaults['--warning']),
    '--error': resolveCssColor(styles, ['--dsw-alias-status-error'], defaults['--error']),
    '--chart-1': palette[0] ?? defaults['--chart-1'],
    '--chart-2': palette[1] ?? defaults['--chart-2'],
    '--chart-3': palette[2] ?? defaults['--chart-3'],
    '--chart-4': palette[3] ?? defaults['--chart-4'],
    '--chart-5': palette[4] ?? defaults['--chart-5'],
    '--chart-6': palette[5] ?? defaults['--chart-6'],
  }

  return {
    mode: dshTheme.mode,
    tokens,
    fontSans: dshTheme.fontSans,
    fontMono: dshTheme.fontMono,
    fontSizePx: dshTheme.fontSizePx,
  }
}

export function embedThemeSignature(theme: EmbedThemeSnapshot): string {
  const tokenValues = EMBED_SEMANTIC_TOKEN_NAMES.map((k) => theme.tokens[k]).join('|')
  return `${theme.mode}|${theme.fontSans}|${theme.fontMono}|${theme.fontSizePx}|${tokenValues}`
}
