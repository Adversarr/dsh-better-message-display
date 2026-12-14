# 📐 Gradient descent · When does an overshoot help?

Why can gradient descent cross the minimum on every update and still converge?

![The explanation of convergence in chat and the step-by-step gradient descent plot in the right sidebar](../../docs/images/optimizer.png)

## Try it in DSH

[Replay the prompt](../README.md#replay-a-demo) in a test profile or ask your model the question above.

| Action | What to look for |
| --- | --- |
| Open **Step trace** in the sidebar and select **One step**. | At a learning rate of 1.00 the first update takes x from −4 to zero. |
| Select **Zigzag** and advance through steps 1–4. | At 1.70 each update crosses zero and leaves 70% of the previous distance. |
| Move the slider to **2.00**, then select **Diverge**. | At 2.00 the points alternate between −4 and 4. At 2.10 each step takes x farther from zero. [See the diverging path](../../docs/images/optimizer-sidebar.png). |

<details>
<summary><strong>View the complete assistant reply in Markdown</strong></summary>

`````markdown
**Overshooting is fine if each step lands closer to the minimum.** Start at −4 on the curve f(x) = x²/2. With a learning rate of 1.70, the first two steps land at 2.80 and −1.96. Each step cuts the distance to zero by 30%.

```embed-html placement=sidebar title="Step trace"
<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<title>Gradient descent step by step</title>
<style>
  * { box-sizing: border-box }
  body { margin: 0; background: transparent; color: var(--foreground, #202538) }
  main {
    --ink: var(--foreground, #202538);
    --muted: color-mix(in srgb, var(--foreground) 68%, var(--background));
    --paper: var(--background, white);
    --rule: var(--card-border, #dce2eb);
    --curve: var(--chart-1, #4176e6);
    --path: var(--chart-3, #d97706);
    --key: color-mix(in srgb, var(--curve) 72%, var(--ink));
    max-width: 760px; margin: auto; padding: 6px 2px;
    font: 14px/1.4 var(--font-sans, system-ui); font-variant-numeric: tabular-nums
  }
  header, .row, label { display: flex; align-items: center; justify-content: space-between; gap: 8px }
  h1 { font-size: 20px; letter-spacing: -.6px; margin: 0 }
  header span { color: var(--key); font: italic 19px Georgia, serif }
  svg { display: block; width: 100%; height: clamp(225px, 58vw, 300px); font-size: 12px }
  .row, p { color: var(--muted); font-size: 13px }
  b, strong { color: var(--ink); font-weight: 600 }
  .buttons { display: grid; grid-auto-flow: column; grid-auto-columns: 1fr; gap: 4px; margin: 8px 0 16px }
  button {
    appearance: none; min-width: 0; padding: 7px 0; font: inherit; font-size: 12px; cursor: pointer;
    color: var(--ink); background: var(--card, #fafafa); border: 1px solid var(--rule); border-radius: 7px
  }
  button:hover, button[aria-pressed="true"] { border-color: var(--curve); background: var(--accent, #ebf0ff); color: var(--key) }
  button:focus-visible, input:focus-visible { outline: 2px solid var(--key); outline-offset: 2px }
  button b { display: block; color: inherit; font-size: 13px }
  label { border-top: 1px solid var(--rule); padding-top: 13px; font-weight: 600 }
  input { margin: 0; min-width: 45px; flex: 1; cursor: pointer; accent-color: var(--curve) }
  output { font-size: 18px; color: var(--key) }
  p { margin: 0; line-height: 1.55 }
</style>
</head>
<body>
<main>
  <header><h1>Gradient descent</h1><span>f(x) = x² / 2</span></header>
  <svg role="img" aria-label="A parabola with the successive iterates joined by arrows"></svg>
  <div class="row"><b id="step"></b><span>Loss <strong id="loss"></strong></span></div>
  <div id="steps" class="buttons" role="group" aria-label="Show updates up to this step"></div>
  <label>Learning rate η <input id="rate" type="range" min=".1" max="2.1" step=".05" value="1.7"><output for="rate"></output></label>
  <div id="presets" class="buttons" role="group" aria-label="Learning rate examples">
    <button value="0.5">Steady<b>0.50</b></button>
    <button value="1">One step<b>1.00</b></button>
    <button value="1.7">Zigzag<b>1.70</b></button>
    <button value="2.1">Diverge<b>2.10</b></button>
  </div>
  <p aria-live="polite"></p>
</main>
<script>
  const $ = selector => document.querySelector(selector)
  const svg = $('svg'), rate = $('#rate')
  let step = 4
  const steps = Array.from({length: 6}, (_, i) => {
    const button = document.createElement('button')
    button.onclick = () => { step = i; draw() }
    $('#steps').append(button)
    return button
  })
  const presets = [...document.querySelectorAll('#presets button')]
  for (const button of presets) button.onclick = () => { rate.value = button.value; draw() }

  function number(x, digits) {
    return x && Math.abs(x) < 10 ** -digits ? x.toExponential(1) : x.toFixed(digits).replace('-', '−')
  }
  function draw() {
    const eta = rate.valueAsNumber, factor = 1 - eta
    const xs = steps.map((_, i) => -4 * factor ** i)
    const losses = xs.map(x => x * x / 2)
    $('output').textContent = eta.toFixed(2)
    $('#step').textContent = 'Step ' + step + '  ·  x = ' + number(xs[step], 3)
    $('#loss').textContent = number(losses[step], 4)
    steps.forEach((button, i) => {
      const value = xs[i] && Math.abs(xs[i]) < 0.005 ? '≈0' : xs[i].toFixed(2).replace('-', '−')
      button.innerHTML = i + '<b>' + value + '</b>'
      button.setAttribute('aria-label', 'Step ' + i + ', x equals ' + number(xs[i], 3))
      button.setAttribute('aria-pressed', i === step)
    })
    for (const button of presets) button.setAttribute('aria-pressed', +button.value === eta)
    const motion = eta < 1 ? 'Same side' : eta === 1 ? 'Exact step' : eta < 2 ? 'Damped oscillation' : eta === 2 ? 'Two-point cycle' : 'Divergence'
    const pct = Math.round(100 * Math.abs(factor))
    $('p').innerHTML = '<b>' + motion + '.</b> ' + (eta === 1 ? 'The first step lands at zero.' :
      'Each update ' + (eta < 1 ? 'stays on the same side' : 'crosses zero') + ' and leaves ' + pct + '% of the previous distance.')

    const w = svg.clientWidth, h = svg.clientHeight
    if (!w || !h) return
    const edge = 29, top = 18, base = h - 32
    const limit = Math.max(4.5, Math.abs(xs.at(-1)) * 1.1)
    const X = x => w / 2 + x / limit * (w / 2 - edge)
    const Y = y => base - y / (limit * limit / 2) * (base - top)
    const path = `M${edge} ${top} Q${w/2} ${2*base-top} ${w-edge} ${top}`
    let plot = `<defs>
      <linearGradient id="wash" x2="0" y2="1">
        <stop stop-color="var(--curve)" stop-opacity=".26"/>
        <stop offset="1" stop-color="var(--curve)" stop-opacity=".03"/>
      </linearGradient>
    </defs>
    <path d="${path} V${base} H${edge}Z" fill="url(#wash)"/>`
    for (let y = 0; Y(y) >= top; y += limit > 5 ? 4 : 2) {
      plot += `<path d="M${edge} ${Y(y)}H${w-edge}" stroke="var(--rule)"/>
        <text x="${edge-7}" y="${Y(y)+4}" text-anchor="end" fill="var(--muted)">${y}</text>`
    }
    for (let x = -6; x <= 6; x += 2) {
      if (Math.abs(x) > limit) continue
      plot += `<path d="M${X(x)} ${top}V${base}" stroke="var(--rule)" stroke-dasharray="3 4"/>
        <text x="${X(x)}" y="${base+20}" text-anchor="middle" fill="var(--muted)">${x}</text>`
    }
    plot += `<text x="${w-11}" y="${base+4}" fill="var(--muted)">x</text>
      <path d="${path}" fill="none" stroke="var(--curve)" stroke-width="3" stroke-linecap="round"/>`
    const points = xs.slice(0, step+1).map((x, i) => [X(x), Y(losses[i])])
    for (let i = 1; i <= step; i++) {
      const [a,b] = points[i-1], [c,d] = points[i]
      const angle = Math.atan2(d-b,c-a) * 180 / Math.PI
      plot += `<path d="M${a} ${b}L${c} ${d}" stroke="var(--path)" stroke-width="2.2"/>`
      if (Math.hypot(c-a,d-b) > 42)
        plot += `<path d="M-5 -5L6 0L-5 5Z" fill="var(--path)" transform="translate(${a+(c-a)*.42} ${b+(d-b)*.42}) rotate(${angle})"/>`
    }
    points.forEach(([x,y], i) => {
      const current = i === step
      if (current) plot += `<circle cx="${x}" cy="${y}" r="13" fill="var(--path)" opacity=".24"/>`
      plot += `<circle cx="${x}" cy="${y}" r="${current?7:5}" stroke="var(--paper)" stroke-width="2" fill="${current?'var(--path)':'var(--ink)'}"/>`
    })
    svg.innerHTML = plot
  }
  rate.oninput = draw
  new ResizeObserver(draw).observe(svg)
  draw()
</script>
</body>
</html>
```

```details summary="Why does the learning rate have to stay below 2?"
The slope at x is x, so the next point is x − ηx = (1 − η)x. The distance shrinks exactly when |1 − η| < 1, or 0 < η < 2.

At η = 1 the first step lands at zero. At η = 2 the points alternate between −4 and 4 forever. Above 2 the distance grows on every step.
```

```followups title="Explore the update rule"
What changes with momentum?
Try a steeper curve.
```
`````

</details>
