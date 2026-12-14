/**
 * Subset of the DSH Web interfaces consumed by this standalone plugin.
 * See docs/dsh-integration.md for the tested API combinations.
 */

import type { ReactNode } from 'react'

export interface MarkdownDelegateFenceInfo {
  readonly lang: string
  readonly code: string
  readonly streaming: boolean
  readonly meta?: string | undefined
}

export interface TokenSpan {
  readonly start: number
  readonly end: number
  readonly draftRev: number
}

export interface InputActions {
  captureInsertion(): TokenSpan
  insertText(text: string, span: TokenSpan): boolean
  insertQuote?(text: string, summary?: unknown): boolean
  setDraft?(text: string): void
  persistDraft?(): void
  submit?(): void
}

export interface InputStateSnapshot {
  readonly draft: string
  readonly draftRev: number
  readonly phase: 'plain' | 'adjudicating' | 'claimed' | 'submitting' | 'sending'
  readonly attachmentIds?: readonly string[]
}

export type UseInputHook = <Selected = InputStateSnapshot>(
  selector: (state: InputStateSnapshot) => Selected,
) => Selected

export interface ChatAssistantBlock {
  readonly kind: string
  readonly text?: string
  readonly callId?: string
  readonly name?: string
  readonly argsRaw?: string
}

export interface PartialArgumentsLike {
  text?(key: string): string | undefined
  value?(key: string): unknown
}

export interface ChatToolCallBlock {
  readonly kind?: 'tool-result' | string
  readonly phase?: 'preparing' | 'start' | string
  readonly callId?: string
  readonly name?: string
  readonly argsRaw?: string
  readonly args?: PartialArgumentsLike | Record<string, unknown> | unknown
  readonly call?: { readonly name?: string; readonly argsRaw?: string } | null
  readonly isError?: boolean
  readonly error?: unknown
  readonly subCalls?: readonly ChatToolCallBlock[]
}

export interface ChatNodeRecord {
  readonly kind: string
  readonly key?: string
  readonly data?: {
    readonly blocks?: readonly ChatAssistantBlock[]
    readonly status?: 'running' | 'settled' | 'interrupted' | string
    readonly interrupted?: boolean
    readonly root?: ChatToolCallBlock
    readonly [key: string]: unknown
  }
}

export interface ChatSnapshotView {
  readonly order: readonly string[]
  readonly nodes: {
    get(key: string): ChatNodeRecord | undefined
    /** A frozen Markdown fence can receive new text only via the live node reader. */
    source?(key: string): {
      getSnapshot(): ChatNodeRecord | undefined
      subscribe(listener: () => void): () => void
    }
  }
}

export type UseChatHook = <Selected = ChatSnapshotView>(
  selector: (state: ChatSnapshotView) => Selected,
) => Selected

export interface SessionSummaryRow {
  readonly cwd?: string
}

export interface SessionsStateSnapshot {
  readonly byId: Readonly<Record<string, SessionSummaryRow | undefined>>
}

export type UseSessionsHook = <Selected = SessionsStateSnapshot>(
  selector: (state: SessionsStateSnapshot) => Selected,
) => Selected

export interface FenceLayerProps extends MarkdownDelegateFenceInfo {
  readonly children?: ReactNode
  readonly sessionId?: string
  readonly inputActions?: InputActions
  readonly useInput?: UseInputHook
  readonly useChat?: UseChatHook
  readonly useSessions?: UseSessionsHook
}

export interface SettingsSectionProps {
  readonly close?: () => void
}

export interface SidebarRightTabParams {
  readonly previewId?: string
  readonly [key: string]: unknown
}

export interface SidebarRightTabInfo {
  readonly sidebar: {
    readonly expanded: boolean
    readonly fullscreen: boolean
  }
  readonly panel?: {
    readonly id: string
    readonly isFloating: boolean
  }
  readonly tab: {
    readonly id: string
    readonly kind: string
    readonly contentId: string
    readonly title: string
    readonly visible: boolean
    readonly signal: AbortSignal
    readonly navigation: {
      readonly address?: string
      readonly params?: SidebarRightTabParams
      readonly revision?: number
    }
    readonly actions?: {
      readonly close?: () => void
      readonly openResource?: (address: string, options?: unknown) => void
    }
  }
}

export type UseSidebarRightTabInfo = () => SidebarRightTabInfo

export interface SidebarRightTabSlotProps {
  readonly sessionId?: string
  readonly useTabInfo?: UseSidebarRightTabInfo
}

export interface ObservableSnapshot<T> {
  getSnapshot(): T
  subscribe(listener: () => void): () => void
}

