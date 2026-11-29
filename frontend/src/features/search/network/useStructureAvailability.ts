import { useQuery } from '@tanstack/react-query'
import { baseAccession } from './uniprot'

interface RcsbSearchResponse {
  total_count: number
  result_set: Array<{ identifier: string; score: number }>
}

async function fetchBestPdbId(uniprotId: string): Promise<string | null> {
  const res = await fetch('https://search.rcsb.org/rcsbsearch/v2/query', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      query: {
        type: 'terminal',
        service: 'text',
        parameters: {
          // RCSB stopped allowing text search on ...uniprot_ids (it answers
          // 400 for every protein); the reference-sequence accession holds
          // the same UniProt accessions and is searchable.
          attribute:
            'rcsb_polymer_entity_container_identifiers.reference_sequence_identifiers.database_accession',
          operator: 'in',
          negation: false,
          value: [baseAccession(uniprotId)],
        },
      },
      return_type: 'entry',
      request_options: {
        paginate: { start: 0, rows: 1 },
        sort: [{ sort_by: 'score', direction: 'desc' }],
      },
    }),
  })

  if (!res.ok) throw new Error(`RCSB search failed: ${res.status}`)

  const data: RcsbSearchResponse = await res.json()
  return data.result_set?.[0]?.identifier?.trim() || null
}

/** The mmCIF for an RCSB entry; what Mol* and the 3D globe both load. */
export function pdbCifUrl(pdbId: string) {
  return `https://files.rcsb.org/download/${pdbId.toUpperCase()}.cif`
}

export function useStructureAvailability(uniprotId: string): {
  pdbId: string | null
  loading: boolean
  error: boolean
} {
  const { data, isLoading, isError } = useQuery<string | null>({
    queryKey: ['rcsb-pdb', uniprotId],
    queryFn: () => fetchBestPdbId(uniprotId),
    staleTime: 86_400_000,
    retry: 1,
    enabled: !!uniprotId,
  })

  return {
    pdbId: data ?? null,
    loading: isLoading,
    error: isError,
  }
}
