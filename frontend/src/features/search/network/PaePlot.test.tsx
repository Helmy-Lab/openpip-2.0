import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, fireEvent } from '@testing-library/react'
import { createRef } from 'react'
import { PaePlot } from './PaePlot'
import { parsePae } from './residues'
import type { StructureViewerHandle } from './molstarSelection'

vi.mock('../../../text', () => ({
  useText: () => (key: string, v?: Record<string, unknown>) => `${key}${v ? ' ' + JSON.stringify(v) : ''}`,
}))

// Four residues: aligned on rows, scored on columns.
const pae = parsePae([{ predicted_aligned_error: [[0, 2, 4, 6], [2, 0, 8, 10], [4, 8, 0, 12], [6, 10, 12, 0]], max_predicted_aligned_error: 30 }])!

function viewer() {
  const ref = createRef<StructureViewerHandle>()
  const handle = { highlight: vi.fn(), select: vi.fn(), focus: vi.fn(), emphasise: vi.fn(), paint: vi.fn(), clear: vi.fn() }
  ;(ref as { current: StructureViewerHandle }).current = handle
  return { ref, handle }
}

describe('PaePlot', () => {
  beforeEach(() => {
    // 100 px square: each residue is 25 px.
    HTMLCanvasElement.prototype.getBoundingClientRect = () => ({ left: 0, top: 0, width: 100, height: 100, right: 100, bottom: 100, x: 0, y: 0, toJSON: () => ({}) })
  })

  it('reads the value under the pointer', () => {
    const { ref } = viewer()
    render(<PaePlot pae={pae} viewer={ref} />)
    fireEvent.pointerMove(screen.getByRole('img'), { clientX: 60, clientY: 30 })
    expect(screen.getByText(/search\.pae\.hover/)).toHaveTextContent('"aligned":2,"scored":3,"value":"8.0"')
  })

  it('lights the aligned and scored ranges of a dragged box, with their mean error', () => {
    const { ref, handle } = viewer()
    render(<PaePlot pae={pae} viewer={ref} />)
    const plot = screen.getByRole('img')
    fireEvent.pointerDown(plot, { clientX: 60, clientY: 5 })
    fireEvent.pointerMove(plot, { clientX: 90, clientY: 30 })
    fireEvent.pointerUp(plot)
    // Aligned rows 1–2, scored columns 3–4.
    const ranges = [{ start: 1, end: 2 }, { start: 3, end: 4 }]
    expect(handle.select).toHaveBeenCalledWith(ranges)
    expect(handle.emphasise).toHaveBeenCalledWith(ranges)
    expect(handle.focus).toHaveBeenCalledWith(ranges)
    fireEvent.pointerLeave(plot)
    expect(screen.getByText(/search\.pae\.box/)).toHaveTextContent('"a":1,"b":2,"c":3,"d":4,"mean":"7.0"')
    fireEvent.click(screen.getByRole('button', { name: /search\.tracks\.clear/ }))
    expect(handle.clear).toHaveBeenCalled()
  })
})
