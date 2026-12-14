import { createElement } from 'react'
import type { ReactNode } from 'react'
import type {
  DshCordisContext,
  FenceLayerProps,
  SettingsSectionProps,
  SidebarRightTabSlotProps,
} from '../types/dsh.d.ts'
import { CalloutBlock } from './callout/CalloutBlock.tsx'
import { ChartBlock } from './chart/ChartBlock.tsx'
import { CodeCommentBlock } from './code-comment/CodeCommentBlock.tsx'
import { DetailsBlock } from './details/DetailsBlock.tsx'
import {
  createDshServiceBridge,
  parseSidebarPreviewIdFromAddress,
  SIDEBAR_PREVIEW_RESOURCE_PREFIX,
} from './dsh-services.ts'
import { EmbedHtmlBlock } from './embed-html/EmbedHtmlBlock.tsx'
import {
  createPreviewCoordinator,
  SIDEBAR_PREVIEW_BOTTOM_TAB_TYPE,
  SIDEBAR_PREVIEW_TAB_ID,
  SIDEBAR_PREVIEW_TAB_KIND,
} from './embed-html/preview-coordinator.ts'
import {
  BetterSidebarPreviewTabBody,
  SidebarPreviewTabBody,
  SidebarPreviewTabTitle,
} from './embed-html/SidebarPreviewTab.tsx'
import { FollowupsBlock } from './followups/FollowupsBlock.tsx'
import { MermaidBlock } from './mermaid/MermaidBlock.tsx'
import { SettingsSection } from './ui/SettingsSection.tsx'
import { EvidenceContext } from './embed-html/live-reply.tsx'
import { createTranslations, TranslationContext } from './messages.ts'
import { createPreferences, PreferencesContext } from './preferences.ts'
import { installUiStyles } from './ui/styles.ts'

declare const __BMD_BUILD_FINGERPRINT__: string

export const name = 'dsh-better-message-display'
export const inject = ['slots'] as const

export const BUILD_FINGERPRINT =
  typeof __BMD_BUILD_FINGERPRINT__ === 'string' ? __BMD_BUILD_FINGERPRINT__ : 'dev-unbuilt'

export const REGISTERED_LANGUAGES = [
  'mermaid',
  'chart',
  'embed-html',
  'code-comment',
  'followups',
  'callout',
  'details',
] as const

export const SETTINGS_SECTION_ID = 'dsh-better-message-display'
export { SIDEBAR_PREVIEW_BOTTOM_TAB_TYPE, SIDEBAR_PREVIEW_TAB_ID, SIDEBAR_PREVIEW_TAB_KIND }

