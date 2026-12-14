import { useEffect, useId, useRef, useState } from 'react'
import type { CSSProperties, KeyboardEvent, ReactNode, Ref } from 'react'
import type { DshTheme } from '../theme.ts'

export interface ActionToolbarItem {
  readonly id: string
  readonly icon: ReactNode
  readonly tooltip: string
  readonly ariaLabel: string
  readonly onClick: () => void
  /** Set true ONLY for stateful toggle buttons (e.g. Source, Wrap, Fullscreen). Never on one-shot actions. */
  readonly toggle?: boolean
  readonly pressed?: boolean
  readonly disabled?: boolean
  readonly highlight?: boolean
  readonly buttonRef?: Ref<HTMLButtonElement>
}

export interface ActionToolbarProps {
  readonly ariaLabel: string
  readonly items: readonly ActionToolbarItem[]
  readonly theme: DshTheme
  /** 'floating' overlays the top-right corner of `.bmd-widget-surface`; 'inline' sits in a flex row. */
  readonly variant?: 'floating' | 'inline'
  /** Auto-hide until parent `.bmd-widget-surface` is hovered or focus-within (or touch device). */
  readonly autoHide?: boolean
  /** Keep visible even when not hovered (e.g. when Source is open or widget is overflowing). */
  readonly pinned?: boolean
  readonly compact?: boolean
  /** Optional status announcement written to an external screen-reader live region. */
  readonly statusAnnouncement?: string | null
  readonly style?: CSSProperties
}

function supportsNativeFocusGroup(): boolean {
  return typeof HTMLElement !== 'undefined' && 'focusGroup' in HTMLElement.prototype
}

export function supportsNativeInterestTooltips(): boolean {
  return (
    typeof HTMLButtonElement !== 'undefined' &&
    'interestForElement' in HTMLButtonElement.prototype &&
    typeof CSS !== 'undefined' &&
    typeof CSS.supports === 'function' &&
    CSS.supports('position-area', 'block-end')
  )
}

function setMergedRef<T>(ref: Ref<T> | undefined, value: T | null): void {
  if (!ref) return
  if (typeof ref === 'function') {
    ref(value)
  } else {
    ;(ref as { current: T | null }).current = value
  }
}

