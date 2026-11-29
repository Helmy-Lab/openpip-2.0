import type { Protein, Interaction } from '../../../types/api'
import type { HeightMode } from '../searchStore'
import { tissueValue, expressionNodeSize } from './cytoscapeElements'

/**
 * The 3D view's geometry, in world units. Nothing here knows about three.js,
 * so the placement rules are plain functions with plain tests.
 *
 * Distance from the centre encodes score on a fixed 0–1 scale, so moving the
 * minimum-score slider removes links without moving a single node.
 */

/** Radius of the 1.00 ring. */
export const R0 = 40
/** Distance from the 1.00 ring out to the 0.00 ring. */
export const SPAN = 240
/** How far outside the 0.00 ring proteins with no link to the centre sit. */
export const OUTSIDE = 24
/** Each further protein parked at the same angle steps out this much more. */
export const OUTSIDE_STEP = 14
/** Height of ±10 specificity, or of the highest expression in the result. */
export const H = 110
/** The confidence rings drawn on the plane. */
export const RING_SCORES = [1, 0.75, 0.5, 0.25, 0] as const

const GOLDEN_ANGLE = Math.PI * (3 - Math.sqrt(5))

/** Radius for a score. A missing score counts as 0, as the 2D filter treats it. */
export function radiusForScore(score: number | null | undefined): number {
  const s = Math.min(1, Math.max(0, score ?? 0))
  return R0 + (1 - s) * SPAN
}

export interface PlanarPosition {
  x: number
  z: number
  angle: number
  radius: number
  /** False for proteins with no direct link to the centre. */
  linked: boolean
}

const byGene = (a: Protein, b: Protein) =>
  (a.protein_gene_name || '').localeCompare(b.protein_gene_name || '') || a.protein_id - b.protein_id

function polar(angle: number, radius: number, linked: boolean): PlanarPosition {
  return { x: Math.cos(angle) * radius, z: Math.sin(angle) * radius, angle, radius, linked }
}

/**
 * Where every protein sits on the plane. Deterministic: the same result always
 * gives the same picture.
 *
 * - The centre protein sits at the origin.
 * - A protein linked to the centre sits at the radius of its best score to it,
 *   with angles handed out by the golden angle in order of score, then gene.
 * - A protein with no link to the centre sits just outside the 0.00 ring, at
 *   the angle of its strongest linked neighbour that is already placed. They
 *   are placed in passes, so a chain of them resolves outward; several at one
 *   angle step further out rather than stacking on top of each other.
 * - Anything still unplaced (no placed neighbour at all) continues the
 *   golden-angle sequence outside the 0.00 ring.
 */
export function planarLayout(
  proteins: Protein[],
  interactions: Interaction[],
  centreId: number | null
): Map<number, PlanarPosition> {
  const out = new Map<number, PlanarPosition>()
  const present = new Set(proteins.map((p) => p.protein_id))
  const hasCentre = centreId !== null && present.has(centreId)
  if (hasCentre) out.set(centreId, { x: 0, z: 0, angle: 0, radius: 0, linked: true })

  // Best score to the centre, and best score to each neighbour.
  const toCentre = new Map<number, number>()
  const neighbours = new Map<number, Map<number, number>>()
  for (const ix of interactions) {
    const a = ix.interactor_A.protein_id
    const b = ix.interactor_B.protein_id
    if (a === b || !present.has(a) || !present.has(b)) continue
    const score = ix.score ?? 0
    for (const [x, y] of [[a, b], [b, a]]) {
      const m = neighbours.get(x) ?? new Map<number, number>()
      m.set(y, Math.max(m.get(y) ?? -1, score))
      neighbours.set(x, m)
    }
    if (hasCentre && (a === centreId || b === centreId)) {
      const other = a === centreId ? b : a
      toCentre.set(other, Math.max(toCentre.get(other) ?? -1, score))
    }
  }

  const linked = proteins
    .filter((p) => toCentre.has(p.protein_id))
    .sort((a, b) => toCentre.get(b.protein_id)! - toCentre.get(a.protein_id)! || byGene(a, b))
  let step = 0
  for (const p of linked) {
    out.set(p.protein_id, polar(step * GOLDEN_ANGLE, radiusForScore(toCentre.get(p.protein_id)), true))
    step++
  }

  const outer = R0 + SPAN + OUTSIDE
  const parked = new Map<number, number>() // anchor protein id → how many parked at it
  let pending = proteins.filter((p) => !out.has(p.protein_id)).sort(byGene)
  while (pending.length) {
    const placedThisPass: Protein[] = []
    for (const p of pending) {
      let anchor: number | null = null
      let best = -Infinity
      for (const [n, score] of neighbours.get(p.protein_id) ?? []) {
        const pos = out.get(n)
        // The centre has no angle of its own to lend.
        if (!pos || pos.radius === 0) continue
        if (score > best || (score === best && anchor !== null && n < anchor)) {
          best = score
          anchor = n
        }
      }
      if (anchor === null) continue
      const k = parked.get(anchor) ?? 0
      parked.set(anchor, k + 1)
      const anchorPos = out.get(anchor)!
      const base = Math.max(outer, anchorPos.radius + OUTSIDE)
      out.set(p.protein_id, polar(anchorPos.angle, base + k * OUTSIDE_STEP, false))
      placedThisPass.push(p)
    }
    if (!placedThisPass.length) break
    const done = new Set(placedThisPass)
    pending = pending.filter((p) => !done.has(p))
  }
  for (const p of pending) {
    out.set(p.protein_id, polar(step * GOLDEN_ANGLE, outer, false))
    step++
  }
  return out
}

