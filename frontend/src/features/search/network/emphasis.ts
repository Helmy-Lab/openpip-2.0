import type { Protein, Interaction } from '../../../types/api'
import type { Highlight } from '../searchStore'

export interface Emphasis {
  /** Protein ids at full strength; null means everything. */
  nodes: Set<number> | null
  /** Interaction ids at full strength; null means everything. */
  edges: Set<number> | null
}

/**
 * What the 3D view lights, by the rules 2D applies in CytoscapeNetwork:
 * a hovered node lights its closed neighbourhood; otherwise an enrichment
 * term lights its genes and the edges among them, and a tapped node or edge
 * (interactionIds) lights exactly those edges and both their ends.
 */
export function emphasisFor(
  highlight: Highlight | null,
  hoverId: number | null,
  proteins: Protein[],
  interactions: Interaction[]
): Emphasis {
  if (hoverId !== null && proteins.some((p) => p.protein_id === hoverId)) {
    const nodes = new Set([hoverId])
    const edges = new Set<number>()
    for (const ix of interactions) {
      const a = ix.interactor_A.protein_id
      const b = ix.interactor_B.protein_id
      if (a === hoverId || b === hoverId) {
        edges.add(ix.interaction_id)
        nodes.add(a)
        nodes.add(b)
      }
    }
    return { nodes, edges }
  }
  if (!highlight) return { nodes: null, edges: null }
  const genes = new Set(highlight.genes)
  const nodes = new Set(proteins.filter((p) => genes.has(p.protein_gene_name)).map((p) => p.protein_id))
  let edges: Set<number>
  if (highlight.interactionIds) {
    const ids = new Set(highlight.interactionIds)
    edges = new Set()
    for (const ix of interactions) {
      if (!ids.has(ix.interaction_id)) continue
      edges.add(ix.interaction_id)
      nodes.add(ix.interactor_A.protein_id)
      nodes.add(ix.interactor_B.protein_id)
    }
  } else {
    edges = new Set(
      interactions
        .filter((ix) => nodes.has(ix.interactor_A.protein_id) && nodes.has(ix.interactor_B.protein_id))
        .map((ix) => ix.interaction_id)
    )
  }
  return { nodes, edges }
}
