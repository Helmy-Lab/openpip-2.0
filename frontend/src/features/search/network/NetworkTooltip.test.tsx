import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen } from '@testing-library/react'
import type { Protein } from '../../../types/api'
import { NetworkTooltip } from './NetworkTooltip'
import { useSearchStore } from '../searchStore'
import { TISSUE_THRESHOLD } from '../filterInteractions'

vi.mock('../../../api/settings', () => ({ useSettings: () => ({ data: undefined }) }))
vi.mock('../../../text', () => ({
  useText: () => (key: string, v?: Record<string, unknown>) =>
    key === 'search.tooltip.coexpressed' ? `Expressed with ${v?.query} in ${v?.n} tissues` : key,
}))

const hi = String(TISSUE_THRESHOLD + 1)
const p = (id: number, gene: string, tissues: Record<string, string>) =>
  ({ protein_id: id, protein_gene_name: gene, tissue_expression_array: tissues }) as unknown as Protein

describe('NetworkTooltip', () => {
  beforeEach(() => {
    useSearchStore.getState().reset()
    useSearchStore.setState({
      allProteins: [p(1, 'BAD', { liver: hi, lung: hi }), p(2, 'BCL2', { liver: hi, lung: '0' })],
      queryProteinIds: [1],
    })
  })

  it('adds how many tissues the protein shares with the query', () => {
    render(<NetworkTooltip x={0} y={0} proteinId={2} label="BCL2" />)
    expect(screen.getByText('Expressed with BAD in 1 tissues')).toBeInTheDocument()
  })

  it('adds nothing on the query itself or on the homepage preview', () => {
    const { rerender } = render(<NetworkTooltip x={0} y={0} proteinId={1} label="BAD" />)
    expect(screen.queryByText(/Expressed with/)).toBeNull()
    rerender(<NetworkTooltip x={0} y={0} proteinId={2} label="BCL2" withCoexpression={false} />)
    expect(screen.queryByText(/Expressed with/)).toBeNull()
  })
})