export function apply(ctx: DshCordisContext): void {
  const translations = createTranslations(ctx)
  const preferences = createPreferences()
  const evidence = new WeakMap()
  const provide = (content: ReactNode) => (
    <TranslationContext.Provider value={translations}>
      <PreferencesContext.Provider value={preferences}>
        <EvidenceContext.Provider value={evidence}>{content}</EvidenceContext.Provider>
      </PreferencesContext.Provider>
    </TranslationContext.Provider>
  )
  const previewCoordinator = createPreviewCoordinator()
  const services = createDshServiceBridge(ctx, {
    previewTitle: () => translations.snapshot()('preview'),
    onSidebarDispose: (closeTab) => {
      previewCoordinator.disposeByCarrier('sidebar', closeTab)
    },
    onBetterSidebarDispose: (closeTab) => {
      previewCoordinator.disposeByCarrier('bottom', closeTab)
      previewCoordinator.disposeByCarrier('window', closeTab)
    },
    onNativeTabClose: (closedSessionId, tabId, contentId) => {
      previewCoordinator.releaseByNativeTab(
        closedSessionId,
        tabId,
        parseSidebarPreviewIdFromAddress(contentId),
      )
    },
    onNativeOpenTabsSync: (openTabs) => {
      previewCoordinator.reconcileNativeOpenTabs(openTabs, parseSidebarPreviewIdFromAddress)
    },
  })

  ctx.effect(() => {
    const releaseStyles = installUiStyles()
    ctx.logger?.info?.(`[better-message-display] client mounted fingerprint=${BUILD_FINGERPRINT}`)
    return () => {
      try {
        previewCoordinator.disposeAll((tabId, carrier, previewId) => {
          services.closePreviewHandle(tabId, carrier, previewId)
        })
      } finally {
        preferences.dispose()
        releaseStyles()
      }
      ctx.logger?.info?.(`[better-message-display] client disposed fingerprint=${BUILD_FINGERPRINT}`)
    }
  }, 'better-message-display: client lifecycle')

  if (!ctx.slots) return

  // 1. Register additive Markdown fence renderers
  ctx.slots.inject('conversation.chat.markdown.fence', () => {
    const disposers: Array<(() => void) | undefined> = []

    disposers.push(
      ctx.slots!.register(
        {
          name: 'conversation.chat.markdown.fence',
          key: 'mermaid',
          id: 'dsh-better-message-display/mermaid',
          inject: (sessionId: string) => ({ sessionId }),
        },
        (props: FenceLayerProps): ReactNode => provide(createElement(MermaidBlock, props)),
      ),
    )

    disposers.push(
      ctx.slots!.register(
        {
          name: 'conversation.chat.markdown.fence',
          key: 'chart',
          id: 'dsh-better-message-display/chart',
          inject: (sessionId: string) => ({ sessionId }),
        },
        (props: FenceLayerProps): ReactNode => provide(createElement(ChartBlock, props)),
      ),
    )

    disposers.push(
      ctx.slots!.register(
        {
          name: 'conversation.chat.markdown.fence',
          key: 'embed-html',
          id: 'dsh-better-message-display/embed-html',
          inject: (sessionId: string) => ({
            sessionId,
            sessionServices: services.forSession(sessionId),
            previewCoordinator,
          }),
        },
        (props: FenceLayerProps): ReactNode => provide(createElement(EmbedHtmlBlock, props)),
      ),
    )

    disposers.push(
      ctx.slots!.register(
        {
          name: 'conversation.chat.markdown.fence',
          key: 'code-comment',
          id: 'dsh-better-message-display/code-comment',
          inject: (sessionId: string) => ({
            sessionId,
            sessionServices: services.forSession(sessionId),
          }),
        },
        (props: FenceLayerProps): ReactNode => provide(createElement(CodeCommentBlock, props)),
      ),
    )

    disposers.push(
      ctx.slots!.register(
        {
          name: 'conversation.chat.markdown.fence',
          key: 'followups',
          id: 'dsh-better-message-display/followups',
          inject: (sessionId: string) => ({ sessionId }),
        },
        (props: FenceLayerProps): ReactNode => provide(createElement(FollowupsBlock, props)),
      ),
    )

    disposers.push(
      ctx.slots!.register(
        {
          name: 'conversation.chat.markdown.fence',
          key: 'callout',
          id: 'dsh-better-message-display/callout',
          inject: (sessionId: string) => ({ sessionId }),
        },
        (props: FenceLayerProps): ReactNode => provide(createElement(CalloutBlock, props)),
      ),
    )

    disposers.push(
      ctx.slots!.register(
        {
          name: 'conversation.chat.markdown.fence',
          key: 'details',
          id: 'dsh-better-message-display/details',
          inject: (sessionId: string) => ({ sessionId }),
        },
        (props: FenceLayerProps): ReactNode => provide(createElement(DetailsBlock, props)),
      ),
    )

    return () => {
      for (const dispose of disposers) {
        if (typeof dispose === 'function') dispose()
      }
    }
  })

  // 2. Optional settings page: isolated so missing settings UI never blocks chat fences.
  ctx.slots.inject('settings.section', () => {
    const disposeSettings = ctx.slots!.register(
      {
        name: 'settings.section',
        id: SETTINGS_SECTION_ID,
        label: () => translations.snapshot()('settings'),
        order: 900,
      },
      (props: SettingsSectionProps): ReactNode =>
        provide(createElement(SettingsSection, { ...props, services })),
    )

    return () => {
      if (typeof disposeSettings === 'function') disposeSettings()
    }
  })

  // 3. Optional right-sidebar preview tab: independently scoped so missing sidebar never blocks chat fences.
  ctx.inject(['sidebarRightTabs'], (scope) => {
    const tabs = scope.sidebarRightTabs
    if (!tabs || !scope.slots) return

    const disposeTabDef = tabs.register({
      id: SIDEBAR_PREVIEW_TAB_ID,
      kind: SIDEBAR_PREVIEW_TAB_KIND,
      keepMounted: true,
      priority: 'extension',
      // Declaring resource patterns keeps this transient preview tab out of page inventories
      // (such as dsh-better-sidebar's Side card page grid) while matching openResource addresses.
      patterns: [`${SIDEBAR_PREVIEW_RESOURCE_PREFIX}**`],
      title: (address) => {
        const previewId = parseSidebarPreviewIdFromAddress(address)
        const entry = previewCoordinator.getByPreviewId(previewId)
        return entry ? entry.title || translations.snapshot()('widget') : translations.snapshot()('preview')
      },
    })

    const disposeBodySlot = scope.slots.inject('sidebar.right.pane.tab', () => {
      const dispose = scope.slots!.register(
        {
          name: 'sidebar.right.pane.tab',
          key: SIDEBAR_PREVIEW_TAB_ID,
          inject: (sessionId: string) => ({ sessionId }),
        },
        (props: SidebarRightTabSlotProps): ReactNode =>
          provide(createElement(SidebarPreviewTabBody, {
            ...props,
            coordinator: previewCoordinator,
            services,
          })),
      )
      return () => {
        if (typeof dispose === 'function') dispose()
      }
    })

    const disposeTitleSlot = scope.slots.inject('sidebar.right.pane.tab.title', () => {
      const dispose = scope.slots!.register(
        {
          name: 'sidebar.right.pane.tab.title',
          key: SIDEBAR_PREVIEW_TAB_ID,
        },
        (props: SidebarRightTabSlotProps): ReactNode =>
          provide(createElement(SidebarPreviewTabTitle, {
            useTabInfo: props.useTabInfo,
            coordinator: previewCoordinator,
          })),
      )
      return () => {
        if (typeof dispose === 'function') dispose()
      }
    })

    return () => {
      if (typeof disposeTitleSlot === 'function') disposeTitleSlot()
      if (typeof disposeBodySlot === 'function') disposeBodySlot()
      if (typeof disposeTabDef === 'function') disposeTabDef()
    }
  })

  // 4. Optional dsh-better-sidebar bottom-workbench / fallback tab (hidden + bottomOnly: zero Side card clutter).
  ctx.inject(['betterSidebar'], (scope) => {
    const bs = scope.betterSidebar
    if (!bs || typeof bs.registerTab !== 'function') return

    const disposeBottomTab = bs.registerTab({
      id: SIDEBAR_PREVIEW_BOTTOM_TAB_TYPE,
      title: () => translations.snapshot()('preview'),
      hidden: true,
      bottomOnly: true,
      dedupeKey: (tab) => {
        const meta = tab.meta as { previewId?: unknown } | undefined
        return typeof meta?.previewId === 'string' && meta.previewId.length > 0
          ? meta.previewId
          : tab.id
      },
      onClose: (tab) => {
        const meta = tab.meta as { previewId?: unknown } | undefined
        if (typeof meta?.previewId === 'string' && meta.previewId.length > 0) {
          previewCoordinator.releaseByPreviewId(meta.previewId)
        }
      },
      component: (props) =>
        provide(createElement(BetterSidebarPreviewTabBody, {
          ...props,
          coordinator: previewCoordinator,
          services,
        })),
    })

    return () => {
      if (typeof disposeBottomTab === 'function') disposeBottomTab()
    }
  })
}
