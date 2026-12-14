/**
 * Safe offline SVG & PNG export for ECharts SVG charts.
 *
 * Security invariants (P0-04):
 *  - Treats ECharts serialized SVG as untrusted output.
 *  - Inserts a solid theme background <rect> via DOM createElementNS (never string concat)
 *    with a validated CSS color.
 *  - Runs the shared fail-closed positive SVG sanitizer (`allowScopedStyle: false`) on the
 *    standalone SVG BEFORE downloading or rasterizing.
 *  - Both `.svg` download and `.png` rasterization consume those exact validated bytes.
 *  - Bounds canvas dimensions (<= 4096) and total pixels (<= 16,777,216) and revokes all
 *    Blob URLs cleanly on both success and failure.
 */

import { DisplayError, msg, type DisplayText } from '../messages.ts'
import { isValidCssColor, sanitizeSvgDocument, SVG_NS } from '../svg-sanitize.ts'
import type { DomWindowLike } from '../svg-sanitize.ts'
import type { ChartInstanceHandle } from './echarts-runtime.ts'

export const MAX_EXPORT_SVG_DIM = 2048
export const MAX_EXPORT_PNG_DIM = 4096
export const MAX_EXPORT_PNG_PIXELS = 16_777_216

export type PrepareExportSvgResult =
  | {
      readonly ok: true
      readonly svgString: string
      readonly width: number
      readonly height: number
    }
  | {
      readonly ok: false
      readonly reason: DisplayText
    }

export function sanitizeExportFilename(title: string | null, ext: 'svg' | 'png'): string {
  const base = (title ?? 'chart')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48)
  return `${base || 'chart'}.${ext}`
}

export function prepareValidatedExportSvg(
  rawSvg: string,
  backgroundColor: string,
  widthHint: number,
  heightHint: number,
  win: DomWindowLike = window as DomWindowLike,
): PrepareExportSvgResult {
  if (typeof rawSvg !== 'string' || rawSvg.trim().length === 0) {
    return { ok: false, reason: msg('emptySvg') }
  }

  const safeBg = isValidCssColor(backgroundColor) ? backgroundColor.trim() : '#ffffff'
  const width = Math.max(1, Math.min(MAX_EXPORT_SVG_DIM, Math.round(Number.isFinite(widthHint) && widthHint > 0 ? widthHint : 600)))
  const height = Math.max(1, Math.min(MAX_EXPORT_SVG_DIM, Math.round(Number.isFinite(heightHint) && heightHint > 0 ? heightHint : 340)))

  const parser = new win.DOMParser()
  // Defensively strip unused xmlns:xlink boilerplate emitted by ECharts SVG renderer
  const normalizedXml = (rawSvg.includes('xmlns=') ? rawSvg : rawSvg.replace(/^<svg\b/, `<svg xmlns="${SVG_NS}"`))
    .replace(/\s+xmlns:xlink="[^"]*"/g, '')
  const parsed = parser.parseFromString(normalizedXml, 'image/svg+xml')
  if (parsed.getElementsByTagName('parsererror').length > 0 || parsed.documentElement.localName !== 'svg') {
    return { ok: false, reason: msg('parseSvg') }
  }

  const root = parsed.documentElement
  root.setAttribute('xmlns', SVG_NS)
  root.setAttribute('width', String(width))
  root.setAttribute('height', String(height))
  if (!root.getAttribute('viewBox')) {
    root.setAttribute('viewBox', `0 0 ${width} ${height}`)
  }

  // Strip ECharts hover/animation <style> blocks not needed in static standalone exports
  for (const styleEl of Array.from(root.getElementsByTagName('style'))) {
    styleEl.parentNode?.removeChild(styleEl)
  }

  // Insert solid theme background rect using safe DOM API before final sanitization
  const bgRect = parsed.createElementNS(SVG_NS, 'rect')
  bgRect.setAttribute('x', '0')
  bgRect.setAttribute('y', '0')
  bgRect.setAttribute('width', '100%')
  bgRect.setAttribute('height', '100%')
  bgRect.setAttribute('fill', safeBg)
  root.insertBefore(bgRect, root.firstChild)

  const serializedPreSanitize = new win.XMLSerializer().serializeToString(root)
  const sanitized = sanitizeSvgDocument(serializedPreSanitize, {
    allowScopedStyle: false,
    window: win,
  })

  if (!sanitized.ok) {
    return { ok: false, reason: msg('unsafeSvg', { detail: sanitized.reason }) }
  }

  return {
    ok: true,
    svgString: sanitized.svgString,
    width,
    height,
  }
}

