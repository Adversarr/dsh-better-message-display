/**
 * Affirmative structural validator for ECharts JSON specs (`chart` fence).
 *
 * Security & DoS guarantees:
 *  - Strict JSON single-object root; rejects __proto__, constructor, prototype everywhere.
 *  - Consistent, testable budgets: 64 KiB bytes, depth 10, 10,000 AST values, 12 series,
 *    2,000 total data items, 512 chars/string.
 *  - Positive allowlist per option family (no arbitrary pass-through, no graphic/toolbox/dataset).
 *  - Supported series types ONLY: bar, line, pie.
 *  - Always enforces tooltip.renderMode = 'richText' and tooltip.confine = true (top-level & nested).
 *  - Rejects HTML tags, remote resource URLs, image:// symbols, and callback syntax on formatters
 *    without false-positiving normal prose labels.
 */

import { DisplayError, msg, type DisplayText } from '../messages.ts'
import { containsDangerousHtmlTag, isValidCssColor } from '../svg-sanitize.ts'

export const MAX_CHART_BYTES = 64 * 1024
export const MAX_CHART_DEPTH = 10
export const MAX_CHART_AST_VALUES = 10_000
export const MAX_CHART_SERIES = 12
export const MAX_CHART_DATA_ITEMS = 2_000
export const MAX_CHART_STRING_LENGTH = 512
export const MAX_ANIMATION_DURATION = 300

export type SupportedSeriesType = 'bar' | 'line' | 'pie'
export type SanitizedChartOption = Record<string, unknown>

export type ChartValidationResult =
  | {
      readonly ok: true
      readonly option: SanitizedChartOption
      readonly summary: {
        readonly seriesCount: number
        readonly totalDataItems: number
        readonly astValueCount: number
        readonly titleText: string | null
      }
    }
  | {
      readonly ok: false
      readonly reason: DisplayText
    }

const FORBIDDEN_KEYS = new Set(['__proto__', 'constructor', 'prototype'])

const ALLOWED_TOP_LEVEL_KEYS = new Set([
  'title',
  'color',
  'grid',
  'xAxis',
  'yAxis',
  'legend',
  'tooltip',
  'dataZoom',
  'series',
  'animation',
  'animationDuration',
])

const ALLOWED_SERIES_TYPES = new Set<SupportedSeriesType>(['bar', 'line', 'pie'])
const ALLOWED_AXIS_TYPES = new Set(['category', 'value', 'log'])
const ALLOWED_TOOLTIP_TRIGGERS = new Set(['item', 'axis', 'none'])
const ALLOWED_AXIS_POINTER_TYPES = new Set(['line', 'shadow', 'cross', 'none'])
const ALLOWED_SYMBOLS = new Set([
  'circle',
  'rect',
  'roundRect',
  'triangle',
  'diamond',
  'pin',
  'arrow',
  'none',
])
const ALLOWED_LINE_TYPES = new Set(['solid', 'dashed', 'dotted'])
const ALLOWED_ORIENTS = new Set(['horizontal', 'vertical'])
const ALLOWED_LEGEND_TYPES = new Set(['plain', 'scroll'])
const ALLOWED_DATAZOOM_TYPES = new Set(['inside', 'slider'])
const ALLOWED_FILTER_MODES = new Set(['filter', 'weakFilter', 'empty', 'none'])
const ALLOWED_EMPHASIS_FOCUS = new Set(['none', 'self', 'series'])
const ALLOWED_POSITIONS = new Set([
  'top',
  'bottom',
  'left',
  'right',
  'center',
  'middle',
  'inside',
  'insideLeft',
  'insideRight',
  'insideTop',
  'insideBottom',
  'insideTopLeft',
  'insideBottomLeft',
  'insideTopRight',
  'insideBottomRight',
  'outside',
])
const ALLOWED_STEP_VALUES = new Set(['start', 'middle', 'end'])
const ALLOWED_ROSE_TYPES = new Set(['radius', 'area'])

const PROHIBITED_URI_SCHEMES = [
  'http:',
  'https:',
  '//',
  'ftp:',
  'file:',
  'javascript:',
  'vbscript:',
  'data:',
  'blob:',
  'image://',
  'path://',
  'url(',
] as const

const PERCENT_OR_PX_RE = /^-?\d+(?:\.\d+)?%$/

class ValidationError extends DisplayError {}

function safeSet(target: Record<string, unknown>, key: string, value: unknown): void {
  if (FORBIDDEN_KEYS.has(key)) {
    throw new ValidationError(msg('invalidKey', { key }))
  }
  Object.defineProperty(target, key, {
    value,
    enumerable: true,
    writable: true,
    configurable: true,
  })
}

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return false
  const proto = Object.getPrototypeOf(value)
  return proto === Object.prototype || proto === null
}

function findProhibitedUri(text: string): string | null {
  const lower = text.toLowerCase()
  for (const token of PROHIBITED_URI_SCHEMES) {
    if (lower.includes(token)) return token
  }
  return null
}

