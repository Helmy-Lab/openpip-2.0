import { useSearchStore } from '../searchStore'
import { useSettings } from '../../../api/settings'
import { useText } from '../../../text'
import { coexpression } from '../coexpression'
import { resolveCentre } from './orbitLayout'

export interface NetworkTooltipProps {
  x: number
  y: number
  proteinId: number
  label: string
  /** Off on the homepage preview, which has no search behind it. */
  withCoexpression?: boolean
}

/**
 * The hover tooltip over a node, in both views: the gene name, and how many
 * tissues it shares expression with the centred query protein.
 */
export function NetworkTooltip({ x, y, proteinId, label, withCoexpression = true }: NetworkTooltipProps) {
  const t = useText()
  const { data: settings } = useSettings()
  const allProteins = useSearchStore((s) => s.allProteins)
  const queryProteinIds = useSearchStore((s) => s.queryProteinIds)
  const chosenCentre = useSearchStore((s) => s.centreProteinId)

  let line: string | null = null
  if (withCoexpression && settings?.showTissueExpression !== false) {
    const queryId = resolveCentre(allProteins, queryProteinIds, chosenCentre)
    const query = allProteins.find((p) => p.protein_id === queryId)
    const hovered = allProteins.find((p) => p.protein_id === proteinId)
    const coexp = query && hovered && query !== hovered ? coexpression(hovered, query) : null
    if (coexp) {
      line = t('search.tooltip.coexpressed', { query: query!.protein_gene_name, n: coexp.together.length })
    }
  }

  return (
    <div
      style={{
        position: 'fixed',
        left: x + 10,
        top: y - (line ? 46 : 30),
        background: 'var(--text)',
        color: 'var(--bg)',
        padding: '2px 6px',
        borderRadius: 3,
        fontSize: 12,
        pointerEvents: 'none',
        zIndex: 9999,
      }}
    >
      {label}
      {line && <div style={{ fontSize: 11, opacity: 0.8 }}>{line}</div>}
    </div>
  )
}
