import type { Interaction } from '../../types/api'

/** The ranges the 3D view's confidence rings mark: 0–0.25 … 0.75–1.00. */
export const SCORE_BINS = [0, 0.25, 0.5, 0.75] as const

export interface ScoreBin {
  from: number
  to: number
  shown: number
  /** Left out by the minimum-score slider alone. */
  hidden: number
}

export interface CategoryShare {
  name: string
  order: number
  count: number
  /** Of the shown interactions, 0–1. */
  share: number
}

const binOf = (score: number) => Math.min(SCORE_BINS.length - 1, Math.floor(Math.max(0, score) / 0.25))

/**
 * Shown versus hidden-by-score counts per score range, and the category mix of
 * what is shown. `candidates` are the interactions every other filter lets
 * through (score set aside); of those, `shown` are on the canvas. One hidden
 * for some other reason (a removed protein) is counted in neither. A missing
 * score counts as 0, as the filter treats it.
 */
export function scoreBreakdown(
  candidates: Interaction[],
  shownIds: Set<number>,
  minScore: number
): { bins: ScoreBin[]; categories: CategoryShare[] } {
  const bins: ScoreBin[] = SCORE_BINS.map((from) => ({ from, to: from + 0.25, shown: 0, hidden: 0 }))
  const byCategory = new Map<string, { order: number; count: number }>()
  let shownTotal = 0
  for (const ix of candidates) {
    const score = ix.score ?? 0
    const bin = bins[binOf(score)]
    if (shownIds.has(ix.interaction_id)) {
      bin.shown++
      shownTotal++
      const { highest_category_status: name, highest_order: order } = ix.interaction_category_array
      const c = byCategory.get(name) ?? { order, count: 0 }
      c.count++
      byCategory.set(name, c)
    } else if (score < minScore) {
      bin.hidden++
    }
  }
  const categories = [...byCategory.entries()]
    .map(([name, { order, count }]) => ({ name, order, count, share: shownTotal ? count / shownTotal : 0 }))
    .sort((a, b) => a.order - b.order)
  return { bins, categories }
}
