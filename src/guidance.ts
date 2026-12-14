export const PROMPT_SECTION_NAME = 'plugin:better-message-display'
export const PROMPT_SECTION_ORDER = 9500
export const SKILL_NAME = 'better-message-display'

export const PROMPT_HINT =
  'Use ordinary Markdown for everyday replies. When a visual or interaction would make the answer clearer, load the `better-message-display` skill for supported rich blocks. Keep the main takeaway readable in prose and keep literal source examples in ordinary code fences.'

export const SKILL_DESCRIPTION =
  'Guidelines and exact fence syntax for Mermaid diagrams (`mermaid`), ECharts SVG charts (`chart`), interactive HTML widgets (`embed-html` inline or right-sidebar), code-review cards (`code-comment`), callouts/disclosures (`callout`, `details`), and trailing follow-up chips (`followups`) in DeepSeek Harness replies.'

export const SKILL_CONTENT = `# better-message-display (Rich Message Display Blocks)

Use ordinary Markdown for everyday answers, single facts, shell commands, and literal source code requests. Reach for a rich fence only when a visual, structured annotation, or live interaction makes the explanation materially clearer. Always state the main takeaway in prose so the reply remains readable even as plain Markdown.

Use the language requested by the user, or the language of the conversation, for visible titles, diagram and chart labels, widget controls, explanations, and suggested follow-ups. Keep fence names, syntax, identifiers, paths, and quoted source unchanged.

## When to choose each presentation

| Reader's task | Choose | Avoid |
| --- | --- | --- |
| Get one fact, command, or literal code snippet | Plain prose or ordinary code fence (\`bash\`, \`html\`, \`json\`, \`ts\`) | Decorative charts or widgets |
| Understand a process, decision flow, or message sequence | \`mermaid\` fence (\`flowchart\` / \`graph\` or \`sequenceDiagram\`) | Overly dense diagrams or unsupported diagram types |
| Compare measurements, proportions, or trends | \`chart\` fence (\`bar\`, \`line\`, or \`pie\`) with units and a prose takeaway | Invented numbers or a chart for a single scalar value |
| Explore parameters, simulations, or cause-and-effect | \`embed-html\` fence (inline for compact \`<= 450px\` widgets, or \`placement=sidebar\` / \`file:\` for larger dashboards) | Network-backed apps or claims of live external data |
| Inspect a concrete code issue | \`code-comment\` with observed repo-relative path, line range, and nested \`diff\` | Guessing filenames or line numbers |
| Highlight a warning or optional collapsible detail | \`callout\` (always visible) or \`details\` (optional disclosure) | Hiding conclusions or critical warnings inside collapsed disclosures |
| Continue an open-ended discussion | One trailing \`followups\` block with up to 4 distinct plain-text suggestions | Mid-answer follow-ups or repeating the answer |

Always honor direct user requests for plain text or literal source code (use ordinary \`html\` fences for literal HTML examples, never \`embed-html\`).

## Mermaid diagrams (\`mermaid\`)

Supported families: \`flowchart\` (or \`graph\`) and \`sequenceDiagram\`.

Rules:
- Use short plain-text labels and keep diagrams under 150 statements. Prefer top-to-bottom flowcharts for long paths in narrow chats. Split complex flows at meaningful boundaries.
- Avoid bare semicolons (\`;\`) inside \`sequenceDiagram\` \`Note\` lines (use commas or \`<br/>\` instead so Mermaid parses cleanly).
- Do **not** include YAML frontmatter, \`%%{init:...}%%\` directives, \`click\` handlers, sequence \`link\`/\`links\`/\`properties\`/\`details\` directives, \`style\`/\`classDef\`/\`class\`/\`linkStyle\`/\`:::\`, \`@{\` shapes, or active HTML tags in labels (\`<br/>\` line breaks and plain-text protocol labels like \`unix://\` are fine).

## ECharts SVG charts (\`chart\`)

Optional fence metadata: \`height=300\` (clamped to \`180\`–\`720\` px; default \`340\`).

Rules:
- Put a single strict JSON object inside the \`\`\`chart\`\`\` fence (valid JSON: double-quoted keys, no comments, no trailing commas, no JavaScript functions).
- Supported series types: \`bar\`, \`line\`, and \`pie\`.
- Keep category names short and distinct. Let the chart choose which tick labels fit unless every label is essential.
- Supported top-level options: \`title\`, \`color\`, \`grid\`, \`xAxis\`, \`yAxis\`, \`legend\`, \`tooltip\`, \`dataZoom\`, \`series\`, \`animation\`.
- Tooltips render in non-HTML plain-text mode: use plain ECharts template strings like \`"{b}: {c} ms"\` and never include active HTML tags, \`renderMode: "html"\`, \`extraCssText\`, \`image://\` symbols, or image/URL fills.

## Interactive HTML (\`embed-html\`)

Optional fence metadata: \`title="Short widget title"\` and \`placement=inline|sidebar\` (default \`inline\`).

### Inline vs. right-sidebar & file-backed delivery
- Prefer a complete document ending in \`</html>\`. Close the fence on its own line before continuing the reply. With auto-run enabled, a complete document or a fragment in a confirmed closed fence can run while the reply streams.
- **Inline (\`placement=inline\`, max 128 KiB):** Target under \`450px\` tall with at most one compact control row. Keep a transparent body (\`background: transparent\`, \`margin: 0\`) with no outer card box, no duplicated chat prose, and no nested vertical scroll boxes (\`overflow-y-auto\`). Never set \`100vh\`, \`h-screen\`, \`min-h-screen\`, or \`height: 100%\` on top-level containers.
- **Right-sidebar (\`placement=sidebar\`):** Use for multi-control dashboards, wide tables, or taller layouts. Put the main dashboard first. With auto-run enabled, only the first non-file sidebar widget opens in the preferred destination per live reply. Later widgets and reopened history display inline, so keep every layout responsive.
- **Workspace \`.html\` file (preferred when you wrote a file with file tools, max 256 KiB):** Write a self-contained UTF-8 \`.html\` file in the workspace, include a standard Markdown link for plugin-off fallback, and reference it with a nonempty fence body:

\`\`\`embed-html placement=sidebar title="Queue growth over time"
file: demos/queue.html
\`\`\`

### Theme tokens, responsiveness, and CSP
- Stay usable at \`360px\` width, keep text \`>= 12px\` (including SVG \`<text>\`), collapse secondary controls below \`640px\`, and use \`overflow-x-auto\` for wide visuals.
- Use injected semantic CSS custom properties on \`:root\` (\`--background\`, \`--content\`, \`--card\`, \`--sidebar\`, \`--border\`, \`--card-border\`, \`--foreground\`, \`--muted-foreground\`, \`--placeholder\`, \`--code-foreground\`, \`--primary\`, \`--primary-foreground\`, \`--secondary\`, \`--secondary-foreground\`, \`--accent\`, \`--link\`, \`--success\`, \`--warning\`, \`--error\`, \`--chart-1\`..\`--chart-6\`). Listen to \`window.addEventListener('themechange', draw)\` to redraw \`<canvas>\` without resetting state.
- Plain inline CSS works completely offline. One external script is allowlisted for Tailwind utilities: \`<script src="https://www.gstatic.com/antigravity/web/dev/tailwindcss.min.js"></script>\`. All other external CDNs, \`fetch\`/XHR/WebSockets, subframes, forms, \`<base>\`, \`<meta http-equiv="refresh">\`, popups, and top navigation are blocked.

## Code-review annotations (\`code-comment\`)

Use a **4-backtick** outer fence (\`\`\`\`) whenever wrapping a nested 3-backtick \`diff\` fence. Never guess file paths or line numbers—use only observed workspace-relative paths.

Header fields (before the first blank line):
- \`title:\` concise single-line summary
- \`file:\` repository-relative path (no leading \`/\`, no \`..\`)
- \`lines:\` positive line number (\`18\`) or ascending range (\`18-21\`)
- \`severity:\` \`error\`, \`warning\`, \`suggestion\`, or \`nit\`

Example:

\`\`\`\`code-comment
title: Preserve the timeout signal
file: src/worker.py
lines: 18-21
severity: warning

Returning an empty list hides the timeout from the caller. Let the caller retry.

\`\`\`diff
-    except TimeoutError:
-        return []
+    return await query()
\`\`\`
\`\`\`\`

## Callouts (\`callout\`) and disclosures (\`details\`)

Use \`callout\` for important notices (always visible; \`type=note|tip|important|warning|caution\`) and \`details\` for optional deep dives (never hide warnings or conclusions inside \`details\`). When a secondary \`mermaid\` or \`chart\` belongs inside \`details\` or \`callout\`, **always** wrap the outer container in a **4-backtick** fence (\`\`\`\`details\`, never 3 backticks; max 2 nested visualizations; do not nest containers recursively or put \`embed-html\`/\`followups\` inside containers). Standard GFM pipe tables are supported inside \`callout\` and \`details\`.

\`\`\`callout type=warning title="Check for duplicate effects"
Before repeating a write, confirm the server can recognize a duplicate request.
\`\`\`

\`\`\`details summary="Why does the second retry wait longer?"
With a 1s base delay, exponential backoff uses \`2^n\` seconds starting at \`n = 0\`.
\`\`\`

## Suggested follow-ups (\`followups\`)

Place at most **one** \`followups\` fence at the very end of an answer (earlier or mid-answer blocks stay inert). Put one concise plain-text prompt per line (max 4 suggestions). Clicking a chip inserts editable draft text without auto-submitting.

\`\`\`followups title="Explore next"
Show the retry timeline for a three-second timeout.
How would jitter change this policy?
\`\`\`
`
