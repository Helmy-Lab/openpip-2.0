import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, within } from '@testing-library/react'
import type { Interaction } from '../../types/api'
import { ScoreBreakdown } from './ScoreBreakdown'
import { useSearchStore } from './searchStore'

vi.mock('../../api/settings', () => ({ useSettings: () => ({ data: undefined }) }))
vi.mock('../../text', () => ({ useText: () => (key: string) => key }))

const ix = (id: number, score: number, cat: string, order: number) =>
  ({
    interaction_id: id,
    score,
    interactor_A: { protein_id: 1 },
    interactor_B: { protein_id: id },
    interaction_category_array: { highest_category_status: cat, highest_order: order },
  }) as Interaction

describe('ScoreBreakdown', () => {
  beforeEach(() => {
    useSearchStore.getState().reset()
    useSearchStore.setState({
      allProteins: [1, 2, 3, 4].map((id) => ({ protein_id: id, tissue_expression_array: {} })) as never,
      allInteractions: [ix(2, 0.1, 'Published', 1), ix(3, 0.9, 'Published', 1), ix(4, 0.6, 'Verified', 3)],
      queryProteinIds: [1],
      scoreFilter: 0.5,
    })
  })

  it('gives screen readers the histogram as a table', () => {
    render(<ScoreBreakdown visibleInteractionIds={[3, 4]} />)
    const table = screen.getByRole('table', { name: 'search.summary.scores' })
    const rows = within(table).getAllByRole('row').slice(1).map((r) => r.textContent)
    expect(rows).toEqual(['0.00–0.2501', '0.25–0.5000', '0.50–0.7510', '0.75–1.0010'])
  })

  it('shows the category mix of what is shown, with percentages', () => {
    render(<ScoreBreakdown visibleInteractionIds={[3, 4]} />)
    expect(screen.getByText(/Published 50%/)).toBeInTheDocument()
    expect(screen.getByText(/Verified 50%/)).toBeInTheDocument()
  })
})
