# Streaming

A chart can respond to clicks while the assistant writes the rest of the reply. A suggested prompt needs to wait until the answer ends. DSH Web `0.3.0-rc.1` gives each fence a message-level `streaming` flag. It does not tell the renderer which fence has closed, whether it is in Reasoning or whether the reply stopped early.

## Block lifecycle

| Fence | When it can appear |
| --- | --- |
| `callout` and `details` | The body grows with each chunk. A closed disclosure waits until its first expansion to mount the body. |
| `code-comment` | The card waits for the separator after the header, then streams the body. |
| `chart` | A JSON object candidate must start with `{` and end with `}` after trimming JSON whitespace, then stay stable for 500 ms. Validation counts all original bytes toward the 64 KiB limit. |
| `mermaid` | After 1,500 ms without changes, the renderer queues the latest revision. When lines append, the previous SVG stays dimmed until replacement. A rewrite or final failure clears it. |
| `embed-html` | By default, wait for the message to finish and the reader to click. Auto-run can start earlier under the [rules below](#when-html-can-start-early). |
| `followups` | Activate only the last block at the end of a confirmed, settled assistant answer. Ambiguous or interrupted replies keep suggestions as text. |

Diagrams and charts can also preview in Reasoning. While input changes, bounded source previews keep the chat readable. A failed preview waits until the message ends to show a validation error. A running widget that fails stops immediately.

When `streaming` changes to `false`, skip pending delays and reuse matching work, even if the final chunk adds no text. Appending prose should preserve chart zoom, legend choices, disclosure state and running widgets.

## When HTML can start early

With [auto-run enabled](generative-ui.md#execution-and-replay-policy), a widget can start in either of two ways.

- **Closed fence.** The [live reply observer](../src/client/embed-html/live-reply.tsx) matches assistant text to mounted widgets by count, order, metadata and body. A top-level closing line needs a newline and at least as many matching backticks or tildes as the opener. Ambiguous lists, quotes or HTML blocks can defer a fragment until the reply ends. The fence props supply the executable content.
- **Complete document.** A final `</html>` must stay stable for 500 ms. The parser checks that a test comment after it lands at document level, catching apparent end tags inside unfinished scripts. The comment never runs or downloads.

An existing automatic preview survives a split closing delimiter and trailing whitespace within the size limit. An edit invalidates the preview. Manual approval remains tied to the exact source.

## Nested charts and diagrams

Inside `callout` or `details`, only the first two chart or diagram fences can render. Each needs an explicit closing line before the body limit of 65,536 UTF-16 code units or 1,500 lines. While the outer block streams, the closing line also needs a newline. Unclosed or excess fences, nested HTML and follow-ups stay literal. Collapsing a disclosure hides its mounted body so reopening it preserves interactions.
