import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import {
  MAX_MERMAID_BYTES,
  MAX_MERMAID_LINES,
  MAX_MERMAID_STATEMENTS,
  validateMermaidSource,
} from '../src/client/mermaid/validate.ts'

const ROOT = resolve(import.meta.dirname, '..')

function extractFenceFromExample(relativePath: string, lang: string): string {
  const md = readFileSync(resolve(ROOT, relativePath), 'utf8')
  const re = new RegExp('```' + lang + '\\n([\\s\\S]*?)\\n```')
  const match = re.exec(md)
  if (!match) throw new Error(`Could not find \`\`\`${lang} fence in ${relativePath}`)
  return match[1]
}

describe('validateMermaidSource (MER-1 pre-render security boundary)', () => {
  it('accepts the repository examples/mermaid.md flowchart verbatim', () => {
    const code = extractFenceFromExample('examples/mermaid.md', 'mermaid')
    const res = validateMermaidSource(code)
    expect(res.ok).toBe(true)
    if (!res.ok) return
    expect(res.family).toBe('flowchart')
  })

  it('accepts valid sequenceDiagram and plain-text comparisons like retries < 2', () => {
    const seq = validateMermaidSource(`
      sequenceDiagram
        participant Client
        participant API
        Client->>API: POST /jobs
        API-->>Client: 202 Accepted (retries < 2)
    `)
    expect(seq.ok).toBe(true)
    if (seq.ok) expect(seq.family).toBe('sequence')

    const mathFlow = validateMermaidSource(`
      flowchart TD
        A[retries < 2] --> B[Wait & retry]
    `)
    expect(mathFlow.ok).toBe(true)
  })

  it('accepts engineering labels with protocol schemes, prose colons, <br/>, generics, and safe rect colors', () => {
    const flow = validateMermaidSource(`
      flowchart TB
        A["Client<br/>(unix:// gRPC)"] -->|"Same proto over unix://"| B["Backend<br/>(https://api.example.com)"]
        B --> C["Profile: web | Metadata: v2 | HTTP: 200"]
        C --> D["Channel<Frame> & RingBuffer<Image> & Vec<u8>"]
        D --> E["a // b | parse_url(req) | Set href attribute | x<a and p<0.05"]
        E --> F["step 1; click next"]
        F -- "step 1; click next" --> G
        G -. "step 2; style next" .-> H
        H == "step 3; class next" ==> I
        subgraph "Group; click next"
          I <--> J
        end
    `)
    expect(flow.ok).toBe(true)
    if (flow.ok) expect(flow.family).toBe('flowchart')

    const seq = validateMermaidSource(`
      sequenceDiagram
        participant C as Client (http://localhost:3080)
        participant B as Backend (unix:// gRPC)
        rect rgb(200, 150, 255)
          C->>B: Stream over unix:// (Metadata: v2)
        end
        rect lightblue
          B-->>C: 200 OK (retries < 2)
        end
    `)
    expect(seq.ok).toBe(true)
    if (seq.ok) expect(seq.family).toBe('sequence')

    // Sequence diagrams split unconditionally on `;` even inside `("...")` (P1 statement-count parity)
    const seqSemicolonCount = validateMermaidSource(`
      sequenceDiagram
        A->>B: ("foo; rect lightblue; A->>B: hi; end")
    `)
    expect(seqSemicolonCount.ok).toBe(true)
    if (seqSemicolonCount.ok) {
      expect(seqSemicolonCount.statementCount).toBe(4)
    }
  })

  it('independently rejects prohibited active directives, DOM reads, raw fills, and dangerous HTML tags BEFORE Mermaid runs', () => {
    const adversarialCases: Array<[string, string]> = [
      ['%%{init}%% directive', '%%{init: {"securityLevel": "loose"}}%%\nflowchart LR\n  A --> B'],
      ['YAML frontmatter config', '---\nconfig:\n  securityLevel: loose\n---\nflowchart LR\n  A --> B'],
      ['click handler on own line', 'flowchart LR\n  A[Start] --> B[End]\n  click A callback "tip"'],
      ['inline semicolon click handler', 'flowchart LR\n  A --> B; click A "http://127.0.0.1/click"'],
      ['unbalanced quote smuggling click', 'flowchart LR\n  A[quote " inside]; click A "http://127.0.0.1/click"'],
      ['stray quote pair smuggling style', 'flowchart LR\n  A[quote " inside]; style A fill:#f00; B[quote " end]'],
      ['sequence link directive', 'sequenceDiagram\n  participant A\n  link A: Dashboard @ https://evil.test'],
      ['sequence links directive', 'sequenceDiagram\n  participant A\n  links A: {"Docs": "https://evil.test"}'],
      ['sequence properties directive', 'sequenceDiagram\n  participant A\n  properties A: {"k": "v"}'],
      ['sequence details DOM-read directive', 'sequenceDiagram\n  participant A\n  details A: someHostElementId'],
      ['sequence semicolon-smuggled details inside quotes', 'sequenceDiagram\n  A->>B: ("hello; details A: someHostElementId")'],
      ['sequence semicolon-smuggled rect url() inside quotes', 'sequenceDiagram\n  A->>B: ("hello; rect url(http://127.0.0.1/canary); A->>B: hi; end")'],
      ['sequence rect url() fill injection', 'sequenceDiagram\n  rect url(http://127.0.0.1/canary)\n    A->>B: hi\n  end'],
      ['sequence rect invalid named color', 'sequenceDiagram\n  rect notAColor\n    A->>B: hi\n  end'],
      ['style directive', 'flowchart LR\n  A --> B\n  style A fill:#f00'],
      ['classDef directive', 'flowchart LR\n  classDef bad fill:#f00\n  A --> B'],
      ['class directive', 'flowchart LR\n  A --> B\n  class A bad'],
      ['linkStyle directive', 'flowchart LR\n  A --> B\n  linkStyle 0 stroke:#f00'],
      ['class shorthand :::', 'flowchart LR\n  A:::bad --> B'],
      ['expanded v11/v12 @{ shape }', 'flowchart LR\n  A@{ shape: rect, img: "http://127.0.0.1/x.png" } --> B'],
      ['HTML img tag in label', 'flowchart LR\n  A[<img src="http://127.0.0.1/img"/>] --> B'],
      ['HTML script tag in label', 'flowchart LR\n  A[<script>alert(1)</script>] --> B'],
      ['HTML iframe tag in label', 'flowchart LR\n  A[<iframe src="http://127.0.0.1/f"></iframe>] --> B'],
      ['HTML anchor href tag in label', 'flowchart LR\n  A[<a href="javascript:alert(1)">click</a>] --> B'],
      ['HTML comment in label', 'flowchart LR\n  A[<!-- comment -->] --> B'],
      ['unsupported diagram family (mindmap)', 'mindmap\n  root((Topic))\n    Branch'],
      ['unsupported diagram family (c4)', 'C4Context\n  Person(u, "User")'],
    ]

    for (const [label, source] of adversarialCases) {
      const res = validateMermaidSource(source)
      expect(res.ok, `Expected rejection for: ${label}`).toBe(false)
    }
  })

  it('enforces byte, line, and statement complexity caps without catastrophic backtracking', () => {
    const overBytes = `flowchart LR\n${'  A --> B\n'.repeat(Math.ceil(MAX_MERMAID_BYTES / 8))}`
    expect(validateMermaidSource(overBytes).ok).toBe(false)

    const overLines = `flowchart LR\n${'  %% c\n'.repeat(MAX_MERMAID_LINES + 1)}  A --> B`
    expect(validateMermaidSource(overLines).ok).toBe(false)

    const atStatements = `flowchart LR\n${Array.from({ length: MAX_MERMAID_STATEMENTS }, (_, i) => `  N${i} --> N${i + 1}`).join('\n')}`
    expect(validateMermaidSource(atStatements).ok).toBe(true)

    const overStatements = `flowchart LR\n${Array.from({ length: MAX_MERMAID_STATEMENTS + 1 }, (_, i) => `  N${i} --> N${i + 1}`).join('\n')}`
    expect(validateMermaidSource(overStatements).ok).toBe(false)

    // Pathological repeated '<' input stays strictly linear-time (< 50 ms)
    const start = performance.now()
    const pathological = `flowchart LR\n  A[${'< '.repeat(4000)}] --> B`
    const res = validateMermaidSource(pathological)
    const elapsedMs = performance.now() - start
    expect(res.ok).toBe(false)
    expect(elapsedMs).toBeLessThan(50)
  })
})
