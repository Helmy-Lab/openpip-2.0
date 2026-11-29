import { describe, it, expect } from 'vitest'
import { specificityCategory, tissueSystem, OTHER_SYSTEM, TISSUE_SYSTEMS, TISSUE_LABELS } from './tissues'

describe('specificityCategory (Human Protein Atlas rules)', () => {
  it('is not detected when every tissue is below 1', () => {
    expect(specificityCategory({ liver: 0.9, lung: 0 })).toEqual({ category: 'notDetected', tissues: [] })
  })

  it('is tissue enriched at four-fold over the next tissue, inclusive', () => {
    expect(specificityCategory({ liver: 40, lung: 10, skin: 1 })).toEqual({ category: 'tissueEnriched', tissues: ['liver'] })
    expect(specificityCategory({ liver: 39, lung: 10, skin: 1 })?.category).not.toBe('tissueEnriched')
  })

  it('is group enriched when 2–5 detected tissues average four-fold over the rest', () => {
    expect(specificityCategory({ testis: 50, ovary: 30, liver: 9, lung: 8 })).toEqual({
      category: 'groupEnriched',
      tissues: ['testis', 'ovary'],
    })
  })

  it('does not count a group that includes an undetected tissue', () => {
    expect(specificityCategory({ a: 2, b: 0.5, c: 0.1, d: 0.1 })?.category).toBe('tissueEnriched')
    expect(specificityCategory({ a: 1.2, b: 0.9, c: 0.2 })?.category).not.toBe('groupEnriched')
  })

  it('is tissue enhanced when a tissue is four-fold over the mean of all', () => {
    // Liver is over four times the mean (5.05) but not four-fold over the next
    // tissue, and no top group is four-fold over the rest.
    const values: Record<string, number> = { liver: 40, lung: 15, skin: 12, gut: 10, brain: 9, heart: 8 }
    for (let i = 0; i < 14; i++) values[`t${i}`] = 0.5
    expect(specificityCategory(values)).toEqual({ category: 'tissueEnhanced', tissues: ['liver'] })
  })

  it('has low tissue specificity when expressed evenly', () => {
    expect(specificityCategory({ liver: 10, lung: 9, skin: 8, gut: 7 })).toEqual({ category: 'lowSpecificity', tissues: [] })
  })

  it('has no category without values', () => {
    expect(specificityCategory({})).toBeNull()
  })
})

describe('tissueSystem', () => {
  it('files every labelled tissue under one system, and unknown ones under Other', () => {
    for (const key of Object.keys(TISSUE_LABELS)) expect(tissueSystem(key)).not.toBe(OTHER_SYSTEM)
    const all = TISSUE_SYSTEMS.flatMap((g) => g.tissues)
    expect(new Set(all).size).toBe(all.length)
    expect(tissueSystem('cornea')).toBe(OTHER_SYSTEM)
  })
})
