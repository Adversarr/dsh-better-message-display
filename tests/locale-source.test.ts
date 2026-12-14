import { createRequire } from 'node:module'
import { globSync, readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import ts from 'typescript'
import { expect, it } from 'vitest'

const root = resolve(import.meta.dirname, '..')

it('I18N-1 keeps fixed UI text out of JSX and toolbar properties', () => {
  const fields = new Set(['aria-label', 'ariaLabel', 'title', 'tooltip', 'toolbarAriaLabel', 'statusText', 'statusAnnouncement'])
  const findings: string[] = []
  for (const path of globSync('src/client/**/*.tsx', { cwd: root })) {
    const source = ts.createSourceFile(path, readFileSync(resolve(root, path), 'utf8'), ts.ScriptTarget.Latest, true)
    function report(node: ts.Node) {
      const line = source.getLineAndCharacterOfPosition(node.getStart(source)).line + 1
      findings.push(`${path}:${line} ${node.getText(source).trim()}`)
    }
    function check(node: ts.Node) {
      if (ts.isJsxExpression(node) && node.expression) check(node.expression)
      if (ts.isConditionalExpression(node)) {
        check(node.whenTrue)
        check(node.whenFalse)
      }
      if ((ts.isStringLiteralLike(node) || ts.isJsxText(node)) && /\p{L}/u.test(node.text)) report(node)
      if (ts.isTemplateExpression(node) && [node.head, ...node.templateSpans.map(part => part.literal)]
        .some(part => /\p{L}/u.test(part.text))) report(node)
    }
    function visit(node: ts.Node) {
      if (ts.isJsxText(node) || (ts.isJsxExpression(node) && !ts.isJsxAttribute(node.parent))) check(node)
      if ((ts.isJsxAttribute(node) || ts.isPropertyAssignment(node)) && node.initializer &&
        fields.has(node.name.getText(source).replace(/['"]/g, ''))) check(node.initializer)
      ts.forEachChild(node, visit)
    }
    visit(source)
  }
  expect(findings).toEqual([])
})

it('I18N-5 exposes bilingual plugin metadata through the public package exports', () => {
  for (const language of ['en', 'zh']) {
    const file = createRequire(import.meta.url).resolve(`dsh-better-message-display/locale/${language}.json`)
    const { meta } = JSON.parse(readFileSync(file, 'utf8'))
    expect(meta.title).toBe(language === 'en' ? 'Better Message Display' : '消息显示增强')
    expect(meta.description).toMatch(language === 'en' ? /charts/ : /图表/)
  }
})
