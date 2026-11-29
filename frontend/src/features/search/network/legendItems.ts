import type { Interaction } from '../../../types/api'
import { getEdgeColorByOrder, type NodeEdgePalette } from './cytoscapeElements'

export interface LegendItem {
  label: string
  color: string
  shape: 'circle' | 'line'
}

/**
 * Query node, Interactor, then the edge categories present in the data, in
 * category order. Labels come from the data so they match whatever the
 * dataset calls them (e.g. "HI-Union" instead of "Verified").
 */
export function legendItems(
  interactions: Interaction[],
  palette: NodeEdgePalette,
  t: (key: string) => string
): LegendItem[] {
  const seen = new Map<string, { color: string; order: number }>()
  for (const { interaction_category_array: { highest_category_status, highest_order } } of interactions) {
    if (!seen.has(highest_category_status)) {
      seen.set(highest_category_status, {
        color: getEdgeColorByOrder(highest_order, palette),
        order: highest_order,
      })
    }
  }
  return [
    { label: t('search.legend.query'), color: palette.queryNode, shape: 'circle' },
    { label: t('search.legend.interactor'), color: palette.interactorNode, shape: 'circle' },
    ...Array.from(seen.entries())
      .sort((a, b) => a[1].order - b[1].order)
      .map(([label, { color }]) => ({ label, color, shape: 'line' as const })),
  ]
}
