import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, fireEvent } from '@testing-library/react'
import { createRef } from 'react'
import { SequenceTracks } from './SequenceTracks'
import type { StructureViewerHandle } from './molstarSelection'
import type { CaResidue } from './three/mmcifCa'
import type { UniprotFeature } from './useUniprotEntry'

vi.mock('../../../text', () => ({
  useText: () => (key: string, v?: Record<string, unknown>) => `${key}${v ? ' ' + JSON.stringify(v) : ''}`,
}))

// Ten residues on a line 3.8 Å apart, except 10 folded back beside 1.
const residues: CaResidue[] = Array.from({ length: 10 }, (_, i) => ({
  chain: 'A',
  seq: i + 1,
  x: i === 9 ? 0 : i * 3.8,
  y: i === 9 ? 5 : 0,
  z: 0,
  b: 95 - i * 8,
}))
const features: UniprotFeature[] = [
  { kind: 'motif', start: 3, end: 5, description: 'BH3' },
  { kind: 'disordered', start: 6, end: 10, description: 'Disordered' },
]

function setup(onHoverResidue = vi.fn(), onSelect = vi.fn()) {
  const ref = createRef<StructureViewerHandle>()
  const handle = { highlight: vi.fn(), select: vi.fn(), focus: vi.fn(), emphasise: vi.fn(), paint: vi.fn(), clear: vi.fn() }
  ;(ref as { current: StructureViewerHandle }).current = handle
  render(<SequenceTracks residues={residues} sequence="MFQIPEFEPS" features={features} viewer={ref} onHoverResidue={onHoverResidue} onSelect={onSelect} />)
  return { handle, onHoverResidue, onSelect }
}

describe('SequenceTracks', () => {
  beforeEach(() => {
    // 100 px wide track: each residue is 10 px.
    SVGElement.prototype.getBoundingClientRect = () => ({ left: 0, top: 0, width: 100, height: 20, right: 100, bottom: 20, x: 0, y: 0, toJSON: () => ({}) })
  })

  it('marks the hovered residue in the viewer and the globe, with a readout', () => {
    const { handle, onHoverResidue } = setup()
    fireEvent.pointerMove(screen.getByRole('slider'), { clientX: 25 })
    expect(handle.highlight).toHaveBeenLastCalledWith([{ start: 3, end: 3 }])
    expect(onHoverResidue).toHaveBeenLastCalledWith(3)
    expect(screen.getByText(/search\.tracks\.readout/)).toHaveTextContent('"pos":3,"aa":"Q","plddt":"79.0","band":"Confident"')
    fireEvent.pointerLeave(screen.getByRole('slider'))
    expect(handle.highlight).toHaveBeenLastCalledWith(null)
  })

  it('selects and focuses a clicked residue, lists and paints what it touches', () => {
    const { handle } = setup()
    fireEvent.click(screen.getByRole('slider'), { clientX: 5 })
    expect(handle.select).toHaveBeenCalledWith([{ start: 1, end: 1 }])
    expect(handle.focus).toHaveBeenCalledWith([{ start: 1, end: 1 }])
    expect(handle.paint).toHaveBeenLastCalledWith([{ start: 10, end: 10 }])
    expect(screen.getByRole('button', { name: 'S10' })).toBeInTheDocument()
    expect(screen.getByText(/search\.tracks\.statsOne/)).toHaveTextContent('"plddt":"95.0","band":"Very high"')
  })

  it('works from the keyboard: arrows move, Enter selects, Escape clears', () => {
    const { handle } = setup()
    const track = screen.getByRole('slider')
    fireEvent.keyDown(track, { key: 'ArrowRight' })
    fireEvent.keyDown(track, { key: 'Enter' })
    expect(handle.select).toHaveBeenCalledWith([{ start: 2, end: 2 }])
    fireEvent.keyDown(track, { key: 'Escape' })
    expect(handle.clear).toHaveBeenCalled()
  })

  it('lights a feature and fades the rest, pressed until clicked again', () => {
    const { handle, onSelect } = setup()
    const motif = screen.getByRole('button', { name: /BH3/ })
    fireEvent.click(motif)
    expect(motif).toHaveAttribute('aria-pressed', 'true')
    // So the PAE plot can drop a box it had drawn.
    expect(onSelect).toHaveBeenCalled()
    expect(handle.emphasise).toHaveBeenCalledWith([{ start: 3, end: 5 }])
    expect(screen.getByText(/search\.tracks\.stats/)).toHaveTextContent('"count":3,"mean":"71.0","min":"63.0","max":"79.0"')
    fireEvent.click(motif)
    expect(motif).toHaveAttribute('aria-pressed', 'false')
    expect(handle.clear).toHaveBeenCalled()
  })

  it('copies the selected stretch of sequence', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined)
    Object.assign(navigator, { clipboard: { writeText } })
    setup()
    fireEvent.click(screen.getByRole('button', { name: /BH3/ }))
    fireEvent.click(screen.getByRole('button', { name: /search\.tracks\.copy/ }))
    expect(writeText).toHaveBeenCalledWith('QIP')
    expect(await screen.findByText(/search\.tracks\.copied/)).toBeInTheDocument()
  })
})
