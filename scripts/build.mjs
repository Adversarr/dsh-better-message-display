#!/usr/bin/env node
/**
 * Build script for dsh-better-message-display using esbuild.
 * Emits:
 *  - lib/index.js               (ESM Host plugin entry)
 *  - lib/client.js              (Minified CJS Client plugin wrapped in window.__ModuleLoader__.load)
 *  - lib/THIRD_PARTY_NOTICES.txt (Bundled runtime dependency license notices)
 */

import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { gzipSync } from 'node:zlib'
import * as esbuild from 'esbuild'

const root = resolve(import.meta.dirname, '..')
const pkg = JSON.parse(readFileSync(resolve(root, 'package.json'), 'utf8'))

const ALLOWED_CLIENT_EXTERNALS = new Set(['react', 'react/jsx-runtime'])

function computeFingerprint() {
  if (process.env.BMD_BUILD_FINGERPRINT) return process.env.BMD_BUILD_FINGERPRINT
  let sha = 'nogit'
  let dirty = ''
  if (existsSync(resolve(root, '.git'))) {
    const options = { cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }
    try {
      sha = execFileSync('git', ['rev-parse', '--short', 'HEAD'], options).trim()
      const status = execFileSync('git', ['status', '--porcelain'], options).trim()
      dirty = status.length > 0 ? '-dirty' : ''
    } catch {
      // A fresh repository may have no commits, or Git may be unavailable.
    }
  }
  const ts = new Date().toISOString().replace(/[-:.TZ]/g, '').slice(0, 14)
  return `${pkg.version}+${sha}${dirty}.${ts}`
}

// Use the last node_modules segment so nested packages, scoped names and
// multiple versions from the pnpm store each resolve to their own files.
function bundledPackages(inputs) {
  const directories = new Set()
  for (const [file, { bytesInOutput }] of Object.entries(inputs)) {
    if (!bytesInOutput) continue
    const match = /^(?:.*\/)?node_modules\/(?:@[^/]+\/)?[^/]+/.exec(file.replaceAll('\\', '/'))
    if (match) directories.add(resolve(root, match[0]))
  }
  const packages = new Map()
  for (const directory of directories) {
    const meta = JSON.parse(readFileSync(resolve(directory, 'package.json'), 'utf8'))
    packages.set(`${meta.name}@${meta.version}`, { directory, meta })
  }
  return packages
}

function noticeFiles(directory) {
  const files = []
  for (const entry of readdirSync(directory, { withFileTypes: true })) {
    if (entry.isDirectory() && /^licenses$/i.test(entry.name)) {
      for (const file of readdirSync(resolve(directory, entry.name), { withFileTypes: true })) {
        if (file.isFile()) files.push(`${entry.name}/${file.name}`)
      }
    }
    if (entry.isFile() && /^(?:licen[sc]e(?:-[\w-]+)?|copying|copyright(?:notice)?|notice|third[_-]party[_-]notices?)(?:\.(?:md|txt))?$/i.test(entry.name)) {
      files.push(entry.name)
    }
  }
  return files.sort()
}

function generateThirdPartyNotices(inputs) {
  const packages = bundledPackages(inputs)
  const sections = [
    `${pkg.name} ${pkg.version} — Third-Party License Notices`,
    'The pre-bundled browser client (lib/client.js) includes code from the following packages:',
    '',
  ]
  for (const id of [...packages.keys()].sort()) {
    const { directory, meta } = packages.get(id)
    const files = noticeFiles(directory)
    if (!files.some(file => /^(?:licen[sc]e|copying)/i.test(file))) {
      throw new Error(`Missing license for bundled dependency ${id}`)
    }
    sections.push('='.repeat(72), `${id} (${meta.license || 'see license text'})`)
    sections.push(`Package: https://www.npmjs.com/package/${meta.name}/v/${meta.version}`)
    if (meta.repository?.url) sections.push(`Repository: ${meta.repository.url}`)
    for (const file of files) {
      const text = readFileSync(resolve(directory, file), 'utf8').trim()
      if (!text) throw new Error(`Empty ${id} ${file}`)
      sections.push('', `--- ${file} ---`, text, '')
    }
  }
  return sections.join('\n')
}

