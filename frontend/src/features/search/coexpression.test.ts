import { describe, it, expect } from 'vitest'
import type { Protein } from '../../types/api'
import { coexpression } from './coexpression'
import { TISSUE_THRESHOLD } from './filterInteractions'

const p = (tissues: Record<string, string>) => ({ protein_id: 1, tissue_expression_array: tissues }) as unknown as Protein
const hi = String(TISSUE_THRESHOLD + 1)
const lo = String(TISSUE_THRESHOLD - 1)

describe('coexpression', () => {
  it('counts tissues where both pass the tissue filter, out of tissues with data for both', () => {
    const a = p({ liver: hi, lung: hi, heart: lo, spleen: hi, skin: hi })
    const b = p({ liver: hi, lung: lo, heart: hi, spleen: lo, testis: hi })
    expect(coexpression(a, b)).toEqual({
      together: ['liver'],
      onlyA: ['lung', 'spleen'],
      onlyB: ['heart'],
      withData: 4,
    })
  })

  it('uses the filter threshold itself, inclusive, and ignores unparsable values', () => {
    const a = p({ liver: String(TISSUE_THRESHOLD), lung: 'n/a' })
    expect(coexpression(a, p({ liver: `${TISSUE_THRESHOLD}\r`, lung: hi }))).toMatchObject({ together: ['liver'], withData: 1 })
  })

  it('is null when no tissue has data for both', () => {
    expect(coexpression(p({ liver: hi }), p({}))).toBeNull()
  })
})
