import type { Protein } from '../../types/api'
import { passesTossueFilter } from './filterInteractions'

export interface Coexpression {
  /** Tissues where both proteins count as expressed. */
  together: string[]
  /** Tissues where only the first, or only the second, is expressed. */
  onlyA: string[]
  onlyB: string[]
  /** Tissues with a value for both proteins: the denominator. */
  withData: number
}

function hasValue(protein: Protein, tissue: string): boolean {
  const raw = protein.tissue_expression_array?.[tissue]
  return raw !== undefined && raw !== null && Number.isFinite(parseFloat(String(raw).trim()))
}

/**
 * Where two proteins are expressed together. "Expressed" is the tissue
 * filter's own test (passesTossueFilter), so this can never disagree with
 * what the filter keeps. Null when no tissue has data for both.
 */
export function coexpression(a: Protein, b: Protein): Coexpression | null {
  const tissues = Object.keys(a.tissue_expression_array ?? {}).filter((t) => hasValue(a, t) && hasValue(b, t))
  if (tissues.length === 0) return null
  const out: Coexpression = { together: [], onlyA: [], onlyB: [], withData: tissues.length }
  for (const t of tissues) {
    const ea = passesTossueFilter(a, t)
    const eb = passesTossueFilter(b, t)
    if (ea && eb) out.together.push(t)
    else if (ea) out.onlyA.push(t)
    else if (eb) out.onlyB.push(t)
  }
  return out
}