const fingerprint = computeFingerprint()
mkdirSync(resolve(root, 'lib'), { recursive: true })

// 1. Host ESM bundle
await esbuild.build({
  entryPoints: [resolve(root, 'src/index.ts')],
  outfile: resolve(root, 'lib/index.js'),
  bundle: true,
  format: 'esm',
  platform: 'node',
  target: 'node24',
  sourcemap: false,
  define: {
    __BMD_BUILD_FINGERPRINT__: JSON.stringify(fingerprint),
  },
})

// 2. Client CJS bundle wrapped for DSH Client Modules
const clientResult = await esbuild.build({
  absWorkingDir: root,
  entryPoints: [resolve(root, 'src/client/index.tsx')],
  outfile: resolve(root, 'lib/client.js'),
  bundle: true,
  write: false,
  minify: true,
  metafile: true,
  format: 'cjs',
  platform: 'browser',
  target: 'es2022',
  jsx: 'automatic',
  jsxDev: false,
  external: [...ALLOWED_CLIENT_EXTERNALS],
  define: {
    'process.env.NODE_ENV': '"production"',
    __BMD_BUILD_FINGERPRINT__: JSON.stringify(fingerprint),
  },
})

const jsOutputs = clientResult.outputFiles.filter((f) => f.path.endsWith('.js'))
if (jsOutputs.length !== 1 || clientResult.outputFiles.length !== 1) {
  throw new Error(
    `Expected exactly 1 client JS output, got ${clientResult.outputFiles.map((f) => f.path).join(', ')}`,
  )
}

// Verify metafile external imports strictly match ALLOWED_CLIENT_EXTERNALS
const outputEntries = Object.entries(clientResult.metafile.outputs)
if (outputEntries.length !== 1) {
  throw new Error(`Expected exactly 1 metafile output, got ${outputEntries.length}`)
}
const [, clientMeta] = outputEntries[0]
const externalSpecifiers = clientMeta.imports.filter((imp) => imp.external).map((imp) => imp.path)
for (const spec of externalSpecifiers) {
  if (!ALLOWED_CLIENT_EXTERNALS.has(spec)) {
    throw new Error(`Unexpected external client import: ${spec}`)
  }
}
const bundledInputKeys = Object.keys(clientMeta.inputs)
const leakedReactRuntime = bundledInputKeys.filter(
  (p) =>
    p.includes('/react/') ||
    p.includes('/react-dom/') ||
    p.includes('jsx-dev-runtime'),
)
if (leakedReactRuntime.length > 0) {
  throw new Error(`Bundled forbidden React runtime files into lib/client.js: ${leakedReactRuntime.join(', ')}`)
}

const rawClientCode = jsOutputs[0].text
if (rawClientCode.includes('jsx-dev-runtime')) {
  throw new Error('Built lib/client.js references react/jsx-dev-runtime')
}

const wrappedClientCode = [
  `window.__ModuleLoader__.load({ id: ${JSON.stringify(pkg.name)}, factory: (require) => {`,
  'var module = { exports: {} }; var exports = module.exports;',
  rawClientCode,
  'return module.exports; } });',
  '',
].join('\n')

writeFileSync(resolve(root, 'lib/client.js'), wrappedClientCode, 'utf8')
writeFileSync(resolve(root, 'lib/THIRD_PARTY_NOTICES.txt'), generateThirdPartyNotices(clientMeta.inputs), 'utf8')

const rawBytes = Buffer.byteLength(wrappedClientCode, 'utf8')
const gzipBytes = gzipSync(wrappedClientCode).byteLength
console.log(
  `Built ${pkg.name} fingerprint=${fingerprint} client=${(rawBytes / 1024).toFixed(1)}KB raw / ${(gzipBytes / 1024).toFixed(1)}KB gzip externals=[${Array.from(new Set(externalSpecifiers)).sort().join(', ')}]`,
)
