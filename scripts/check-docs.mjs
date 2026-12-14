#!/usr/bin/env node
// Check local links, screenshots and ATX heading anchors in the project's Markdown.
import { execFileSync } from 'node:child_process'
import { existsSync, globSync, readFileSync } from 'node:fs'
import { dirname, resolve, sep } from 'node:path'

const root = resolve(import.meta.dirname, '..')
const files = ['README.md', 'README.zh.md', 'AGENTS.md', ...globSync(['docs/**/*.md', 'examples/**/*.md'], { cwd: root })]
const headings = new Map()
const links = []

for (const file of files) {
  const path = resolve(root, file)
  const anchors = new Set()
  headings.set(path, anchors)
  let fence
  const lines = readFileSync(path, 'utf8').split(/\r?\n/)
  for (const [i, line] of lines.entries()) {
    // Examples contain shorter Markdown fences inside the quoted answer.
    if (fence) {
      if (fence.test(line)) fence = undefined
      continue
    }
    const open = /^ {0,3}(`{3,}|~{3,})/.exec(line)
    if (open) {
      fence = new RegExp('^ {0,3}' + open[1][0] + '{' + open[1].length + ',}\\s*$')
      continue
    }
    const heading = /^ {0,3}#{1,6}\s+(.+)/.exec(line)
    if (heading) {
      const slug = heading[1].trim().toLowerCase().replace(/[^\p{L}\p{N}\p{M}_ -]/gu, '').replaceAll(' ', '-')
      let id = slug
      for (let n = 1; anchors.has(id); n++) id = `${slug}-${n}`
      anchors.add(id)
    }

    const prose = line.replace(/(`+).*?\1/g, '')
    for (const match of prose.matchAll(/\]\(\s*(?:<([^>]+)>|([^\s)]+))|<(?:img|a)\s+[^>]*?(?:src|href)=["']([^"']+)["']/gi)) {
      const url = match[1] ?? match[2] ?? match[3]
      if (/^(?:[a-z][\w+.-]*:|\/\/)/i.test(url)) continue
      links.push({ from: `${file}:${i + 1}`, path, url })
    }
  }
  if (fence) throw new Error(`${file} has an unclosed Markdown fence`)
}

const errors = []
for (const { from, path, url } of links) {
  const [destination, fragment] = url.split('#')
  const file = decodeURIComponent(destination.split('?')[0])
  const target = file ? resolve(dirname(path), file) : path
  if (!(target === root || target.startsWith(root + sep)) || !existsSync(target)) {
    errors.push(`${from} missing local target ${url}`)
  } else if (fragment && headings.has(target) && !headings.get(target).has(decodeURIComponent(fragment))) {
    errors.push(`${from} unknown heading in ${url}`)
  }
}
const readmeCommands = file => Array.from(
  readFileSync(resolve(root, file), 'utf8').matchAll(/^```sh\n([\s\S]*?)^```$/gm), match => match[1],
)
if (JSON.stringify(readmeCommands('README.md')) !== JSON.stringify(readmeCommands('README.zh.md'))) {
  errors.push('Keep shell commands in both README files identical.')
}
if (errors.length) throw new Error(errors.join('\n'))
console.log(`Checked ${links.length} local links across ${files.length} Markdown files.`)
execFileSync(process.execPath, [resolve(root, 'scripts/fixture-server.mjs'), '--check'], { stdio: 'inherit' })
