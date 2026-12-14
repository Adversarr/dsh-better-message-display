import { type DisplayText, useTranslation } from '../messages.ts'
import { useLayoutEffect, useRef, useState } from 'react'
import type { PointerEvent } from 'react'
import type { DisplayDensityPreference, MermaidSizingPreference } from '../preferences.ts'
import { sanitizeSvgDocument } from '../svg-sanitize.ts'
import type { ActionToolbarItem } from '../ui/ActionToolbar.tsx'
import { FitIcon, ZoomInIcon, ZoomOutIcon } from '../ui/Icons.tsx'
import type { SvgIntrinsicDimensions } from './engine.ts'

type Zoom = 'auto' | 'fit' | number
const MIN_LABEL_PX = 12

/** Width is the scrollport's content width, after margins and any scrollbar. */
export function computeMermaidLayout(
  intrinsic: SvgIntrinsicDimensions | null,
  width: number,
  density: DisplayDensityPreference,
  labelPx: number,
  zoom: Zoom = 'auto',
  expandedHeight?: number,
) {
  const maxHeight = expandedHeight ?? (density === 'compact' ? 340 : 520)
  if (!intrinsic || intrinsic.width <= 0 || intrinsic.height <= 0) {
    return { scale: 1, width: null, horizontalScroll: false, verticalClamped: false, maxHeight }
  }
  const fit = Math.min(1, width / intrinsic.width, expandedHeight === undefined ? 1 : expandedHeight / intrinsic.height)
  const floor = Math.min(1, MIN_LABEL_PX / labelPx)
  const scale = typeof zoom === 'number' ? zoom : zoom === 'fit' ? fit : Math.max(floor, fit)
  const target = intrinsic.width * scale
  return {
    scale,
    width: target,
    horizontalScroll: target > width + 0.5,
    verticalClamped: intrinsic.height * scale > maxHeight + 0.5,
    maxHeight,
  }
}

// Mermaid uses different type sizes for flowchart labels and sequence messages.
// Read the mounted SVG once per render, before the browser scales its viewBox.
function smallestLabelPx(svg: SVGSVGElement): number {
  let smallest = Infinity
  for (const label of svg.querySelectorAll('text, tspan')) {
    if (!label.textContent?.trim()) continue
    const px = Number.parseFloat(getComputedStyle(label).fontSize)
    if (px > 0) smallest = Math.min(smallest, px)
  }
  return Number.isFinite(smallest) ? smallest : MIN_LABEL_PX
}

