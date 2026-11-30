import { describe, it, expect, vi, beforeEach } from 'vitest'
import { screen, fireEvent } from '@testing-library/react'
import { renderWithProviders } from '../../../../test/renderWithProviders'
import { InteractorsTable } from '../InteractorsTable'
import { searchFixture } from '../../../../mocks/fixtures/search'
import { useSearchStore } from '../../searchStore'

const { all_proteins: proteins, query_protein_id_array: queryProteinIds } = searchFixture
const rowOf = (gene: string) => screen.getByRole('link', { name: gene }).closest('tr')!

describe('InteractorsTable as the keyboard path into the network', () => {
  beforeEach(() => useSearchStore.getState().reset())

  it('lights the focused or hovered row’s protein in the network', () => {
    renderWithProviders(<InteractorsTable proteins={proteins} queryProteinIds={queryProteinIds} />)
    const row = rowOf('BAK1')
    expect(row).toHaveAttribute('tabindex', '0')
    fireEvent.focus(row)
    expect(useSearchStore.getState().networkHover).toBe(3)
    fireEvent.blur(row)
    expect(useSearchStore.getState().networkHover).toBeNull()
    fireEvent.mouseEnter(row)
    expect(useSearchStore.getState().networkHover).toBe(3)
  })

  it('selects the protein on Enter, but leaves a link’s own Enter alone', () => {
    const select = vi.fn()
    useSearchStore.setState({ selectProtein: select })
    renderWithProviders(<InteractorsTable proteins={proteins} queryProteinIds={queryProteinIds} />)
    fireEvent.keyDown(screen.getByRole('link', { name: 'BAK1' }), { key: 'Enter' })
    expect(select).not.toHaveBeenCalled()
    fireEvent.keyDown(rowOf('BAK1'), { key: 'Enter' })
    expect(select).toHaveBeenCalledWith(expect.objectContaining({ protein_id: 3 }))
  })

  it('tells screen readers what the rows do', () => {
    renderWithProviders(<InteractorsTable proteins={proteins} queryProteinIds={queryProteinIds} />)
    expect(screen.getByRole('table')).toHaveAccessibleDescription(/highlight its protein in the network/)
  })
})