function looksLikeCallbackFunction(text: string): boolean {
  const trimmed = text.trim()
  const lower = trimmed.toLowerCase()
  if (lower.startsWith('function') && /^function\b[\s($A-Za-z0-9_]*\(/.test(trimmed)) return true
  if (lower.startsWith('async function') && /^async\s+function\b/.test(trimmed)) return true
  if (trimmed.includes('=>')) return true
  if (lower.includes('new function') || lower.includes('eval(')) return true
  return false
}

interface WalkCounters {
  astValues: number
  totalDataItems: number
}

function preScanAstAndPollution(root: unknown): number {
  let count = 0
  const stack: Array<{ val: unknown; depth: number }> = [{ val: root, depth: 0 }]

  while (stack.length > 0) {
    const item = stack.pop()!
    count += 1
    if (count > MAX_CHART_AST_VALUES) {
      throw new ValidationError(msg('astLimit', { limit: MAX_CHART_AST_VALUES }))
    }
    if (item.depth > MAX_CHART_DEPTH) {
      throw new ValidationError(msg('depthLimit', { limit: MAX_CHART_DEPTH }))
    }

    const { val, depth } = item
    if (typeof val === 'number' && !Number.isFinite(val)) {
      throw new ValidationError(msg('finiteOnly'))
    }
    if (typeof val === 'string' && val.length > MAX_CHART_STRING_LENGTH) {
      throw new ValidationError(msg('stringLength', { limit: MAX_CHART_STRING_LENGTH }))
    }
    if (Array.isArray(val)) {
      for (let i = val.length - 1; i >= 0; i--) {
        stack.push({ val: val[i], depth: depth + 1 })
      }
    } else if (typeof val === 'object' && val !== null) {
      const keys = Object.keys(val as Record<string, unknown>)
      for (const k of keys) {
        if (FORBIDDEN_KEYS.has(k)) {
          throw new ValidationError(msg('forbiddenKey', { k }))
        }
        stack.push({ val: (val as Record<string, unknown>)[k], depth: depth + 1 })
      }
    }
  }
  return count
}

function assertAllowedKeys(obj: Record<string, unknown>, allowed: ReadonlySet<string>, path: string): void {
  for (const key of Object.keys(obj)) {
    if (FORBIDDEN_KEYS.has(key)) {
      throw new ValidationError(msg('forbiddenPathKey', { key, path }))
    }
    if (!allowed.has(key)) {
      throw new ValidationError(msg('unsupportedOption', { path, key }))
    }
  }
}

function validatePlainText(value: unknown, path: string, rejectHtml = false): string {
  if (typeof value !== 'string') {
    throw new ValidationError(msg('expectedString', { path }))
  }
  if (value.length > MAX_CHART_STRING_LENGTH) {
    throw new ValidationError(msg('stringLimit', { path, limit: MAX_CHART_STRING_LENGTH }))
  }
  if (rejectHtml && containsDangerousHtmlTag(value)) {
    throw new ValidationError(msg('activeMarkup', { path }))
  }
  return value
}

function validateFormatter(value: unknown, path: string): string {
  if (typeof value !== 'string') {
    throw new ValidationError(msg('formatter', { path }))
  }
  const text = validatePlainText(value, path, true)
  if (looksLikeCallbackFunction(text)) {
    throw new ValidationError(msg('callback', { path }))
  }
  return text
}

function validateColor(value: unknown, path: string): string {
  if (typeof value !== 'string') {
    throw new ValidationError(msg('cssColor', { path }))
  }
  if (!isValidCssColor(value)) {
    throw new ValidationError(msg('colorValue', { path }))
  }
  return value.trim()
}

function validateFiniteNumber(value: unknown, path: string, min?: number, max?: number): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    throw new ValidationError(msg('finiteNumber', { path }))
  }
  if (min !== undefined && value < min) {
    throw new ValidationError(msg('minimum', { path, min }))
  }
  if (max !== undefined && value > max) {
    throw new ValidationError(msg('maximum', { path, max }))
  }
  return value
}

function validateBoolean(value: unknown, path: string): boolean {
  if (typeof value !== 'boolean') {
    throw new ValidationError(msg('boolean', { path }))
  }
  return value
}

function validateLayoutCoord(value: unknown, path: string): string | number {
  if (typeof value === 'number') {
    return validateFiniteNumber(value, path, -2000, 4000)
  }
  if (typeof value === 'string') {
    const trimmed = value.trim()
    if (ALLOWED_POSITIONS.has(trimmed) || trimmed === 'auto' || PERCENT_OR_PX_RE.test(trimmed)) {
      return trimmed
    }
  }
  throw new ValidationError(msg('position', { path }))
}

