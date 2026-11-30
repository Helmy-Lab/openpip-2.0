import { describe, it, expect, vi } from 'vitest'
import { render, screen, fireEvent } from '@testing-library/react'
import type { Protein } from '../../../types/api'
import { ViewToggle, type ViewToggleProps } from './ViewToggle'

vi.mock('../../../text', () => ({
  useText: () => (key: string) =>
    ({ 'search.view.2d': '2D', 'search.view.3d': '3D', 'search.view.label': 'Network view', 'search.view.centredOn': 'Centred on' })[key] ?? key,
}))

const q = (id: number, gene: string) => ({ protein_id: id, protein_gene_name: gene }) as Protein

function setup(props: Partial<ViewToggleProps> = {}) {
  const onChange = vi.fn()
  const onCentre = vi.fn()
  render(
    <ViewToggle
      view="2d"
      onChange={onChange}
      loading={false}
      unavailable={null}
      centreChoices={[]}
      centreId={null}
      onCentre={onCentre}
      {...props}
    />
  )
  return { onChange, onCentre }
}

describe('ViewToggle', () => {
  it('is a radio group with 2D checked and only it in the tab order', () => {
    setup()
    expect(screen.getByRole('radiogroup', { name: 'Network view' })).toBeInTheDocument()
    expect(screen.getByRole('radio', { name: '2D' })).toHaveAttribute('aria-checked', 'true')
    expect(screen.getByRole('radio', { name: '2D' })).toHaveAttribute('tabindex', '0')
    expect(screen.getByRole('radio', { name: '3D' })).toHaveAttribute('tabindex', '-1')
  })

  it('switches on click and with the arrow keys', () => {
    const { onChange } = setup()
    fireEvent.click(screen.getByRole('radio', { name: '3D' }))
    expect(onChange).toHaveBeenLastCalledWith('3d')
    fireEvent.keyDown(screen.getByRole('radio', { name: '2D' }), { key: 'ArrowRight' })
    expect(onChange).toHaveBeenCalledTimes(2)
  })

  it('shows 3D as loading while its chunk is fetched', () => {
    setup({ view: '2d', loading: true })
    expect(screen.getByRole('radio', { name: '3D' })).toHaveAttribute('aria-busy', 'true')
  })

  it('disables 3D with the reason when WebGL 2 is missing, and arrows skip it', () => {
    const { onChange } = setup({ unavailable: 'No WebGL 2' })
    const three = screen.getByRole('radio', { name: '3D' })
    expect(three).toHaveAttribute('aria-disabled', 'true')
    expect(three).toHaveAttribute('title', 'No WebGL 2')
    fireEvent.click(three)
    fireEvent.keyDown(screen.getByRole('radio', { name: '2D' }), { key: 'ArrowRight' })
    expect(onChange).not.toHaveBeenCalled()
  })

  it('offers "Centred on" only in 3D with two or more query proteins', () => {
    const { onCentre } = setup({ view: '3d', centreChoices: [q(1, 'BAD'), q(2, 'BCL2')], centreId: 1 })
    expect(screen.getByRole('button', { name: 'BAD' })).toHaveAttribute('aria-pressed', 'true')
    fireEvent.click(screen.getByRole('button', { name: 'BCL2' }))
    expect(onCentre).toHaveBeenCalledWith(2)
  })

  it('hides "Centred on" with a single query', () => {
    setup({ view: '3d', centreChoices: [q(1, 'BAD')], centreId: 1 })
    expect(screen.queryByText('Centred on')).toBeNull()
  })
})
