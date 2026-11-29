import { describe, it, expect } from 'vitest'
import type { CaResidue } from './three/mmcifCa'
import { residueTable, binResidues, rangeStats, contactsOf, parsePae, paeBoxMean } from './residues'
import { plddtBand } from './alphafold'

const r = (seq: number, b: number, x = seq * 3.8, chain = 'A'): CaResidue => ({ chain, seq, x, y: 0, z: 0, b })

describe('residue tracks', () => {
  it('takes the first chain, in sequence order', () => {
    expect(residueTable([[r(2, 1), r(1, 1)], [r(1, 5, 0, 'B')]]).map((x) => x.seq)).toEqual([1, 2])
  })

  it('bins long proteins by mean pLDDT, one bar per residue otherwise', () => {
    const rs = [r(1, 90), r(2, 70), r(3, 50), r(4, 30), r(5, 10)]
    expect(binResidues(rs, 10)).toHaveLength(5)
    expect(binResidues(rs, 2)).toEqual([
      { start: 1, end: 3, mean: 70 },
      { start: 4, end: 5, mean: 20 },
    ])
  })

  it('summarises a range: count, mean, min and max pLDDT', () => {
    const rs = [r(1, 90), r(2, 70), r(3, 50)]
    expect(rangeStats(rs, 2, 3)).toEqual({ count: 2, mean: 60, min: 50, max: 70 })
    expect(rangeStats(rs, 8, 9)).toBeNull()
  })

  it('uses the AlphaFold bands: > 90, 70–90, 50–70, < 50', () => {
    expect([91, 90, 71, 70, 51, 50].map((v) => plddtBand(v).key)).toEqual([
      'veryHigh', 'confident', 'confident', 'low', 'low', 'veryLow',
    ])
  })
})

describe('contactsOf', () => {
  it('lists residues with Cα within 8 Å and at least three positions away', () => {
    // A hairpin: residue 1 folds back next to 6; 2 is close but adjacent.
    const rs = [r(1, 0, 0), r(2, 0, 3.8), r(3, 0, 7.6), r(4, 0, 30), r(5, 0, 8.1), r(6, 0, 4)]
    expect(contactsOf(rs, 1)).toEqual([6])
    expect(contactsOf(rs, 99)).toEqual([])
  })
})

describe('PAE', () => {
  const doc = [{ predicted_aligned_error: [[0, 2, 4], [6, 0, 8], [10, 12, 0]], max_predicted_aligned_error: 31.75 }]

  it('reads the AlphaFold DB file, rows aligned, columns scored', () => {
    const pae = parsePae(doc)!
    expect(pae.n).toBe(3)
    expect(pae.max).toBe(31.75)
    expect(pae.values[1 * 3 + 2]).toBe(8)
  })

  it('averages a box of aligned × scored residues', () => {
    expect(paeBoxMean(parsePae(doc)!, 2, 3, 1, 2)).toBe((6 + 0 + 10 + 12) / 4)
  })

  it('rejects anything that is not a square matrix', () => {
    expect(parsePae({})).toBeNull()
    expect(parsePae([{ predicted_aligned_error: [[1, 2], [3]] }])).toBeNull()
  })
})