export function ActionToolbar({
  ariaLabel,
  items,
  theme,
  variant = 'floating',
  autoHide = true,
  pinned = false,
  compact = false,
  statusAnnouncement,
  style,
}: ActionToolbarProps): ReactNode {

  const baseId = useId().replace(/[^A-Za-z0-9_-]/g, '')
  const toolbarRef = useRef<HTMLDivElement | null>(null)
  const buttonRefs = useRef<Array<HTMLButtonElement | null>>([])
  const [activeIndex, setActiveIndex] = useState(0)

  const useRovingFallback = !supportsNativeFocusGroup()
  const useInterestTips = supportsNativeInterestTooltips()

  // Clamp activeIndex if item count shrinks
  const clampedActiveIndex = items.length > 0 ? Math.min(activeIndex, items.length - 1) : 0

  // Progressive upgrade: attach popover="hint" nodes directly on document.body (outside role="toolbar")
  // only when both native interest invokers and CSS Anchor Positioning are supported.
  useEffect(() => {
    if (!useInterestTips || typeof document === 'undefined' || !document.body) return
    const created: HTMLDivElement[] = []
    for (let i = 0; i < items.length; i++) {
      const item = items[i]!
      const tipId = `bmd-tip-${baseId}-${i}`
      const tip = document.createElement('div')
      tip.id = tipId
      tip.className = 'bmd-tooltip'
      tip.setAttribute('popover', 'hint')
      tip.textContent = item.tooltip
      tip.style.setProperty('--bmd-tip-bg', theme.mode === 'dark' ? '#18181b' : '#1f2937')
      tip.style.setProperty('--bmd-tip-fg', '#f9fafb')
      tip.style.setProperty('--bmd-tb-border', theme.borderStrong)
      // Only add role="tooltip" when tooltip adds info beyond the accessible name
      if (item.tooltip.trim().toLowerCase() !== item.ariaLabel.trim().toLowerCase()) {
        tip.setAttribute('role', 'tooltip')
      }
      document.body.appendChild(tip)
      created.push(tip)
    }
    return () => {
      for (const node of created) {
        node.remove()
      }
    }
  }, [useInterestTips, items, baseId, theme.mode, theme.borderStrong])

  const handleKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (!useRovingFallback || items.length <= 1) return
    const bar = toolbarRef.current
    if (!bar) return
    const rtl = typeof window !== 'undefined' && window.getComputedStyle(bar).direction === 'rtl'
    let nextIdx: number | null = null
    if (event.key === 'ArrowRight') {
      nextIdx = (clampedActiveIndex + (rtl ? -1 : 1) + items.length) % items.length
    } else if (event.key === 'ArrowLeft') {
      nextIdx = (clampedActiveIndex + (rtl ? 1 : -1) + items.length) % items.length
    } else if (event.key === 'Home') {
      nextIdx = 0
    } else if (event.key === 'End') {
      nextIdx = items.length - 1
    }
    if (nextIdx !== null) {
      event.preventDefault()
      setActiveIndex(nextIdx)
      buttonRefs.current[nextIdx]?.focus()
    }
  }

  if (items.length === 0) return null

  const isDark = theme.mode === 'dark'
  const surfaceVars = {
    '--bmd-tb-bg': isDark ? 'rgba(28, 28, 32, 0.86)' : 'rgba(255, 255, 255, 0.9)',
    '--bmd-tb-border': theme.borderStrong,
    '--bmd-btn-hover': isDark ? 'rgba(255, 255, 255, 0.12)' : 'rgba(0, 0, 0, 0.08)',
    '--bmd-accent': theme.accent,
    color: theme.textPrimary,
    ...style,
  } as CSSProperties

  const focusGroupAttr = { focusgroup: 'toolbar wrap' } as Record<string, unknown>

  return (
    <>
      <div
        ref={toolbarRef}
        role="toolbar"
        aria-label={ariaLabel}
        className={variant === 'floating' ? 'bmd-floating-toolbar' : 'bmd-inline-toolbar'}
        data-bmd-toolbar={variant}
        data-bmd-auto-hide={autoHide ? 'true' : 'false'}
        data-bmd-toolbar-pinned={pinned ? 'true' : 'false'}
        onKeyDown={handleKeyDown}
        style={surfaceVars}
        {...focusGroupAttr}
      >
        {items.map((item, idx) => {
          const tipId = `bmd-tip-${baseId}-${idx}`
          const interestAttrs: Record<string, unknown> = useInterestTips
            ? {
                interestfor: tipId,
                ...(item.tooltip.trim().toLowerCase() !== item.ariaLabel.trim().toLowerCase()
                  ? { 'aria-describedby': tipId }
                  : {}),
              }
            : { title: item.tooltip }

          return (
            <button
              key={item.id}
              ref={(el) => {
                buttonRefs.current[idx] = el
                setMergedRef(item.buttonRef, el)
              }}
              type="button"
              className="bmd-icon-btn"
              data-bmd-action={item.id}
              data-bmd-compact={compact ? 'true' : undefined}
              data-bmd-highlight={item.highlight ? 'true' : undefined}
              aria-label={item.ariaLabel}
              aria-pressed={item.toggle ? Boolean(item.pressed) : undefined}
              aria-disabled={item.disabled ? 'true' : undefined}
              tabIndex={useRovingFallback ? (idx === clampedActiveIndex ? 0 : -1) : undefined}
              onFocus={() => {
                if (useRovingFallback && idx !== clampedActiveIndex) {
                  setActiveIndex(idx)
                }
              }}
              onClick={() => {
                if (item.disabled) return
                item.onClick()
              }}
              {...interestAttrs}
            >
              {item.icon}
            </button>
          )
        })}
      </div>
      {statusAnnouncement !== undefined ? (
        <span role="status" aria-live="polite" className="bmd-sr-only">
          {statusAnnouncement ?? ''}
        </span>
      ) : null}
    </>
  )
}
