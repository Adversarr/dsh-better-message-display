# 💰 Personal cash flow · What would it take to save 30%?

Can you show me how a household could raise its savings rate from 25% to 30%? Use a sample monthly budget.

![A cash flow statement, a donut chart of April income and a slider showing the effect of a smaller spending budget](../../docs/images/finance.png)

## Try it in DSH

[Replay the prompt](../README.md#replay-a-demo) in a test profile or ask your model the question above.

| Action | What to look for |
| --- | --- |
| Hover over **Flex** in the donut chart. | The household spent USD 720 on flexible purchases, or 15% of take-home pay. |
| Run the inline widget and move **Flexible spending** to USD 480. | Savings rise from USD 1,200 to USD 1,440. The green bar reaches the 30% target. |
| Compare **Closing cash** in the widget with the statement. | The new plan ends at USD 6,040. The original statement and donut chart keep April’s figures for comparison. |

<details>
<summary><strong>View the complete assistant reply in Markdown</strong></summary>

`````markdown
### April cash flow · USD

This fictional household saved **25% of take-home pay**. Cutting flexible spending from USD 720 to USD 480 would bring the savings rate to **30%**.

| Opening cash | Income | Spending | Closing cash |
| ---: | ---: | ---: | ---: |
| 4,600 | +4,800 | −3,600 | **5,800** |

```chart height=216
{
  "title": { "text": "$4,800", "left": "center", "top": "43%", "textStyle": { "fontSize": 17 } },
  "tooltip": { "trigger": "item", "formatter": "{b} · ${c} ({d}%)" },
  "series": [{
    "type": "pie",
    "radius": ["43%", "70%"],
    "center": ["50%", "50%"],
    "padAngle": 3,
    "itemStyle": { "borderRadius": 5 },
    "label": { "formatter": "{b}\n{d}%", "fontSize": 13 },
    "data": [
      { "name": "Rent", "value": 1920 },
      { "name": "Basics", "value": 960 },
      { "name": "Flex", "value": 720 },
      { "name": "Saved", "value": 1200 }
    ]
  }]
}
```

Keep rent and basics (groceries and transport) fixed. Adjust the budget for dining out, hobbies and other flexible purchases.

```embed-html title="Try a different spending plan"
<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<title>Try a different spending plan</title>
<style>
  body { margin: 0; padding: 4px 2px; background: transparent; color: var(--foreground); font-variant-numeric: tabular-nums }
  label { display: flex; align-items: center; gap: 14px; font-weight: 600 }
  input { flex: 1; min-width: 70px; margin: 0; height: 28px; accent-color: var(--primary); cursor: pointer }
  #spend { min-width: 56px; text-align: right }
  dl { display: grid; grid-template-columns: repeat(3, 1fr); margin: 16px 0; gap: 8px }
  dt, footer { font-size: 13px; color: color-mix(in srgb, var(--foreground) 68%, var(--background)) }
  dd { margin: 3px 0 0; font-size: clamp(19px, 4vw, 25px); font-weight: 650; letter-spacing: -.025em }
  .track { height: 8px; border-radius: 5px; background: var(--secondary); position: relative }
  .track::after { content: ""; position: absolute; top: -3px; bottom: -3px; left: 75%; width: 2px; background: var(--foreground) }
  #fill { height: 8px; border-radius: inherit; background: var(--primary) }
  footer { display: flex; justify-content: space-between; gap: 8px; margin-top: 9px }
  @media (max-width: 420px) {
    label { gap: 8px; font-size: 13px }
    dt, footer { font-size: 12px }
  }
</style>
</head>
<body>
<label>Flexible spending <input id="budget" type="range" min="0" max="1200" step="40" value="720"><output id="spend" for="budget"></output></label>
<dl>
  <div><dt>Saved</dt><dd id="saved"></dd></div>
  <div><dt>Savings rate</dt><dd id="rate"></dd></div>
  <div><dt>Closing cash</dt><dd id="closing"></dd></div>
</dl>
<div class="track" aria-hidden="true"><div id="fill"></div></div>
<footer><span>30% savings goal</span><span id="gap" role="status"></span></footer>
<script>
  const byId = id => document.getElementById(id)
  const usd = value => "$" + value.toLocaleString("en-US")
  const slider = byId("budget")
  const income = 4800
  const afterBasics = income - 1920 - 960
  const goal = income * 0.30
  function update() {
    const flexible = slider.valueAsNumber
    const saved = afterBasics - flexible
    const gap = saved - goal
    byId("spend").textContent = usd(flexible)
    slider.setAttribute("aria-valuetext", usd(flexible))
    byId("saved").textContent = usd(saved)
    byId("rate").textContent = Number((100 * saved / income).toFixed(1)) + "%"
    byId("closing").textContent = usd(4600 + saved)
    byId("fill").style.width = saved / afterBasics * 100 + "%"
    byId("fill").style.background = gap >= 0 ? "var(--success)" : "var(--primary)"
    byId("gap").textContent = gap === 0 ? "Goal met" : usd(Math.abs(gap)) + (gap > 0 ? " above goal" : " short of goal")
  }
  slider.addEventListener("input", update)
  update()
</script>
</body>
</html>
```
`````

</details>
