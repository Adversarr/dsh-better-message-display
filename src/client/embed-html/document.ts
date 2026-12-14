import { msg, type DisplayText } from '../messages.ts'
import { EMBED_HTML_CHANNEL, MAX_EXPORT_CSS_BYTES } from './bridge.ts'
import {
  DARK_SEMANTIC_TOKENS,
  EMBED_SEMANTIC_TOKEN_NAMES,
  LIGHT_SEMANTIC_TOKENS,
} from './theme.ts'
import type { EmbedSemanticTokens, EmbedThemeSnapshot } from './theme.ts'
import type { ParsedEmbedHtml } from './validate.ts'
import { utf8ByteLength } from './validate.ts'

export const ALLOWED_TAILWIND_SCRIPT_URL =
  'https://www.gstatic.com/antigravity/web/dev/tailwindcss.min.js'

export const EMBED_HTML_CSP = [
  "default-src 'none'",
  "base-uri 'none'",
  "form-action 'none'",
  "connect-src 'none'",
  "frame-src 'none'",
  "object-src 'none'",
  `script-src 'unsafe-inline' ${ALLOWED_TAILWIND_SCRIPT_URL}`,
  "style-src 'unsafe-inline'",
  'img-src data: blob:',
  'font-src data:',
].join('; ') + ';'

export type EmbedHtmlSurface = 'inline' | 'sidebar'

export interface BuildSandboxSrcdocOptions {
  readonly surface?: EmbedHtmlSurface
}

export interface BuildStandaloneDownloadOptions {
  readonly capturedCss?: string | null
  /** True ONLY when the live iframe positively verified Tailwind CDN loaded and generated styles. */
  readonly tailwindCaptured?: boolean
}

const TAILWIND_SCRIPT_TAG_RE =
  /<script\b[^>]*\bsrc\s*=\s*(?:"https:\/\/www\.gstatic\.com\/antigravity\/web\/dev\/tailwindcss\.min\.js"|'https:\/\/www\.gstatic\.com\/antigravity\/web\/dev\/tailwindcss\.min\.js'|https:\/\/www\.gstatic\.com\/antigravity\/web\/dev\/tailwindcss\.min\.js)[^>]*>\s*<\/script>/gi

function escapeHtmlAttr(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/"/g, '&quot;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
}

function safeCssValue(value: string): string {
  // Prevent breaking out of <style> or injecting CSS rules/newlines.
  return value.replace(/[\r\n;{}<>]/g, ' ').trim()
}

function safeInlineJson(value: unknown): string {
  return JSON.stringify(value)
    .replace(/</g, '\\u003c')
    .replace(/>/g, '\\u003e')
    .replace(/&/g, '\\u0026')
    .replace(/\u2028/g, '\\u2028')
    .replace(/\u2029/g, '\\u2029')
}

/**
 * Neutralize all case-insensitive HTML raw-text `<style>` closing sequences (e.g. `</STYLE >`)
 * and HTML comment delimiters so captured CSS can never break out of `<style>` in downloaded HTML.
 */
export function sanitizeExportedStyleText(rawCss: string): string {
  if (typeof rawCss !== 'string' || rawCss.length === 0) return ''
  if (utf8ByteLength(rawCss) > MAX_EXPORT_CSS_BYTES) return ''
  return rawCss
    .replace(/<\s*\/\s*style(?=[\s/>]|$)/gi, '<\\/style')
    .replace(/<!--/g, '\\3c !--')
    .replace(/-->/g, '--\\3e ')
}

export function headReferencesTailwindCdn(headInnerHtml: string): boolean {
  TAILWIND_SCRIPT_TAG_RE.lastIndex = 0
  return TAILWIND_SCRIPT_TAG_RE.test(headInnerHtml)
}

function stripTailwindScriptTag(headInnerHtml: string): string {
  TAILWIND_SCRIPT_TAG_RE.lastIndex = 0
  return headInnerHtml.replace(TAILWIND_SCRIPT_TAG_RE, '')
}

function buildTokenDeclarations(tokens: EmbedSemanticTokens): string {
  return EMBED_SEMANTIC_TOKEN_NAMES.map(
    (name) => `  ${name}: ${safeCssValue(tokens[name])};`,
  ).join('\n')
}

function serializeBodyAttrs(attrs: ReadonlyArray<readonly [string, string]>): string {
  if (attrs.length === 0) return ''
  return attrs
    .map(([name, val]) => ` ${name}="${escapeHtmlAttr(val)}"`)
    .join('')
}

