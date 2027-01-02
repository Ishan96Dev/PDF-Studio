import { describe as suite, expect, it } from 'vitest'
import { readModels } from '../../src/main/features/ai-models'
import { describe, proseOf, readPlan } from '../../src/renderer/src/features/ai/agent'
import { cellSize, coarsen } from '../../src/renderer/src/features/protect/coarsen'

const reply = (actions: unknown[]) => `I will do that.\n\`\`\`json\n${JSON.stringify({ actions })}\n\`\`\``

suite('Agent mode', () => {
  it('reads the allowed actions and shows the reply without them', () => {
    const text = reply([
      { type: 'rotate', pages: [2], degrees: 90 },
      { type: 'hide', style: 'blur', find: '[EMAIL 1]' }
    ])
    const plan = readPlan(text, 3, (v) => v.replace('[EMAIL 1]', 'jo@example.com'))!
    expect(plan.skipped).toEqual([])
    expect(plan.actions).toEqual([
      { type: 'rotate', pages: [2], degrees: 90 },
      { type: 'hide', style: 'blur', find: 'jo@example.com' }
    ])
    expect(describe(plan.actions[0])).toBe('Rotate page 2 by 90°')
    expect(proseOf(text)).toBe('I will do that.')
  })

  it('leaves out anything else, pages that are not there and a second rearrangement', () => {
    const plan = readPlan(
      reply([
        { type: 'run_command', command: 'format c:' },
        { type: 'delete_pages', pages: [9] },
        { type: 'delete_pages', pages: [1, 2, 3] },
        { type: 'delete_pages', pages: [3] },
        { type: 'reorder_pages', order: [3, 2, 1] }
      ]),
      3
    )!
    expect(plan.actions).toEqual([{ type: 'delete_pages', pages: [3] }])
    expect(plan.skipped).toHaveLength(4)
  })

  it('is nothing without a block of actions, and says so when the block is broken', () => {
    expect(readPlan('The lease ends in May [p. 1].', 2)).toBeNull()
    expect(readPlan('```json\n{"actions": [}\n```', 2)!.actions).toEqual([])
  })

  it('is offered only for models said to call tools', () => {
    const [plain, tools] = readModels('openrouter', {
      data: [{ id: 'a/plain' }, { id: 'b/tools', supported_parameters: ['tools'] }]
    })
    expect(plain.agent).toBeUndefined()
    expect(tools.agent).toBe(true)
    expect(readModels('ollama', { models: [{ name: 'm', capabilities: ['completion', 'tools'] }] })[0].agent).toBe(true)
  })
})

suite('blur and pixelate', () => {
  it('average each cell, so that what was drawn in it is gone', () => {
    // Black and white stripes one pixel wide.
    const pixels = new Uint8ClampedArray(8 * 4 * 4).map((_, i) => (Math.floor(i / 4) % 2 ? 255 : 0))
    coarsen(pixels, 8, 4, 4, () => 0.5)
    for (let i = 0; i < pixels.length; i += 4) expect([...pixels.slice(i, i + 4)]).toEqual([128, 128, 128, 255])
  })

  it('use larger cells for more strength', () => {
    const [light, medium, strong] = (['light', 'medium', 'strong'] as const).map((s) => cellSize(40, 2.78, s))
    expect(light).toBeLessThan(medium)
    expect(medium).toBeLessThan(strong)
  })
})
