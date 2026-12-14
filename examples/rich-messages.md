# Explaining a retry policy with rich elements

This reply combines a warning, a retry diagram, a disclosure with a second diagram and two suggested questions. Keep the warning visible and let the reader choose whether to open the timing explanation.

`````markdown
Retry a temporary failure at most twice. Stop immediately on success or a permanent failure.

```callout type=warning title="Check for duplicate effects"
Before repeating a write, confirm that the server can recognize a duplicate request.
```

```mermaid
flowchart LR
  A[Send request] --> B{Success?}
  B -->|Yes| C[Return result]
  B -->|No| D{Temporary and retries left?}
  D -->|Yes| E[Wait]
  E --> A
  D -->|No| F[Report failure]
```

````details summary="Why does the second retry wait longer?"
With a one-second base delay, use `2^n` seconds starting at zero for the first retry, giving waits of one and two seconds. Check the request's TTL (time to live) before waiting.

```mermaid
flowchart LR
  R0[Attempt 1: 0s] --> R1[Retry 1: +1s]
  R1 --> R2[Retry 2: +2s]
```
````

```followups title="Explore a variation"
Show the retry timeline for a three-second timeout.
How would jitter change this policy?
```
`````

**Expected behavior.** The warning callout is always visible with severity conveyed in both text and color. The Mermaid diagram renders locally with a source toggle. The `details` disclosure opens via pointer, `Enter`, or `Space` without shifting focus to the composer and stays open during streaming updates. Trailing follow-up chips activate only after the reply settles and insert undoable draft text without auto-submitting.

## Showing literal HTML

````markdown
This is an example of a literal HTML heading.

```html
<h1>Queue depth</h1>
```
````

**Expected behavior.** DSH shows the heading as source code without creating an iframe. See [Components](../docs/components.md) and `CALL-1` / `FLW-1` in [Testing](../docs/testing.md).