function buildBridgeScript(token: string, hostOrigin: string, surface: EmbedHtmlSurface): string {
  const tokenJson = safeInlineJson(token)
  const originJson = safeInlineJson(hostOrigin)
  const channelJson = safeInlineJson(EMBED_HTML_CHANNEL)
  const allowedKeysJson = safeInlineJson(EMBED_SEMANTIC_TOKEN_NAMES)
  const tailwindUrlJson = safeInlineJson(ALLOWED_TAILWIND_SCRIPT_URL)
  const reportHeight = surface === 'inline'

  // Note: token correlates messages per mount against foreign/disposed frames;
  // host still treats all frame-to-host messages as untrusted and clamps/validates them.
  return `(function(){
  try {
    if (document.currentScript && document.currentScript.parentNode) {
      document.currentScript.parentNode.removeChild(document.currentScript);
    }
  } catch (e) {}
  var TOKEN = ${tokenJson};
  var HOST_ORIGIN = ${originJson};
  var CHANNEL = ${channelJson};
  var ALLOWED_KEYS = new Set(${allowedKeysJson});
  var TAILWIND_URL = ${tailwindUrlJson};
  var MAX_EXPORT_CSS = ${MAX_EXPORT_CSS_BYTES};
  var REPORT_HEIGHT = ${reportHeight ? 'true' : 'false'};
  var parentWin = window.parent;
  var post = parentWin && typeof parentWin.postMessage === 'function'
    ? parentWin.postMessage.bind(parentWin)
    : null;
  var lastHeight = 0;
  var rafId = 0;
  var errorReported = false;
  var tailwindScriptLoaded = false;
  var tailwindScriptErrored = false;

  document.addEventListener('load', function(e) {
    var t = e && e.target;
    if (t && t.tagName === 'SCRIPT' && typeof t.getAttribute === 'function' && t.getAttribute('src') === TAILWIND_URL) {
      tailwindScriptLoaded = true;
    }
  }, true);

  document.addEventListener('error', function(e) {
    var t = e && e.target;
    if (t && t.tagName === 'SCRIPT' && typeof t.getAttribute === 'function' && t.getAttribute('src') === TAILWIND_URL) {
      tailwindScriptErrored = true;
    }
  }, true);

  function send(msg) {
    if (!post) return;
    try {
      post(msg, HOST_ORIGIN && HOST_ORIGIN !== 'null' ? HOST_ORIGIN : '*');
    } catch (e) {
      try { post(msg, '*'); } catch (e2) {}
    }
  }

  function reportFatal(rawMessage) {
    if (errorReported) return;
    var text = typeof rawMessage === 'string' && rawMessage.trim()
      ? rawMessage.trim()
      : 'Uncaught error inside HTML widget.';
    if (/ResizeObserver loop/i.test(text)) return;
    errorReported = true;
    send({ channel: CHANNEL, direction: 'frame-to-host', token: TOKEN, type: 'error', message: text.slice(0, 240) });
  }

  window.addEventListener('error', function(event) {
    var msg = (event && event.message) || (event && event.error && event.error.message) || 'Script error';
    reportFatal(String(msg));
  });

  window.addEventListener('unhandledrejection', function(event) {
    var reason = event && event.reason;
    var msg = reason && typeof reason === 'object' && 'message' in reason
      ? String(reason.message)
      : String(reason || 'Unhandled promise rejection');
    reportFatal(msg);
  });

  window.addEventListener('keydown', function(event) {
    if (event && event.key === 'Escape' && !event.defaultPrevented) {
      send({ channel: CHANNEL, direction: 'frame-to-host', token: TOKEN, type: 'escape' });
    }
  });

  function collectExportStyles() {
    var styles = document.querySelectorAll('style');
    var chunks = [];
    var totalLen = 0;
    for (var i = 0; i < styles.length; i++) {
      var el = styles[i];
      if (!el || el.id === '__bmd_theme_style__') continue;
      if (typeof el.hasAttribute === 'function' && el.hasAttribute('data-bmd-authored-style')) continue;
      var text = el.textContent || '';
      if (!text.trim()) continue;
      totalLen += text.length;
      if (totalLen > MAX_EXPORT_CSS) return { css: '', tailwindCaptured: false };
      chunks.push(text);
    }
    var joined = chunks.join('\\n');
    try {
      if (typeof TextEncoder === 'function' && new TextEncoder().encode(joined).byteLength > MAX_EXPORT_CSS) {
        return { css: '', tailwindCaptured: false };
      }
    } catch (e) {}
    var tailwindCaptured = Boolean(
      tailwindScriptLoaded &&
      !tailwindScriptErrored &&
      joined.length > 0 &&
      /--tw-|tailwindcss/i.test(joined)
    );
    return { css: joined, tailwindCaptured: tailwindCaptured };
  }

  window.addEventListener('message', function(event) {
    if (!event || event.source !== parentWin) return;
    if (HOST_ORIGIN && HOST_ORIGIN !== 'null' && event.origin !== HOST_ORIGIN) return;
    var d = event.data;
    if (!d || typeof d !== 'object') return;
    if (d.channel !== CHANNEL || d.direction !== 'host-to-frame' || d.token !== TOKEN) return;
    if (d.type === 'ping') {
      if (typeof d.pingId === 'string' && d.pingId.length > 0 && d.pingId.length <= 64) {
        send({ channel: CHANNEL, direction: 'frame-to-host', token: TOKEN, type: 'pong', pingId: d.pingId });
      }
      return;
    }
    if (d.type === 'export-styles') {
      if (typeof d.requestId === 'string' && d.requestId.length > 0 && d.requestId.length <= 64) {
        var exported = { css: '', tailwindCaptured: false };
        try { exported = collectExportStyles(); } catch (e) { exported = { css: '', tailwindCaptured: false }; }
        send({
          channel: CHANNEL,
          direction: 'frame-to-host',
          token: TOKEN,
          type: 'styles',
          requestId: d.requestId,
          css: exported.css,
          tailwindCaptured: exported.tailwindCaptured
        });
      }
      return;
    }
    if (d.type !== 'theme') return;
    var root = document.documentElement;
    if (!root) return;
    var mode = d.mode === 'dark' ? 'dark' : 'light';
    root.classList.toggle('dark', mode === 'dark');
    root.classList.toggle('light', mode === 'light');
    root.style.colorScheme = mode;
    if (d.tokens && typeof d.tokens === 'object') {
      var keys = Object.keys(d.tokens);
      for (var i = 0; i < keys.length; i++) {
        var key = keys[i];
        if (!ALLOWED_KEYS.has(key)) continue;
        var val = d.tokens[key];
        if (typeof val === 'string' && val.length > 0 && val.length <= 128) {
          root.style.setProperty(key, val);
        }
      }
    }
    if (typeof d.fontSans === 'string' && d.fontSans.length > 0 && document.body) {
      document.body.style.fontFamily = d.fontSans;
    }
    if (typeof d.fontSizePx === 'number' && isFinite(d.fontSizePx) && d.fontSizePx >= 11 && d.fontSizePx <= 24 && document.body) {
      document.body.style.fontSize = d.fontSizePx + 'px';
    }
    try {
      window.dispatchEvent(new Event('themechange'));
    } catch (e) {}
  });

  function measureNow() {
    rafId = 0;
    if (!REPORT_HEIGHT || !document.body) return;
    var rect = document.body.getBoundingClientRect();
    var rectH = rect && isFinite(rect.height) ? Math.ceil(rect.height) : 0;
    var scrollH = isFinite(document.body.scrollHeight) ? Math.ceil(document.body.scrollHeight) : 0;
    var h = Math.max(rectH, scrollH, document.body.offsetHeight || 0);
    if (h > 0 && Math.abs(h - lastHeight) >= 1) {
      lastHeight = h;
      send({ channel: CHANNEL, direction: 'frame-to-host', token: TOKEN, type: 'resize', height: h });
    }
  }

  function scheduleMeasure() {
    if (!REPORT_HEIGHT || rafId) return;
    if (typeof requestAnimationFrame === 'function') {
      rafId = requestAnimationFrame(measureNow);
    } else {
      measureNow();
    }
  }

  function initObservers() {
    if (!document.body) return;
    send({ channel: CHANNEL, direction: 'frame-to-host', token: TOKEN, type: 'ready' });
    if (!REPORT_HEIGHT) return;
    measureNow();
    if (typeof ResizeObserver === 'function') {
      try {
        var ro = new ResizeObserver(scheduleMeasure);
        ro.observe(document.body);
      } catch (e) {}
    }
    if (typeof MutationObserver === 'function') {
      try {
        var mo = new MutationObserver(scheduleMeasure);
        mo.observe(document.body, { childList: true, subtree: true, attributes: true, characterData: true });
      } catch (e) {}
    }
    window.addEventListener('load', scheduleMeasure);
    if (document.fonts && document.fonts.ready && typeof document.fonts.ready.then === 'function') {
      document.fonts.ready.then(scheduleMeasure, function() {});
    }
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', initObservers, { once: true });
  } else {
    initObservers();
  }
})();`
}

