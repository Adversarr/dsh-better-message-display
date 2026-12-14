import { createContext, useContext, useSyncExternalStore } from 'react'
import type { DshCordisContext } from '../types/dsh.d.ts'
import { en, type Dictionary } from './en.ts'
import { zh } from './zh.ts'

export const NAMESPACE = 'better-message-display'
type Key = keyof Dictionary
type Params = Record<string, DisplayText | number>
interface Message {
  readonly key: Key
  readonly params?: Params
}

/** Literal text comes from the user, host or rendering engine. Only plugin messages are translated. */
export type DisplayText = string | Message
export type Translate = (key: Key, params?: Params) => string

export function msg(key: Key, params?: Params): Message {
  return { key, params }
}

export function display(t: Translate, text: DisplayText): string {
  return typeof text === 'string' ? text : t(text.key, text.params)
}

type Bound = (key: Key, params?: Record<string, string | number>) => string

function translator(bind: Bound): Translate {
  const translate: Translate = (key, params) => {
    if (!params) return bind(key)
    const values: Record<string, string | number> = {}
    for (const [name, value] of Object.entries(params)) {
      values[name] = typeof value === 'object' ? display(translate, value) : value
    }
    return bind(key, values)
  }
  return translate
}

export const english = translator((key, params) =>
  en[key].replace(/\{(\w+)\}/g, (token, name) => String(params?.[name] ?? token)),
)

export class DisplayError extends Error {
  constructor(readonly detail: DisplayText) {
    super(display(english, detail))
  }
}

export interface LocaleService {
  register(namespace: string, dictionaries: { en: Dictionary; zh: Dictionary }): () => void
  bind(namespace: string): Bound
  subscribe(listener: () => void): () => void
  getSnapshot(): { readonly revision: number }
}

interface TranslationStore {
  subscribe(listener: () => void): () => void
  snapshot(): Translate
}

export const TranslationContext = createContext<TranslationStore>({
  subscribe: () => () => {},
  snapshot: () => english,
})

export function useTranslation(): Translate {
  const store = useContext(TranslationContext)
  return useSyncExternalStore(store.subscribe, store.snapshot, () => english)
}

/** The host's binding has stable identity. Refresh our snapshot on dictionary revisions too. */
export function createTranslations(ctx: DshCordisContext): TranslationStore {
  const listeners = new Set<() => void>()
  let current = english
  function update(t: Translate) {
    current = t
    for (const notify of listeners) notify()
  }

  ctx.inject(['locale'], scope => {
    const locale = scope.locale
    if (!locale) return
    scope.effect(() => locale.register(NAMESPACE, { en, zh }), 'better-message-display: dictionaries')
    scope.effect(() => {
      const bound = locale.bind(NAMESPACE)
      const refresh = () => update(translator(bound))
      const unsubscribe = locale.subscribe(refresh)
      refresh()
      return () => {
        unsubscribe()
        update(english)
      }
    }, 'better-message-display: locale subscription')
  })
  return {
    subscribe(listener) {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },
    snapshot: () => current,
  }
}
