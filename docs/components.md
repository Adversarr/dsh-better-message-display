# Message blocks

Put the takeaway in prose so the answer still makes sense when the plugin is disabled. The plugin handles seven Markdown fence languages. Ordinary prose and top-level `html`, `json`, `diff` and `patch` fences stay with DSH.

| What the reader needs | Fence | Example |
| --- | --- | --- |
| Compare measurements or see a trend | `chart` | [Latency and hourly requests](../examples/charts.md) |
| Follow a process or message sequence | `mermaid` | [Retries and service calls](../examples/mermaid.md) |
| Change inputs and see the result | `embed-html` | [Queue simulator](../examples/generative-ui.md) |
| Inspect a finding in a workspace file | `code-comment` | [Timeout handling](../examples/code-review.md) |
| Notice a warning or choose how much detail to read | `callout`, `details` | [Retry policy](../examples/rich-messages.md) |
| Add a suggested question to the draft | `followups` | [Retry questions](../examples/rich-messages.md) |

Choose **Standard** or **Compact** under **Settings → Message Display**. Charts and diagrams use the DSH theme. Hover over a block or focus a control to reveal its toolbar. **Source** shows the original code. If rendering fails, the source stays readable. See [Streaming](streaming.md) for how previews update while an answer arrives.

## Charts

Write a single JSON object with a `series` array. Use `bar`, `line` or `pie`, label the units and explain what the numbers show. Use double quotes and omit comments and trailing commas. A tooltip formatter can use a text template such as `"{b}: {c} ms"`.

- **Size.** The default height is 340 px in Standard and 260 px in Compact. Set `chart height=300` on the opening fence to override it. Heights stay within 180–720 px. A single series with at most six points and six labels per axis fits a centered column up to 560 px wide. Explicit `grid`, `dataZoom`, `barWidth`, pie `radius` or `center` removes this width limit.
- **Navigation.** A crowded axis can show fewer labels while keeping every data point. Bar and line charts with a single category x-axis and at least 24 categories get a full-range slider. The plugin skips that slider if a visible title or legend is positioned at the bottom, if a pie series is present or if the author supplies `dataZoom`. The selected range survives resizing.
- **Export.** Use **Expand** for more room. SVG and PNG exports use the same sanitized SVG with a solid theme background.

The [chart validator](../src/client/chart/validate.ts) accepts a subset of ECharts options. The limits are 64 KiB of JSON, 10 levels of nesting, 10,000 values, 512 characters per string, 12 series and 2,000 data points across all series. The validator rejects unsupported options, callback formatters, HTML tooltips and external image symbols.

## Mermaid diagrams

Start a `mermaid` fence with `flowchart`, `graph` or `sequenceDiagram`. Use short labels. The [diagram validator](../src/client/mermaid/validate.ts) limits input to 32 KiB, 400 lines, 512 characters per line and 150 statements. Omit frontmatter, configuration directives, custom styles, click handlers, sequence links and active HTML. Mermaid runs locally in strict mode. The [SVG sanitizer](../src/client/svg-sanitize.ts) checks the output and scopes IDs, references and styles separately for the inline and expanded views.

Choose **Settings → Message Display → Mermaid sizing** to set the default for inline diagrams. Changing it resizes open inline diagrams immediately. The toolbar adjusts just one diagram until you change the default or reload the chat.

- **Auto** (default) stops shrinking when the smallest measured label reaches 12 px. Smaller labels keep their natural size. Wide diagrams can scroll sideways.
- **Fit width** shrinks wide diagrams to the chat column, even if labels become smaller than 12 px. It leaves smaller diagrams at their natural size.
- **100%** shows the diagram at its natural size. Very wide diagrams can scroll sideways.

The inline view scrolls vertically above 520 px in Standard or 340 px in Compact. **Expand** has its own zoom and starts in **Auto**. Choose **Fit to view** there to see the whole diagram. SVG exports always use the diagram's original dimensions.

Use **+** and **−** or Ctrl/Cmd + wheel to zoom. Drag to pan, or focus a scrollable diagram and use the arrow keys. Ordinary wheel input scrolls normally.

## Interactive HTML

Use `embed-html` for a self-contained interactive widget. Use `html` to show code. See [Generative UI](generative-ui.md) for preview settings, sidebar placement, workspace files and the sandbox restrictions.

## Code review

Begin a `code-comment` with one field per line. Leave a blank line before the explanation. Use four backticks around the card when it contains a three-backtick `diff` fence.

| Header | Meaning |
| --- | --- |
| `title: Preserve the timeout signal` | A single-line finding |
| `file: src/worker.py` | A verified path relative to the current session's workspace |
| `lines: 18-21` | Optional line number or ascending inclusive range from 1 to 1,000,000 |
| `severity: warning` | `error`, `warning`, `suggestion` (default) or `nit` |

Selecting the file opens the first referenced line through DSH. Better Sidebar can highlight the full range when its editor is available. An invalid range falls back to opening the file. A missing or invalid path shows **Unknown file** and leaves the explanation and diff readable. The card never applies edits.

## Callouts and disclosures

Use `callout type=warning title="Check for duplicate effects"` for a visible notice. Types are `note`, `tip`, `important`, `warning` and `caution`. Keep warnings and conclusions visible.

Use `details summary="Why wait before retrying?"` for optional material. Add `open=true` to start expanded. Click the summary or press Enter or Space when it has focus. The first expansion loads the contents. Closing the panel keeps nested charts mounted, and streaming updates preserve the reader's choice.

These two blocks and review cards support a [Markdown subset](../src/client/markdown/SafeMarkdown.tsx) with headings, lists, quotes, pipe tables and fenced code. Each callout or disclosure can also render up to two fully closed `mermaid` or `chart` fences. Use four backticks outside and three inside. Additional or unfinished diagrams and charts stay as code.

## Suggested follow-ups

Place one `followups` fence at the end of the answer. Add an optional `title="Explore a variation"` and one plain-text prompt per line. The plugin takes the first four nonempty lines and trims each to 240 characters.

Buttons activate only when DSH reports a settled assistant step and the block ends its visible answer. Earlier blocks, reasoning and uncertain or interrupted turns stay inert. Clicking a suggestion inserts editable text at the cursor or after the selection. The insertion is undoable and never sends the draft. If the draft changes, the composer is locked or insertion is unavailable, use **Copy**.

## Agent guidance

The plugin adds a short prompt hint and registers the [`better-message-display` skill](../src/guidance.ts). The agent can load it for fence syntax, examples and help choosing a presentation. Ask for plain text or literal code whenever you prefer.