function triggerBlobDownload(blob: Blob, filename: string, doc: Document = document): void {
  const url = URL.createObjectURL(blob)
  try {
    const anchor = doc.createElement('a')
    anchor.href = url
    anchor.download = filename
    anchor.rel = 'noopener noreferrer'
    anchor.style.display = 'none'
    doc.body.appendChild(anchor)
    anchor.click()
    anchor.remove()
  } finally {
    // Allow browser download dispatch to capture the blob before revoking
    setTimeout(() => {
      try {
        URL.revokeObjectURL(url)
      } catch {
        // ignore
      }
    }, 1000)
  }
}

export function exportChartAsSvg(
  chart: ChartInstanceHandle,
  backgroundColor: string,
  title: string | null,
): { ok: true } | { ok: false; reason: DisplayText } {
  try {
    const rawSvg = chart.renderToSVGString()
    const prepared = prepareValidatedExportSvg(
      rawSvg,
      backgroundColor,
      chart.getWidth(),
      chart.getHeight(),
    )
    if (!prepared.ok) return prepared

    const blob = new Blob([prepared.svgString], { type: 'image/svg+xml;charset=utf-8' })
    triggerBlobDownload(blob, sanitizeExportFilename(title, 'svg'))
    return { ok: true }
  } catch (err) {
    return { ok: false, reason: err instanceof Error ? err.message : msg('svgError') }
  }
}

export async function exportChartAsPng(
  chart: ChartInstanceHandle,
  backgroundColor: string,
  title: string | null,
): Promise<{ ok: true } | { ok: false; reason: DisplayText }> {
  let svgUrl: string | null = null
  try {
    const rawSvg = chart.renderToSVGString()
    const prepared = prepareValidatedExportSvg(
      rawSvg,
      backgroundColor,
      chart.getWidth(),
      chart.getHeight(),
    )
    if (!prepared.ok) return prepared

    const dpr = typeof window !== 'undefined' && Number.isFinite(window.devicePixelRatio) ? window.devicePixelRatio : 1
    let scale = Math.min(Math.max(dpr, 1), 2)
    let targetW = Math.round(prepared.width * scale)
    let targetH = Math.round(prepared.height * scale)

    if (targetW > MAX_EXPORT_PNG_DIM || targetH > MAX_EXPORT_PNG_DIM) {
      const clamp = Math.min(MAX_EXPORT_PNG_DIM / targetW, MAX_EXPORT_PNG_DIM / targetH)
      targetW = Math.max(1, Math.floor(targetW * clamp))
      targetH = Math.max(1, Math.floor(targetH * clamp))
    }
    if (targetW * targetH > MAX_EXPORT_PNG_PIXELS) {
      const clamp = Math.sqrt(MAX_EXPORT_PNG_PIXELS / (targetW * targetH))
      targetW = Math.max(1, Math.floor(targetW * clamp))
      targetH = Math.max(1, Math.floor(targetH * clamp))
    }

    const svgBlob = new Blob([prepared.svgString], { type: 'image/svg+xml;charset=utf-8' })
    svgUrl = URL.createObjectURL(svgBlob)

    const img = new Image()
    img.decoding = 'async'

    await new Promise<void>((resolve, reject) => {
      img.onload = () => resolve()
      img.onerror = () => reject(new DisplayError(msg('decodePng')))
      img.src = svgUrl!
    })

    const canvas = document.createElement('canvas')
    canvas.width = targetW
    canvas.height = targetH
    const ctx = canvas.getContext('2d')
    if (!ctx) {
      return { ok: false, reason: msg('canvasUnavailable') }
    }

    const safeBg = isValidCssColor(backgroundColor) ? backgroundColor.trim() : '#ffffff'
    ctx.fillStyle = safeBg
    ctx.fillRect(0, 0, targetW, targetH)
    ctx.drawImage(img, 0, 0, targetW, targetH)

    const pngBlob = await new Promise<Blob | null>((resolve, reject) => {
      try {
        canvas.toBlob((blob) => resolve(blob), 'image/png')
      } catch (err) {
        reject(err)
      }
    })

    if (!pngBlob) {
      return { ok: false, reason: msg('encodePng') }
    }

    triggerBlobDownload(pngBlob, sanitizeExportFilename(title, 'png'))
    return { ok: true }
  } catch (err) {
    return { ok: false, reason: err instanceof DisplayError ? err.detail : err instanceof Error ? err.message : msg('pngError') }
  } finally {
    if (svgUrl !== null) {
      try {
        URL.revokeObjectURL(svgUrl)
      } catch {
        // ignore
      }
    }
  }
}
