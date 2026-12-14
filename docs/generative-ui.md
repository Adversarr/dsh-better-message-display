# Interactive HTML previews

Use `embed-html` when the reader can learn by changing a value or running a simulation. Use `html` to show literal code. Try the [queue examples](../examples/generative-ui.md) to compare inline and sidebar layouts.

## Delivery modes

**Inline HTML** works for a single document or fragment up to 128 KiB of UTF-8. Give the widget a descriptive title.

````markdown
```embed-html title="Jobs waiting after one second"
<label>Workers <input type="range" min="1" max="6" value="4"></label>
Jobs waiting <output>2</output>
<script>
  const workers = document.querySelector('input')
  workers.oninput = () => {
    const waiting = Math.max(0, 10 - 2 * workers.valueAsNumber)
    document.querySelector('output').textContent = waiting
  }
</script>
```
````

**Workspace files** can contain up to 256 KiB of UTF-8. Reference an existing workspace-relative `.html` file. Absolute paths and `..` segments are invalid. Include an ordinary Markdown link alongside the fence for readers without the plugin.

````markdown
```embed-html placement=sidebar title="Queue growth over time"
file: demos/queue.html
```
````

> [!WARNING]
> Check the path **before clicking**. In DSH Web `0.3.0-rc.1`, `remote.workspaceFiles.readBytes` rejects a symlink at the file itself, but a symlink in a parent directory can lead outside the workspace.

The plugin reads a file only on click. **Written in this session** reflects tool history. After reading, the plugin checks whether the latest successful write it observed for that path in the session contains the same complete text. Even matching code can be unsafe. Unverified text, a mismatch or a changed file version requires **Confirm & Run**. Inspect the loaded source before confirming. Approval covers that snapshot only.

## Execution and replay policy

By default, wait for the answer to finish, inspect the source and click to run. Editing the source or changing sessions clears manual approval.

Enable **Settings → Message Display → Auto-run interactive HTML widgets** only if you trust the content. Files still require a click.

| Context | With auto-run enabled |
| --- | --- |
| Live reply | Valid inline widgets can [start during streaming](streaming.md#when-html-can-start-early). The first non-file `placement=sidebar` widget in reply order gets one automatic opening attempt. Later widgets run inline. |
| Reopened chat | Valid non-file widgets run inline, including those marked for the sidebar. |
| Reasoning or stopped reply | Parseable inline fragments can run. Neither triggers a new automatic sidebar opening. |

After an automatic opening fails or you close the preview, click to open it again. Turning off auto-run stops automatic previews. **View source** and **Expand** preserve the running widget. Press Escape to leave the expanded view. Resetting or moving between inline and a separate preview restarts the widget.

**Download** saves a standalone HTML file. Opening it runs scripts **outside the DSH sandbox**. Use inline CSS for offline viewing. Tailwind may require network access unless export captured its generated styles.

## Responsive layout and placement

Start with a transparent body, one row of controls and text of at least 12 px. Test at 360 px wide. Let content determine the height. Top-level `100vh` or `height: 100%` can cause resize loops.

Inline height caps at 450 px below 640 px wide and 800 px otherwise. Compact mode caps it at 380 px. Use `placement=sidebar` for larger views. The default destination is DSH’s right sidebar. Better Sidebar adds a bottom workbench and, with `windowHost` in v0.35+, a floating window.

## Theme tokens and live canvas sync

Use `var(--foreground)`, `var(--card)` and the [other theme variables](../src/client/embed-html/theme.ts). Theme changes update the root `light` or `dark` class and variables in place. Canvas widgets can use `window.addEventListener('themechange', draw)` to reread colors and redraw without losing state.

## Isolation and CSP

Every preview runs in its own opaque-origin iframe. The plugin supplies no workspace, credentials or DSH calls to the frame. The sandbox blocks parent DOM access, popups, form submission, downloads and top-level navigation.

```html
<iframe sandbox="allow-scripts" referrerpolicy="no-referrer" srcdoc="..."></iframe>
```

The [document builder](../src/client/embed-html/document.ts) places this Content Security Policy before authored content.

```text
default-src 'none'; base-uri 'none'; form-action 'none'; connect-src 'none'; frame-src 'none'; object-src 'none'; script-src 'unsafe-inline' https://www.gstatic.com/antigravity/web/dev/tailwindcss.min.js; style-src 'unsafe-inline'; img-src data: blob:; font-src data:;
```

**The iframe can navigate itself.** A network request may leave before the plugin detects navigation. The plugin rejects meta refresh, requires a matching reply to a first-load challenge within one second and removes the frame on a subsequent load. Navigation and fatal script errors stop the affected preview and expose the source as text.

## Bounded `postMessage` bridge

The [bridge](../src/client/embed-html/bridge.ts) checks the sending window, `"null"` origin, channel, direction, random per-mount token and message shape. It accepts only readiness, challenge replies, resize reports, errors, Escape and export styles. The host rate-limits resize reports and caps the displayed height. Styles must match a pending export request, arrive within 500 ms and fit in 256 KiB.
