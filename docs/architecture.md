# How DSH displays a reply

DSH stores the original Markdown and renders the surrounding conversation. Better Message Display registers seven languages in `conversation.chat.markdown.fence`. It leaves the assistant step, ordinary code such as `html` or `json`, and unrecognized fences to DSH. DSH Web `0.3.0-rc.1` skips the slot for empty fences.

## Trace a block

1. The [host plugin](../src/index.ts) registers a short system prompt hint and the on-demand `better-message-display` skill in separate Cordis scopes. Neither registration needs workspace access.
2. The [Web plugin](../src/client/index.tsx) registers each renderer by language. Settings and preview destinations have separate registrations so the chat renderers can work without them.
3. Each renderer validates its own input, applies its [streaming rules](streaming.md) and keeps failures local. The reader can inspect the source if rendering fails.

| Block | What the renderer can do |
| --- | --- |
| `mermaid` and `chart` | Sanitize Mermaid SVG or build a chart from a restricted set of ECharts options. Neither accepts JavaScript callbacks from the reply. |
| `callout`, `details` and `code-comment` | Format the body with [SafeMarkdown](../src/client/markdown/SafeMarkdown.tsx). A review card can open a workspace file at the first cited line. |
| `followups` | Insert a suggestion into the draft on click. The reader can undo the insertion or copy the text if insertion is unavailable. |
| `embed-html` | Run a document inside a [sandbox](generative-ui.md#isolation-and-csp). Only the parent can request a workspace read through [session services](../src/client/dsh-services.ts). |

The small Markdown parser is limited to card bodies. In [DSH Web testing](dsh-integration.md), native alerts appeared as quotes and raw `<details>` appeared as text.

## Language and content

The client registers English and Simplified Chinese dictionaries under `better-message-display`. The [translation store](../src/client/messages.ts) subscribes to DSH’s locale service, including dictionary revisions. Settings navigation and tab titles resolve their labels on demand. When the service is absent, controls use English. DSH reads the plugin manager title and description separately from the exported locale JSON files.

Validation and status messages carry keys and parameters until display. Keep original paths, script errors, titles and authored content as literal strings. A change of language must never change a rendering key, grant file access or rebuild a running iframe. The model skill asks for labels in the conversation language independently of the Web interface.

## What survives a reload

The plugin stores only display density, Mermaid sizing, HTML auto-run and preview destination preferences under `dsh-better-message-display:preferences:v1` in `localStorage`. The client instance owns the preference store and live fence scan cache. If the browser refuses storage, changes apply in memory and the settings panel identifies the affected control. If a write fails while turning off auto-run, the store tries to remove the saved opt-in. Other nondefault choices then remain in memory until a successful save. If removal also fails, reloading may restore the old opt-in. The [preview coordinator](../src/client/embed-html/preview-coordinator.ts) keeps documents and ownership in memory. Tabs reference opaque IDs. Disabling the plugin releases registrations and previews. Reopening a chat follows the [replay policy](generative-ui.md#execution-and-replay-policy).
