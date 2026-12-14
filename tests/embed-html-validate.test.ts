// @vitest-environment jsdom
import { display, english } from '../src/client/messages.ts'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import {
  MAX_EMBED_HTML_BYTES,
  MAX_FILE_EMBED_HTML_BYTES,
  parseEmbedHtmlFileDirective,
  validateEmbedHtmlPayload,
} from '../src/client/embed-html/validate.ts'

const ROOT = resolve(import.meta.dirname, '..')

function extractInlineGenerativeUiExample(): string {
  const md = readFileSync(resolve(ROOT, 'examples/generative-ui.md'), 'utf8')
  const match = /```embed-html title="Backlog after one minute"\n([\s\S]*?)\n```/.exec(md)
  if (!match) throw new Error('Inline embed-html example not found in examples/generative-ui.md')
  return match[1]
}

describe('validateEmbedHtmlPayload', () => {
  it('GUI-1: only an explicit document end produces a streaming candidate, without leaking the probe', () => {
    const valid = validateEmbedHtmlPayload('<HTML><body><i>Hi</i></body></HTML >\r\n')
    expect(valid).toMatchObject({ ok: true, documentClosed: true })
    expect(JSON.stringify(valid)).not.toContain('bmd-document-end')
    for (const source of [
      '<div>Fragment</div>',
      '<html><body><b>Hi</b><style>/* </html>',
      '<html><body><b>Hi</b><div title="</html>',
      '<html><body><b>Hi</b></body></html><!--bmd-document-end--><script>let x = "</html>',
    ]) {
      const result = validateEmbedHtmlPayload(source)
      expect(result).toMatchObject({ ok: true, documentClosed: false })
      expect(JSON.stringify(result)).not.toContain('bmd-document-end')
    }
  })

  it('accepts the inline example from examples/generative-ui.md and extracts title', () => {
    const res = validateEmbedHtmlPayload(extractInlineGenerativeUiExample())
    expect(res.ok).toBe(true)
    if (!res.ok) return
    expect(res.parsed.title).toBe('Backlog after one minute')
    expect(res.parsed.bodyInnerHtml).toContain('id="workers"')
    expect(res.parsed.headInnerHtml).toContain('accent-color: var(--primary)')
  })

  it('accepts minimal HTML fragments and preserves safe body attributes while stripping on* handlers', () => {
    const html = `<body class="bg-transparent p-0" data-test="1" onclick="alert(1)"><div id="app">Hi</div></body>`
    const res = validateEmbedHtmlPayload(html)
    expect(res.ok).toBe(true)
    if (!res.ok) return
    expect(res.parsed.bodyAttrs).toEqual([
      ['class', 'bg-transparent p-0'],
      ['data-test', '1'],
    ])
    expect(res.parsed.bodyInnerHtml).toContain('<div id="app">Hi</div>')
  })

  it('strips <base> tags from head and body during parsing', () => {
    const html = `<!DOCTYPE html><html><head><base href="https://evil.example/"><style>p{color:red}</style></head><body><base href="https://evil.example/"><p>Ok</p></body></html>`
    const res = validateEmbedHtmlPayload(html)
    expect(res.ok).toBe(true)
    if (!res.ok) return
    expect(res.parsed.headInnerHtml.toLowerCase()).not.toContain('<base')
    expect(res.parsed.bodyInnerHtml.toLowerCase()).not.toContain('<base')
  })

  it('rejects empty, oversized, bare prose, comment-only, and JSON payloads', () => {
    expect(validateEmbedHtmlPayload('').ok).toBe(false)
    expect(validateEmbedHtmlPayload('   \n  ').ok).toBe(false)
    expect(validateEmbedHtmlPayload(`<div>${'a'.repeat(MAX_EMBED_HTML_BYTES)}</div>`).ok).toBe(false)
    expect(validateEmbedHtmlPayload('Just plain prose with no tags').ok).toBe(false)
    expect(validateEmbedHtmlPayload('<!-- <div>commented out</div> -->').ok).toBe(false)
    expect(validateEmbedHtmlPayload('{"html": "<b>not a widget</b>"}').ok).toBe(false)
  })

  it('rejects leading file: directives in inline validation while parsing strict .html directives separately', () => {
    const fileOnly = validateEmbedHtmlPayload('file: demos/queue.html')
    expect(fileOnly.ok).toBe(false)
    if (!fileOnly.ok) expect(display(english, fileOnly.reason)).toContain('workspace file preview')

    const fileWithHtml = validateEmbedHtmlPayload('file: demos/queue.html\n<div>ignored</div>')
    expect(fileWithHtml.ok).toBe(false)

    const parsedValid = parseEmbedHtmlFileDirective('file: demos/queue.html\ntitle: Queue\nplacement: sidebar')
    expect(parsedValid).toEqual({
      isFileDirective: true,
      ok: true,
      directive: { normalizedPath: 'demos/queue.html', title: 'Queue', placement: 'sidebar' },
    })

    // Rejects .htm, traversal, absolute paths, duplicate file:, and mixed HTML
    expect(parseEmbedHtmlFileDirective('file: demos/queue.htm')).toMatchObject({
      isFileDirective: true,
      ok: false,
    })
    expect(parseEmbedHtmlFileDirective('file: ../secret.html')).toMatchObject({
      isFileDirective: true,
      ok: false,
    })
    expect(parseEmbedHtmlFileDirective('file: demos/a.html\n<div>mixed</div>')).toMatchObject({
      isFileDirective: true,
      ok: false,
    })
    expect(parseEmbedHtmlFileDirective('file: demos/a.html\nfile: demos/b.html')).toMatchObject({
      isFileDirective: true,
      ok: false,
    })
  })

  it('supports parameterized 256 KiB budget for file-backed HTML without loosening 128 KiB inline cap', () => {
    const mediumHtml = `<div>${'a'.repeat(160 * 1024)}</div>`
    expect(validateEmbedHtmlPayload(mediumHtml).ok).toBe(false)
    expect(
      validateEmbedHtmlPayload(mediumHtml, {
        maxBytes: MAX_FILE_EMBED_HTML_BYTES,
        rejectFileDirective: false,
      }).ok,
    ).toBe(true)
    const oversizedFile = `<div>${'a'.repeat(MAX_FILE_EMBED_HTML_BYTES)}</div>`
    expect(
      validateEmbedHtmlPayload(oversizedFile, {
        maxBytes: MAX_FILE_EMBED_HTML_BYTES,
        rejectFileDirective: false,
      }).ok,
    ).toBe(false)
  })

  it('rejects <meta http-equiv="refresh"> redirects', () => {
    const res = validateEmbedHtmlPayload(
      '<!DOCTYPE html><html><head><meta http-equiv="Refresh" content="0;url=https://evil.example"></head><body><p>Hi</p></body></html>',
    )
    expect(res.ok).toBe(false)
    if (!res.ok) expect(display(english, res.reason)).toContain('Meta refresh')
  })
})