export interface SidebarRightOpenContentOptions {
  readonly key?: string
  readonly destination?: 'sidebar' | 'float'
}

export interface SidebarRightOpenResourceOptions {
  readonly kind?: string
  readonly params?: { readonly line?: number; readonly [key: string]: unknown }
  readonly destination?: 'sidebar' | 'float'
}

export interface SidebarRightOpenTabOptions {
  readonly params?: SidebarRightTabParams
  readonly paneId?: string
  readonly preferNewPane?: boolean
  readonly replaceTab?: string
  readonly revealIfOpened?: boolean
}

export interface SidebarRightOpenTabRecord {
  readonly sessionId: string
  readonly tabId: string
  readonly kind: string
  readonly contentId: string
}

export interface ISidebarRight {
  readonly mounted?: ObservableSnapshot<string | undefined>
  /** Present in DSH 0.2.x+: live inventory of open right-sidebar tabs across sessions. */
  readonly openTabs?: ObservableSnapshot<readonly SidebarRightOpenTabRecord[]>
  /** Present in DSH 0.2.x+: synchronous close cleanup hook fired before removing a tab of `kind`. */
  registerCloseHandler?(
    kind: string,
    handler: (
      sessionId: string,
      tab: { readonly id: string; readonly kind: string; readonly contentId: string },
    ) => void,
  ): () => void
  /** Available since 0.2.3-alpha.1 for transient non-persisted content tabs. */
  openContent?(
    kind: string,
    content: SidebarRightTabParams,
    options?: SidebarRightOpenContentOptions,
  ): void
  /** Present in DSH 0.2.x and 0.3.x for resource tabs (`dsh-resource://...`). */
  openResource?(address: string, options?: SidebarRightOpenResourceOptions): void
  /** Present in DSH 0.2.x for page tabs registered by kind. */
  openTab?(kind: string, options?: SidebarRightOpenTabOptions): void
  close(tabId: string): void
  focus?(tabId: string): void
  isExpanded?(): boolean
  toggleExpanded?(): void
  isFullscreen?(): boolean
  enterFullscreen?(): void
  exitFullscreen?(): void
  /** Present in DSH 0.2.x for toggling docked fullscreen on a captured target. */
  commandTarget?(element?: Element | null): unknown
  toggleFullscreen?(target: unknown): void
}

export interface SidebarRightTabDefinition {
  readonly id: string
  readonly kind: string
  readonly patterns?: readonly string[]
  readonly priority?: 'extension' | 'builtin' | 'fallback'
  readonly canOpen?: (address: string) => boolean
  readonly title: (address?: string) => string
  readonly keepMounted?: boolean
}

export interface ISidebarRightTabs {
  register(definition: SidebarRightTabDefinition): () => void
}

export interface WorkspaceFileStat {
  readonly absolutePath: string
  readonly version: string
  readonly bytes?: number
}

export interface WorkspaceFileBytes extends WorkspaceFileStat {
  readonly offset: number
  readonly data: Uint8Array
  readonly eof: boolean
}

export interface RemoteErrorLike {
  readonly code?: string
  readonly message?: string
  readonly name?: string
  readonly details?: Record<string, unknown>
}

export type RemoteResult<T> =
  | { readonly ok: true; readonly value: T }
  | { readonly ok: false; readonly error: RemoteErrorLike }

export interface WorkspaceFilesRemote {
  readBytes(
    sessionId: string,
    path: string,
    options?: { readonly range?: { readonly offset?: number; readonly length?: number } },
    signal?: AbortSignal,
  ): Promise<RemoteResult<WorkspaceFileBytes>>
  stat?(sessionId: string, path: string, signal?: AbortSignal): Promise<RemoteResult<WorkspaceFileStat>>
}

export interface SessionsServiceLike {
  readonly list?: ObservableSnapshot<SessionsStateSnapshot>
  readonly state?: ObservableSnapshot<SessionsStateSnapshot>
  getSnapshot?(): SessionsStateSnapshot
}

export interface BetterSidebarSessionScope {
  readonly sessionId: string
  readonly cwd?: string
}

export interface BetterSidebarTab {
  readonly id: string
  readonly type: string
  readonly title: string
  readonly meta?: unknown
}

export interface BetterSidebarTabComponentProps {
  readonly scope: BetterSidebarSessionScope
  readonly tab: BetterSidebarTab
  readonly visible: boolean
}

