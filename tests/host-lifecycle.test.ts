import { describe, expect, it } from 'vitest'
import {
  apply,
  PROMPT_HINT,
  PROMPT_SECTION_NAME,
  PROMPT_SECTION_ORDER,
  SKILL_CONTENT,
  SKILL_DESCRIPTION,
  SKILL_NAME,
} from '../src/index.ts'
import type { DshCordisContext, PromptSectionInput, SkillRegistrationInput } from '../src/types/dsh.d.ts'

interface Harness {
  ctx: DshCordisContext
  promptSections: Map<string, PromptSectionInput>
  skills: Map<string, SkillRegistrationInput>
  disposeAll: () => void
}

function createHarness(opts: { hasPrompt?: boolean; hasSkills?: boolean } = {}): Harness {
  const { hasPrompt = true, hasSkills = true } = opts
  const promptSections = new Map<string, PromptSectionInput>()
  const skills = new Map<string, SkillRegistrationInput>()
  const disposers: Array<() => void> = []

  const makeCtx = (): DshCordisContext => {
    const ctx: DshCordisContext = {
      effect(cb) {
        const d = cb()
        if (typeof d === 'function') disposers.push(d)
        return () => {
          if (typeof d === 'function') d()
        }
      },
      inject(deps, cb) {
        const hasAll = deps.every((dep) => {
          if (dep === 'systemPrompt') return hasPrompt
          if (dep === 'skills') return hasSkills
          return false
        })
        if (!hasAll) return () => {}
        const d = cb(ctx)
        if (typeof d === 'function') disposers.push(d)
        return () => {
          if (typeof d === 'function') d()
        }
      },
      systemPrompt: hasPrompt
        ? {
            section(input) {
              promptSections.set(input.name, input)
              return () => {
                promptSections.delete(input.name)
              }
            },
          }
        : undefined,
      skills: hasSkills
        ? {
            register(input) {
              skills.set(input.name, input)
              return () => {
                skills.delete(input.name)
              }
            },
          }
        : undefined,
    }
    return ctx
  }

  return {
    ctx: makeCtx(),
    promptSections,
    skills,
    disposeAll() {
      while (disposers.length > 0) {
        const fn = disposers.pop()
        fn?.()
      }
    },
  }
}

describe('Host plugin lifecycle & AGT-1 guidance hygiene', () => {
  it('registers compact prompt hint and skill, then disposes cleanly', () => {
    const h = createHarness()
    apply(h.ctx)

    expect(h.promptSections.size).toBe(1)
    const section = h.promptSections.get(PROMPT_SECTION_NAME)
    expect(section).toBeDefined()
    expect(section?.order).toBe(PROMPT_SECTION_ORDER)
    expect(section?.text).toBe(PROMPT_HINT)
    // Production guidance must never carry diagnostic markers
    expect(section?.text).not.toContain('BMD_PROMPT_MARKER')
    expect(section?.text).not.toContain('BMD_SKILL_BODY_MARKER')

    expect(h.skills.size).toBe(1)
    const skill = h.skills.get(SKILL_NAME)
    expect(skill).toBeDefined()
    expect(skill?.source).toBe('runtime')
    expect(skill?.description).toBe(SKILL_DESCRIPTION)
    expect(skill?.invocation).toEqual({ modelInvocable: true, userInvocable: true })
    expect(skill?.content).toBe(SKILL_CONTENT)
    expect(skill?.content).toContain('mermaid')
    expect(skill?.content).toContain('chart')
    expect(skill?.content).toContain('embed-html')
    expect(skill?.content).toContain('themechange')
    expect(skill?.content).toContain('https://www.gstatic.com/antigravity/web/dev/tailwindcss.min.js')
    expect(skill?.content).toContain('placement=sidebar')
    expect(skill?.content).toContain('file: demos/queue.html')
    expect(skill?.content).toContain('code-comment')
    expect(skill?.content).toContain('callout')
    expect(skill?.content).toContain('details')
    expect(skill?.content).toContain('followups')
    expect(skill?.content).not.toContain('BMD_SKILL_BODY_MARKER')

    h.disposeAll()
    expect(h.promptSections.size).toBe(0)
    expect(h.skills.size).toBe(0)
  })

  it('supports repeated ON -> OFF -> ON cycles with zero duplicate registrations', () => {
    const h = createHarness()
    for (let i = 0; i < 3; i++) {
      apply(h.ctx)
      expect(h.promptSections.size).toBe(1)
      expect(h.skills.size).toBe(1)
      h.disposeAll()
      expect(h.promptSections.size).toBe(0)
      expect(h.skills.size).toBe(0)
    }
  })

  it('degrades cleanly when systemPrompt or skills service is absent', () => {
    const noPrompt = createHarness({ hasPrompt: false, hasSkills: true })
    apply(noPrompt.ctx)
    expect(noPrompt.promptSections.size).toBe(0)
    expect(noPrompt.skills.size).toBe(1)
    noPrompt.disposeAll()

    const noSkills = createHarness({ hasPrompt: true, hasSkills: false })
    apply(noSkills.ctx)
    expect(noSkills.promptSections.size).toBe(1)
    expect(noSkills.skills.size).toBe(0)
    noSkills.disposeAll()
  })
})
