import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen } from '@testing-library/react'
import type { Interaction, Protein } from '../../../types/api'
import { NetworkTooltip } from './NetworkTooltip'
import { useSearchStore } from '../searchStore'
import { TISSUE_THRESHOLD } from '../filterInteractions'

vi.mock('../../../api/settings', () => ({ useSettings: () => ({ data: undefined }) }))
vi.mock('../../../text', () => ({
  useText: () => (key: string, v?: Record<string, unknown>) =>
    key === 'search.tooltip.coexpressed'
      ? `Expressed with ${v?.query} in ${v?.n} tissues`
      : key === 'search.tooltip.edge'
        ? `${v?.a} × ${v?.b} · ${v?.score} · ${v?.category} · click for evidence`
        : key === 'search.tooltip.noScore'
          ? 'no score'
          : key,
}))

const hi = String(TISSUE_THRESHOLD + 1)
const p = (id: number, gene: string, tissues: Record<string, string>) =>
  ({ protein_id: id, protein_gene_name: gene, protein_protein_name: `${gene} protein`, tissue_expression_array: tissues }) as unknown as Protein
const ix = (id: number, score: number | null) =>
  ({
    interaction_id: id,
    score,
    interactor_A: { protein_gene_name: 'BAD' },
    interactor_B: { protein_gene_name: 'BCL2' },
    interaction_category_array: { highest_category_status: 'Validated' },
  }) as unknown as Interaction

describe('NetworkTooltip', () => {
  beforeEach(() => {
    useSearchStore.getState().reset()
    useSearchStore.setState({
      allProteins: [p(1, 'BAD', { liver: hi, lung: hi }), p(2, 'BCL2', { liver: hi, lung: '0' })],
      queryProteinIds: [1],
      allInteractions: [ix(7, 0.8912), ix(8, null)],
    })
  })

  it('adds how many tissues the protein shares with the query', () => {
    render(<NetworkTooltip x={0} y={0} target={{ kind: 'node', proteinId: 2, label: 'BCL2' }} />)
    expect(screen.getByText('Expressed with BAD in 1 tissues')).toBeInTheDocument()
  })

  it('adds nothing on the query itself or on the homepage preview', () => {
    const { rerender } = render(<NetworkTooltip x={0} y={0} target={{ kind: 'node', proteinId: 1, label: 'BAD' }} />)
    expect(screen.queryByText(/Expressed with/)).toBeNull()
    rerender(<NetworkTooltip x={0} y={0} target={{ kind: 'node', proteinId: 2, label: 'BCL2' }} withCoexpression={false} />)
    expect(screen.queryByText(/Expressed with/)).toBeNull()
  })

  it('names the protein under its gene', () => {
    render(<NetworkTooltip x={0} y={0} target={{ kind: 'node', proteinId: 2, label: 'BCL2' }} />)
    expect(screen.getByText('BCL2 protein')).toBeInTheDocument()
  })

  it('describes an edge: both ends, score, category and where the evidence is', () => {
    const { rerender } = render(<NetworkTooltip x={0} y={0} target={{ kind: 'edge', interactionId: 7 }} />)
    expect(screen.getByText('BAD × BCL2 · 0.891 · Validated · click for evidence')).toBeInTheDocument()
    rerender(<NetworkTooltip x={0} y={0} target={{ kind: 'edge', interactionId: 8 }} />)
    expect(screen.getByText('BAD × BCL2 · no score · Validated · click for evidence')).toBeInTheDocument()
  })
})
