# Demo gallery

Open a demo for a full-size DSH Web screenshot, a short walkthrough and the complete Markdown reply. The [side-by-side gallery](../README.md#-core-features) compares all six examples.

| Demo and blocks | Prompt |
| --- | --- |
| [📈 Moving averages](demos/markets.md)<br>`chart`, `details`, `followups` | How late would a moving-average crossover catch a rebound? Show me with a fictional stock. |
| [💰 Personal cash flow](demos/personal-finance.md)<br>`chart`, `embed-html` | Can you show me how a household could raise its savings rate from 25% to 30%? Use a sample monthly budget. |
| [📐 Gradient descent](demos/optimizer.md)<br>`embed-html`, `details`, `followups` | Why can gradient descent cross the minimum on every update and still converge? |
| [⚙️ Pareto frontier](demos/pareto.md)<br>`embed-html`, `callout` | Which cache design gives the fastest response under a $0.70 hourly budget, and what would the next upgrade buy? |
| [🕰️ The stopped clock](demos/philosophy.md)<br>`mermaid`, `details`, `followups` | If I check a stopped clock at exactly the right moment, do I know the time? |
| [💻 Search results](demos/coding.md)<br>`code-comment`, `callout`, `details`, `mermaid`, `followups` | Why does typing “cat” sometimes bring back results for “ca”? Review src/search.js. |

The prompts, replies and screenshots are in English. Switch DSH to Chinese to try the translated controls with the same example data.

## Replay a demo

To check the example files before starting DSH, run `node scripts/fixture-server.mjs --check` from the repository root. The [automated checks](../docs/testing.md) include this step on Node.js 24 and 26.

To replay a demo with the [published plugin](../README.md#-installation), replace `"$plugin"` in the install command in step 1 with `dsh-better-message-display@latest`. For a [release candidate](../docs/testing.md#verify-and-publish-a-release), use the absolute path to the downloaded `plugin.tgz`.

1. Start the [local provider and a disposable DSH Web profile](../docs/testing.md#reproduce-a-reply-in-dsh-web). Select **Local fixture**.
2. Open a new chat and send the exact prompt from the table. The local provider returns the corresponding example. The financial data is fictional.
3. Try the controls in the assistant’s reply. Review HTML before running it. For the coding demo, use the optional [sample workspace file](demos/coding.md#sample-workspace-file) to enable file navigation.

With your own model, ask the same question and mention the `better-message-display` skill. The model can choose a different answer or layout.

## More examples by block

Each sample shows the Markdown of an assistant reply. Copy the contents of the outer code block, including the inner fences. The outer backticks only keep the example readable on GitHub.

| Example | What to try |
| --- | --- |
| [Mermaid diagrams](mermaid.md) | Save **Fit width** under **Mermaid sizing**, then try **100%** on just the service call sequence. |
| [Charts](charts.md) | Check how three bars fit a wide pane. Drag the range slider on the hourly chart and resize the pane. |
| [Interactive HTML](generative-ui.md) | Try a workspace file preview, an inline slider and multiple widgets. Compare a literal `html` fence. |
| [Code review](code-review.md) | Inspect a finding, its file and line range, and a nested diff. |
| [Rich messages](rich-messages.md) | Open a disclosure under a warning and diagram. Insert a follow-up into the draft, then undo it. |

See [Message blocks](../docs/components.md) for syntax, [Generative UI](../docs/generative-ui.md) for preview restrictions and [Testing](../docs/testing.md) for verification steps.
