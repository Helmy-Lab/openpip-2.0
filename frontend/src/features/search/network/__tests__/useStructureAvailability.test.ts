import { renderHook, waitFor } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { describe, it, expect } from 'vitest'
import { createElement } from 'react'
import { useStructureAvailability } from '../useStructureAvailability'
import { server } from '../../../../mocks/server'
import { http, HttpResponse } from 'msw'

function wrapper({ children }: { children: React.ReactNode }) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  return createElement(QueryClientProvider, { client: qc }, children)
}

describe('useStructureAvailability', () => {
  it('returns the best PDB ID when RCSB has results for Q92934', async () => {
    const { result } = renderHook(() => useStructureAvailability('Q92934'), { wrapper })
    await waitFor(() => expect(result.current.loading).toBe(false))
    expect(result.current.pdbId).toBe('2BID')
    expect(result.current.error).toBe(false)
  })

  it('returns null pdbId when no PDB structure exists', async () => {
    const { result } = renderHook(() => useStructureAvailability('P00000'), { wrapper })
    await waitFor(() => expect(result.current.loading).toBe(false))
    expect(result.current.pdbId).toBeNull()
    expect(result.current.error).toBe(false)
  })

  it('searches the field RCSB accepts for UniProt accessions', async () => {
    // RCSB answers 400 for text search on ...uniprot_ids, which once left the
    // PDB option disabled for every protein.
    let attribute: unknown
    server.use(
      http.post('https://search.rcsb.org/rcsbsearch/v2/query', async ({ request }) => {
        const body = (await request.json()) as { query: { parameters: { attribute: string; value: string[] } } }
        attribute = body.query.parameters.attribute
        expect(body.query.parameters.value).toEqual(['Q07817'])
        return HttpResponse.json({ total_count: 1, result_set: [{ identifier: '1MAZ', score: 1 }] })
      })
    )
    const { result } = renderHook(() => useStructureAvailability('Q07817-1'), { wrapper })
    await waitFor(() => expect(result.current.pdbId).toBe('1MAZ'))
    expect(attribute).toBe(
      'rcsb_polymer_entity_container_identifiers.reference_sequence_identifiers.database_accession'
    )
  })

  it('is in loading state initially', () => {
    const { result } = renderHook(() => useStructureAvailability('Q92934'), { wrapper })
    expect(result.current.loading).toBe(true)
  })

  it('is idle (not loading) when uniprotId is empty', () => {
    const { result } = renderHook(() => useStructureAvailability(''), { wrapper })
    expect(result.current.loading).toBe(false)
  })

  it('returns error:true when RCSB returns a non-OK status', async () => {
    server.use(
      http.post('https://search.rcsb.org/rcsbsearch/v2/query', () => {
        return HttpResponse.json({ message: 'Internal Server Error' }, { status: 500 })
      })
    )
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } })
    const { result } = renderHook(() => useStructureAvailability('Q92934'), {
      wrapper: ({ children }: { children: React.ReactNode }) =>
        createElement(QueryClientProvider, { client: qc }, children),
    })
    await waitFor(() => expect(result.current.loading).toBe(false), { timeout: 3000 })
    expect(result.current.error).toBe(true)
    expect(result.current.pdbId).toBeNull()
  })
})
