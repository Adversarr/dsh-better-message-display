// @vitest-environment jsdom
import { readdirSync, readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import { validateChartSpec } from '../src/client/chart/validate.ts'
import { validateEmbedHtmlPayload } from '../src/client/embed-html/validate.ts'
import { validateMermaidSource } from '../src/client/mermaid/validate.ts'

const directory = resolve(import.meta.dirname, '../examples/demos')
const validators = {
  chart: validateChartSpec,
  'embed-html': validateEmbedHtmlPayload,
  mermaid: validateMermaidSource,
}

describe('Showcase replies', () => {
  for (const file of readdirSync(directory).filter(name => name.endsWith('.md'))) {
    it(`accepts visual blocks in ${file}, including nested examples`, () => {
      const source = readFileSync(resolve(directory, file), 'utf8').replaceAll('\r\n', '\n')
      const replies = [...source.matchAll(/^`````markdown\n([\s\S]*?)\n`````$/gm)]
      expect(replies).toHaveLength(1)
      const reply = replies[0][1]
      const visual = /^(`{3,4}|~{3,4})(chart|mermaid|embed-html)(?:[ \t][^\n]*)?\n([\s\S]*?)\n\1$/gm
      const blocks = [...reply.matchAll(visual)]
      expect(blocks.length).toBeGreaterThan(0)
      for (const [, , language, body] of blocks) {
        const validate = validators[language as keyof typeof validators]
        expect(validate(body)).toMatchObject({ ok: true })
      }
    })
  }
})
