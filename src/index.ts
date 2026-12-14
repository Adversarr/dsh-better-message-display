import type { DshCordisContext } from './types/dsh.d.ts'
import {
  PROMPT_HINT,
  PROMPT_SECTION_NAME,
  PROMPT_SECTION_ORDER,
  SKILL_CONTENT,
  SKILL_DESCRIPTION,
  SKILL_NAME,
} from './guidance.ts'

declare const __BMD_BUILD_FINGERPRINT__: string

export const name = 'dsh-better-message-display'

export const BUILD_FINGERPRINT =
  typeof __BMD_BUILD_FINGERPRINT__ === 'string' ? __BMD_BUILD_FINGERPRINT__ : 'dev-unbuilt'

export {
  PROMPT_HINT,
  PROMPT_SECTION_NAME,
  PROMPT_SECTION_ORDER,
  SKILL_CONTENT,
  SKILL_DESCRIPTION,
  SKILL_NAME,
}

export function apply(ctx: DshCordisContext): void {
  const log = (msg: string) => {
    if (ctx.logger?.info) ctx.logger.info(`[better-message-display] ${msg}`)
  }

  ctx.effect(() => {
    log(`host active fingerprint=${BUILD_FINGERPRINT}`)
    return () => {
      log(`host disposed fingerprint=${BUILD_FINGERPRINT}`)
    }
  }, 'better-message-display: host lifecycle')

  // Scoped inject so client activation is never blocked if a host service restarts or is absent
  ctx.inject(['systemPrompt'], (c) => {
    if (!c.systemPrompt) return
    const disposeSection = c.systemPrompt.section({
      name: PROMPT_SECTION_NAME,
      order: PROMPT_SECTION_ORDER,
      text: PROMPT_HINT,
    })
    c.effect(() => {
      return () => {
        if (typeof disposeSection === 'function') disposeSection()
      }
    }, 'better-message-display: prompt hint')
  })

  ctx.inject(['skills'], (c) => {
    if (!c.skills) return
    const disposeSkill = c.skills.register({
      name: SKILL_NAME,
      description: SKILL_DESCRIPTION,
      source: 'runtime',
      invocation: { modelInvocable: true, userInvocable: true },
      content: SKILL_CONTENT,
    })
    c.effect(() => {
      return () => {
        if (typeof disposeSkill === 'function') disposeSkill()
      }
    }, 'better-message-display: runtime skill')
  })
}