export function useMermaidViewport(
  svg: SVGSVGElement | null,
  intrinsic: SvgIntrinsicDimensions | null,
  density: DisplayDensityPreference,
  { sizing = 'auto', expanded = false }: { sizing?: MermaidSizingPreference; expanded?: boolean },
) {
  const t = useTranslation()
  const expansionError = useRef<DisplayText | null>(null)
  const viewport = useRef<HTMLDivElement>(null)
  const host = useRef<HTMLDivElement>(null)
  const drag = useRef<{ x: number; y: number; pointer: number } | null>(null)
  const anchor = useRef<{ x: number; y: number; fx: number; fy: number } | null>(null)
  const defaultZoom = sizing === 'actual' ? 1 : sizing
  const [zoom, setZoom] = useState<Zoom>(defaultZoom)
  const [labelPx, setLabelPx] = useState(MIN_LABEL_PX)
  const [size, setSize] = useState({ width: 680, height: 520 })
  const layout = computeMermaidLayout(intrinsic, size.width, density, labelPx, zoom, expanded ? size.height : undefined)
  const canPan = layout.horizontalScroll || layout.verticalClamped

  // Apply a new preference without replacing the SVG. Keep local zoom through
  // theme and streaming updates that swap one visible SVG for another.
  const visible = svg !== null
  useLayoutEffect(() => {
    setZoom(defaultZoom)
  }, [defaultZoom, visible])

  useLayoutEffect(() => {
    const el = viewport.current
    const target = host.current
    if (!svg || !el || !target) return
    expansionError.current = null
    let source = svg
    if (expanded) {
      // Both views share a document. Re-scope IDs, marker references and CSS together.
      const scoped = sanitizeSvgDocument(new XMLSerializer().serializeToString(svg), { allowScopedStyle: true })
      if (!scoped.ok) {
        expansionError.current = scoped.reason
        return
      }
      source = scoped.svgElement
    }
    const clone = document.importNode(source, true)
    clone.style.display = 'block'
    clone.style.margin = 'auto'
    clone.style.maxWidth = intrinsic ? 'none' : '100%'
    clone.style.height = 'auto'
    target.replaceChildren(clone)
    setLabelPx(smallestLabelPx(clone))
    const measure = () => {
      const width = el.clientWidth
      const height = expanded ? el.clientHeight : 0
      if (width > 0 && (!expanded || height > 0)) {
        setSize(prev => prev.width === width && prev.height === height ? prev : { width, height })
      }
    }
    measure()
    const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(measure)
    observer?.observe(el)
    return () => {
      observer?.disconnect()
      clone.remove()
      drag.current = null
      anchor.current = null
    }
  }, [svg, intrinsic, expanded])

  useLayoutEffect(() => {
    if (host.current && expansionError.current) {
      host.current.textContent = t('expandFailed', { detail: expansionError.current })
    }
  }, [svg, intrinsic, expanded, t])

  // Resize the existing node in place. Keep the point under the pointer (or the
  // center for button zoom) fixed when crossing from centered to scrollable.
  useLayoutEffect(() => {
    const el = viewport.current
    const child = host.current?.firstElementChild as SVGSVGElement | null
    if (!svg || !child || !el) return
    child.style.width = layout.width === null ? '100%' : `${layout.width}px`
    const point = anchor.current
    if (point) {
      const rect = child.getBoundingClientRect()
      el.scrollLeft += rect.left + rect.width * point.fx - point.x
      el.scrollTop += rect.top + rect.height * point.fy - point.y
      anchor.current = null
    }
  }, [svg, layout.width, zoom])

  function changeZoom(next: Zoom, event?: WheelEvent) {
    if (next === zoom) return
    const box = viewport.current?.getBoundingClientRect()
    const rect = host.current?.firstElementChild?.getBoundingClientRect()
    if (box && rect?.width && rect.height) {
      const x = event?.clientX ?? box.left + box.width / 2
      const y = event?.clientY ?? box.top + box.height / 2
      anchor.current = { x, y, fx: (x - rect.left) / rect.width, fy: (y - rect.top) / rect.height }
    }
    setZoom(next)
  }

  function step(factor: number, event?: WheelEvent) {
    const next = layout.scale * factor
    // A deliberate Fit can be smaller than the manual zoom range.
    changeZoom(Math.min(4, Math.max(Math.min(0.25, layout.scale), next)), event)
  }

  useLayoutEffect(() => {
    const el = viewport.current
    if (!el || !svg || !intrinsic) return
    const wheel = (event: WheelEvent) => {
      if ((!event.ctrlKey && !event.metaKey) || !event.deltaY) return
      event.preventDefault()
      step(event.deltaY < 0 ? 1.15 : 1 / 1.15, event)
    }
    el.addEventListener('wheel', wheel, { passive: false })
    return () => el.removeEventListener('wheel', wheel)
  }, [svg, intrinsic, zoom, layout.scale])

  const viewportProps = {
    ref: viewport,
    className: 'bmd-scroll-pane bmd-diagram-viewport',
    tabIndex: canPan ? 0 : undefined,
    role: 'region',
    'aria-label': canPan ? t('scrollable') : t('diagram'),
    'data-bmd-mermaid-hscroll': String(layout.horizontalScroll),
    'data-bmd-mermaid-clamped': String(layout.verticalClamped),
    'data-bmd-mermaid-mode': typeof zoom === 'number' ? zoom === 1 ? 'actual' : 'manual' : zoom,
    onPointerDown(event: PointerEvent<HTMLDivElement>) {
      if (!canPan || event.button !== 0 || event.pointerType === 'touch' || event.isPrimary === false) return
      const el = event.currentTarget
      el.setPointerCapture(event.pointerId)
      drag.current = { x: event.clientX + el.scrollLeft, y: event.clientY + el.scrollTop, pointer: event.pointerId }
    },
    onPointerMove(event: PointerEvent<HTMLDivElement>) {
      const start = drag.current
      if (!start || event.pointerId !== start.pointer) return
      event.currentTarget.scrollLeft = start.x - event.clientX
      event.currentTarget.scrollTop = start.y - event.clientY
    },
    onLostPointerCapture() { drag.current = null },
  }

  const actions: ActionToolbarItem[] = [
    {
      id: 'zoom-auto', icon: t('auto'), tooltip: t('readable'), ariaLabel: t('automatic'),
      toggle: true, pressed: zoom === 'auto', onClick: () => changeZoom('auto'),
    },
    {
      id: 'zoom-fit', icon: <FitIcon />, tooltip: expanded ? t('fit') : t('fitWidth'),
      ariaLabel: expanded ? t('fitView') : t('fitDiagramWidth'),
      toggle: true, pressed: zoom === 'fit', onClick: () => changeZoom('fit'),
    },
    {
      id: 'zoom-actual', icon: '100%', tooltip: t('actual'), ariaLabel: t('actualDiagram'),
      toggle: true, pressed: zoom === 1, onClick: () => changeZoom(1),
    },
    {
      id: 'zoom-out', icon: <ZoomOutIcon />, tooltip: t('zoomOut'), ariaLabel: t('zoomOutDiagram'),
      disabled: layout.scale <= 0.25, onClick: () => step(1 / 1.25),
    },
    {
      id: 'zoom-in', icon: <ZoomInIcon />, tooltip: t('zoomIn'), ariaLabel: t('zoomInDiagram'),
      disabled: layout.scale >= 4, onClick: () => step(1.25),
    },
  ]
  return { viewportProps, host, layout, actions: intrinsic ? actions : [], canPan, zoom, defaultZoom }
}