export function buildSandboxSrcdoc(
  parsed: ParsedEmbedHtml,
  embedTheme: EmbedThemeSnapshot,
  token: string,
  hostOrigin: string,
  options: BuildSandboxSrcdocOptions = {},
): string {
  const surface: EmbedHtmlSurface = options.surface ?? 'inline'
  const modeClass = embedTheme.mode === 'dark' ? 'dark' : 'light'
  const fontSans = safeCssValue(embedTheme.fontSans)
  const fontMono = safeCssValue(embedTheme.fontMono)
  const fontSizePx = Number.isFinite(embedTheme.fontSizePx) ? Math.round(embedTheme.fontSizePx) : 14

  const layoutRules =
    surface === 'sidebar'
      ? [
          'html, body {',
          '  margin: 0;',
          '  padding: 0;',
          '  background: var(--background);',
          '  color: var(--foreground);',
          `  font-family: ${fontSans};`,
          `  font-size: ${fontSizePx}px;`,
          '  min-height: 100%;',
          '}',
          'body {',
          '  padding: 16px;',
          '  box-sizing: border-box;',
          '}',
        ]
      : [
          'html, body {',
          '  margin: 0;',
          '  padding: 0;',
          '  background: transparent;',
          '  color: var(--foreground);',
          `  font-family: ${fontSans};`,
          `  font-size: ${fontSizePx}px;`,
          '  height: auto !important;',
          '  min-height: 0 !important;',
          '}',
          'body {',
          '  display: flow-root;',
          '}',
        ]

  const themeCss = [
    ':root {',
    `  color-scheme: ${modeClass};`,
    buildTokenDeclarations(embedTheme.tokens),
    `  --font-sans: ${fontSans};`,
    `  --font-mono: ${fontMono};`,
    '}',
    ...layoutRules,
  ].join('\n')

  const bridgeScript = buildBridgeScript(token, hostOrigin, surface)
  const bodyAttrs = serializeBodyAttrs(parsed.bodyAttrs)

  return [
    '<!DOCTYPE html>',
    `<html lang="en" class="${modeClass}">`,
    '<head>',
    '  <meta charset="utf-8">',
    `  <meta http-equiv="Content-Security-Policy" content="${escapeHtmlAttr(EMBED_HTML_CSP)}">`,
    '  <meta name="viewport" content="width=device-width, initial-scale=1">',
    `  <style id="__bmd_theme_style__">\n${themeCss}\n  </style>`,
    `  <script>${bridgeScript}</script>`,
    parsed.sandboxHeadInnerHtml ?? parsed.headInnerHtml,
    '</head>',
    `<body${bodyAttrs}>`,
    parsed.sandboxBodyInnerHtml ?? parsed.bodyInnerHtml,
    '</body>',
    '</html>',
  ].join('\n')
}

