# 📈 Moving averages · When does the signal arrive?

How late would a moving-average crossover catch a rebound? Show me with a fictional stock.

![The price of a fictional stock and its two moving averages over 30 trading sessions](../../docs/images/markets.png)

## Try it in DSH

[Replay the prompt](../README.md#replay-a-demo) in a test profile or ask your model the question above.

| Action | What to look for |
| --- | --- |
| Drag the chart slider to **S20–S27**. | The fictional stock bottoms at USD 44.80 in session 21. |
| Select **Close** in the legend to hide the price line. | The 4-session average crosses above the 10-session average in session 25, four sessions after the low. |
| Expand **Check the crossover calculation**. | The gap goes from −0.63 to +0.20. A rule that trades at the next open would first act in session 26. |

<details>
<summary><strong>View the complete assistant reply in Markdown</strong></summary>

`````markdown
### The signal came four sessions after the low

This fictional stock closed at **USD 44.80** in session 21. By the time the four-session average crossed above the ten-session average in **session 25**, the price had already climbed **7.6%** to USD 48.20.

```chart height=312
{
  "legend": { "top": 0, "left": "center" },
  "tooltip": { "trigger": "axis" },
  "xAxis": {
    "type": "category",
    "boundaryGap": false,
    "data": ["S1","S2","S3","S4","S5","S6","S7","S8","S9","S10","S11","S12","S13","S14","S15","S16","S17","S18","S19","S20","S21","S22","S23","S24","S25","S26","S27","S28","S29","S30"]
  },
  "yAxis": { "type": "value", "min": 44, "max": 56, "interval": 2, "axisLabel": { "formatter": "${value}" } },
  "dataZoom": [{ "type": "slider", "start": 0, "end": 100, "height": 22, "bottom": 4 }],
  "series": [
    {
      "name": "Close", "type": "line", "symbol": "circle", "symbolSize": 5,
      "lineStyle": { "width": 2 },
      "data": [48,49.4,49,50.8,51.2,52,53.4,52.8,54.2,53.8,52.4,51.8,50.6,49.8,48,48.4,47.6,46.8,45.2,46,44.8,45.6,46.4,47,48.2,49.8,49.2,50.4,51.6,52.2]
    },
    {
      "name": "4-session", "type": "line", "showSymbol": false,
      "lineStyle": { "width": 3 },
      "data": [null,null,null,49.3,50.1,50.75,51.85,52.35,53.1,53.55,53.3,53.05,52.15,51.15,50.05,49.2,48.45,47.7,47,46.4,45.7,45.4,45.7,45.95,46.8,47.85,48.55,49.4,50.25,50.85]
    },
    {
      "name": "10-session", "type": "line", "showSymbol": false,
      "lineStyle": { "width": 2.5, "type": "dashed" },
      "data": [null,null,null,null,null,null,null,null,null,51.46,51.9,52.14,52.3,52.2,51.88,51.52,50.94,50.34,49.44,48.66,47.9,47.28,46.86,46.58,46.6,46.74,46.9,47.26,47.9,48.52]
    }
  ]
}
```

The ten-session average still included prices from the slide. The shorter average caught up as those older closes dropped out of its window.

```details summary="Check the crossover calculation"
Each average uses the latest four or ten closing prices, including the current close. The first nine sessions lack a full ten-session window.

| Session | Close | 4-session | 10-session | Difference |
| --- | ---: | ---: | ---: | ---: |
| 24 | 47.00 | 45.95 | 46.58 | −0.63 |
| 25 | 48.20 | 46.80 | 46.60 | +0.20 |

The simulated strategy holds one share when the short average is higher and cash otherwise. It changes position at the next open, so the earliest possible entry after this signal is session 26. This example measures signal delay only.
```

```followups
What changes with a two-session average?
Show a false signal in a sideways market.
```
`````

</details>
