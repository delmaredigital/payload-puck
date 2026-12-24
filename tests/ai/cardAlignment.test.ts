import { expect, it } from 'vitest'
import { comprehensiveComponentAiConfig } from '../../src/ai/presets/index.js'

it('does not tell AI to give Cards an alignment, which would keep them from filling their column', () => {
  const { instructions } = (comprehensiveComponentAiConfig.Card!.fields!.alignment as { ai: { instructions: string } }).ai
  expect(instructions).toMatch(/^Leave unset/)
  expect(instructions).not.toMatch(/usually 'left'/i)
})
