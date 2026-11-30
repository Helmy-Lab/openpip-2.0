import { describe, it, expect } from 'vitest'
import type { Protein, Interaction } from '../../../types/api'
import { emphasisFor } from './emphasis'

const p = (id: number, gene: string) => ({ protein_id: id, protein_gene_name: gene }) as Protein
const ix = (id: number, a: number, b: number) =>
  ({ interaction_id: id, interactor_A: { protein_id: a }, interactor_B: { protein_id: b } }) as Interaction

const proteins = [p(1, 'BAD'), p(2, 'BCL2'), p(3, 'AKT1'), p(4, 'TP53')]
const interactions = [ix(10, 1, 2), ix(11, 2, 3), ix(12, 3, 4)]

describe('emphasisFor (the 2D highlight rules)', () => {
  it('lights everything with nothing hovered or highlighted', () => {
    expect(emphasisFor(null, null, proteins, interactions)).toEqual({ nodes: null, edges: null })
  })

  it('lights a hovered node and its neighbourhood, over any highlight', () => {
    const e = emphasisFor({ term: 'x', genes: ['TP53'] }, 2, proteins, interactions)
    expect([...e.nodes!].sort()).toEqual([1, 2, 3])
    expect([...e.edges!].sort()).toEqual([10, 11])
  })

  it('lights a term’s genes and the edges among them', () => {
    const e = emphasisFor({ term: 'x', genes: ['BCL2', 'AKT1', 'NOPE'] }, null, proteins, interactions)
    expect([...e.nodes!].sort()).toEqual([2, 3])
    expect([...e.edges!]).toEqual([11])
  })

  it('lights exactly the given interactions and both their ends', () => {
    const e = emphasisFor({ term: 'i12', genes: [], interactionIds: [12] }, null, proteins, interactions)
    expect([...e.nodes!].sort()).toEqual([3, 4])
    expect([...e.edges!]).toEqual([12])
  })
})
