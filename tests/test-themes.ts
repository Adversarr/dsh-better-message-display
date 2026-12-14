import { readDshTheme } from '../src/client/theme.ts'
import type { DshTheme } from '../src/client/theme.ts'

export const LIGHT_THEME: DshTheme = readDshTheme(undefined)
export const DARK_THEME: DshTheme = {
  ...LIGHT_THEME,
  mode: 'dark',
  bgBase: '#151517',
  bgSurface: '#1b1b1c',
  bgToolbar: '#232324',
  border: 'rgba(255, 255, 255, 0.14)',
  borderStrong: 'rgba(255, 255, 255, 0.24)',
  textPrimary: '#f3f4f6',
  textSecondary: '#d1d5db',
  textMuted: '#9ca3af',
  accent: '#7aaaff',
  errorBg: 'rgba(242, 90, 90, 0.12)',
  errorBorder: 'rgba(242, 90, 90, 0.45)',
  errorText: '#fca5a5',
}