/** The centre protein: the chosen one if it is shown, else the first query shown. */
export function resolveCentre(
  proteins: Protein[],
  queryProteinIds: number[],
  chosen: number | null
): number | null {
  const present = new Set(proteins.map((p) => p.protein_id))
  if (chosen !== null && present.has(chosen)) return chosen
  return queryProteinIds.find((id) => present.has(id)) ?? null
}

/**
 * The highest expression value across the tissues, the same value
 * expressionNodeSize sizes the 2D node by (it is that size / 3).
 */
export function expressionValue(protein: Protein, tissues: string[]): number | null {
  const size = expressionNodeSize(protein, tissues)
  return size === null ? null : size / 3
}

/** The first selected tissue with a specificity value, as specificityColor uses. */
export function specificityValue(protein: Protein, tissues: string[]): number | null {
  for (const t of tissues) {
    const v = tissueValue(protein.tissue_specificity_array, t)
    if (v !== null) return v
  }
  return null
}

export interface HeightScale {
  mode: Exclude<HeightMode, 'off'>
  /** The tissue named in the axis title. */
  tissue: string
  /** The value the top of the axis stands for. */
  max: number
  /** The value the bottom of the axis stands for (0 for expression). */
  min: number
}

/**
 * How height maps for this result, or null when nothing is lifted: height Off,
 * no tissue picked, or (for expression) no protein with a value.
 */
export function heightScale(
  proteins: Protein[],
  mode: HeightMode,
  tissues: string[]
): HeightScale | null {
  if (mode === 'off' || tissues.length === 0) return null
  if (mode === 'specificity') return { mode, tissue: tissues[0], min: -10, max: 10 }
  let max = 0
  for (const p of proteins) max = Math.max(max, expressionValue(p, tissues) ?? 0)
  return max > 0 ? { mode, tissue: tissues[0], min: 0, max } : null
}

/**
 * A protein's height in world units, or null to stay on the plane.
 * Specificity maps −10…10 linearly onto −H…+H, so nodes can sit below the
 * plane; expression maps 0…max onto 0…H.
 */
export function heightFor(protein: Protein, scale: HeightScale | null, tissues: string[]): number | null {
  if (!scale) return null
  if (scale.mode === 'specificity') {
    const v = specificityValue(protein, tissues)
    return v === null ? null : (Math.min(10, Math.max(-10, v)) / 10) * H
  }
  const v = expressionValue(protein, tissues)
  return v === null ? null : (v / scale.max) * H
}

/** A "nice" step (1, 2 or 5 × 10ⁿ) giving about `count` ticks up to max. */
function niceStep(max: number, count: number): number {
  const raw = max / count
  const mag = 10 ** Math.floor(Math.log10(raw))
  const n = raw / mag
  return (n <= 1 ? 1 : n <= 2 ? 2 : n <= 5 ? 5 : 10) * mag
}

/** Axis ticks as { value, y }: ±5 and ±10 for specificity, a nice scale for expression. */
export function axisTicks(scale: HeightScale): { value: number; y: number }[] {
  if (scale.mode === 'specificity') {
    return [-10, -5, 5, 10].map((value) => ({ value, y: (value / 10) * H }))
  }
  const step = niceStep(scale.max, 4)
  const ticks: { value: number; y: number }[] = []
  for (let v = step; v <= scale.max + 1e-9; v += step) {
    ticks.push({ value: Number(v.toPrecision(6)), y: (v / scale.max) * H })
  }
  return ticks
}
