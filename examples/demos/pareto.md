# ⚙️ Pareto frontier · Which cache fits the budget?

Which cache design gives the fastest response under a $0.70 hourly budget, and what would the next upgrade buy?

![Nine cache designs compared by hourly cost and p95 latency, with a budget slider and a highlighted frontier](../../docs/images/pareto.png)

## Try it in DSH

[Replay the prompt](../README.md#replay-a-demo) in a test profile or ask your model the question above.

| Action | What to look for |
| --- | --- |
| Run the widget with **Hourly cap** at USD 0.70. | C is the fastest option within budget. It costs USD 0.60 per hour and has a p95 latency of 46 ms. |
| Raise the cap to **USD 0.80** or select **D** on the chart. | D lowers p95 latency to 34 ms. The extra USD 0.10 of budget unlocks an upgrade that costs USD 0.20 more than C. |
| Compare **G** with **C** using the tip beneath the chart. | G costs more and responds more slowly. It falls off the frontier because C beats it on both measures. |

<details>
<summary><strong>View the complete assistant reply in Markdown</strong></summary>

`````markdown
**Choose C at $0.60 per hour.** In this illustrative benchmark, C has the lowest 95th-percentile latency under the cap at 46 ms. Spending another $0.20 per hour on D brings that down to 34 ms.

```embed-html placement=inline title="Cache cost and response time"
<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<title>Cache cost and response time</title>
<style>
  * { box-sizing: border-box }
  body { margin: 0; background: transparent }
  main {
    --ink: var(--foreground, #202538);
    --muted: color-mix(in srgb, var(--foreground) 68%, var(--background));
    --paper: var(--background, white);
    --line: var(--border, #d9dce3);
    --front: color-mix(in srgb, var(--chart-6, #0891b2) 78%, var(--ink));
    --cap: color-mix(in srgb, var(--chart-4, #7c3aed) 85%, var(--ink));
    color: var(--ink); padding: 4px 2px; max-width: 860px; margin: auto;
    font: 14px/1.4 var(--font-sans, system-ui); font-variant-numeric: tabular-nums
  }
  header, label, footer { display: flex; align-items: center; gap: 10px }
  header { font-size: 12px; color: var(--muted); flex-wrap: wrap; row-gap: 3px }
  header b { flex: 1; min-width: max-content; font-size: 13px; color: var(--ink) }
  i { font: normal 700 15px/1 system-ui; color: var(--front); vertical-align: -1px }
  i.cross { color: var(--muted); font-size: 18px }
  svg { width: 100%; height: 226px; display: block; font-size: 12px }
  g[role=button] { cursor: pointer; outline: none }
  g[role=button]:is(:hover, :focus-visible) .hit { stroke: var(--ink); stroke-width: 1.5 }
  label { color: var(--cap); font-weight: 600; margin: 6px 0 10px }
  input { min-width: 50px; flex: 1; accent-color: var(--cap); margin: 0; cursor: pointer }
  input:focus-visible { outline: 2px solid var(--cap); outline-offset: 3px }
  output { font-size: 16px }
  footer { border-top: 1px solid var(--line); padding-top: 10px; justify-content: space-between; flex-wrap: wrap; row-gap: 2px }
  strong { color: var(--front); font-size: 15px }
  small { color: var(--muted); font-size: 13px }
</style>
</head>
<body>
<main>
  <header><b>p95 latency (ms) ↓</b><span><i>●</i> Pareto frontier</span><span><i class="cross">×</i> Dominated</span></header>
  <svg role="group" aria-label="Hourly cost versus p95 latency. Select a design on the frontier to set the budget."></svg>
  <label>Hourly cap <input id="cap" type="range" min="20" max="100" step="5" value="70"><output for="cap"></output></label>
  <footer aria-live="polite"><strong></strong><small></small></footer>
</main>
<script>
  const $ = selector => document.querySelector(selector)
  const svg = $('svg'), cap = $('#cap')
  // Hourly cost in cents and p95 latency in milliseconds for a fixed workload.
  const options = [
    ['A', 20, 98], ['B', 40, 68], ['C', 60, 46], ['D', 80, 34], ['E', 100, 28],
    ['F', 45, 92], ['G', 65, 77], ['H', 85, 58], ['I', 95, 89]
  ].map(([name, cost, ms]) => ({name, cost, ms}))
  const dominated = p => options.some(q =>
    q.cost <= p.cost && q.ms <= p.ms && (q.cost < p.cost || q.ms < p.ms))
  const front = options.filter(p => !dominated(p)).sort((a, b) => a.cost - b.cost)
  const money = cents => '$' + (cents / 100).toFixed(2)
  const X = cost => 36 + (cost - 10) / 100 * (svg.clientWidth - 48)
  const Y = ms => 8 + (110 - ms) * 1.9

  function choose() {
    const budget = cap.valueAsNumber
    const best = front.findLast(p => p.cost <= budget)
    const next = front[front.indexOf(best) + 1]
    $('output').textContent = money(budget) + '/h'
    cap.setAttribute('aria-valuetext', money(budget) + ' per hour')
    $('strong').textContent = best.name + '  ·  ' + money(best.cost) + '/h  ·  ' + best.ms + ' ms'
    $('small').textContent = next
      ? 'Raise the cap by ' + money(next.cost - budget) + '/h for ' + next.name + ' to save ' + (best.ms - next.ms) + ' ms.'
      : 'E is the fastest design in this set.'
    $('#rule').setAttribute('x1', X(budget))
    $('#rule').setAttribute('x2', X(budget))
    for (const p of front) {
      const marker = $('#' + p.name)
      marker.setAttribute('aria-pressed', p === best)
      marker.querySelector('.ring').setAttribute('opacity', p === best ? 1 : 0)
    }
  }

  function draw() {
    const w = svg.clientWidth
    if (!w) return
    let plot = ''
    for (const ms of [20, 40, 60, 80, 100]) {
      plot += `<path d="M36 ${Y(ms)}H${w-12}" stroke="var(--line)" stroke-dasharray="3 4"/>
        <text x="28" y="${Y(ms)+4}" text-anchor="end" fill="var(--muted)">${ms}</text>`
    }
    for (const p of front) {
      plot += `<text x="${X(p.cost)}" y="198" text-anchor="middle" fill="var(--muted)">${money(p.cost)}</text>`
    }
    const stairs = front.map((p, i) => (i ? 'H' : 'M') + X(p.cost) + (i ? 'V' : ' ') + Y(p.ms)).join('')
    plot += `<text x="${w/2+12}" y="220" text-anchor="middle" fill="var(--muted)">← Hourly cost ($)</text>
      <path d="${stairs} H${X(110)} V8 H${X(20)} Z" fill="var(--front)" opacity=".07"/>
      <path d="${stairs}" stroke="var(--front)" fill="none" stroke-width="2.5" stroke-linejoin="round"/>
      <line id="rule" y1="6" y2="180" stroke="var(--cap)" stroke-width="2" stroke-dasharray="6 4"/>`
    for (const p of options.filter(dominated)) {
      const left = p.name === 'G'
      plot += `<g transform="translate(${X(p.cost)} ${Y(p.ms)})">
        <title>${p.name} · ${money(p.cost)}/h · ${p.ms} ms</title>
        <path d="M-4 -4L4 4 M4 -4L-4 4" stroke="var(--muted)" stroke-width="2.5" stroke-linecap="round"/>
        <text x="${left?-9:9}" y="4" text-anchor="${left?'end':'start'}" fill="var(--muted)"
          stroke="var(--paper)" stroke-width="3" paint-order="stroke">${p.name}</text>
      </g>`
    }
    for (const p of front) {
      const right = p.name === 'E'
      const label = p.name + ' · ' + money(p.cost) + '/h · ' + p.ms + ' ms'
      plot += `<g id="${p.name}" transform="translate(${X(p.cost)} ${Y(p.ms)})" role="button"
          tabindex="0" aria-label="Set budget for ${label}">
        <title>${label}</title>
        <circle class="hit" r="14" fill="transparent"/>
        <circle class="ring" r="10" fill="var(--paper)" stroke="var(--front)" stroke-width="2"/>
        <circle r="6.5" fill="var(--front)" stroke="var(--paper)" stroke-width="2"/>
        <text x="${right?9:-10}" y="-8" text-anchor="${right?'start':'end'}" fill="var(--front)" font-weight="700"
          stroke="var(--paper)" stroke-width="3" paint-order="stroke">${p.name}</text>
      </g>`
    }
    svg.innerHTML = plot
    for (const p of front) {
      const marker = $('#' + p.name)
      marker.onclick = () => { cap.value = p.cost; choose() }
      marker.onkeydown = e => {
        if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); marker.onclick() }
      }
    }
    choose()
  }
  cap.oninput = choose
  new ResizeObserver(draw).observe(svg)
  draw()
</script>
</body>
</html>
```

```callout type=tip title="How to read the frontier"
Look toward the lower left. G costs $0.65 per hour and takes 77 ms. C beats it on both measures, so G is dominated. Among the five marked designs on the frontier, every reduction in latency costs more.
```
`````

</details>
