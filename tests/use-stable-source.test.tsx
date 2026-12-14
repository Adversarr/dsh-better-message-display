// @vitest-environment jsdom
import { act, StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { useStableSource } from '../src/client/use-stable-source.ts'
import type { StableSourceResult } from '../src/client/use-stable-source.ts'

;(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true

interface ProbeProps {
  readonly source: string
  readonly streaming: boolean
  readonly delayMs: number
  readonly eligible?: boolean
  readonly onResult: (res: StableSourceResult) => void
}

function Probe({ source, streaming, delayMs, eligible, onResult }: ProbeProps) {
  const res = useStableSource({ source, streaming, delayMs, eligible })
  onResult(res)
  return <div data-candidate={res.candidate ?? 'null'} data-pending={String(res.isPending)} />
}

describe('useStableSource', () => {
  let host: HTMLDivElement
  let root: ReturnType<typeof createRoot>

  beforeEach(() => {
    vi.useFakeTimers()
    host = document.createElement('div')
    document.body.appendChild(host)
    root = createRoot(host)
  })

  afterEach(() => {
    act(() => {
      root.unmount()
    })
    host.remove()
    vi.useRealTimers()
  })

  it('emits immediately with zero timers on historical render (streaming=false)', () => {
    let latest: StableSourceResult | null = null
    act(() => {
      root.render(
        <StrictMode>
          <Probe
            source={'flowchart LR\nA-->B'}
            streaming={false}
            delayMs={1500}
            onResult={(r) => {
              latest = r
            }}
          />
        </StrictMode>,
      )
    })

    expect(latest).toEqual({ candidate: 'flowchart LR\nA-->B', isPending: false })
    expect(vi.getTimerCount()).toBe(0)
  })

  it('does not arm a timer while eligible=false, then debounces once eligible=true', () => {
    let latest: StableSourceResult | null = null
    const render = (source: string, eligible: boolean, streaming = true) => {
      act(() => {
        root.render(
          <StrictMode>
            <Probe
              source={source}
              streaming={streaming}
              delayMs={500}
              eligible={eligible}
              onResult={(r) => {
                latest = r
              }}
            />
          </StrictMode>,
        )
      })
    }

    render('{"a":', false)
    expect(latest).toEqual({ candidate: null, isPending: true })
    expect(vi.getTimerCount()).toBe(0)

    render('{"a":1}', true)
    expect(latest).toEqual({ candidate: null, isPending: true })
    expect(vi.getTimerCount()).toBe(1)

    act(() => {
      vi.advanceTimersByTime(499)
    })
    expect(latest).toEqual({ candidate: null, isPending: true })

    act(() => {
      vi.advanceTimersByTime(1)
    })
    expect(latest).toEqual({ candidate: '{"a":1}', isPending: false })
  })

  it('invalidates A -> B -> A with a fresh timer and preserves candidate on zero-char finalization', () => {
    let latest: StableSourceResult | null = null
    const render = (source: string, streaming = true) => {
      act(() => {
        root.render(
          <StrictMode>
            <Probe
              source={source}
              streaming={streaming}
              delayMs={1500}
              onResult={(r) => {
                latest = r
              }}
            />
          </StrictMode>,
        )
      })
    }

    // 1. Emit A
    render('A', true)
    act(() => {
      vi.advanceTimersByTime(1500)
    })
    expect(latest).toEqual({ candidate: 'A', isPending: false })

    // 2. Replace with B, then revert to A before B emits -> must NOT resurrect A immediately
    render('B', true)
    expect(latest).toEqual({ candidate: null, isPending: true })
    render('A', true)
    expect(latest).toEqual({ candidate: null, isPending: true })

    act(() => {
      vi.advanceTimersByTime(1499)
    })
    expect(latest).toEqual({ candidate: null, isPending: true })

    act(() => {
      vi.advanceTimersByTime(1)
    })
    expect(latest).toEqual({ candidate: 'A', isPending: false })

    // 3. Zero-char finalization keeps identical candidate with zero timers
    render('A', false)
    expect(latest).toEqual({ candidate: 'A', isPending: false })
    expect(vi.getTimerCount()).toBe(0)
  })

  it('immediately emits latest source and clears pending timer on settlement or unmount', () => {
    let latest: StableSourceResult | null = null
    act(() => {
      root.render(
        <StrictMode>
          <Probe
            source={'flowchart LR\nA-->B'}
            streaming={true}
            delayMs={1500}
            onResult={(r) => {
              latest = r
            }}
          />
        </StrictMode>,
      )
    })
    expect(latest).toEqual({ candidate: null, isPending: true })
    expect(vi.getTimerCount()).toBe(1)

    // Settle early before timer expires
    act(() => {
      root.render(
        <StrictMode>
          <Probe
            source={'flowchart LR\nA-->B'}
            streaming={false}
            delayMs={1500}
            onResult={(r) => {
              latest = r
            }}
          />
        </StrictMode>,
      )
    })
    expect(latest).toEqual({ candidate: 'flowchart LR\nA-->B', isPending: false })
    expect(vi.getTimerCount()).toBe(0)

    // Arm another timer then unmount cleanly
    act(() => {
      root.render(
        <StrictMode>
          <Probe
            source={'flowchart LR\nA-->C'}
            streaming={true}
            delayMs={1500}
            onResult={(r) => {
              latest = r
            }}
          />
        </StrictMode>,
      )
    })
    expect(vi.getTimerCount()).toBe(1)

    act(() => {
      root.unmount()
    })
    expect(vi.getTimerCount()).toBe(0)
  })
})