export interface BetterSidebarTabDescriptor {
  readonly id: string
  readonly title: string | (() => string)
  readonly hidden?: boolean
  readonly bottomOnly?: boolean
  readonly dedupeKey?: (tab: BetterSidebarTab) => string | undefined
  readonly onClose?: (tab: BetterSidebarTab, scope?: BetterSidebarSessionScope) => void
  readonly component: (props: BetterSidebarTabComponentProps) => ReactNode
}

export interface BetterSidebarOpenTabSeed {
  readonly type: string
  readonly id?: string
  readonly title?: string
  readonly target?: 'bottom' | 'side'
  readonly reveal?: boolean
  readonly meta?: unknown
}

export interface BetterSidebarWindowHandle {
  readonly id: string
  update?(patch: { readonly title?: string; readonly content?: ReactNode }): void
  focus(): void
  close(): Promise<void> | void
}

export interface BetterSidebarWindowOpenOptions {
  readonly id: string
  readonly sessionId?: string
  readonly title: string
  readonly content: ReactNode
  readonly surface?: 'floating' | 'sidebar'
  readonly dockable?: boolean
  readonly bodyLayout?: 'scroll' | 'fill'
  readonly initialSize?: { readonly width: number; readonly height: number }
  readonly minSize?: { readonly width: number; readonly height: number }
  readonly onClose?: () => void
}

export interface BetterSidebarServiceLike {
  readonly version?: string
  readonly features?: readonly string[]
  registerTab(descriptor: BetterSidebarTabDescriptor): () => void
  openTab(seed: BetterSidebarOpenTabSeed, scope?: BetterSidebarSessionScope): void
  closeTab(tabId: string, scope?: BetterSidebarSessionScope): void
  activateTab?(tabId: string, scope?: BetterSidebarSessionScope): void
  updateTab?(
    tabId: string,
    patch: { readonly title?: string; readonly meta?: unknown },
    sessionId?: string,
  ): void
  isTabEnabled?(id: string): boolean
  openFile?(
    scope: BetterSidebarSessionScope,
    path: string,
    title?: string,
    options?: { readonly line?: number; readonly lineEnd?: number },
  ): void
  readonly windows?: {
    open(options: BetterSidebarWindowOpenOptions): BetterSidebarWindowHandle
  }
}

export interface FenceSlotDescriptor {
  readonly name: 'conversation.chat.markdown.fence'
  readonly key: string
  readonly id: string
  readonly inject?: (sessionId: string) => Record<string, unknown>
}

export interface SettingsSectionDescriptor {
  readonly name: 'settings.section'
  readonly id: string
  readonly label: string | (() => string)
  readonly order?: number
}

export interface SidebarTabSlotDescriptor {
  readonly name: 'sidebar.right.pane.tab' | 'sidebar.right.pane.tab.title'
  readonly key: string
  readonly id?: string
  readonly inject?: (sessionId: string) => Record<string, unknown>
}

export interface PromptSectionInput {
  readonly name: string
  readonly order: number
  readonly text: string
}

export interface SkillRegistrationInput {
  readonly name: string
  readonly description: string
  readonly source: 'runtime'
  readonly content: string
  readonly invocation?: {
    readonly modelInvocable: boolean
    readonly userInvocable: boolean
  }
}

export interface DshCordisContext {
  readonly locale?: import('../client/messages.ts').LocaleService
  readonly logger?: {
    info?: (...args: unknown[]) => void
    warn?: (...args: unknown[]) => void
  }
  effect(callback: () => (() => void) | void, label?: string): () => void
  inject(deps: readonly string[], callback: (ctx: DshCordisContext) => (() => void) | void): () => void
  get?(name: string): unknown
  readonly systemPrompt?: {
    section(input: PromptSectionInput): () => void
  }
  readonly skills?: {
    register(input: SkillRegistrationInput): () => void
  }
  readonly sidebarRight?: ISidebarRight
  readonly sidebarRightTabs?: ISidebarRightTabs
  readonly betterSidebar?: BetterSidebarServiceLike
  readonly remote?: {
    readonly workspaceFiles?: WorkspaceFilesRemote
  }
  readonly sessions?: SessionsServiceLike
  readonly slots?: {
    inject(slotName: string, callback: () => (() => void) | void): () => void
    register(
      descriptor: FenceSlotDescriptor,
      component: (props: FenceLayerProps) => ReactNode,
    ): () => void
    register(
      descriptor: SettingsSectionDescriptor,
      component: (props: SettingsSectionProps) => ReactNode,
    ): () => void
    register(
      descriptor: SidebarTabSlotDescriptor,
      component: (props: SidebarRightTabSlotProps) => ReactNode,
    ): () => void
  }
}
