import { describe, it, expect } from 'vitest'
import type { Protein, Interaction } from '../../../types/api'
import {
  R0,
  SPAN,
  OUTSIDE,
  H,
  radiusForScore,
  planarLayout,
  resolveCentre,
  heightScale,
  heightFor,
  axisTicks,
} from './orbitLayout'

function protein(id: number, gene: string, extra: Partial<Protein> = {}): Protein {
  return {
    protein_id: id,
    protein_gene_name: gene,
    protein_uniprot_id: `P${id}`,
    protein_ensembl_id: '',
    protein_entrez_id: '',
    protein_protein_name: '',
    protein_description: '',
    protein_sequence: '',
    number_of_interactions_in_database: 0,
    annotation_array: {},
    tissue_expression_array: {},
    subcellular_location_expression_array: {},
    ...extra,
  }
}

function link(id: number, a: number, b: number, score: number | null): Interaction {
  const end = (pid: number) => ({ protein_id: pid, protein_uniprot_id: '', protein_gene_name: '', protein_ensembl_id: '' })
  return {
    interaction_id: id,
    interactor_A: end(a),
    interactor_B: end(b),
    score,
    annotation_array: {},
    experiment_array: [],
    dataset_array: [],
    interaction_category_array: { highest_category_status: 'Published', highest_order: 1, interaction_category_array: [] },
  } as Interaction
}

describe('radiusForScore', () => {
  it('puts 1.00 on the inner ring and 0.00 on the outer one', () => {
    expect(radiusForScore(1)).toBe(R0)
    expect(radiusForScore(0)).toBe(R0 + SPAN)
    expect(radiusForScore(0.5)).toBe(R0 + SPAN / 2)
  })

  it('treats a missing score as 0, as the 2D filter does', () => {
    expect(radiusForScore(null)).toBe(R0 + SPAN)
    expect(radiusForScore(undefined)).toBe(R0 + SPAN)
  })
})

describe('planarLayout', () => {
  const proteins = [protein(1, 'Q'), protein(2, 'B'), protein(3, 'A'), protein(4, 'C')]
  const interactions = [link(10, 1, 2, 0.9), link(11, 1, 3, 0.9), link(12, 4, 1, 0.2)]

  it('centres the query and places partners by score', () => {
    const pos = planarLayout(proteins, interactions, 1)
    expect(pos.get(1)).toMatchObject({ x: 0, z: 0, radius: 0 })
    expect(pos.get(2)!.radius).toBeCloseTo(radiusForScore(0.9))
    expect(pos.get(4)!.radius).toBeCloseTo(radiusForScore(0.2))
  })

  it('hands out angles by score, then gene name, and gives the same picture every time', () => {
    const a = planarLayout(proteins, interactions, 1)
    const b = planarLayout([...proteins].reverse(), [...interactions].reverse(), 1)
    // A sorts before B at the same score, so A takes the first angle.
    expect(a.get(3)!.angle).toBe(0)
    expect(a.get(2)!.angle).toBeGreaterThan(0)
    for (const id of [1, 2, 3, 4]) expect(b.get(id)).toEqual(a.get(id))
  })

  it('is laid out from the whole result, so filtering cannot move a node', () => {
    // Scene3D always lays out the full loaded result and draws the filtered
    // part of it; laying out only what is left would re-deal the angles.
    const all = planarLayout(proteins, interactions, 1)
    const filteredOnly = planarLayout([proteins[0], proteins[1], proteins[3]], [interactions[0], interactions[2]], 1)
    expect(filteredOnly.get(2)).not.toEqual(all.get(2))
  })

  it('parks a protein with no link to the centre outside the 0.00 ring at its strongest neighbour', () => {
    const ps = [...proteins, protein(5, 'D')]
    const ixs = [...interactions, link(13, 5, 2, 0.3), link(14, 5, 4, 0.8)]
    const pos = planarLayout(ps, ixs, 1)
    const d = pos.get(5)!
    expect(d.linked).toBe(false)
    expect(d.angle).toBe(pos.get(4)!.angle)
    expect(d.radius).toBeGreaterThanOrEqual(R0 + SPAN + OUTSIDE)
  })

  it('resolves a chain of unlinked proteins and steps apart ones sharing an anchor', () => {
    const ps = [protein(1, 'Q'), protein(2, 'A'), protein(3, 'X'), protein(4, 'Y'), protein(5, 'Z')]
    const ixs = [link(1, 1, 2, 1), link(2, 2, 3, 0.5), link(3, 3, 4, 0.5), link(4, 2, 5, 0.5)]
    const pos = planarLayout(ps, ixs, 1)
    expect(pos.get(4)!.angle).toBe(pos.get(3)!.angle)
    expect(pos.get(4)!.radius).toBeGreaterThan(pos.get(3)!.radius)
    expect(pos.get(5)!.radius).not.toBe(pos.get(3)!.radius)
  })

  it('places proteins with no placed neighbour on the golden-angle sequence', () => {
    const ps = [protein(1, 'Q'), protein(2, 'A'), protein(3, 'X'), protein(4, 'Y')]
    const pos = planarLayout(ps, [link(1, 1, 2, 1), link(2, 3, 4, 0.5)], 1)
    expect(pos.get(3)!.linked).toBe(false)
    expect(pos.get(3)!.angle).not.toBe(pos.get(4)!.angle)
  })
})

