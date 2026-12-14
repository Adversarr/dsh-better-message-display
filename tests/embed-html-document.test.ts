// @vitest-environment jsdom
import { describe, expect, it } from 'vitest'
import {
  ALLOWED_TAILWIND_SCRIPT_URL,
  buildSandboxSrcdoc,
  buildStandaloneDownloadHtml,
  EMBED_HTML_CSP,
} from '../src/client/embed-html/document.ts'
import { EMBED_SEMANTIC_TOKEN_NAMES, readEmbedTheme } from '../src/client/embed-html/theme.ts'
import { validateEmbedHtmlPayload } from '../src/client/embed-html/validate.ts'
import type { DshTheme } from '../src/client/theme.ts'

const DARK_THEME: DshTheme = {
  mode: 'dark',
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
  fontSans: 'Inter, sans-serif',
  fontMono: 'monospace',
  fontSizePx: 14,
  chartPalette: ['#7aaaff', '#4ed17e', '#f7ad31', '#a78bfa', '#f472b6', '#38bdf8'],
}

describe('embed-html document assembly (CSP, 25 semantic tokens, download)', () => {
  it('prepends host CSP before all authored content inside a host-owned document shell', () => {
    const raw = `<!DOCTYPE html><html onload="evil()"><head data-x="1"><title>Demo</title><script src="${ALLOWED_TAILWIND_SCRIPT_URL}"></script><style>.x{color:var(--primary)}</style></head><body class="bg-transparent" onclick="evil()"><div>Hello</div></body></html>`
    const parsed = validateEmbedHtmlPayload(raw)
    expect(parsed.ok).toBe(true)
    if (!parsed.ok) return

    const embedTheme = readEmbedTheme(DARK_THEME)
    const srcDoc = buildSandboxSrcdoc(parsed.parsed, embedTheme, 'deadbeef01234567', 'http://127.0.0.1:3181')

    expect(srcDoc.startsWith('<!DOCTYPE html>\n<html lang="en" class="dark">')).toBe(true)
    expect(srcDoc).toContain('color-scheme: dark;')
    expect(srcDoc).toContain('root.style.colorScheme = mode;')
    // Authored <html>/<head>/<body> event handlers are never preserved
    expect(srcDoc).not.toContain('onload="evil()"')
    expect(srcDoc).not.toContain('onclick="evil()"')
    expect(srcDoc).toContain('<body class="bg-transparent">')

    // CSP must appear BEFORE Tailwind script and authored styles
    const cspIdx = srcDoc.indexOf('http-equiv="Content-Security-Policy"')
    const tailwindIdx = srcDoc.indexOf(ALLOWED_TAILWIND_SCRIPT_URL, cspIdx + EMBED_HTML_CSP.length)
    const styleIdx = srcDoc.indexOf('.x{color:var(--primary)}')
    expect(cspIdx).toBeGreaterThan(0)
    expect(tailwindIdx).toBeGreaterThan(cspIdx)
    expect(styleIdx).toBeGreaterThan(cspIdx)

    // Verify all 25 semantic CSS custom properties are injected
    for (const tokenName of EMBED_SEMANTIC_TOKEN_NAMES) {
      expect(srcDoc).toContain(`${tokenName}:`)
    }

    // Bridge script contains token, origin, themechange dispatch, and Tailwind load/error capture
    expect(srcDoc).toContain('deadbeef01234567')
    expect(srcDoc).toContain('http://127.0.0.1:3181')
    expect(srcDoc).toContain("new Event('themechange')")
    expect(srcDoc).toContain('data-bmd-authored-style="true"')
    expect(srcDoc).toContain('tailwindScriptLoaded')
    expect(srcDoc).toContain('tailwindScriptErrored')
  })

  it('builds standalone download HTML with prefers-color-scheme defaults, CSP, clean authored styles, and zero host bridge/token', () => {
    const parsed = validateEmbedHtmlPayload(
      '<!DOCTYPE html><html><head><style>.a{color:var(--primary)}</style></head><body><div><button>Click</button></div></body></html>',
    )
    expect(parsed.ok).toBe(true)
    if (!parsed.ok) return

    const standalone = buildStandaloneDownloadHtml(parsed.parsed)
    expect(standalone).toContain('http-equiv="Content-Security-Policy"')
    expect(standalone).toContain('@media (prefers-color-scheme: dark)')
    for (const tokenName of EMBED_SEMANTIC_TOKEN_NAMES) {
      expect(standalone).toContain(`${tokenName}:`)
    }
    expect(standalone).not.toContain('bmd-embed-html')
    expect(standalone).not.toContain('host-to-frame')
    expect(standalone).not.toContain('data-bmd-authored-style')
    expect(standalone).toContain('<style>.a{color:var(--primary)}</style>')
    expect(standalone).toContain('<button>Click</button>')
  })
})
