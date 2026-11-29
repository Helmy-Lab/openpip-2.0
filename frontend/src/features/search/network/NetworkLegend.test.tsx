import { describe, it, expect, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
import type { Interaction } from '../../../types/api'
import { NetworkLegend } from './NetworkLegend'

vi.mock('../../../text', () => ({ useText: () => (key: string) => key }))

const palette = {
  queryNode: '#e11d48',
  interactorNode: '#2563eb',
  published: '#38761d',
  validated: '#1155cc',
  verified: '#cc0000',
  literature: '#0ea5e9',
}
const ix = (status: string, order: number) =>
  ({ interaction_category_array: { highest_category_status: status, highest_order: order } }) as Interaction
// Out of order on purpose: the legend sorts categories by their order.
const interactions = [ix('HI-Union', 3), ix('Published', 1), ix('HI-Union', 3)]

const labels = (container: HTMLElement) =>
  [...container.querySelectorAll('span')].map((s) => s.textContent).filter(Boolean)

describe('NetworkLegend', () => {
  it('lists the query, the interactor and the categories present, in category order', () => {
    const { container } = render(
      <NetworkLegend interactions={interactions} palette={palette} tissues={[]} tissueNodeSize={false} tissueNodeColor={false} />
    )
    expect(labels(container)).toEqual(['search.legend.query', 'search.legend.interactor', 'Published', 'HI-Union'])
  })

  it('gives 3D the same items as 2D, then its own rows', () => {
    const props = { interactions, palette, tissues: [], tissueNodeSize: false, tissueNodeColor: false }
    const flat = render(<NetworkLegend {...props} />)
    const twoD = labels(flat.container)
    flat.unmount()
    const { container } = render(<NetworkLegend {...props} extra={<span>search.legend.distance</span>} />)
    expect(labels(container)).toEqual([...twoD, 'search.legend.distance'])
    expect(screen.queryByText(/legend\.height/)).toBeNull()
  })
})