const STANDALONE_THEME_SCRIPT = `(function(){
  var root = document.documentElement;
  var mq = typeof window.matchMedia === 'function' ? window.matchMedia('(prefers-color-scheme: dark)') : null;
  function sync(isDark) {
    root.classList.toggle('dark', Boolean(isDark));
    root.classList.toggle('light', !isDark);
    root.style.colorScheme = isDark ? 'dark' : 'light';
    try { window.dispatchEvent(new Event('themechange')); } catch (e) {}
  }
  sync(mq ? mq.matches : false);
  if (mq && typeof mq.addEventListener === 'function') {
    mq.addEventListener('change', function(e) { sync(e.matches); });
  }
})();`

export function buildStandaloneDownloadHtml(
  parsed: ParsedEmbedHtml,
  options: BuildStandaloneDownloadOptions = {},
): string {
  const standaloneCss = [
    ':root {',
    '  color-scheme: light dark;',
    buildTokenDeclarations(LIGHT_SEMANTIC_TOKENS),
    '}',
    '@media (prefers-color-scheme: dark) {',
    '  :root {',
    buildTokenDeclarations(DARK_SEMANTIC_TOKENS),
    '  }',
    '}',
    'html, body {',
    '  margin: 0;',
    '  padding: 16px;',
    '  background: var(--background);',
    '  color: var(--foreground);',
    "  font-family: system-ui, -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif;",
    '  font-size: 14px;',
    '}',
  ].join('\n')

  const rawCaptured = typeof options.capturedCss === 'string' ? options.capturedCss.trim() : ''
  const sanitizedCaptured = rawCaptured.length > 0 ? sanitizeExportedStyleText(rawCaptured) : ''
  const hasTailwind = headReferencesTailwindCdn(parsed.headInnerHtml)
  // Strip Tailwind CDN and tighten CSP ONLY when live capture positively verified Tailwind loaded & emitted styles.
  const canStripTailwindCdn =
    hasTailwind && sanitizedCaptured.length > 0 && options.tailwindCaptured === true
  const effectiveHead = canStripTailwindCdn
    ? stripTailwindScriptTag(parsed.headInnerHtml)
    : parsed.headInnerHtml

  const capturedStyleTag =
    sanitizedCaptured.length > 0
      ? `  <style data-bmd-exported-styles="true">\n${sanitizedCaptured}\n  </style>`
      : null

  // When Tailwind CDN script was stripped in favor of inlined styles, tighten offline CSP to zero remote scripts.
  const effectiveCsp = canStripTailwindCdn
    ? EMBED_HTML_CSP.replace(` ${ALLOWED_TAILWIND_SCRIPT_URL}`, '')
    : EMBED_HTML_CSP

  const bodyAttrs = serializeBodyAttrs(parsed.bodyAttrs)

  return [
    '<!DOCTYPE html>',
    '<html lang="en">',
    '<head>',
    '  <meta charset="utf-8">',
    `  <meta http-equiv="Content-Security-Policy" content="${escapeHtmlAttr(effectiveCsp)}">`,
    '  <meta name="viewport" content="width=device-width, initial-scale=1">',
    `  <style>\n${standaloneCss}\n  </style>`,
    ...(capturedStyleTag ? [capturedStyleTag] : []),
    `  <script>${STANDALONE_THEME_SCRIPT}</script>`,
    effectiveHead,
    '</head>',
    `<body${bodyAttrs}>`,
    parsed.bodyInnerHtml,
    '</body>',
    '</html>',
  ].join('\n')
}

