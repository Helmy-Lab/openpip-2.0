import { useSearchStore } from '../searchStore'
import { useSettings } from '../../../api/settings'
import { useText } from '../../../text'
import { coexpression } from '../coexpression'
import { resolveCentre } from './orbitLayout'

/** What the pointer is over: a node (with the label it shows) or an edge. */
export type TooltipTarget =
  | { kind: 'node'; proteinId: number; label: string }
  | { kind: 'edge'; interactionId: number }

export interface NetworkTooltipProps {
  x: number
  y: number
  target: TooltipTarget
  /** Off on the homepage preview, which has no search behind it. */
  withCoexpression?: boolean
}

const LINE: React.CSSProperties = { fontSize: 11, opacity: 0.8 }

/**
 * The hover tooltip over the network, in both views. A node: its gene name,
 * protein name, and how many tissues it shares expression with the centred
 * query. An edge: both ends, score, category and a pointer to the evidence.
 */
export function NetworkTooltip({ x, y, target, withCoexpression = true }: NetworkTooltipProps) {
  const t = useText()
  const { data: settings } = useSettings()
  const allProteins = useSearchStore((s) => s.allProteins)
  const allInteractions = useSearchStore((s) => s.allInteractions)
  const queryProteinIds = useSearchStore((s) => s.queryProteinIds)
  const chosenCentre = useSearchStore((s) => s.centreProteinId)

  const lines: { text: string; strong?: boolean }[] = []
  if (target.kind === 'node') {
    const hovered = allProteins.find((p) => p.protein_id === target.proteinId)
    lines.push({ text: target.label, strong: true })
    if (hovered?.protein_protein_name) lines.push({ text: hovered.protein_protein_name })
    if (withCoexpression && settings?.showTissueExpression !== false) {
      const queryId = resolveCentre(allProteins, queryProteinIds, chosenCentre)
      const query = allProteins.find((p) => p.protein_id === queryId)
      const coexp = query && hovered && query !== hovered ? coexpression(hovered, query) : null
      if (coexp) lines.push({ text: t('search.tooltip.coexpressed', { query: query!.protein_gene_name, n: coexp.together.length }) })
    }
  } else {
    const ix = allInteractions.find((i) => i.interaction_id === target.interactionId)
    if (!ix) return null
    lines.push({
      text: t('search.tooltip.edge', {
        a: ix.interactor_A.protein_gene_name || ix.interactor_A.protein_uniprot_id,
        b: ix.interactor_B.protein_gene_name || ix.interactor_B.protein_uniprot_id,
        score: ix.score === null || ix.score === undefined ? t('search.tooltip.noScore') : ix.score.toFixed(3),
        category: ix.interaction_category_array.highest_category_status,
      }),
    })
  }

  return (
    <div
      style={{
        position: 'fixed',
        left: x + 10,
        top: y - 14 - lines.length * 16,
        background: 'var(--text)',
        color: 'var(--bg)',
        padding: '2px 6px',
        borderRadius: 3,
        fontSize: 12,
        pointerEvents: 'none',
        zIndex: 9999,
        maxWidth: 320,
      }}
    >
      {lines.map((line, i) => (
        <div key={i} style={line.strong || lines.length === 1 ? undefined : LINE}>
          {line.text}
        </div>
      ))}
    </div>
  )
}
