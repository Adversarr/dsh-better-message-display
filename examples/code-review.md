# Reviewing timeout handling

The example assumes an observed repository file and a Python caller that handles `TimeoutError` separately. The card links the reader to the exact lines without editing the file automatically.

`````markdown
````code-comment
title: Preserve the timeout signal
file: src/worker.py
lines: 18-21
severity: warning

Returning an empty list makes a timeout look like a successful query with no matching rows. Let the caller handle the timeout so it can retry.

```diff
-    try:
-        return await query()
-    except TimeoutError:
-        return []
+    return await query()
```
````
`````

**Expected behavior.** The header displays the `warning` severity (in text and color), title, and `src/worker.py:18-21`. Clicking the file link requests opening line 18 in the originating session. The nested `diff` renders inside the card body. Removing or corrupting `file` leaves the explanation and diff visible with an "Unknown file" label and disabled navigation. See [Code review](../docs/components.md#code-review) and `REV-1` in [Testing](../docs/testing.md).