function slugifyFilename(title: string | null): string {
  const base = (title ?? 'interactive-widget')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48)
  return `${base || 'interactive-widget'}.html`
}

export type StandaloneDownloadResult =
  | {
      readonly ok: true
      readonly filename: string
      readonly offlineStylesInlined: boolean
      readonly requiresNetworkTailwind: boolean
    }
  | { readonly ok: false; readonly reason: DisplayText }

export function formatStandaloneDownloadNotice(res: StandaloneDownloadResult): DisplayText {
  if (!res.ok) return msg('downloadFailed', { detail: res.reason })
  if (res.requiresNetworkTailwind) {
    return msg('savedCdn', { filename: res.filename })
  }
  if (res.offlineStylesInlined) {
    return msg('savedOffline', { filename: res.filename })
  }
  return msg('saved', { filename: res.filename })
}

export function downloadStandaloneHtml(
  parsed: ParsedEmbedHtml,
  displayTitle: string | null,
  options: BuildStandaloneDownloadOptions = {},
): StandaloneDownloadResult {
  if (typeof document === 'undefined' || typeof Blob === 'undefined' || typeof URL === 'undefined') {
    return { ok: false, reason: msg('noDownload') }
  }

  try {
    const hasTailwind = headReferencesTailwindCdn(parsed.headInnerHtml)
    const sanitizedCaptured =
      typeof options.capturedCss === 'string' && options.capturedCss.trim().length > 0
        ? sanitizeExportedStyleText(options.capturedCss.trim())
        : ''
    const tailwindInlined =
      hasTailwind && sanitizedCaptured.length > 0 && options.tailwindCaptured === true
    const offlineStylesInlined =
      tailwindInlined || (!hasTailwind && sanitizedCaptured.length > 0)
    const html = buildStandaloneDownloadHtml(parsed, {
      capturedCss: sanitizedCaptured,
      tailwindCaptured: options.tailwindCaptured === true,
    })
    const blob = new Blob([html], { type: 'text/html;charset=utf-8' })
    const objectUrl = URL.createObjectURL(blob)
    const filename = slugifyFilename(displayTitle)

    const anchor = document.createElement('a')
    anchor.href = objectUrl
    anchor.download = filename
    anchor.rel = 'noopener noreferrer'
    anchor.style.display = 'none'
    document.body.appendChild(anchor)
    anchor.click()
    anchor.remove()

    setTimeout(() => {
      try {
        URL.revokeObjectURL(objectUrl)
      } catch {
        // ignore revoke errors
      }
    }, 1000)

    return {
      ok: true,
      filename,
      offlineStylesInlined,
      requiresNetworkTailwind: hasTailwind && !tailwindInlined,
    }
  } catch (err) {
    return {
      ok: false,
      reason: err instanceof Error ? err.message : msg('downloadError'),
    }
  }
}
