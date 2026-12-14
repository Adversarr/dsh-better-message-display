import { useEffect, useState } from 'react'

export interface UseStableSourceOptions {
  /** Source key used to detect stability (e.g., raw code or normalized identity key). */
  readonly source: string
  /** Message-level streaming flag forwarded from DSH. */
  readonly streaming: boolean
  /** Milliseconds `source` must stay unchanged while streaming before becoming eligible. */
  readonly delayMs: number
  /** Precomputed cheap eligibility boolean (avoid passing unstable callbacks). Default: true. */
  readonly eligible?: boolean
}

export interface StableSourceResult {
  /** Source eligible for rendering now, or `null` while debouncing / ineligible. */
  readonly candidate: string | null
  /** True while streaming and waiting for `source` to become eligible/stable. */
  readonly isPending: boolean
}

interface TrackedSourceState {
  readonly source: string
  readonly revision: number
  readonly emittedRevision: number | null
}

/**
 * Tiny renderer-independent source-stability scheduling hook.
 *
 * Answers a single question: "Is `source` eligible for processing right now?"
 * - When `!streaming`: immediately returns `{ candidate: source, isPending: false }` with zero timers.
 * - When `streaming`: arms a per-block timer only when `eligible` is true and emits `source` once unchanged
 *   for `delayMs`. Returning `null` means "no new render work to schedule", never "destroy rendered output".
 */
export function useStableSource({
  source,
  streaming,
  delayMs,
  eligible = true,
}: UseStableSourceOptions): StableSourceResult {
  const [tracked, setTracked] = useState<TrackedSourceState>(() => ({
    source,
    revision: 1,
    emittedRevision: streaming ? null : 1,
  }))

  let current = tracked
  if (tracked.source !== source) {
    const nextRevision = tracked.revision + 1
    current = {
      source,
      revision: nextRevision,
      emittedRevision: streaming ? null : nextRevision,
    }
    setTracked(current)
  }

  const currentRevision = current.revision
  const isEmitted = current.emittedRevision === currentRevision

  useEffect(() => {
    if (!streaming || !eligible || isEmitted) {
      return
    }
    const timer = setTimeout(() => {
      setTracked((prev) =>
        prev.revision === currentRevision ? { ...prev, emittedRevision: currentRevision } : prev,
      )
    }, delayMs)
    return () => {
      clearTimeout(timer)
    }
  }, [streaming, eligible, isEmitted, currentRevision, delayMs])

  const candidate = !streaming ? source : eligible && isEmitted ? source : null
  return {
    candidate,
    isPending: candidate === null,
  }
}
