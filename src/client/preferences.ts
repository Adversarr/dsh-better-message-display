import type { Dictionary } from './en.ts'
import { createContext, useContext, useState, useSyncExternalStore } from 'react'

export const PREFERENCES_STORAGE_KEY = 'dsh-better-message-display:preferences:v1'

export type PreviewSurfacePreference = 'sidebar' | 'bottom' | 'window'
export type DisplayDensityPreference = 'standard' | 'compact'
export type MermaidSizingPreference = 'auto' | 'fit' | 'actual'

interface StoredPreferences {
  readonly autoRunEmbedHtml: boolean
  readonly previewSurface: PreviewSurfacePreference
  readonly displayDensity: DisplayDensityPreference
  readonly mermaidSizing: MermaidSizingPreference
}

const DEFAULT_PREFERENCES: StoredPreferences = {
  autoRunEmbedHtml: false,
  previewSurface: 'sidebar',
  displayDensity: 'standard',
  mermaidSizing: 'auto',
}

type Listener = () => void

function parsePreviewSurface(value: unknown): PreviewSurfacePreference {
  if (value === 'sidebar' || value === 'bottom' || value === 'window') {
    return value
  }
  return 'sidebar'
}

function parseDisplayDensity(value: unknown): DisplayDensityPreference {
  if (value === 'compact' || value === 'standard') {
    return value
  }
  return 'standard'
}

function readStoragePreferences(): StoredPreferences {
  if (typeof window === 'undefined') return DEFAULT_PREFERENCES
  try {
    const raw = window.localStorage?.getItem(PREFERENCES_STORAGE_KEY)
    if (typeof raw !== 'string' || raw.length === 0) return DEFAULT_PREFERENCES
    const parsed: unknown = JSON.parse(raw)
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      return DEFAULT_PREFERENCES
    }
    const record = parsed as Partial<Record<keyof StoredPreferences, unknown>>
    return {
      autoRunEmbedHtml: typeof record.autoRunEmbedHtml === 'boolean' ? record.autoRunEmbedHtml : false,
      previewSurface: parsePreviewSurface(record.previewSurface),
      displayDensity: parseDisplayDensity(record.displayDensity),
      mermaidSizing: record.mermaidSizing === 'fit' || record.mermaidSizing === 'actual'
        ? record.mermaidSizing : DEFAULT_PREFERENCES.mermaidSizing,
    }
  } catch {
    return DEFAULT_PREFERENCES
  }
}

type Setting = keyof StoredPreferences
interface WriteError {
  readonly field: Setting
  readonly key: keyof Dictionary
}

function save(prefs: StoredPreferences, field: Setting): WriteError | null {
  const disabling = field === 'autoRunEmbedHtml' && !prefs.autoRunEmbedHtml
  try {
    const storage = window.localStorage
    if (!storage) return { field, key: 'noStorage' }
    const payload: Partial<StoredPreferences> = {
      autoRunEmbedHtml: prefs.autoRunEmbedHtml,
      previewSurface: prefs.previewSurface === 'sidebar' ? undefined : prefs.previewSurface,
      displayDensity: prefs.displayDensity === 'standard' ? undefined : prefs.displayDensity,
      mermaidSizing: prefs.mermaidSizing === 'auto' ? undefined : prefs.mermaidSizing,
    }
    storage.setItem(PREFERENCES_STORAGE_KEY, JSON.stringify(payload))
    return null
  } catch {
    if (disabling) {
      // Remove stale opt-in even when a quota error prevents writing its replacement.
      try {
        window.localStorage.removeItem(PREFERENCES_STORAGE_KEY)
        return prefs.previewSurface === 'sidebar' && prefs.displayDensity === 'standard' && prefs.mermaidSizing === 'auto'
          ? null : { field, key: 'partialSave' }
      } catch {
        return { field, key: 'disableFailed' }
      }
    }
    return { field, key: 'saveFailed' }
  }
}

export function createPreferences() {
  const listeners = new Set<Listener>()
  let override: StoredPreferences | null = null
  let error: WriteError | null = null
  const current = () => override ?? readStoragePreferences()
  const notify = () => { for (const listener of listeners) listener() }
  const sync = (event: StorageEvent) => {
    if (!override && (event.key === null || event.key === PREFERENCES_STORAGE_KEY)) notify()
  }
  function dispose() {
    listeners.clear()
    if (typeof window !== 'undefined') window.removeEventListener('storage', sync)
  }
  function update<K extends Setting>(field: K, value: StoredPreferences[K]) {
    const next = { ...current(), [field]: value }
    error = save(next, field)
    // Keep the explicit choice across component remounts, even when storage still says ON.
    override = error ? next : null
    notify()
    return { ok: !error, error: error?.key ?? null }
  }
  return {
    dispose,
    subscribe(listener: Listener) {
      if (!listeners.size && typeof window !== 'undefined') window.addEventListener('storage', sync)
      listeners.add(listener)
      return () => {
        listeners.delete(listener)
        if (!listeners.size) dispose()
      }
    },
    getAutoRunEmbedHtml: () => current().autoRunEmbedHtml,
    getPreviewSurfacePreference: () => current().previewSurface,
    getDisplayDensity: () => current().displayDensity,
    getMermaidSizing: () => current().mermaidSizing,
    getError: () => error,
    setAutoRunEmbedHtml: (value: boolean) => update('autoRunEmbedHtml', value),
    setPreviewSurfacePreference: (value: PreviewSurfacePreference) => update('previewSurface', value),
    setDisplayDensity: (value: DisplayDensityPreference) => update('displayDensity', value),
    setMermaidSizing: (value: MermaidSizingPreference) => update('mermaidSizing', value),
  }
}

export const PreferencesContext = createContext<ReturnType<typeof createPreferences> | null>(null)

export function usePreferences() {
  const provided = useContext(PreferencesContext)
  const [store] = useState(() => provided ?? createPreferences())
  return provided ?? store
}

export function useDisplayDensity() {
  const store = usePreferences()
  return useSyncExternalStore(store.subscribe, store.getDisplayDensity, () => DEFAULT_PREFERENCES.displayDensity)
}

export function useMermaidSizing() {
  const store = usePreferences()
  return useSyncExternalStore(store.subscribe, store.getMermaidSizing, () => DEFAULT_PREFERENCES.mermaidSizing)
}

export function useAutoRunEmbedHtml() {
  const store = usePreferences()
  return useSyncExternalStore(store.subscribe, store.getAutoRunEmbedHtml, () => false)
}

export function usePreviewSurfacePreference() {
  const store = usePreferences()
  return useSyncExternalStore(store.subscribe, store.getPreviewSurfacePreference, () => DEFAULT_PREFERENCES.previewSurface)
}
