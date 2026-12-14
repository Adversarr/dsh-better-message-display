import { expect, it } from 'vitest'
import { themeSignature } from '../src/client/theme.ts'
import { LIGHT_THEME } from './test-themes.ts'

it('STR-2 detects isolated changes to every theme field', () => {
  const baseline = themeSignature(LIGHT_THEME)
  expect(themeSignature({ ...LIGHT_THEME, chartPalette: [...LIGHT_THEME.chartPalette] })).toBe(baseline)
  for (const [key, value] of Object.entries(LIGHT_THEME)) {
    const changed = Array.isArray(value) ? [...value, '#123456'] : `${value}-changed`
    expect(themeSignature({ ...LIGHT_THEME, [key]: changed }), key).not.toBe(baseline)
  }
})