describe('resolveCentre', () => {
  const ps = [protein(1, 'A'), protein(2, 'B')]
  it('uses the chosen query when shown, else the first query shown', () => {
    expect(resolveCentre(ps, [1, 2], 2)).toBe(2)
    expect(resolveCentre(ps, [9, 2, 1], null)).toBe(2)
    expect(resolveCentre(ps, [9], 7)).toBeNull()
  })
})

describe('height', () => {
  const liver = (spec: string | undefined, expr: string | undefined) =>
    protein(1, 'A', {
      tissue_specificity_array: spec === undefined ? {} : { liver: spec },
      tissue_expression_array: expr === undefined ? {} : { liver: expr },
    })

  it('is off with height Off or no tissue picked, with no axis', () => {
    expect(heightScale([liver('5', '5')], 'off', ['liver'])).toBeNull()
    expect(heightScale([liver('5', '5')], 'specificity', [])).toBeNull()
    expect(heightFor(liver('5', '5'), null, ['liver'])).toBeNull()
  })

  it('maps specificity −10…10 onto −H…+H, below the plane for negatives', () => {
    const scale = heightScale([liver('-5', undefined)], 'specificity', ['liver'])
    expect(heightFor(liver('-5', undefined), scale, ['liver'])).toBe(-H / 2)
    expect(heightFor(liver('10', undefined), scale, ['liver'])).toBe(H)
    expect(heightFor(liver(undefined, undefined), scale, ['liver'])).toBeNull()
  })

  it('maps expression 0…max-in-result onto 0…H', () => {
    const ps = [liver(undefined, '20'), protein(2, 'B', { tissue_expression_array: { liver: '5' } })]
    const scale = heightScale(ps, 'expression', ['liver'])
    expect(scale).toMatchObject({ max: 20, min: 0 })
    expect(heightFor(ps[0], scale, ['liver'])).toBe(H)
    expect(heightFor(ps[1], scale, ['liver'])).toBe(H / 4)
    expect(heightFor(protein(3, 'C'), scale, ['liver'])).toBeNull()
  })

  it('has no expression scale when nothing has a value', () => {
    expect(heightScale([protein(1, 'A')], 'expression', ['liver'])).toBeNull()
  })

  it('ticks ±5 and ±10 for specificity and a nice scale for expression', () => {
    expect(axisTicks({ mode: 'specificity', tissue: 'liver', min: -10, max: 10 }).map((t) => t.value)).toEqual([-10, -5, 5, 10])
    expect(axisTicks({ mode: 'expression', tissue: 'liver', min: 0, max: 20 }).map((t) => t.value)).toEqual([5, 10, 15, 20])
  })
})
