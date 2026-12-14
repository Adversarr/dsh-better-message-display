# Comparing latency by stage

A user asks which stage is worth optimizing. The sample uses synthetic durations for three sequential stages. The answer names the bottleneck before showing the chart.

````markdown
In this example, rendering takes 60 of the total 100 ms. Cutting render time in half would save 30 ms per request.

```chart
{
  "title": { "text": "Example request latency by stage" },
  "tooltip": { "trigger": "item", "formatter": "{b}: {c} ms" },
  "xAxis": { "type": "category", "data": ["Read", "Transform", "Render"] },
  "yAxis": { "type": "value", "name": "Time (ms)" },
  "series": [
    { "name": "Duration", "type": "bar", "data": [15, 25, 60] }
  ]
}
```
````

**Expected behavior.** The three bars stay centered in a wide chat pane. The chart uses up to 560 px of width, and each bar uses at most 64 px. Hover for details or use the toolbar to view source, expand the chart or export SVG and PNG.

## Inspecting a full day of requests

````markdown
Requests peaked at 96 during the 14:00 hour. Use the range slider to inspect the afternoon.

```chart
{
  "xAxis": {
    "type": "category",
    "data": [
      "00:00", "01:00", "02:00", "03:00", "04:00", "05:00",
      "06:00", "07:00", "08:00", "09:00", "10:00", "11:00",
      "12:00", "13:00", "14:00", "15:00", "16:00", "17:00",
      "18:00", "19:00", "20:00", "21:00", "22:00", "23:00"
    ]
  },
  "yAxis": { "type": "value", "name": "Requests" },
  "series": [
    {
      "name": "Requests",
      "type": "line",
      "data": [8, 6, 6, 4, 7, 12, 17, 25, 43, 56, 67, 68, 63, 71, 96, 88, 76, 60, 42, 39, 33, 23, 14, 10]
    }
  ]
}
```
````

**Expected behavior.** All 24 hours are visible initially. A narrow chat pane shows fewer tick labels. Drag a slider handle to narrow the range and resize the pane. The range should stay selected.

See [Charts](../docs/components.md#charts) and `CHT-1` in [Testing](../docs/testing.md).
