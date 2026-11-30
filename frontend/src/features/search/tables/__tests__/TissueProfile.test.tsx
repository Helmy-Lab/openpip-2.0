import { describe, it, expect } from 'vitest'
import { screen, fireEvent } from '@testing-library/react'
import { renderWithProviders } from '../../../../test/renderWithProviders'
import { TissueProfile } from '../TissueProfile'
import type { Protein } from '../../../../types/api'

const protein = (tissues: Record<string, string>) => ({ protein_id: 1, tissue_expression_array: tissues }) as unknown as Protein

describe('TissueProfile', () => {
  it('names the category and the tissue it is about', () => {
    renderWithProviders(<TissueProfile protein={protein({ liver: '80', lung: '2', testis: '1.5' })} />)
    expect(screen.getByText('Tissue enriched')).toBeInTheDocument()
    expect(screen.getByText(/· Liver/)).toBeInTheDocument()
  })

  it('shows every tissue with data, grouped by organ system', () => {
    renderWithProviders(<TissueProfile protein={protein({ liver: '8', lung: '7', testis: '6', kidney_cortex: 'n/a' })} />)
    expect(screen.getByText('Digestive')).toBeInTheDocument()
    expect(screen.getByText('Respiratory')).toBeInTheDocument()
    expect(screen.getByText('Reproductive')).toBeInTheDocument()
    expect(screen.queryByText('Urinary')).toBeNull()
  })

  it('reads out a tissue on hover', () => {
    renderWithProviders(<TissueProfile protein={protein({ liver: '8', lung: '0.4' })} />)
    fireEvent.mouseEnter(screen.getByText('Lung').parentElement!)
    expect(screen.getByText('Lung: 0.4 · not detected')).toBeInTheDocument()
  })

  it('shows nothing for a protein without tissue values', () => {
    const { container } = renderWithProviders(<TissueProfile protein={protein({})} />)
    expect(container).toBeEmptyDOMElement()
  })
})
