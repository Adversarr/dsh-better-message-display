# 🕰️ The stopped clock · Does a lucky guess count as knowledge?

If I check a stopped clock at exactly the right moment, do I know the time?

![A Mermaid diagram connecting two premises to a conclusion, with a table about what the clock shows a minute later](../../docs/images/philosophy.png)

## Try it in DSH

[Replay the prompt](../README.md#replay-a-demo) in a test profile or ask your model the question above.

| Action | What to look for |
| --- | --- |
| Expand the diagram and follow both arrows into **and**. | The conclusion depends on two claims. Knowledge takes more than luck, and luck alone made this belief true. |
| Open **What if the clock has always been reliable?** | At 8:15 and 8:16 the clock shows the same time. Your reason for trusting it stays the same, but the truth of your belief changes. |
| Choose **What if I check a second clock?** | The question appears in the draft. Edit it, undo the insertion or send it when you’re ready. |

<details>
<summary><strong>View the complete assistant reply in Markdown</strong></summary>

`````markdown
**If knowledge rules out sheer luck, you don’t know the time.** The clock stopped yesterday at 8:15. You trust it and happen to look at exactly 8:15 today.

```mermaid
flowchart LR
  P["Knowledge takes<br/>more than luck"] --> Both((and))
  Q["You are right<br/>by luck alone"] --> Both
  Both --> C(["You do not know<br/>the time"])
```

Both premises together imply the conclusion. To challenge the first, ask whether a true belief backed by good reasons is enough for knowledge.

```details summary="What if the clock has always been reliable?" open=true
Its track record gives you a good reason to trust it. Now imagine looking just one minute later.

| When you look | What you see | Your belief |
| --- | --- | --- |
| 8:15 | 8:15 | True |
| 8:16 | 8:15 | False |

Your reason for trusting the clock stays the same. Only the timing makes you right.
```

```followups title="Test the argument"
Defend the first premise.
What if I check a second clock?
```
`````

</details>
