# 💻 Search results · Why did the older request win?

Why does typing “cat” sometimes bring back results for “ca”? Review src/search.js.

![A review card with a link to search.js, a proposed diff, a testing tip and a collapsed request trace](../../docs/images/coding.png)

## Try it in DSH

[Replay the prompt](../README.md#replay-a-demo) in a test profile or ask your model the question above.

| Action | What to look for |
| --- | --- |
| Select **src/search.js:2-4** in the review card. | DSH opens the cited file at line 2 if you have set up the sample below. The diff leaves the file unchanged. |
| Expand **Trace the two requests after the fix**. | The sequence diagram shows the response for `cat` arriving first. The request ID check keeps the late `ca` response from replacing it. |
| Choose **Write the regression test.** | The suggestion fills the draft. The tip above it gives you a way to test the race without a timer. |

### Sample workspace file

To try the file link, save this example as `src/search.js` in an empty scratch workspace before you run the demo.

```js
export function makeSearch(fetchResults, show) {
  return async function search(query) {
    const hits = await fetchResults(query)
    show(hits)
  }
}
```

<details>
<summary><strong>View the complete assistant reply in Markdown</strong></summary>

`````markdown
**An older response can overwrite a newer one.** If the search for `ca` finishes last, it replaces the results for `cat` even though the input still says `cat`.

````code-comment
title: Ignore stale search results
file: src/search.js
lines: 2-4
severity: warning

Assign each request an ID before awaiting it. Keep the counter inside `makeSearch` so each search box tracks its own requests.

```diff
+  let latest = 0
   return async function search(query) {
+    const id = ++latest
     const hits = await fetchResults(query)
-    show(hits)
+    if (id === latest) show(hits)
```
````

```callout type=tip title="Test without a timer"
Start both searches. Resolve `cat` first, then `ca`. Check that `show` ran exactly once with the results for `cat`.
```

````details summary="Trace the two requests after the fix"
```mermaid
sequenceDiagram
  participant UI as Search box
  participant API as Search service
  UI->>API: 1. Search for ca
  UI->>API: 2. Search for cat
  API-->>UI: 2. Show cat results
  API-->>UI: 1. Ignore ca results
```
````

```followups title="Next steps"
Write the regression test.
How can I cancel the older request?
```
`````

</details>
