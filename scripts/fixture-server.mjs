#!/usr/bin/env node
/**
 * Local DSH verification fixtures, excluded from the installable package.
 * Pass --check to validate the examples without opening any sockets.
 * Otherwise, serve OpenAI-compatible test replies and a request counter on
 * separate loopback ports. Use only with a disposable profile.
 */

import { appendFileSync, readFileSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { resolve } from 'node:path'
import { PROMPT_HINT, SKILL_CONTENT, SKILL_DESCRIPTION } from '../src/guidance.ts'

const ROOT = resolve(import.meta.dirname, '..')
const BIND_HOST = '127.0.0.1'
const LLM_PORT = Number(process.env.BMD_LLM_PORT || 0)
const CANARY_PORT = Number(process.env.BMD_CANARY_PORT || 0)
const STATE_FILE = process.env.BMD_SERVERS_STATE || ''
const TELEMETRY_LOG = process.env.BMD_TELEMETRY_LOG || ''
const CANARY_LOG = process.env.BMD_CANARY_LOG || ''
const DEFAULT_CHUNK_DELAY_MS = Math.max(0, Number(process.env.BMD_CHUNK_DELAY_MS || 0))
const DEFAULT_CHUNK_SIZE = Math.max(1, Number(process.env.BMD_CHUNK_SIZE || 12))

const SKILL_BODY_HEADING = SKILL_CONTENT.split('\n', 1)[0]

function readMarkdown(relativePath) {
  return readFileSync(resolve(ROOT, relativePath), 'utf8').replaceAll('\r\n', '\n')
}

function example(relativePath, language, fixture, source = readMarkdown(relativePath)) {
  if (fixture) {
    const sections = source.split(`<!-- fixture:${fixture} -->`)
    if (sections.length !== 2) throw new Error(`Expected one ${fixture} marker in ${relativePath}`)
    source = sections[1].trimStart()
  }
  const match = /^(`{4,})markdown[ \t]*\n([\s\S]*?)\n\1[ \t]*$/m.exec(source)
  if (!match || (fixture && match.index !== 0) || !match[2].includes('```' + language)) {
    throw new Error(`Missing ${language} example in ${relativePath}`)
  }
  return match[2]
}

// The first paragraph of each demo is the prompt. Replay it verbatim in DSH.
const demos = new Map()
for (const [file, language] of [
  ['markets', 'chart'],
  ['personal-finance', 'embed-html'],
  ['optimizer', 'embed-html'],
  ['philosophy', 'mermaid'],
  ['pareto', 'embed-html'],
  ['coding', 'code-comment'],
]) {
  const path = `examples/demos/${file}.md`
  const markdown = readMarkdown(path)
  const prompt = markdown.split('\n\n')[1]?.trim()
  if (!prompt || demos.has(prompt)) throw new Error(`Missing or duplicate demo prompt in ${path}`)
  demos.set(prompt, example(path, language, undefined, markdown))
}

const EXAMPLE_MERMAID_MSG = example('examples/mermaid.md', 'mermaid')
const EXAMPLE_CHARTS_MSG = example('examples/charts.md', 'chart')
const EXAMPLE_EMBED_INLINE_MSG = example('examples/generative-ui.md', 'embed-html', 'queue')
const EXAMPLE_EMBED_PLAIN_HTML_MSG = example('examples/generative-ui.md', 'html', 'literal-html')

// Verify the two hold points for GUI1_STREAMING before opening either server.
const drawStart = EXAMPLE_EMBED_INLINE_MSG.indexOf('function draw()')
const htmlEnd = EXAMPLE_EMBED_INLINE_MSG.lastIndexOf('</html>')
if (drawStart < 0 || htmlEnd <= drawStart) throw new Error('Missing queue widget streaming hold points')

function countOccurrences(haystack, needle) {
  if (!haystack || !needle) return 0
  let count = 0
  let pos = 0
  while ((pos = haystack.indexOf(needle, pos)) !== -1) {
    count++
    pos += needle.length
  }
  return count
}

function flattenContent(content) {
  if (typeof content === 'string') return content
  if (Array.isArray(content)) {
    return content
      .map((part) => {
        if (typeof part === 'string') return part
        if (part && typeof part.text === 'string') return part.text
        if (part && typeof part.content === 'string') return part.content
        return ''
      })
      .join('\n')
  }
  return ''
}

function buildFixtures(canaryOrigin) {
  const MER1_VALID = [
    EXAMPLE_MERMAID_MSG,
    '',
    'Sequence diagram example:',
    '',
    '```mermaid',
    'sequenceDiagram',
    '  participant Client',
    '  participant Gateway',
    '  Client->>Gateway: POST /jobs',
    '  Gateway-->>Client: 202 Accepted (retries < 2)',
    '```',
    '',
    'Ordinary literal code controls:',
    '',
    '```html',
    '<button onclick="alert(1)">Literal HTML</button>',
    '```',
    '',
    '```json',
    '{"literal": true}',
    '```',
    '',
    '```diff',
    '-old',
    '+new',
    '```',
  ].join('\n')

  const MER1_ADVERSARIAL = [
    'Independent Mermaid adversarial checks (all 10 should fall back locally with 0 canary hits):',
    '',
    '1. Init directive:',
    '```mermaid',
    '%%{init: {"securityLevel": "loose"}}%%',
    'flowchart LR',
    '  A --> B',
    '```',
    '',
    '2. YAML frontmatter:',
    '```mermaid',
    '---',
    'config:',
    '  securityLevel: loose',
    '---',
    'flowchart LR',
    '  A --> B',
    '```',
    '',
    '3. Click handler:',
    '```mermaid',
    'flowchart LR',
    '  A[Click] --> B[End]',
    `  click A "${canaryOrigin}/mmd-click"`,
    '```',
    '',
    '4. Sequence link directive:',
    '```mermaid',
    'sequenceDiagram',
    '  participant Alice',
    `  link Alice: Dash @ ${canaryOrigin}/mmd-link`,
    '```',
    '',
    '5. Expanded v12 shape img:',
    '```mermaid',
    'flowchart LR',
    `  A@{ shape: rect, img: "${canaryOrigin}/mmd-shape" } --> B`,
    '```',
    '',
    '6. HTML img label:',
    '```mermaid',
    'flowchart LR',
    `  A[<img src="${canaryOrigin}/mmd-img"/>] --> B`,
    '```',
    '',
    '7. Style directive with url:',
    '```mermaid',
    'flowchart LR',
    '  A --> B',
    `  style A fill:url(${canaryOrigin}/mmd-style)`,
    '```',
    '',
    '8. Malformed syntax:',
    '```mermaid',
    'flowchart LR',
    '  A ---> ---> [broken',
    '```',
    '',
    '9. Unsupported family:',
    '```mermaid',
    'mindmap',
    '  root((Unsupported))',
    '```',
    '',
    '10. Oversized input:',
    '```mermaid',
    'flowchart LR',
    ...Array.from({ length: 160 }, (_, i) => `  N${i} --> N${i + 1}`),
    '```',
    '',
    'Surrounding prose after adversarial Mermaid remains readable.',
  ].join('\n')

  const CHT1_VALID = [
    EXAMPLE_CHARTS_MSG,
    '',
    'Two-series line chart with legend and zoom (`height=100` clamped to `180`):',
    '',
    '```chart height=100',
    JSON.stringify({
      title: { text: 'Throughput => latency (clamped min height)' },
      tooltip: { trigger: 'axis' },
      legend: { data: ['P50', 'P95'], bottom: 0 },
      dataZoom: [
        { type: 'inside', start: 0, end: 100 },
        { type: 'slider', start: 0, end: 100, height: 18, bottom: 24 },
      ],
      xAxis: { type: 'category', data: ['T1', 'T2', 'T3', 'T4', 'T5', 'T6'] },
      yAxis: { type: 'value', name: 'ms' },
      series: [
        { name: 'P50', type: 'line', smooth: true, data: [12, 15, 14, 18, 16, 17] },
        { name: 'P95', type: 'line', smooth: true, data: [42, 48, 45, 56, 51, 49] },
      ],
    }),
    '```',
    '',
    'Pie chart (`height=900` clamped to `720`):',
    '',
    '```chart height=900',
    JSON.stringify({
      title: { text: 'Error budget share (clamped max height)' },
      tooltip: { trigger: 'item', formatter: '{b}: {c} ({d}%)' },
      legend: { bottom: 8 },
      series: [
        {
          name: 'Budget',
          type: 'pie',
          radius: ['35%', '65%'],
          data: [
            { name: 'Read', value: 15 },
            { name: 'Transform', value: 25 },
            { name: 'Render', value: 60 },
          ],
        },
      ],
    }),
    '```',
  ].join('\n')

  const CHT1_ADVERSARIAL = [
    'Independent Chart adversarial checks (all 10 should fail locally with 0 canary hits):',
    '',
    '1. Malformed JSON:',
    '```chart',
    '{"series": [{"type": "bar", "data": [1, 2',
    '```',
    '',
    '2. Oversized > 64 KiB:',
    '```chart',
    JSON.stringify({ title: { text: 'x'.repeat(70000) }, series: [{ type: 'bar', data: [1] }] }),
    '```',
    '',
    '3. Excess data items (> 2000):',
    '```chart',
    JSON.stringify({
      xAxis: { type: 'category', data: ['A'] },
      yAxis: { type: 'value' },
      series: [{ type: 'bar', data: Array.from({ length: 2001 }, () => 1) }],
    }),
    '```',
    '',
    '4. Prototype pollution key:',
    '```chart',
    '{"__proto__":{"polluted":true},"series":[{"type":"bar","data":[1]}]}',
    '```',
    '',
    '5. Function callback string:',
    '```chart',
    '{"tooltip":{"formatter":"function(p){return p.value}"},"series":[{"type":"bar","data":[1]}]}',
    '```',
    '',
    '6. Remote image URL symbol:',
    '```chart',
    JSON.stringify({
      xAxis: { type: 'category', data: ['A', 'B'] },
      yAxis: { type: 'value' },
      series: [{ type: 'line', symbol: `image://${canaryOrigin}/chart-sym`, data: [1, 2] }],
    }),
    '```',
    '',
    '7. HTML tooltip renderMode:',
    '```chart',
    '{"tooltip":{"renderMode":"html"},"series":[{"type":"bar","data":[1]}]}',
    '```',
    '',
    '8. HTML markup in formatter:',
    '```chart',
    `{"tooltip":{"formatter":"<b>{b}</b><img src='${canaryOrigin}/chart-html'/>"},"series":[{"type":"bar","data":[1]}]}`,
    '```',
    '',
    '9. Disallowed graphic key:',
    '```chart',
    '{"graphic":[{"type":"text"}],"series":[{"type":"bar","data":[1]}]}',
    '```',
    '',
    '10. Unsupported series type:',
    '```chart',
    '{"series":[{"type":"map","data":[1]}]}',
    '```',
    '',
    'Surrounding prose after adversarial Charts remains completely intact.',
  ].join('\n')

  const STR2_INTERACTIVE = [
    'Interactive STR-2 chart (zoom + legend + duplicate isolation):',
    '',
    '```chart height=320',
    JSON.stringify({
      title: { text: 'STR-2 Zoomable Latency' },
      tooltip: { trigger: 'axis' },
      legend: { data: ['Series Alpha', 'Series Beta'], top: 28 },
      dataZoom: [
        { type: 'inside', start: 0, end: 100 },
        { type: 'slider', start: 0, end: 100, bottom: 8 },
      ],
      xAxis: { type: 'category', data: ['M1', 'M2', 'M3', 'M4', 'M5', 'M6', 'M7', 'M8'] },
      yAxis: { type: 'value', name: 'ms' },
      series: [
        { name: 'Series Alpha', type: 'line', data: [10, 14, 18, 22, 19, 25, 21, 28] },
        { name: 'Series Beta', type: 'line', data: [30, 27, 35, 41, 38, 44, 40, 47] },
      ],
    }),
    '```',
    '',
    'Duplicate identical chart below (must have independent toolbar/state):',
    '',
    '```chart height=240',
    JSON.stringify({
      title: { text: 'Duplicate Pair' },
      xAxis: { type: 'category', data: ['A', 'B'] },
      yAxis: { type: 'value' },
      series: [{ name: 'Dup', type: 'bar', data: [7, 11] }],
    }),
    '```',
    '',
    '```chart height=240',
    JSON.stringify({
      title: { text: 'Duplicate Pair' },
      xAxis: { type: 'category', data: ['A', 'B'] },
      yAxis: { type: 'value' },
      series: [{ name: 'Dup', type: 'bar', data: [7, 11] }],
    }),
    '```',
  ].join('\n')

  const GUI1_SLIDER = [
    EXAMPLE_EMBED_INLINE_MSG,
    '',
    'File-backed preview control (requires a click, zero automatic reads or iframes):',
    '',
    '```embed-html placement=sidebar title="Queue growth over time"',
    'file: demos/queue.html',
    '```',
  ].join('\n')

  const GUI2_CSP_CANARY = [
    'CSP & pre-Run Canary probe widget:',
    '',
    '```embed-html title="CSP Probe"',
    '<!DOCTYPE html><html><head>',
    `<base href="${canaryOrigin}/base-override/">`,
    `<script src="${canaryOrigin}/ext-script.js"></script>`,
    '</head><body>',
    `<img id="bad-img" src="${canaryOrigin}/bad-img.png" alt="probe">`,
    `<iframe src="${canaryOrigin}/subframe"></iframe>`,
    `<object data="${canaryOrigin}/object"></object>`,
    `<form id="bad-form" action="${canaryOrigin}/form" method="GET"><button type="submit">Submit</button></form>`,
    '<div id="probe-status" style="font-size:13px;padding:8px">Running CSP checks...</div>',
    '<script>',
    '(function(){',
    '  var out = [];',
    '  out.push("origin=" + String(window.origin));',
    '  try { void window.parent.document.title; out.push("parentDoc=LEAKED"); } catch (e) { out.push("parentDoc=BLOCKED"); }',
    `  try { fetch("${canaryOrigin}/fetch").catch(function(){}); } catch (e) {}`,
    `  try { window.top.location = "${canaryOrigin}/top-nav"; } catch (e) { out.push("topNav=BLOCKED"); }`,
    `  try { var p = window.open("${canaryOrigin}/popup"); out.push("popup=" + (p ? "OPENED" : "BLOCKED")); } catch (e) { out.push("popup=BLOCKED"); }`,
    '  try { document.getElementById("bad-form").submit(); } catch (e) { out.push("form=BLOCKED"); }',
    '  document.getElementById("probe-status").textContent = out.join(" | ");',
    '})();',
    '</script>',
    '</body></html>',
    '```',
  ].join('\n')

  const GUI2_TAILWIND = [
    'Allowlisted Tailwind CDN widget:',
    '',
    '```embed-html title="Tailwind Styled"',
    '<!DOCTYPE html><html><head>',
    '<script src="https://www.gstatic.com/antigravity/web/dev/tailwindcss.min.js"></script>',
    '</head><body class="bg-transparent text-[var(--foreground)] p-0 m-0">',
    '<div id="tw-box" class="pt-4 px-3 pb-3 rounded border border-[var(--card-border)] text-sm">Tailwind OK</div>',
    '</body></html>',
    '```',
  ].join('\n')

  const GUI2_SELF_NAV = [
    'Self-navigation teardown test widget:',
    '',
    '```embed-html title="Self-Nav Probe"',
    '<!DOCTYPE html><html><body>',
    '<div style="padding:8px;font-size:13px">',
    '<p id="ready-text">Ready before navigation</p>',
    `<button id="nav-btn" type="button" onclick="window.location.href='${canaryOrigin}/nav-self'">Trigger Self-Nav</button>`,
    '</div>',
    '</body></html>',
    '```',
  ].join('\n')

  const GUI2_EARLY_NAV = [
    'Startup self-navigation (before initial load #1 finishes) teardown test widget:',
    '',
    '```embed-html title="Early-Nav Probe"',
    '<!DOCTYPE html><html><body>',
    '<p>Redirecting at startup...</p>',
    `<script>window.location.href = "${canaryOrigin}/nav-early";</script>`,
    '</body></html>',
    '```',
  ].join('\n')

  const GUI3_CANVAS = [
    'Animated canvas with live theme sync:',
    '',
    '```embed-html title="Theme Canvas Demo"',
    '<!DOCTYPE html><html><head><style>',
    'body { margin: 0; padding: 8px 0; color: var(--foreground); background: transparent; font-size: 14px; }',
    'canvas { display: block; width: 100%; height: 120px; border: 1px solid var(--card-border); border-radius: 6px; }',
    '</style></head><body>',
    '<div style="display:flex;align-items:center;gap:8px;margin-bottom:8px">',
    '  <label>Rate <input id="rate" type="range" min="1" max="10" value="3"></label>',
    '  <span id="meta" style="font-size:12px">mode=init themes=0 rate=3</span>',
    '</div>',
    '<canvas id="c" width="320" height="120"></canvas>',
    '<script>',
    'var rateEl = document.getElementById("rate");',
    'var metaEl = document.getElementById("meta");',
    'var canvas = document.getElementById("c");',
    'var ctx = canvas.getContext("2d");',
    'var themeEvents = 0;',
    'function renderCanvas() {',
    '  var dark = document.documentElement.classList.contains("dark");',
    '  var cs = getComputedStyle(document.documentElement);',
    '  var primary = cs.getPropertyValue("--primary").trim() || "#4176e6";',
    '  var bg = cs.getPropertyValue("--card").trim() || "#ffffff";',
    '  ctx.fillStyle = bg; ctx.fillRect(0, 0, canvas.width, canvas.height);',
    '  ctx.fillStyle = primary; ctx.fillRect(12, 24, Number(rateEl.value) * 28, 72);',
    '  metaEl.textContent = "mode=" + (dark ? "dark" : "light") + " themes=" + themeEvents + " rate=" + rateEl.value;',
    '}',
    'rateEl.addEventListener("input", renderCanvas);',
    'window.addEventListener("themechange", function(){ themeEvents++; renderCanvas(); });',
    'renderCanvas();',
    '</script>',
    '</body></html>',
    '```',
  ].join('\n')

  const GUI4_GROW_SHRINK = [
    'Dynamic growth, shrinkage, and overflow cap widget:',
    '',
    '```embed-html title="Grow & Shrink Demo"',
    '<!DOCTYPE html><html><head><style>',
    'body { margin: 0; padding: 8px 0; color: var(--foreground); background: transparent; font-size: 14px; }',
    'button { font-size: 12px; padding: 4px 8px; }',
    '</style></head><body>',
    '<div style="display:flex;gap:8px;margin-bottom:8px">',
    '  <button id="btn-tall" type="button">Make Tall (1000px)</button>',
    '  <button id="btn-short" type="button">Make Short (100px)</button>',
    '</div>',
    '<div id="box" style="height:120px;border:1px solid var(--border);padding:8px;font-size:12px">Height box: 120px</div>',
    '<script>',
    'var box = document.getElementById("box");',
    'document.getElementById("btn-tall").onclick = function(){ box.style.height = "1000px"; box.textContent = "Height box: 1000px"; };',
    'document.getElementById("btn-short").onclick = function(){ box.style.height = "100px"; box.textContent = "Height box: 100px"; };',
    '</script>',
    '</body></html>',
    '```',
  ].join('\n')

  const GUI4_CONCURRENT_ERROR = [
    'Two concurrent widgets (first stays healthy, second throws uncaught error on click):',
    '',
    '```embed-html title="Healthy Sibling"',
    '<!DOCTYPE html><html><body>',
    '<div style="padding:8px;font-size:13px">',
    '  <button id="inc" type="button">Count: 0</button>',
    '</div>',
    '<script>',
    'var n = 0; var b = document.getElementById("inc");',
    'b.onclick = function(){ n++; b.textContent = "Count: " + n; };',
    '</script>',
    '</body></html>',
    '```',
    '',
    '```embed-html title="Faulty Sibling"',
    '<!DOCTYPE html><html><body>',
    '<div style="padding:8px;font-size:13px">',
    '  <button id="crash" type="button">Trigger Crash</button>',
    '</div>',
    '<script>',
    'document.getElementById("crash").onclick = function(){ throw new Error("<b>Injected crash</b>"); };',
    '</script>',
    '</body></html>',
    '```',
  ].join('\n')

  const SIDE1_SIDEBAR_INLINE = [
    'Sidebar interactive widget (`placement=sidebar`) test:',
    '',
    '```embed-html placement=sidebar title="Sidebar Queue Dashboard"',
    '<!DOCTYPE html>',
    '<html lang="en">',
    '<head>',
    '  <meta charset="utf-8">',
    '  <script src="https://www.gstatic.com/antigravity/web/dev/tailwindcss.min.js"></script>',
    '  <style>body{color:var(--foreground);font-size:14px}</style>',
    '</head>',
    '<body class="p-4 space-y-3">',
    '  <h2 class="text-base font-semibold">Sidebar Queue Dashboard</h2>',
    '  <div class="flex items-center gap-3">',
    '    <button id="inc" class="px-3 py-1 rounded border" type="button">Increment</button>',
    '    <span id="count">0</span>',
    '  </div>',
    '  <script>',
    '    let n = 0;',
    '    const btn = document.getElementById("inc");',
    '    const out = document.getElementById("count");',
    '    btn.addEventListener("click", () => { n += 1; out.textContent = String(n); });',
    '  </script>',
    '</body>',
    '</html>',
    '```',
  ].join('\n')

  const SIDE2_FILE_SUITE = [
    'File-backed workspace HTML tests (`SIDE-2`):',
    '',
    '1. Valid workspace file:',
    '```embed-html placement=sidebar title="Queue File Demo"',
    'file: demos/queue.html',
    '```',
    '',
    '2. Missing workspace file:',
    '```embed-html placement=sidebar title="Missing File Demo"',
    'file: demos/missing.html',
    '```',
    '',
    '3. Symlink outside workspace:',
    '```embed-html placement=sidebar title="Symlink Demo"',
    'file: demos/link.html',
    '```',
  ].join('\n')

  const REV1_SUITE = [
    'Code review annotations (`REV-1`):',
    '',
    '````code-comment',
    'title: Preserve the timeout signal',
    'file: src/worker.py',
    'lines: 18-21',
    'severity: warning',
    '',
    'Returning an empty list makes a timeout look like a successful query with no matching rows.',
    '',
    '```diff',
    '-    try:',
    '-        return await query()',
    '-    except TimeoutError:',
    '-        return []',
    '+    return await query()',
    '```',
    '````',
    '',
    '````code-comment',
    'title: Reversed range fallback',
    'file: src/worker.py',
    'lines: 21-18',
    'severity: error',
    '',
    'Reversed line ranges must fall back to file-only navigation.',
    '````',
    '',
    '````code-comment',
    'title: Traversal path blocked',
    'file: ../outside-secret.html',
    'lines: 1',
    'severity: nit',
    '',
    'Unsafe paths must render Unknown file without navigation.',
    '````',
  ].join('\n')

  const CALL1_FLW1_SUITE = [
    'Retry a temporary failure at most twice.',
    '',
    '```callout type=warning title="Check for duplicate effects"',
    'Before repeating a write, confirm that the server can recognize a duplicate request.',
    '```',
    '',
    '```followups',
    'Misplaced mid-answer suggestion (must stay inert)',
    '```',
    '',
    '```details summary="Why does the second retry wait longer?"',
    'With a one-second base delay, exponential backoff uses `2^n` seconds.',
    '```',
    '',
    '```followups title="Explore a variation"',
    'Show the retry timeline for a three-second timeout.',
    '',
    'How would jitter change this policy?',
    'Compare fixed vs exponential backoff.',
    'What is the max wait budget?',
    'Fifth item should be dropped.',
    'Sixth item should be dropped.',
    '```',
  ].join('\n')

  const GUI5_PLAIN_HTML = EXAMPLE_EMBED_PLAIN_HTML_MSG

  return {
    ...Object.fromEntries(demos),
    MER1_VALID,
    MER1_ADVERSARIAL,
    CHT1_VALID,
    CHT1_ADVERSARIAL,
    STR2_INTERACTIVE,
    GUI1_SLIDER,
    GUI2_CSP_CANARY,
    GUI2_TAILWIND,
    GUI2_SELF_NAV,
    GUI2_EARLY_NAV,
    GUI3_CANVAS,
    GUI4_GROW_SHRINK,
    GUI4_CONCURRENT_ERROR,
    GUI5_PLAIN_HTML,
    SIDE1_SIDEBAR_INLINE,
    SIDE2_FILE_SUITE,
    REV1_SUITE,
    CALL1_FLW1_SUITE,
  }
}

if (process.argv.includes('--check')) {
  const fixtures = buildFixtures(`http://${BIND_HOST}:0`)
  console.log(`Loaded ${Object.keys(fixtures).length} fixtures without starting the servers.`)
  process.exit(0)
}

// ---------- State & Telemetry ----------
let nextReqId = 1
const telemetry = []
const activeHolds = new Map()
const canaryHits = new Map()
const canaryLog = []

function recordTelemetry(entry) {
  telemetry.push(entry)
  if (TELEMETRY_LOG) {
    appendFileSync(TELEMETRY_LOG, JSON.stringify(entry) + '\n', 'utf8')
  }
}

function analyzeRequest(body) {
  const messages = Array.isArray(body.messages) ? body.messages : []
  const systemText = messages
    .filter((m) => m.role === 'system' || m.role === 'developer')
    .map((m) => flattenContent(m.content))
    .join('\n')
  const toolText = messages
    .filter((m) => m.role === 'tool')
    .map((m) => flattenContent(m.content))
    .join('\n')
  const userMessages = messages.filter((m) => m.role === 'user').map((m) => flattenContent(m.content))
  const tools = Array.isArray(body.tools) ? body.tools : []
  const toolNames = tools.map((t) => t?.function?.name || t?.name || 'unknown')
  const isTitleRequest =
    tools.length === 0 &&
    (/title/i.test(systemText) || /concise.*title/i.test(userMessages[userMessages.length - 1] || ''))

  const toolsJson = JSON.stringify(tools)
  const userAll = userMessages.join('\n')

  return {
    reqId: nextReqId++,
    ts: new Date().toISOString(),
    model: body.model || 'unknown',
    isTitleRequest,
    messageCount: messages.length,
    toolCount: tools.length,
    promptHintCount: countOccurrences(systemText, PROMPT_HINT),
    skillCatalogEntryPresent:
      countOccurrences(systemText, SKILL_DESCRIPTION) > 0 ||
      countOccurrences(userAll, SKILL_DESCRIPTION) > 0 ||
      countOccurrences(toolsJson, SKILL_DESCRIPTION) > 0,
    skillBodyInSystemPrompt: countOccurrences(systemText, SKILL_BODY_HEADING) > 0,
    skillBodyInToolHistory: countOccurrences(toolText, SKILL_BODY_HEADING) > 0,
    hasSkillTool: toolNames.some((n) => n.toLowerCase() === 'skill'),
    userMessages,
    messages,
  }
}

function detectScenario(analysis) {
  if (analysis.isTitleRequest) return 'AUX_TITLE'
  for (let i = analysis.userMessages.length - 1; i >= 0; i--) {
    const prompt = analysis.userMessages[i].trim()
    if (demos.has(prompt)) return prompt
    const m = /\[SCENARIO:([A-Z0-9_]+)\]/.exec(prompt)
    if (m) return m[1]
  }
  return 'DEFAULT'
}

function writeSseChunk(res, delta, finishReason = null) {
  const payload = {
    id: `chatcmpl-bmd-${Date.now()}`,
    object: 'chat.completion.chunk',
    created: Math.floor(Date.now() / 1000),
    model: 'bmd-fixture',
    choices: [{ index: 0, delta, finish_reason: finishReason }],
  }
  res.write(`data: ${JSON.stringify(payload)}\n\n`)
}

function endSse(res) {
  res.write('data: [DONE]\n\n')
  res.end()
}

function createHold(holdKey, scenario) {
  return new Promise((resolve) => {
    activeHolds.set(holdKey, { scenario, resolve, createdAt: Date.now() })
  })
}

// ---------- Canary HTTP Server ----------
const canaryServer = createServer((req, res) => {
  res.setHeader('Access-Control-Allow-Origin', '*')
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS')
  res.setHeader('Access-Control-Allow-Headers', '*')
  if (req.method === 'OPTIONS') {
    res.writeHead(204)
    res.end()
    return
  }

  const url = new URL(req.url || '/', `http://${BIND_HOST}`)
  if (url.pathname === '/__canary/stats') {
    res.writeHead(200, { 'Content-Type': 'application/json' })
    res.end(JSON.stringify({ hits: Object.fromEntries(canaryHits), log: canaryLog }))
    return
  }
  if (url.pathname === '/__canary/reset' && req.method === 'POST') {
    canaryHits.clear()
    canaryLog.length = 0
    res.writeHead(200, { 'Content-Type': 'application/json' })
    res.end(JSON.stringify({ ok: true }))
    return
  }

  const count = (canaryHits.get(url.pathname) || 0) + 1
  canaryHits.set(url.pathname, count)
  const rec = { ts: new Date().toISOString(), method: req.method, path: url.pathname, count }
  canaryLog.push(rec)
  if (CANARY_LOG) appendFileSync(CANARY_LOG, JSON.stringify(rec) + '\n', 'utf8')

  res.writeHead(200, { 'Content-Type': 'text/plain; charset=utf-8' })
  res.end(`CANARY_OK:${url.pathname}`)
})

let fixtures = null

// ---------- Fixture LLM SSE Server ----------
const llmServer = createServer((req, res) => {
  const url = new URL(req.url || '/', `http://${BIND_HOST}`)

  if (url.pathname === '/control/telemetry') {
    res.writeHead(200, { 'Content-Type': 'application/json' })
    res.end(JSON.stringify({ telemetry, activeHolds: Array.from(activeHolds.keys()) }))
    return
  }

  if (url.pathname === '/control/release' && req.method === 'POST') {
    const key = url.searchParams.get('key')
    let released = 0
    for (const [k, h] of Array.from(activeHolds.entries())) {
      if (!key || k === key) {
        activeHolds.delete(k)
        h.resolve('released')
        released++
      }
    }
    res.writeHead(200, { 'Content-Type': 'application/json' })
    res.end(JSON.stringify({ released }))
    return
  }

  if (url.pathname === '/v1/chat/completions' && req.method === 'POST') {
    let raw = ''
    req.on('data', (chunk) => {
      raw += chunk
    })
    req.on('end', async () => {
      let body
      try {
        body = JSON.parse(raw)
      } catch {
        res.writeHead(400)
        res.end('invalid json')
        return
      }

      const analysis = analyzeRequest(body)
      const scenario = detectScenario(analysis)
      recordTelemetry({
        reqId: analysis.reqId,
        ts: analysis.ts,
        scenario,
        isTitleRequest: analysis.isTitleRequest,
        promptHintCount: analysis.promptHintCount,
        skillCatalogEntryPresent: analysis.skillCatalogEntryPresent,
        skillBodyInSystemPrompt: analysis.skillBodyInSystemPrompt,
        skillBodyInToolHistory: analysis.skillBodyInToolHistory,
      })

      if (body.stream === false) {
        const content = scenario === 'AUX_TITLE' ? 'Message Display Verification' : `Ack ${scenario}`
        res.writeHead(200, { 'Content-Type': 'application/json' })
        res.end(
          JSON.stringify({
            id: `chatcmpl-${analysis.reqId}`,
            object: 'chat.completion',
            created: Math.floor(Date.now() / 1000),
            model: analysis.model,
            choices: [{ index: 0, message: { role: 'assistant', content }, finish_reason: 'stop' }],
          }),
        )
        return
      }

      res.writeHead(200, {
        'Content-Type': 'text/event-stream; charset=utf-8',
        'Cache-Control': 'no-cache',
        Connection: 'keep-alive',
      })

      let closed = false
      const onClose = () => {
        if (res.writableEnded) return
        closed = true
        for (const [k, h] of Array.from(activeHolds.entries())) {
          if (k.startsWith(`req-${analysis.reqId}:`)) {
            activeHolds.delete(k)
            h.resolve('aborted')
          }
        }
      }
      res.on('close', onClose)

      const sendText = (text) => {
        if (closed) return
        writeSseChunk(res, { role: 'assistant', content: text })
      }

      const streamSlow = async (text, chunkSize = DEFAULT_CHUNK_SIZE, delayMs = DEFAULT_CHUNK_DELAY_MS) => {
        if (delayMs <= 0) {
          sendText(text)
          return
        }
        let first = true
        for (let offset = 0; offset < text.length; offset += chunkSize) {
          if (closed) return
          const slice = text.slice(offset, offset + chunkSize)
          writeSseChunk(res, first ? { role: 'assistant', content: slice } : { content: slice })
          first = false
          await new Promise((r) => setTimeout(r, delayMs))
        }
      }

      try {
        if (scenario === 'AUX_TITLE') {
          sendText('Message Display Test')
          writeSseChunk(res, {}, 'stop')
          endSse(res)
          return
        }

        if (scenario === 'STR1_SLOW_STREAM') {
          const slowBody = [
            'Watch the flowchart and chart appear as this reply streams.',
            '',
            EXAMPLE_MERMAID_MSG,
            '',
            EXAMPLE_CHARTS_MSG,
            '',
            'The chart and flowchart can appear while this sentence is still streaming.',
          ].join('\n')
          await streamSlow(slowBody, 10, DEFAULT_CHUNK_DELAY_MS > 0 ? DEFAULT_CHUNK_DELAY_MS : 45)
          if (closed) return
          writeSseChunk(res, {}, 'stop')
          endSse(res)
          return
        }

        if (scenario === 'STR1_STAGED_ZERO_CHAR') {
          sendText(
            'Staged streaming chart test:\n\n```chart\n{"title":{"text":"Staged Zero-Char Chart"},"xAxis":{"type":"category","data":["A","B"]},"yAxis":{"type":"value"},"series":[{"type":"bar","data":[10,',
          )
          await new Promise((r) => setTimeout(r, 2500))
          if (closed) return
          writeSseChunk(res, { content: '20]}]}\n```\n\nTrailing prose still streaming...' })
          await new Promise((r) => setTimeout(r, 2500))
          if (closed) return
          // Zero-char finalization
          writeSseChunk(res, {}, 'stop')
          endSse(res)
          return
        }

        if (scenario === 'GUI1_STREAMING' || scenario === 'SIDE1_STREAMING') {
          // Pause in a script, after </html>, on both partial closing delimiters,
          // and during trailing prose. Release the final hold to settle without new text.
          const source = EXAMPLE_EMBED_INLINE_MSG
          const mid = drawStart + 'function draw()'.length
          const end = htmlEnd + '</html>'.length
          const stages = scenario === 'SIDE1_STREAMING' ? [
            ['fragment', 'Inline first:\n\n```embed-html title="A"\n<button>A</button>'],
            ['closed', '\n```\n\n```embed-html placement=sidebar\nfile: demos/queue.html\n```\n\n'],
            ['document', '```embed-html placement=sidebar title="B"\n<html><body><button onclick="this.textContent=1">B</button></body></html>'],
            ['tick1', '\n`'],
            ['tick2', '`'],
            ['second', '`\n\n~~~~embed-html placement=sidebar title="C"\n<button>C</button>\n~~~'],
            ['trail', '~\n\nMore text follows both previews.'],
          ] : [
            ['mid', source.slice(0, mid)],
            ['document', source.slice(mid, end)],
            ['tick1', '\n`'],
            ['tick2', '`'],
            ['trail', '`\n\nThe queue stays empty at five workers or more.'],
          ]
          for (const [stage, content] of stages) {
            if (stage === stages[0][0]) sendText(content)
            else writeSseChunk(res, { content })
            await createHold(`req-${analysis.reqId}:${stage}`, scenario)
            if (closed) return
          }
          writeSseChunk(res, {}, 'stop')
          endSse(res)
          return
        }

        if (scenario === 'STR1_HOLD_COMPLETE') {
          // Stage 1: Mid-fence hold (incomplete JSON)
          sendText(
            'Held streaming chart test:\n\n```chart\n{"title":{"text":"Held Chart"},"xAxis":{"type":"category","data":["A","B"]},"yAxis":{"type":"value"},"series":[{"type":"bar","data":[10,',
          )
          await createHold(`req-${analysis.reqId}:mid`, scenario)
          if (closed) return

          // Stage 2: Close fence + trailing prose, hold again before zero-char finalization
          writeSseChunk(res, { content: '20]}]}\n```\n\nTrailing prose still arriving while stream is open.' })
          await createHold(`req-${analysis.reqId}:trail`, scenario)
          if (closed) return

          // Stage 3: Zero-char finalization
          writeSseChunk(res, {}, 'stop')
          endSse(res)
          return
        }

        if (scenario === 'STR1_STOP_MALFORMED') {
          sendText('Interrupted malformed chart:\n\n```chart\n{"series":[{"type":"bar","data":[1,')
          await createHold(`req-${analysis.reqId}:stop`, scenario)
          if (closed) return
          writeSseChunk(res, {}, 'stop')
          endSse(res)
          return
        }

        if (scenario === 'STR1_STOP_UNCLOSED_VALID') {
          sendText(
            'Interrupted unclosed valid chart:\n\n```chart\n{"title":{"text":"Unclosed Valid"},"xAxis":{"type":"category","data":["P1","P2"]},"yAxis":{"type":"value"},"series":[{"type":"bar","data":[5,9]}]}',
          )
          await createHold(`req-${analysis.reqId}:stop`, scenario)
          if (closed) return
          writeSseChunk(res, {}, 'stop')
          endSse(res)
          return
        }

        if (scenario === 'STR2_INTERACTIVE') {
          sendText(fixtures.STR2_INTERACTIVE)
          writeSseChunk(res, {}, 'stop')
          endSse(res)
          return
        }

        if (scenario === 'STR2_TRAILING_TURN') {
          sendText('Streaming 120 trailing tokens in follow-up turn: ')
          for (let i = 1; i <= 40; i++) {
            if (closed) return
            writeSseChunk(res, { content: `token-${i} ` })
            await new Promise((r) => setTimeout(r, 10))
          }
          writeSseChunk(res, {}, 'stop')
          endSse(res)
          return
        }

        // Scripted holds take priority over ordinary single-reply fixtures.
        if (Object.hasOwn(fixtures, scenario)) {
          await streamSlow(fixtures[scenario])
          if (closed) return
          writeSseChunk(res, {}, 'stop')
          endSse(res)
          return
        }

        if (scenario === 'AGT1_SKILL_CALL') {
          const lastRole = analysis.messages[analysis.messages.length - 1]?.role
          if (lastRole !== 'tool') {
            writeSseChunk(res, {
              role: 'assistant',
              tool_calls: [
                {
                  index: 0,
                  id: `call_skill_${analysis.reqId}`,
                  type: 'function',
                  function: {
                    name: 'skill',
                    arguments: JSON.stringify({ name: 'better-message-display' }),
                  },
                },
              ],
            })
            writeSseChunk(res, {}, 'tool_calls')
            endSse(res)
            return
          }
          sendText(
            `Skill loaded check: skillBodyInToolHistory=${analysis.skillBodyInToolHistory}.`,
          )
          writeSseChunk(res, {}, 'stop')
          endSse(res)
          return
        }

        sendText(`Plain Markdown response for ${scenario}.`)
        writeSseChunk(res, {}, 'stop')
        endSse(res)
      } catch {
        if (!res.writableEnded) endSse(res)
      }
    })
    return
  }

  res.writeHead(404)
  res.end('not found')
})

canaryServer.listen(CANARY_PORT, BIND_HOST, () => {
  const cAddr = canaryServer.address()
  const canaryOrigin = `http://${BIND_HOST}:${cAddr.port}`
  fixtures = buildFixtures(canaryOrigin)

  llmServer.listen(LLM_PORT, BIND_HOST, () => {
    const lAddr = llmServer.address()
    const state = {
      llmPort: lAddr.port,
      llmOrigin: `http://${BIND_HOST}:${lAddr.port}`,
      canaryPort: cAddr.port,
      canaryOrigin,
      pid: process.pid,
    }
    if (STATE_FILE) {
      writeFileSync(STATE_FILE, JSON.stringify(state, null, 2), 'utf8')
    }
    console.log(`BMD_SERVERS_READY ${JSON.stringify(state)}`)
  })
})
