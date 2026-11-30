import { describe, it, expect, vi, beforeEach } from 'vitest'
import { screen, fireEvent } from '@testing-library/react'
import { EdgeInfoPanel } from '../EdgeInfoPanel'
import type { Interaction, Protein } from '../../../types/api'
import { renderWithProviders } from '../../../test/renderWithProviders'
import { useSearchStore } from '../searchStore'
import { useSettings } from '../../../api/settings'
import { TISSUE_THRESHOLD } from '../filterInteractions'

vi.mock('../../../api/settings', () => ({ useSettings: vi.fn(() => ({ data: undefined })) }))
const enrichment = vi.hoisted(() => ({ data: undefined as unknown }))
vi.mock('../enrichment/useNetworkEnrichment', () => ({ useNetworkEnrichment: () => ({ data: enrichment.data }) }))

const hi = String(TISSUE_THRESHOLD + 1)
const lo = String(TISSUE_THRESHOLD - 1)
const protein = (id: number, gene: string, tissues: Record<string, string> = {}) =>
  ({ protein_id: id, protein_gene_name: gene, protein_uniprot_id: `P${id}`, tissue_expression_array: tissues }) as unknown as Protein
const end = (id: number, gene: string) => ({ protein_id: id, protein_uniprot_id: `P${id}`, protein_gene_name: gene, protein_ensembl_id: '' })
const ix = (id: number, a: [number, string], b: [number, string]): Interaction =>
  ({
    interaction_id: id,
    interactor_A: end(...a),
    interactor_B: end(...b),
    score: 0.9,
    annotation_array: {},
    experiment_array: [],
    dataset_array: [],
    interaction_category_array: { highest_category_status: 'Published', highest_order: 1, interaction_category_array: [] },
  }) as Interaction

const BAD: [number, string] = [1, 'BAD']
const BCL2: [number, string] = [2, 'BCL2']
const AKT1: [number, string] = [3, 'AKT1']
const TP53: [number, string] = [4, 'TP53']
const edge = ix(10, BAD, BCL2)
const network = [edge, ix(11, BAD, AKT1), ix(12, BCL2, AKT1), ix(13, BAD, TP53)]

describe('EdgeInfoPanel: co-expression, shared partners and terms', () => {
  beforeEach(() => {
    enrichment.data = undefined
    ;(useSettings as ReturnType<typeof vi.fn>).mockReturnValue({ data: undefined })
    useSearchStore.setState({
      allProteins: [
        protein(1, 'BAD', { liver: hi, lung: hi, heart: lo }),
        protein(2, 'BCL2', { liver: hi, lung: lo, heart: hi }),
        protein(3, 'AKT1'),
        protein(4, 'TP53'),
      ],
    })
  })

  it('says in how many tissues both ends are expressed, with the one-sided ones folded away', () => {
    renderWithProviders(<EdgeInfoPanel interaction={edge} onClose={vi.fn()} networkInteractions={network} />)
    expect(screen.getByText('Expressed together in 1 of 3 tissues')).toBeInTheDocument()
    expect(screen.getByText('Expressed in only one (2)')).toBeInTheDocument()
    expect(screen.getByText('BAD only:').parentElement).toHaveTextContent('Lung')
    expect(screen.getByText('BCL2 only:').parentElement).toHaveTextContent('Heart')
  })

  it('hides co-expression where the deployment hides tissue data', () => {
    ;(useSettings as ReturnType<typeof vi.fn>).mockReturnValue({ data: { showTissueExpression: false } })
    renderWithProviders(<EdgeInfoPanel interaction={edge} onClose={vi.fn()} networkInteractions={network} />)
    expect(screen.queryByText('Co-expression')).toBeNull()
  })

  it('hides co-expression when either end has no tissue data', () => {
    renderWithProviders(<EdgeInfoPanel interaction={ix(11, BAD, AKT1)} onClose={vi.fn()} networkInteractions={network} />)
    expect(screen.queryByText('Co-expression')).toBeNull()
  })

  it('lists partners of both ends as chips that select the protein', () => {
    const onSelect = vi.fn()
    renderWithProviders(<EdgeInfoPanel interaction={edge} onClose={vi.fn()} networkInteractions={network} onSelectProtein={onSelect} />)
    expect(screen.queryByRole('button', { name: 'TP53' })).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'AKT1' }))
    expect(onSelect).toHaveBeenCalledWith(expect.objectContaining({ protein_id: 3 }))
  })

  it('lists GO, Reactome and CORUM terms holding both genes, best first', () => {
    enrichment.data = [
      { name: 'apoptosis', source: 'GO:BP', p_value: 0.01, term_id: 'GO:1', genes: ['BAD', 'BCL2'] },
      { name: 'only BAD', source: 'GO:BP', p_value: 0.001, term_id: 'GO:2', genes: ['BAD'] },
      { name: 'kegg one', source: 'KEGG', p_value: 0.001, term_id: 'K:1', genes: ['BAD', 'BCL2'] },
      { name: 'complex', source: 'CORUM', p_value: 0.001, term_id: 'C:1', genes: ['BAD', 'BCL2', 'AKT1'] },
    ]
    renderWithProviders(<EdgeInfoPanel interaction={edge} onClose={vi.fn()} networkInteractions={network} />)
    const items = screen.getAllByRole('listitem').map((li) => li.textContent)
    expect(items).toEqual(['CORUMcomplex', 'GO BPapoptosis'])
  })
})
