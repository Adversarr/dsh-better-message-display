# Exploring queue growth

A reader wants to know when a worker pool falls behind. The model assumes a constant arrival rate of 10 jobs/sec, identical workers finishing 2 jobs/sec each, and an initially empty queue. The examples cover single widgets and a reply that combines several views.

## A. Authorized file and right sidebar

Assume the agent has already saved a complete self-contained demonstration at `demos/queue.html` using an authorized file-writing tool. The larger view includes a time plot and controls for both worker count and arrival rate, while the standard Markdown link remains usable when the plugin is disabled.

````markdown
At ten arrivals per second, four workers finish eight jobs per second. The queue grows by two jobs per second. Try five workers to see the break-even point in this simplified model.

[Open the queue simulator](./demos/queue.html)

```embed-html placement=sidebar title="Queue growth over time"
file: demos/queue.html
```
````

**Expected behavior.** Renders an **Open preview** control that opens a dedicated right-sidebar tab with solid theme background, source/preview switch, fullscreen, and standalone single-file download. Missing, cross-session, or modified files fail locally without auto-running. (The path is illustrative; no HTML file is shipped in this repository.)

## B. Inline interactive widget

The compact single-slider version fits inline (`<= 450px` tall, one control row, flush transparent surface).

<!-- fixture:queue -->
````markdown
Five workers just keep up with ten arrivals per second. Move the slider to see how many jobs would be waiting after one minute.

```embed-html title="Backlog after one minute"
<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>Backlog after one minute</title>
  <style>
    body { margin: 0; padding: 8px 0; color: var(--foreground); background: transparent; font-size: 14px }
    label { display: flex; flex-wrap: wrap; align-items: center; gap: 8px }
    input { flex: 1; min-width: 96px; accent-color: var(--primary) }
    output { display: block; margin-top: 8px; font-variant-numeric: tabular-nums }
  </style>
</head>
<body>
  <label>Workers <input id="workers" type="range" min="1" max="8" value="4"></label>
  <output id="result" for="workers" aria-live="polite"></output>
  <script>
    const slider = document.getElementById("workers")
    const result = document.getElementById("result")
    function draw() {
      const count = Number(slider.value)
      const jobs = Math.max(0, 10 - 2 * count) * 60
      result.textContent = count + " workers · " + jobs + " jobs waiting after 60 seconds"
    }
    slider.addEventListener("input", draw)
    window.addEventListener("themechange", draw)
    draw()
  </script>
</body>
</html>
```
````

**Expected behavior.** Four workers yield 120 waiting jobs, five yield zero, and six never go negative. By default the reader clicks **Run** after the reply ends. With **Auto-run interactive HTML widgets** enabled, the slider starts when the Markdown fence closes, the document ending in `</html>` stays unchanged for 500 ms, or the reply ends, whichever comes first.

**Streaming check.** Move the slider to six while the assistant continues writing. Its value should stay at six when the reply finishes, when the reader changes themes (`themechange`), and when the reader clicks **Expand**.

## C. Multiple widgets in one reply

````markdown
At ten arrivals per second, each worker handles two jobs per second.

```embed-html title="Capacity"
<button onclick="this.textContent='10 jobs/sec'">Check capacity with five workers</button>
```

Try different worker counts to estimate the backlog after a minute.

```embed-html placement=sidebar title="Queue simulator"
<html><body>
<label>Workers <input type="range" min="1" max="8" value="4"
  oninput="document.querySelector('output').value=Math.max(0,10-2*this.value)*60"></label>
<output>120</output> waiting jobs
</body></html>
```

How much spare capacity does a sixth worker provide?

```embed-html placement=sidebar title="Spare capacity"
<button onclick="this.textContent='2 jobs/sec'">Show spare capacity</button>
```

Five workers match demand. A sixth gives the queue room to drain.
````

**Expected behavior.** With auto-run on, the first button appears inline once its closing fence line is complete. The simulator opens in the selected preview destination. The last button appears inline while the final sentence streams. Closing the simulator leaves it closed for that reply. Reloading shows all three widgets inline. With auto-run off, each widget waits for a click.

## Plain HTML control (must stay literal)

<!-- fixture:literal-html -->
````markdown
This is an example of a literal HTML heading.

```html
<h1>Queue depth</h1>
```
````

**Expected behavior.** An ordinary `html` fence renders as standard code with no iframe. See [Generative UI](../docs/generative-ui.md) and `GUI-1`–`GUI-5`, `SIDE-1`–`SIDE-2` in [Testing](../docs/testing.md).
