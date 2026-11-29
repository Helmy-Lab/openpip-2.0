import { describe, it, expect } from 'vitest'
import type { Interaction } from '../../types/api'
import { scoreBreakdown } from './scoreBreakdown'

const ix = (id: number, score: number | null, cat = 'Published', order = 1) =>
  ({ interaction_id: id, score, interaction_category_array: { highest_category_status: cat, highest_order: order } }) as Interaction

describe('scoreBreakdown', () => {
  const candidates = [ix(1, 0.1), ix(2, null), ix(3, 0.3, 'Verified', 3), ix(4, 0.8), ix(5, 1), ix(6, 0.6)]

  it('splits each score range into shown and hidden by the minimum score', () => {
    const { bins } = scoreBreakdown(candidates, new Set([3, 4, 5, 6]), 0.25)
    expect(bins.map((b) => [b.shown, b.hidden])).toEqual([[0, 2], [1, 0], [1, 0], [2, 0]])
  })

  it('puts 1.00 in the top range and a missing score in the bottom one', () => {
    const { bins } = scoreBreakdown([ix(1, 1), ix(2, null)], new Set([1, 2]), 0)
    expect(bins[3].shown).toBe(1)
    expect(bins[0].shown).toBe(1)
  })

  it('counts an interaction hidden for another reason in neither column', () => {
    const { bins } = scoreBreakdown([ix(1, 0.9)], new Set(), 0.5)
    expect(bins[3]).toMatchObject({ shown: 0, hidden: 0 })
  })

  it('gives the category mix of shown interactions in category order', () => {
    const { categories } = scoreBreakdown(candidates, new Set([3, 4, 5, 6]), 0.25)
    expect(categories).toEqual([
      { name: 'Published', order: 1, count: 3, share: 0.75 },
      { name: 'Verified', order: 3, count: 1, share: 0.25 },
    ])
  })
})
