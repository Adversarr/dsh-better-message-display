import { describe, expect, it } from 'vitest'
import {
  DEFAULT_CHART_HEIGHT,
  MAX_CHART_HEIGHT,
  MAX_EMBED_TITLE_LENGTH,
  MAX_META_LENGTH,
  MIN_CHART_HEIGHT,
  parseCalloutMeta,
  parseChartMeta,
  parseDetailsMeta,
  parseEmbedHtmlMeta,
  parseFollowupsMeta,
} from '../src/client/meta.ts'

describe('parseChartMeta (CHT-1 height clamping)', () => {
  it('uses default height when meta is omitted or empty', () => {
    expect(parseChartMeta(undefined)).toEqual({ height: DEFAULT_CHART_HEIGHT, explicitHeight: false })
    expect(parseChartMeta('')).toEqual({ height: DEFAULT_CHART_HEIGHT, explicitHeight: false })
    expect(parseChartMeta('   ')).toEqual({ height: DEFAULT_CHART_HEIGHT, explicitHeight: false })
  })

  it('clamps explicit heights to [180, 720] and rounds fractional values', () => {
    expect(parseChartMeta('height=100')).toEqual({ height: MIN_CHART_HEIGHT, explicitHeight: true })
    expect(parseChartMeta('height=180')).toEqual({ height: 180, explicitHeight: true })
    expect(parseChartMeta('height=300')).toEqual({ height: 300, explicitHeight: true })
    expect(parseChartMeta('height=300.6')).toEqual({ height: 301, explicitHeight: true })
    expect(parseChartMeta('height=720')).toEqual({ height: 720, explicitHeight: true })
    expect(parseChartMeta('height=900')).toEqual({ height: MAX_CHART_HEIGHT, explicitHeight: true })
    expect(parseChartMeta('height=-50')).toEqual({ height: MIN_CHART_HEIGHT, explicitHeight: true })
  })

  it('ignores unknown or malformed tokens and uses the last valid height token', () => {
    expect(parseChartMeta('foo=bar height=420 title="Ignored"')).toEqual({ height: 420, explicitHeight: true })
    expect(parseChartMeta('height=240 height=500')).toEqual({ height: 500, explicitHeight: true })
    expect(parseChartMeta('height=abc height=')).toEqual({ height: DEFAULT_CHART_HEIGHT, explicitHeight: false })
    expect(parseChartMeta('height=300px')).toEqual({ height: DEFAULT_CHART_HEIGHT, explicitHeight: false })
  })

  it('bounds excessive metadata strings cleanly', () => {
    const huge = `${'x'.repeat(MAX_META_LENGTH + 50)} height=600`
    expect(parseChartMeta(huge)).toEqual({ height: DEFAULT_CHART_HEIGHT, explicitHeight: false })
  })
})

describe('parseEmbedHtmlMeta', () => {
  it('defaults to null title and inline placement when omitted or empty', () => {
    expect(parseEmbedHtmlMeta(undefined)).toEqual({ title: null, placement: 'inline' })
    expect(parseEmbedHtmlMeta('')).toEqual({ title: null, placement: 'inline' })
    expect(parseEmbedHtmlMeta('   ')).toEqual({ title: null, placement: 'inline' })
  })

  it('parses title and placement tokens while ignoring unknown values', () => {
    expect(parseEmbedHtmlMeta('title="Backlog after one minute"')).toEqual({
      title: 'Backlog after one minute',
      placement: 'inline',
    })
    expect(parseEmbedHtmlMeta("placement=sidebar title='Queue growth'")).toEqual({
      title: 'Queue growth',
      placement: 'sidebar',
    })
    expect(parseEmbedHtmlMeta('placement=bogus foo=bar title=Simulator baz=1')).toEqual({
      title: 'Simulator',
      placement: 'inline',
    })
  })

  it('strips control characters and clamps overly long titles', () => {
    expect(parseEmbedHtmlMeta('title="Line1\n\tLine2\x00"')).toEqual({
      title: 'Line1 Line2',
      placement: 'inline',
    })
    const longTitle = 'A'.repeat(MAX_EMBED_TITLE_LENGTH + 30)
    const parsed = parseEmbedHtmlMeta(`title="${longTitle}"`)
    expect(parsed.title?.length).toBe(MAX_EMBED_TITLE_LENGTH)
  })
})

describe('meta parsers (followups, callout, details)', () => {
  it('parses followups title', () => {
    expect(parseFollowupsMeta('title="Explore a variation"')).toEqual({
      title: 'Explore a variation',
    })
    expect(parseFollowupsMeta(undefined)).toEqual({ title: null })
  })

  it('parses callout type and title (key=value or bare severity)', () => {
    expect(parseCalloutMeta('type=warning title="Check duplicates"')).toEqual({
      type: 'warning',
      title: 'Check duplicates',
    })
    expect(parseCalloutMeta('caution title="Destructive"')).toEqual({
      type: 'caution',
      title: 'Destructive',
    })
    expect(parseCalloutMeta('type=unknown')).toEqual({ type: null, title: null })
  })

  it('parses details summary and open flag', () => {
    expect(parseDetailsMeta('summary="Why wait?" open=true')).toEqual({
      summary: 'Why wait?',
      open: true,
    })
    expect(parseDetailsMeta('open summary="Expanded"')).toEqual({
      summary: 'Expanded',
      open: true,
    })
    expect(parseDetailsMeta('summary="Collapsed"')).toEqual({
      summary: 'Collapsed',
      open: false,
    })
  })
})
