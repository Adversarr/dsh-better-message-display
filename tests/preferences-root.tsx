import { createRoot, type Root } from 'react-dom/client'
import { PreferencesContext, type createPreferences } from '../src/client/preferences.ts'

export function preferencesRoot(container: HTMLElement, store: () => ReturnType<typeof createPreferences>): Root {
  const root = createRoot(container)
  return {
    render: node => root.render(<PreferencesContext.Provider value={store()}>{node}</PreferencesContext.Provider>),
    unmount: () => root.unmount(),
  }
}