function validateTextStyle(value: unknown, path: string): Record<string, unknown> {
  if (!isPlainRecord(value)) throw new ValidationError(msg('object', { path }))
  const allowed = new Set(['color', 'fontSize', 'fontWeight', 'fontStyle', 'fontFamily', 'lineHeight'])
  assertAllowedKeys(value, allowed, path)
  const out: Record<string, unknown> = {}
  if (value.color !== undefined) safeSet(out, 'color', validateColor(value.color, `${path}.color`))
  if (value.fontSize !== undefined) safeSet(out, 'fontSize', validateFiniteNumber(value.fontSize, `${path}.fontSize`, 9, 48))
  if (value.fontWeight !== undefined) {
    if (typeof value.fontWeight === 'number') {
      safeSet(out, 'fontWeight', validateFiniteNumber(value.fontWeight, `${path}.fontWeight`, 100, 900))
    } else if (typeof value.fontWeight === 'string' && /^(normal|bold|bolder|lighter)$/.test(value.fontWeight)) {
      safeSet(out, 'fontWeight', value.fontWeight)
    } else {
      throw new ValidationError(msg('fontWeight', { path }))
    }
  }
  if (value.fontStyle !== undefined) {
    if (typeof value.fontStyle === 'string' && /^(normal|italic|oblique)$/.test(value.fontStyle)) {
      safeSet(out, 'fontStyle', value.fontStyle)
    } else {
      throw new ValidationError(msg('fontStyle', { path }))
    }
  }
  if (value.fontFamily !== undefined) {
    const family = validatePlainText(value.fontFamily, `${path}.fontFamily`, true)
    const badUri = findProhibitedUri(family)
    if (badUri !== null) {
      throw new ValidationError(msg('fontResource', { path, badUri }))
    }
    if (family.includes(';') || family.includes('\\') || family.includes('(') || family.includes(')')) {
      throw new ValidationError(msg('fontCharacters', { path }))
    }
    safeSet(out, 'fontFamily', family.replace(/"/g, "'"))
  }
  if (value.lineHeight !== undefined) safeSet(out, 'lineHeight', validateFiniteNumber(value.lineHeight, `${path}.lineHeight`, 10, 72))
  return out
}

function validateLineStyle(value: unknown, path: string): Record<string, unknown> {
  if (!isPlainRecord(value)) throw new ValidationError(msg('object', { path }))
  const allowed = new Set(['color', 'width', 'type', 'opacity'])
  assertAllowedKeys(value, allowed, path)
  const out: Record<string, unknown> = {}
  if (value.color !== undefined) safeSet(out, 'color', validateColor(value.color, `${path}.color`))
  if (value.width !== undefined) safeSet(out, 'width', validateFiniteNumber(value.width, `${path}.width`, 0, 20))
  if (value.type !== undefined) {
    if (typeof value.type === 'string' && ALLOWED_LINE_TYPES.has(value.type)) {
      safeSet(out, 'type', value.type)
    } else {
      throw new ValidationError(msg('lineStyle', { path }))
    }
  }
  if (value.opacity !== undefined) safeSet(out, 'opacity', validateFiniteNumber(value.opacity, `${path}.opacity`, 0, 1))
  return out
}

function validateItemStyle(value: unknown, path: string): Record<string, unknown> {
  if (!isPlainRecord(value)) throw new ValidationError(msg('object', { path }))
  const allowed = new Set(['color', 'borderColor', 'borderWidth', 'borderRadius', 'opacity'])
  assertAllowedKeys(value, allowed, path)
  const out: Record<string, unknown> = {}
  if (value.color !== undefined) safeSet(out, 'color', validateColor(value.color, `${path}.color`))
  if (value.borderColor !== undefined) safeSet(out, 'borderColor', validateColor(value.borderColor, `${path}.borderColor`))
  if (value.borderWidth !== undefined) safeSet(out, 'borderWidth', validateFiniteNumber(value.borderWidth, `${path}.borderWidth`, 0, 20))
  if (value.borderRadius !== undefined) {
    if (typeof value.borderRadius === 'number') {
      safeSet(out, 'borderRadius', validateFiniteNumber(value.borderRadius, `${path}.borderRadius`, 0, 64))
    } else if (Array.isArray(value.borderRadius) && value.borderRadius.length <= 4) {
      safeSet(
        out,
        'borderRadius',
        value.borderRadius.map((v, i) => validateFiniteNumber(v, `${path}.borderRadius[${i}]`, 0, 64)),
      )
    } else {
      throw new ValidationError(msg('borderRadius', { path }))
    }
  }
  if (value.opacity !== undefined) safeSet(out, 'opacity', validateFiniteNumber(value.opacity, `${path}.opacity`, 0, 1))
  return out
}

function validateLabel(value: unknown, path: string): Record<string, unknown> {
  if (!isPlainRecord(value)) throw new ValidationError(msg('object', { path }))
  const allowed = new Set(['show', 'position', 'formatter', 'color', 'fontSize', 'fontWeight', 'rotate', 'distance'])
  assertAllowedKeys(value, allowed, path)
  const out: Record<string, unknown> = {}
  if (value.show !== undefined) safeSet(out, 'show', validateBoolean(value.show, `${path}.show`))
  if (value.position !== undefined) {
    if (typeof value.position === 'string' && ALLOWED_POSITIONS.has(value.position)) {
      safeSet(out, 'position', value.position)
    } else {
      throw new ValidationError(msg('unsupportedPosition', { path }))
    }
  }
  if (value.formatter !== undefined) safeSet(out, 'formatter', validateFormatter(value.formatter, `${path}.formatter`))
  if (value.color !== undefined) safeSet(out, 'color', validateColor(value.color, `${path}.color`))
  if (value.fontSize !== undefined) safeSet(out, 'fontSize', validateFiniteNumber(value.fontSize, `${path}.fontSize`, 9, 36))
  if (value.fontWeight !== undefined) {
    if (typeof value.fontWeight === 'string' && /^(normal|bold|bolder|lighter)$/.test(value.fontWeight)) {
      safeSet(out, 'fontWeight', value.fontWeight)
    } else if (typeof value.fontWeight === 'number') {
      safeSet(out, 'fontWeight', validateFiniteNumber(value.fontWeight, `${path}.fontWeight`, 100, 900))
    } else {
      throw new ValidationError(msg('fontWeight', { path }))
    }
  }
  if (value.rotate !== undefined) safeSet(out, 'rotate', validateFiniteNumber(value.rotate, `${path}.rotate`, -90, 90))
  if (value.distance !== undefined) safeSet(out, 'distance', validateFiniteNumber(value.distance, `${path}.distance`, 0, 40))
  return out
}

function validateTooltip(value: unknown, path: string): Record<string, unknown> {
  if (!isPlainRecord(value)) throw new ValidationError(msg('object', { path }))
  const allowed = new Set([
    'show',
    'trigger',
    'formatter',
    'renderMode',
    'confine',
    'axisPointer',
    'backgroundColor',
    'borderColor',
    'borderWidth',
    'textStyle',
  ])
  assertAllowedKeys(value, allowed, path)
  const out: Record<string, unknown> = {}
  if (value.show !== undefined) safeSet(out, 'show', validateBoolean(value.show, `${path}.show`))
  if (value.trigger !== undefined) {
    if (typeof value.trigger !== 'string' || !ALLOWED_TOOLTIP_TRIGGERS.has(value.trigger)) {
      throw new ValidationError(msg('trigger', { path }))
    }
    safeSet(out, 'trigger', value.trigger)
  }
  if (value.renderMode !== undefined) {
    if (value.renderMode !== 'richText') {
      throw new ValidationError(msg('renderMode', { path, value: String(value.renderMode) }))
    }
  }
  if (value.formatter !== undefined) {
    safeSet(out, 'formatter', validateFormatter(value.formatter, `${path}.formatter`))
  }
  if (value.axisPointer !== undefined) {
    if (!isPlainRecord(value.axisPointer)) throw new ValidationError(msg('axisPointer', { path }))
    assertAllowedKeys(value.axisPointer, new Set(['type', 'lineStyle']), `${path}.axisPointer`)
    const ap: Record<string, unknown> = {}
    if (value.axisPointer.type !== undefined) {
      if (typeof value.axisPointer.type !== 'string' || !ALLOWED_AXIS_POINTER_TYPES.has(value.axisPointer.type)) {
        throw new ValidationError(msg('pointerType', { path }))
      }
      safeSet(ap, 'type', value.axisPointer.type)
    }
    if (value.axisPointer.lineStyle !== undefined) {
      safeSet(ap, 'lineStyle', validateLineStyle(value.axisPointer.lineStyle, `${path}.axisPointer.lineStyle`))
    }
    safeSet(out, 'axisPointer', ap)
  }
  if (value.backgroundColor !== undefined) {
    safeSet(out, 'backgroundColor', validateColor(value.backgroundColor, `${path}.backgroundColor`))
  }
  if (value.borderColor !== undefined) {
    safeSet(out, 'borderColor', validateColor(value.borderColor, `${path}.borderColor`))
  }
  if (value.borderWidth !== undefined) {
    safeSet(out, 'borderWidth', validateFiniteNumber(value.borderWidth, `${path}.borderWidth`, 0, 8))
  }
  if (value.textStyle !== undefined) {
    safeSet(out, 'textStyle', validateTextStyle(value.textStyle, `${path}.textStyle`))
  }
  // Always enforce non-HTML tooltip rendering and chart-bounds confinement
  safeSet(out, 'renderMode', 'richText')
  safeSet(out, 'confine', true)
  return out
}

function validateTitle(value: unknown, path: string): Record<string, unknown> {
  if (!isPlainRecord(value)) throw new ValidationError(msg('object', { path }))
  const allowed = new Set([
    'show',
    'text',
    'subtext',
    'left',
    'right',
    'top',
    'bottom',
    'textStyle',
    'subtextStyle',
  ])
  assertAllowedKeys(value, allowed, path)
  const out: Record<string, unknown> = {}
  if (value.show !== undefined) safeSet(out, 'show', validateBoolean(value.show, `${path}.show`))
  if (value.text !== undefined) safeSet(out, 'text', validatePlainText(value.text, `${path}.text`, true))
  if (value.subtext !== undefined) safeSet(out, 'subtext', validatePlainText(value.subtext, `${path}.subtext`, true))
  if (value.left !== undefined) safeSet(out, 'left', validateLayoutCoord(value.left, `${path}.left`))
  if (value.right !== undefined) safeSet(out, 'right', validateLayoutCoord(value.right, `${path}.right`))
  if (value.top !== undefined) safeSet(out, 'top', validateLayoutCoord(value.top, `${path}.top`))
  if (value.bottom !== undefined) safeSet(out, 'bottom', validateLayoutCoord(value.bottom, `${path}.bottom`))
  if (value.textStyle !== undefined) safeSet(out, 'textStyle', validateTextStyle(value.textStyle, `${path}.textStyle`))
  if (value.subtextStyle !== undefined) {
    safeSet(out, 'subtextStyle', validateTextStyle(value.subtextStyle, `${path}.subtextStyle`))
  }
  return out
}

function validateGrid(value: unknown, path: string): Record<string, unknown> {
  if (!isPlainRecord(value)) throw new ValidationError(msg('object', { path }))
  const allowed = new Set([
    'show',
    'left',
    'right',
    'top',
    'bottom',
    'width',
    'height',
    'containLabel',
    'borderColor',
    'backgroundColor',
  ])
  assertAllowedKeys(value, allowed, path)
  const out: Record<string, unknown> = {}
  if (value.show !== undefined) safeSet(out, 'show', validateBoolean(value.show, `${path}.show`))
  if (value.left !== undefined) safeSet(out, 'left', validateLayoutCoord(value.left, `${path}.left`))
  if (value.right !== undefined) safeSet(out, 'right', validateLayoutCoord(value.right, `${path}.right`))
  if (value.top !== undefined) safeSet(out, 'top', validateLayoutCoord(value.top, `${path}.top`))
  if (value.bottom !== undefined) safeSet(out, 'bottom', validateLayoutCoord(value.bottom, `${path}.bottom`))
  if (value.width !== undefined) safeSet(out, 'width', validateLayoutCoord(value.width, `${path}.width`))
  if (value.height !== undefined) safeSet(out, 'height', validateLayoutCoord(value.height, `${path}.height`))
  if (value.containLabel !== undefined) safeSet(out, 'containLabel', validateBoolean(value.containLabel, `${path}.containLabel`))
  if (value.borderColor !== undefined) safeSet(out, 'borderColor', validateColor(value.borderColor, `${path}.borderColor`))
  if (value.backgroundColor !== undefined) {
    safeSet(out, 'backgroundColor', validateColor(value.backgroundColor, `${path}.backgroundColor`))
  }
  return out
}

function validateAxis(value: unknown, path: string): Record<string, unknown> {
  if (!isPlainRecord(value)) throw new ValidationError(msg('object', { path }))
  const allowed = new Set([
    'type',
    'name',
    'nameLocation',
    'nameGap',
    'nameTextStyle',
    'data',
    'min',
    'max',
    'minInterval',
    'maxInterval',
    'interval',
    'alignTicks',
    'scale',
    'boundaryGap',
    'splitNumber',
    'inverse',
    'show',
    'position',
    'axisLabel',
    'axisLine',
    'axisTick',
    'splitLine',
  ])
  assertAllowedKeys(value, allowed, path)
  const out: Record<string, unknown> = {}
  if (value.type !== undefined) {
    if (typeof value.type !== 'string' || !ALLOWED_AXIS_TYPES.has(value.type)) {
      throw new ValidationError(msg('axisType', { path }))
    }
    safeSet(out, 'type', value.type)
  }
  if (value.name !== undefined) safeSet(out, 'name', validatePlainText(value.name, `${path}.name`, true))
  if (value.nameLocation !== undefined) {
    if (typeof value.nameLocation === 'string' && /^(start|middle|center|end)$/.test(value.nameLocation)) {
      safeSet(out, 'nameLocation', value.nameLocation)
    } else {
      throw new ValidationError(msg('nameLocation', { path }))
    }
  }
  if (value.nameGap !== undefined) safeSet(out, 'nameGap', validateFiniteNumber(value.nameGap, `${path}.nameGap`, 0, 120))
  if (value.nameTextStyle !== undefined) {
    safeSet(out, 'nameTextStyle', validateTextStyle(value.nameTextStyle, `${path}.nameTextStyle`))
  }
  if (value.data !== undefined) {
    if (!Array.isArray(value.data)) throw new ValidationError(msg('dataArray', { path }))
    if (value.data.length > MAX_CHART_DATA_ITEMS) {
      throw new ValidationError(msg('dataLimit', { path, limit: MAX_CHART_DATA_ITEMS }))
    }
    safeSet(
      out,
      'data',
      value.data.map((entry, idx) => {
        if (typeof entry === 'string') return validatePlainText(entry, `${path}.data[${idx}]`, true)
        if (typeof entry === 'number') return validateFiniteNumber(entry, `${path}.data[${idx}]`)
        throw new ValidationError(msg('dataItem', { path, idx }))
      }),
    )
  }
  for (const bound of ['min', 'max'] as const) {
    const raw = value[bound]
    if (raw !== undefined) {
      if (typeof raw === 'number') safeSet(out, bound, validateFiniteNumber(raw, `${path}.${bound}`))
      else if (raw === 'dataMin' || raw === 'dataMax') safeSet(out, bound, raw)
      else throw new ValidationError(msg('bound', { path, bound }))
    }
  }
  for (const stepKey of ['minInterval', 'maxInterval', 'interval'] as const) {
    if (value[stepKey] !== undefined) {
      safeSet(out, stepKey, validateFiniteNumber(value[stepKey], `${path}.${stepKey}`, 0))
    }
  }
  if (value.alignTicks !== undefined) {
    safeSet(out, 'alignTicks', validateBoolean(value.alignTicks, `${path}.alignTicks`))
  }
  if (value.scale !== undefined) safeSet(out, 'scale', validateBoolean(value.scale, `${path}.scale`))
  if (value.boundaryGap !== undefined) {
    if (typeof value.boundaryGap === 'boolean') {
      safeSet(out, 'boundaryGap', value.boundaryGap)
    } else if (Array.isArray(value.boundaryGap) && value.boundaryGap.length === 2) {
      safeSet(out, 'boundaryGap', [
        validateLayoutCoord(value.boundaryGap[0], `${path}.boundaryGap[0]`),
        validateLayoutCoord(value.boundaryGap[1], `${path}.boundaryGap[1]`),
      ])
    } else {
      throw new ValidationError(msg('boundaryGap', { path }))
    }
  }
  if (value.splitNumber !== undefined) {
    safeSet(out, 'splitNumber', validateFiniteNumber(value.splitNumber, `${path}.splitNumber`, 1, 20))
  }
  if (value.inverse !== undefined) safeSet(out, 'inverse', validateBoolean(value.inverse, `${path}.inverse`))
  if (value.show !== undefined) safeSet(out, 'show', validateBoolean(value.show, `${path}.show`))
  if (value.position !== undefined) {
    if (typeof value.position === 'string' && /^(top|bottom|left|right)$/.test(value.position)) {
      safeSet(out, 'position', value.position)
    } else {
      throw new ValidationError(msg('invalidPosition', { path }))
    }
  }
  if (value.axisLabel !== undefined) {
    if (!isPlainRecord(value.axisLabel)) throw new ValidationError(msg('axisLabel', { path }))
    assertAllowedKeys(
      value.axisLabel,
      new Set([
        'show',
        'formatter',
        'rotate',
        'interval',
        'color',
        'fontSize',
        'margin',
        'width',
        'overflow',
        'hideOverlap',
      ]),
      `${path}.axisLabel`,
    )
    const al: Record<string, unknown> = {}
    if (value.axisLabel.show !== undefined) safeSet(al, 'show', validateBoolean(value.axisLabel.show, `${path}.axisLabel.show`))
    if (value.axisLabel.formatter !== undefined) {
      safeSet(al, 'formatter', validateFormatter(value.axisLabel.formatter, `${path}.axisLabel.formatter`))
    }
    if (value.axisLabel.rotate !== undefined) {
      safeSet(al, 'rotate', validateFiniteNumber(value.axisLabel.rotate, `${path}.axisLabel.rotate`, -90, 90))
    }
    if (value.axisLabel.interval !== undefined) {
      if (value.axisLabel.interval === 'auto') safeSet(al, 'interval', 'auto')
      else safeSet(al, 'interval', validateFiniteNumber(value.axisLabel.interval, `${path}.axisLabel.interval`, 0, 500))
    }
    if (value.axisLabel.color !== undefined) safeSet(al, 'color', validateColor(value.axisLabel.color, `${path}.axisLabel.color`))
    if (value.axisLabel.fontSize !== undefined) {
      safeSet(al, 'fontSize', validateFiniteNumber(value.axisLabel.fontSize, `${path}.axisLabel.fontSize`, 9, 28))
    }
    if (value.axisLabel.margin !== undefined) {
      safeSet(al, 'margin', validateFiniteNumber(value.axisLabel.margin, `${path}.axisLabel.margin`, 0, 48))
    }
    if (value.axisLabel.width !== undefined) {
      safeSet(al, 'width', validateFiniteNumber(value.axisLabel.width, `${path}.axisLabel.width`, 20, 400))
    }
    if (value.axisLabel.overflow !== undefined) {
      if (
        typeof value.axisLabel.overflow === 'string' &&
        /^(truncate|break|breakAll|none)$/.test(value.axisLabel.overflow)
      ) {
        safeSet(al, 'overflow', value.axisLabel.overflow)
      } else {
        throw new ValidationError(msg('overflow', { path }))
      }
    }
    if (value.axisLabel.hideOverlap !== undefined) {
      safeSet(al, 'hideOverlap', validateBoolean(value.axisLabel.hideOverlap, `${path}.axisLabel.hideOverlap`))
    }
    safeSet(out, 'axisLabel', al)
  }
  if (value.axisLine !== undefined) {
    if (!isPlainRecord(value.axisLine)) throw new ValidationError(msg('axisLine', { path }))
    assertAllowedKeys(value.axisLine, new Set(['show', 'lineStyle']), `${path}.axisLine`)
    const line: Record<string, unknown> = {}
    if (value.axisLine.show !== undefined) safeSet(line, 'show', validateBoolean(value.axisLine.show, `${path}.axisLine.show`))
    if (value.axisLine.lineStyle !== undefined) {
      safeSet(line, 'lineStyle', validateLineStyle(value.axisLine.lineStyle, `${path}.axisLine.lineStyle`))
    }
    safeSet(out, 'axisLine', line)
  }
  if (value.axisTick !== undefined) {
    if (!isPlainRecord(value.axisTick)) throw new ValidationError(msg('axisTick', { path }))
    assertAllowedKeys(value.axisTick, new Set(['show', 'alignWithLabel']), `${path}.axisTick`)
    const tick: Record<string, unknown> = {}
    if (value.axisTick.show !== undefined) safeSet(tick, 'show', validateBoolean(value.axisTick.show, `${path}.axisTick.show`))
    if (value.axisTick.alignWithLabel !== undefined) {
      safeSet(tick, 'alignWithLabel', validateBoolean(value.axisTick.alignWithLabel, `${path}.axisTick.alignWithLabel`))
    }
    safeSet(out, 'axisTick', tick)
  }
  if (value.splitLine !== undefined) {
    if (!isPlainRecord(value.splitLine)) throw new ValidationError(msg('splitLine', { path }))
    assertAllowedKeys(value.splitLine, new Set(['show', 'lineStyle']), `${path}.splitLine`)
    const sl: Record<string, unknown> = {}
    if (value.splitLine.show !== undefined) safeSet(sl, 'show', validateBoolean(value.splitLine.show, `${path}.splitLine.show`))
    if (value.splitLine.lineStyle !== undefined) {
      safeSet(sl, 'lineStyle', validateLineStyle(value.splitLine.lineStyle, `${path}.splitLine.lineStyle`))
    }
    safeSet(out, 'splitLine', sl)
  }
  return out
}

function validateLegend(value: unknown, path: string): Record<string, unknown> {
  if (!isPlainRecord(value)) throw new ValidationError(msg('object', { path }))
  const allowed = new Set([
    'show',
    'type',
    'orient',
    'left',
    'right',
    'top',
    'bottom',
    'data',
    'selected',
    'textStyle',
  ])
  assertAllowedKeys(value, allowed, path)
  const out: Record<string, unknown> = {}
  if (value.show !== undefined) safeSet(out, 'show', validateBoolean(value.show, `${path}.show`))
  if (value.type !== undefined) {
    if (typeof value.type !== 'string' || !ALLOWED_LEGEND_TYPES.has(value.type)) {
      throw new ValidationError(msg('legendType', { path }))
    }
    safeSet(out, 'type', value.type)
  }
  if (value.orient !== undefined) {
    if (typeof value.orient !== 'string' || !ALLOWED_ORIENTS.has(value.orient)) {
      throw new ValidationError(msg('orient', { path }))
    }
    safeSet(out, 'orient', value.orient)
  }
  if (value.left !== undefined) safeSet(out, 'left', validateLayoutCoord(value.left, `${path}.left`))
  if (value.right !== undefined) safeSet(out, 'right', validateLayoutCoord(value.right, `${path}.right`))
  if (value.top !== undefined) safeSet(out, 'top', validateLayoutCoord(value.top, `${path}.top`))
  if (value.bottom !== undefined) safeSet(out, 'bottom', validateLayoutCoord(value.bottom, `${path}.bottom`))
  if (value.data !== undefined) {
    if (!Array.isArray(value.data) || value.data.length > 64) {
      throw new ValidationError(msg('legendNames', { path }))
    }
    safeSet(
      out,
      'data',
      value.data.map((d, i) => validatePlainText(d, `${path}.data[${i}]`, true)),
    )
  }
  if (value.selected !== undefined) {
    if (!isPlainRecord(value.selected)) throw new ValidationError(msg('selected', { path }))
    const sel: Record<string, boolean> = {}
    for (const k of Object.keys(value.selected)) {
      if (FORBIDDEN_KEYS.has(k)) throw new ValidationError(msg('selectedKey', { k, path }))
      safeSet(sel, validatePlainText(k, `${path}.selected key`, true), validateBoolean(value.selected[k], `${path}.selected[${k}]`))
    }
    safeSet(out, 'selected', sel)
  }
  if (value.textStyle !== undefined) safeSet(out, 'textStyle', validateTextStyle(value.textStyle, `${path}.textStyle`))
  return out
}

function validateDataZoom(value: unknown, path: string): Record<string, unknown> {
  if (!isPlainRecord(value)) throw new ValidationError(msg('object', { path }))
  const allowed = new Set([
    'type',
    'xAxisIndex',
    'yAxisIndex',
    'start',
    'end',
    'startValue',
    'endValue',
    'minSpan',
    'maxSpan',
    'filterMode',
    'show',
    'height',
    'top',
    'bottom',
    'left',
    'right',
  ])
  assertAllowedKeys(value, allowed, path)
  const out: Record<string, unknown> = {}
  if (value.type !== undefined) {
    if (typeof value.type !== 'string' || !ALLOWED_DATAZOOM_TYPES.has(value.type)) {
      throw new ValidationError(msg('zoomType', { path }))
    }
    safeSet(out, 'type', value.type)
  }
  for (const idxKey of ['xAxisIndex', 'yAxisIndex'] as const) {
    const raw = value[idxKey]
    if (raw !== undefined) {
      if (typeof raw === 'number') safeSet(out, idxKey, validateFiniteNumber(raw, `${path}.${idxKey}`, 0, 3))
      else if (Array.isArray(raw) && raw.length <= 4) {
        safeSet(
          out,
          idxKey,
          raw.map((v, i) => validateFiniteNumber(v, `${path}.${idxKey}[${i}]`, 0, 3)),
        )
      } else {
        throw new ValidationError(msg('axisIndex', { path, idxKey }))
      }
    }
  }
  if (value.start !== undefined) safeSet(out, 'start', validateFiniteNumber(value.start, `${path}.start`, 0, 100))
  if (value.end !== undefined) safeSet(out, 'end', validateFiniteNumber(value.end, `${path}.end`, 0, 100))
  for (const valKey of ['startValue', 'endValue'] as const) {
    const raw = value[valKey]
    if (raw !== undefined) {
      if (typeof raw === 'number') safeSet(out, valKey, validateFiniteNumber(raw, `${path}.${valKey}`))
      else if (typeof raw === 'string') safeSet(out, valKey, validatePlainText(raw, `${path}.${valKey}`, true))
      else throw new ValidationError(msg('numberOrString', { path, valKey }))
    }
  }
  if (value.minSpan !== undefined) safeSet(out, 'minSpan', validateFiniteNumber(value.minSpan, `${path}.minSpan`, 0, 100))
  if (value.maxSpan !== undefined) safeSet(out, 'maxSpan', validateFiniteNumber(value.maxSpan, `${path}.maxSpan`, 0, 100))
  if (value.filterMode !== undefined) {
    if (typeof value.filterMode !== 'string' || !ALLOWED_FILTER_MODES.has(value.filterMode)) {
      throw new ValidationError(msg('filterMode', { path }))
    }
    safeSet(out, 'filterMode', value.filterMode)
  }
  if (value.show !== undefined) safeSet(out, 'show', validateBoolean(value.show, `${path}.show`))
  if (value.height !== undefined) safeSet(out, 'height', validateFiniteNumber(value.height, `${path}.height`, 12, 80))
  if (value.top !== undefined) safeSet(out, 'top', validateLayoutCoord(value.top, `${path}.top`))
  if (value.bottom !== undefined) safeSet(out, 'bottom', validateLayoutCoord(value.bottom, `${path}.bottom`))
  if (value.left !== undefined) safeSet(out, 'left', validateLayoutCoord(value.left, `${path}.left`))
  if (value.right !== undefined) safeSet(out, 'right', validateLayoutCoord(value.right, `${path}.right`))
  return out
}

function validateDataPoint(value: unknown, path: string): unknown {
  if (value === null) return null
  if (typeof value === 'number') return validateFiniteNumber(value, path)
  if (Array.isArray(value)) {
    if (value.length < 1 || value.length > 3) {
      throw new ValidationError(msg('tuple', { path }))
    }
    return value.map((entry, idx) => {
      if (entry === null) return null
      if (typeof entry === 'number') return validateFiniteNumber(entry, `${path}[${idx}]`)
      if (typeof entry === 'string') return validatePlainText(entry, `${path}[${idx}]`, true)
      throw new ValidationError(msg('tupleItem', { path, idx }))
    })
  }
  if (isPlainRecord(value)) {
    assertAllowedKeys(value, new Set(['name', 'value', 'itemStyle', 'label']), path)
    const out: Record<string, unknown> = {}
    if (value.name !== undefined) safeSet(out, 'name', validatePlainText(value.name, `${path}.name`, true))
    if (value.value === undefined) {
      throw new ValidationError(msg('valueRequired', { path }))
    }
    if (value.value === null) {
      safeSet(out, 'value', null)
    } else if (typeof value.value === 'number') {
      safeSet(out, 'value', validateFiniteNumber(value.value, `${path}.value`))
    } else if (Array.isArray(value.value) && value.value.length <= 3) {
      safeSet(
        out,
        'value',
        value.value.map((v, i) => {
          if (v === null) return null
          if (typeof v === 'number') return validateFiniteNumber(v, `${path}.value[${i}]`)
          if (typeof v === 'string') return validatePlainText(v, `${path}.value[${i}]`, true)
          throw new ValidationError(msg('valueItem', { path, i }))
        }),
      )
    } else {
      throw new ValidationError(msg('valueType', { path }))
    }
    if (value.itemStyle !== undefined) safeSet(out, 'itemStyle', validateItemStyle(value.itemStyle, `${path}.itemStyle`))
    if (value.label !== undefined) safeSet(out, 'label', validateLabel(value.label, `${path}.label`))
    return out
  }
  throw new ValidationError(msg('dataShape', { path }))
}

function validateSeriesItem(value: unknown, path: string, counters: WalkCounters): Record<string, unknown> {
  if (!isPlainRecord(value)) throw new ValidationError(msg('object', { path }))

  const rawType = value.type
  if (typeof rawType !== 'string' || !ALLOWED_SERIES_TYPES.has(rawType as SupportedSeriesType)) {
    throw new ValidationError(
      msg('seriesType', { path, value: String(rawType) }),
    )
  }
  const type = rawType as SupportedSeriesType

  const commonKeys = [
    'type',
    'name',
    'data',
    'color',
    'itemStyle',
    'label',
    'emphasis',
    'tooltip',
    'xAxisIndex',
    'yAxisIndex',
  ]
  const barKeys = ['stack', 'barWidth', 'barMaxWidth', 'barGap', 'showBackground', 'backgroundStyle']
  const lineKeys = ['stack', 'smooth', 'showSymbol', 'symbol', 'symbolSize', 'lineStyle', 'areaStyle', 'step', 'connectNulls']
  const pieKeys = ['radius', 'center', 'roseType', 'avoidLabelOverlap', 'minAngle', 'padAngle', 'startAngle']

  const allowed = new Set<string>([
    ...commonKeys,
    ...(type === 'bar' ? barKeys : type === 'line' ? lineKeys : pieKeys),
  ])
  assertAllowedKeys(value, allowed, path)

  const out: Record<string, unknown> = {}
  safeSet(out, 'type', type)

  if (value.name !== undefined) safeSet(out, 'name', validatePlainText(value.name, `${path}.name`, true))
  if (value.color !== undefined) safeSet(out, 'color', validateColor(value.color, `${path}.color`))
  if (value.itemStyle !== undefined) safeSet(out, 'itemStyle', validateItemStyle(value.itemStyle, `${path}.itemStyle`))
  if (value.label !== undefined) safeSet(out, 'label', validateLabel(value.label, `${path}.label`))
  if (value.tooltip !== undefined) safeSet(out, 'tooltip', validateTooltip(value.tooltip, `${path}.tooltip`))
  if (value.xAxisIndex !== undefined) safeSet(out, 'xAxisIndex', validateFiniteNumber(value.xAxisIndex, `${path}.xAxisIndex`, 0, 3))
  if (value.yAxisIndex !== undefined) safeSet(out, 'yAxisIndex', validateFiniteNumber(value.yAxisIndex, `${path}.yAxisIndex`, 0, 3))

  if (value.emphasis !== undefined) {
    if (!isPlainRecord(value.emphasis)) throw new ValidationError(msg('emphasis', { path }))
    assertAllowedKeys(value.emphasis, new Set(['focus', 'itemStyle', 'label']), `${path}.emphasis`)
    const emph: Record<string, unknown> = {}
    if (value.emphasis.focus !== undefined) {
      if (typeof value.emphasis.focus !== 'string' || !ALLOWED_EMPHASIS_FOCUS.has(value.emphasis.focus)) {
        throw new ValidationError(msg('focus', { path }))
      }
      safeSet(emph, 'focus', value.emphasis.focus)
    }
    if (value.emphasis.itemStyle !== undefined) {
      safeSet(emph, 'itemStyle', validateItemStyle(value.emphasis.itemStyle, `${path}.emphasis.itemStyle`))
    }
    if (value.emphasis.label !== undefined) {
      safeSet(emph, 'label', validateLabel(value.emphasis.label, `${path}.emphasis.label`))
    }
    safeSet(out, 'emphasis', emph)
  }

  if (!Array.isArray(value.data)) {
    throw new ValidationError(msg('dataArray', { path }))
  }
  counters.totalDataItems += value.data.length
  if (counters.totalDataItems > MAX_CHART_DATA_ITEMS) {
    throw new ValidationError(msg('dataCount', { limit: MAX_CHART_DATA_ITEMS }))
  }
  safeSet(
    out,
    'data',
    value.data.map((pt, idx) => validateDataPoint(pt, `${path}.data[${idx}]`)),
  )

  if (type === 'bar' || type === 'line') {
    if (value.stack !== undefined) safeSet(out, 'stack', validatePlainText(value.stack, `${path}.stack`, true))
  }

  if (type === 'bar') {
    if (value.barWidth !== undefined) safeSet(out, 'barWidth', validateLayoutCoord(value.barWidth, `${path}.barWidth`))
    if (value.barMaxWidth !== undefined) safeSet(out, 'barMaxWidth', validateLayoutCoord(value.barMaxWidth, `${path}.barMaxWidth`))
    if (value.barGap !== undefined) safeSet(out, 'barGap', validateLayoutCoord(value.barGap, `${path}.barGap`))
    if (value.showBackground !== undefined) safeSet(out, 'showBackground', validateBoolean(value.showBackground, `${path}.showBackground`))
    if (value.backgroundStyle !== undefined) {
      if (!isPlainRecord(value.backgroundStyle)) throw new ValidationError(msg('backgroundStyle', { path }))
      assertAllowedKeys(value.backgroundStyle, new Set(['color', 'opacity']), `${path}.backgroundStyle`)
      const bg: Record<string, unknown> = {}
      if (value.backgroundStyle.color !== undefined) {
        safeSet(bg, 'color', validateColor(value.backgroundStyle.color, `${path}.backgroundStyle.color`))
      }
      if (value.backgroundStyle.opacity !== undefined) {
        safeSet(bg, 'opacity', validateFiniteNumber(value.backgroundStyle.opacity, `${path}.backgroundStyle.opacity`, 0, 1))
      }
      safeSet(out, 'backgroundStyle', bg)
    }
  }

  if (type === 'line') {
    if (value.smooth !== undefined) {
      if (typeof value.smooth === 'boolean') safeSet(out, 'smooth', value.smooth)
      else safeSet(out, 'smooth', validateFiniteNumber(value.smooth, `${path}.smooth`, 0, 1))
    }
    if (value.showSymbol !== undefined) safeSet(out, 'showSymbol', validateBoolean(value.showSymbol, `${path}.showSymbol`))
    if (value.symbol !== undefined) {
      if (typeof value.symbol !== 'string' || !ALLOWED_SYMBOLS.has(value.symbol)) {
        throw new ValidationError(msg('symbol', { path }))
      }
      safeSet(out, 'symbol', value.symbol)
    }
    if (value.symbolSize !== undefined) safeSet(out, 'symbolSize', validateFiniteNumber(value.symbolSize, `${path}.symbolSize`, 0, 24))
    if (value.lineStyle !== undefined) safeSet(out, 'lineStyle', validateLineStyle(value.lineStyle, `${path}.lineStyle`))
    if (value.areaStyle !== undefined) {
      if (!isPlainRecord(value.areaStyle)) throw new ValidationError(msg('areaStyle', { path }))
      assertAllowedKeys(value.areaStyle, new Set(['color', 'opacity']), `${path}.areaStyle`)
      const area: Record<string, unknown> = {}
      if (value.areaStyle.color !== undefined) safeSet(area, 'color', validateColor(value.areaStyle.color, `${path}.areaStyle.color`))
      if (value.areaStyle.opacity !== undefined) {
        safeSet(area, 'opacity', validateFiniteNumber(value.areaStyle.opacity, `${path}.areaStyle.opacity`, 0, 1))
      }
      safeSet(out, 'areaStyle', area)
    }
    if (value.step !== undefined) {
      if (typeof value.step === 'boolean') safeSet(out, 'step', value.step)
      else if (typeof value.step === 'string' && ALLOWED_STEP_VALUES.has(value.step)) safeSet(out, 'step', value.step)
      else throw new ValidationError(msg('step', { path }))
    }
    if (value.connectNulls !== undefined) safeSet(out, 'connectNulls', validateBoolean(value.connectNulls, `${path}.connectNulls`))
  }

  if (type === 'pie') {
    if (value.radius !== undefined) {
      if (Array.isArray(value.radius) && value.radius.length === 2) {
        safeSet(out, 'radius', [
          validateLayoutCoord(value.radius[0], `${path}.radius[0]`),
          validateLayoutCoord(value.radius[1], `${path}.radius[1]`),
        ])
      } else {
        safeSet(out, 'radius', validateLayoutCoord(value.radius, `${path}.radius`))
      }
    }
    if (value.center !== undefined) {
      if (!Array.isArray(value.center) || value.center.length !== 2) {
        throw new ValidationError(msg('center', { path }))
      }
      safeSet(out, 'center', [
        validateLayoutCoord(value.center[0], `${path}.center[0]`),
        validateLayoutCoord(value.center[1], `${path}.center[1]`),
      ])
    }
    if (value.roseType !== undefined) {
      if (value.roseType === false) safeSet(out, 'roseType', false)
      else if (typeof value.roseType === 'string' && ALLOWED_ROSE_TYPES.has(value.roseType)) safeSet(out, 'roseType', value.roseType)
      else throw new ValidationError(msg('roseType', { path }))
    }
    if (value.avoidLabelOverlap !== undefined) {
      safeSet(out, 'avoidLabelOverlap', validateBoolean(value.avoidLabelOverlap, `${path}.avoidLabelOverlap`))
    }
    if (value.minAngle !== undefined) safeSet(out, 'minAngle', validateFiniteNumber(value.minAngle, `${path}.minAngle`, 0, 90))
    if (value.padAngle !== undefined) safeSet(out, 'padAngle', validateFiniteNumber(value.padAngle, `${path}.padAngle`, 0, 30))
    if (value.startAngle !== undefined) safeSet(out, 'startAngle', validateFiniteNumber(value.startAngle, `${path}.startAngle`, -360, 360))
  }

  return out
}

function validateSingleOrArray<T>(
  value: unknown,
  path: string,
  maxItems: number,
  validator: (item: unknown, itemPath: string) => T,
): T | T[] {
  if (Array.isArray(value)) {
    if (value.length === 0 || value.length > maxItems) {
      throw new ValidationError(msg('arrayLength', { path, maxItems }))
    }
    return value.map((item, idx) => validator(item, `${path}[${idx}]`))
  }
  return validator(value, path)
}

export function validateChartSpec(rawCode: string): ChartValidationResult {
  if (typeof rawCode !== 'string' || rawCode.trim().length === 0) {
    return { ok: false, reason: msg('chartEmpty') }
  }

  const byteLength = new TextEncoder().encode(rawCode).byteLength
  if (byteLength > MAX_CHART_BYTES) {
    return { ok: false, reason: msg('chartBytes', { limit: MAX_CHART_BYTES }) }
  }

  let parsed: unknown
  try {
    parsed = JSON.parse(rawCode)
  } catch (err) {
    const detail = err instanceof Error ? err.message : msg('syntax')
    return { ok: false, reason: msg('json', { detail }) }
  }

  if (!isPlainRecord(parsed)) {
    return { ok: false, reason: msg('chartObject') }
  }

  try {
    const astValueCount = preScanAstAndPollution(parsed)
    assertAllowedKeys(parsed, ALLOWED_TOP_LEVEL_KEYS, 'option')

    const counters: WalkCounters = { astValues: astValueCount, totalDataItems: 0 }
    const out: Record<string, unknown> = {}

    if (parsed.title !== undefined) {
      safeSet(out, 'title', validateSingleOrArray(parsed.title, 'option.title', 2, validateTitle))
    }
    if (parsed.color !== undefined) {
      if (!Array.isArray(parsed.color) || parsed.color.length === 0 || parsed.color.length > 16) {
        throw new ValidationError(msg('colors'))
      }
      safeSet(
        out,
        'color',
        parsed.color.map((c, idx) => validateColor(c, `option.color[${idx}]`)),
      )
    }
    if (parsed.grid !== undefined) {
      safeSet(out, 'grid', validateSingleOrArray(parsed.grid, 'option.grid', 4, validateGrid))
    }
    if (parsed.xAxis !== undefined) {
      safeSet(out, 'xAxis', validateSingleOrArray(parsed.xAxis, 'option.xAxis', 4, validateAxis))
    }
    if (parsed.yAxis !== undefined) {
      safeSet(out, 'yAxis', validateSingleOrArray(parsed.yAxis, 'option.yAxis', 4, validateAxis))
    }
    if (parsed.legend !== undefined) {
      safeSet(out, 'legend', validateSingleOrArray(parsed.legend, 'option.legend', 2, validateLegend))
    }
    if (parsed.tooltip !== undefined) {
      safeSet(out, 'tooltip', validateTooltip(parsed.tooltip, 'option.tooltip'))
    }
    if (parsed.dataZoom !== undefined) {
      safeSet(out, 'dataZoom', validateSingleOrArray(parsed.dataZoom, 'option.dataZoom', 4, validateDataZoom))
    }

    if (parsed.series === undefined) {
      throw new ValidationError(msg('seriesMissing'))
    }
    const rawSeriesList = Array.isArray(parsed.series) ? parsed.series : [parsed.series]
    if (rawSeriesList.length === 0 || rawSeriesList.length > MAX_CHART_SERIES) {
      throw new ValidationError(msg('seriesLimit', { limit: MAX_CHART_SERIES }))
    }
    const cleanSeries = rawSeriesList.map((s, idx) => validateSeriesItem(s, `option.series[${idx}]`, counters))
    safeSet(out, 'series', cleanSeries)

    // Deterministic, DoS-safe animation defaults
    const animation = parsed.animation !== undefined ? validateBoolean(parsed.animation, 'option.animation') : false
    safeSet(out, 'animation', animation)
    if (parsed.animationDuration !== undefined) {
      safeSet(
        out,
        'animationDuration',
        validateFiniteNumber(parsed.animationDuration, 'option.animationDuration', 0, MAX_ANIMATION_DURATION),
      )
    }

    // Extract optional title text for accessible export filenames
    let titleText: string | null = null
    const cleanTitle = out.title
    if (Array.isArray(cleanTitle) && isPlainRecord(cleanTitle[0]) && typeof cleanTitle[0].text === 'string') {
      titleText = cleanTitle[0].text
    } else if (isPlainRecord(cleanTitle) && typeof cleanTitle.text === 'string') {
      titleText = cleanTitle.text
    }

    return {
      ok: true,
      option: out,
      summary: {
        seriesCount: cleanSeries.length,
        totalDataItems: counters.totalDataItems,
        astValueCount,
        titleText,
      },
    }
  } catch (err) {
    const message = err instanceof ValidationError ? err.detail : err instanceof Error ? err.message : msg('chartInvalid')
    return { ok: false, reason: message }
  }
}
