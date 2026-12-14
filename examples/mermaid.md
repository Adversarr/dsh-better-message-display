# Explaining a retry policy

A user asks how retries should behave on transient vs. permanent errors.

````markdown
Retry a temporary failure at most twice. Stop immediately on success or a permanent failure.

```mermaid
flowchart LR
  A[Send request] --> B{Success?}
  B -->|Yes| C[Return result]
  B -->|No| D{Temporary and retries left?}
  D -->|Yes| E[Wait]
  E --> A
  D -->|No| F[Report failure]
```
````

**Expected behavior.** The flow keeps its left-to-right direction. In a narrow pane, **Auto** keeps labels readable and lets you scroll sideways. Choose **Fit width** to see the entire width or **100%** to restore natural size. Inspect the source or export the SVG at either zoom level.

## Following a request across services

````markdown
On a cache miss, the backend queries the database to fulfill the request.

```mermaid
sequenceDiagram
  Client->>Gateway: Request
  Gateway->>Router: Select target
  Router->>Cache: Look up key
  Cache-->>Router: Miss
  Router->>Backend: Fetch record
  Backend->>Database: Query
  Database-->>Backend: Record
  Backend-->>Router: Record
  Router-->>Gateway: Response
  Gateway-->>Client: Response
```
````

**Try a saved default.** Select **Settings → Message Display → Mermaid sizing → Fit width**. Both diagrams should fit a narrow chat column. On the sequence diagram, choose **100%** and drag to pan across participants. The retry flow stays fitted. Try **Expand** followed by **Fit to view** for an overview. Press Escape to return to **100%**. Reload the chat and both diagrams should use **Fit width** again.

See [Mermaid diagrams](../docs/components.md#mermaid-diagrams) and `MER-1` in [Testing](../docs/testing.md).
