import { useQuery } from '@tanstack/react-query'
import { useAlphaFoldEntry } from './alphafold'
import { pdbCifUrl, useStructureAvailability } from './useStructureAvailability'
import type { StructureSource } from '../searchStore'
import { parseCaTrace, type CaTrace } from './three/mmcifCa'

async function fetchTrace(url: string): Promise<CaTrace> {
  const res = await fetch(url)
  if (!res.ok) throw new Error(`Structure download failed: ${res.status}`)
  return parseCaTrace(await res.text())
}

export type ModelCoordinates =
  | { status: 'loading' }
  | { status: 'none' }
  | { status: 'ready'; trace: CaTrace }

/**
 * The Cα trace of the model the Protein Info tab shows: the AlphaFold
 * prediction, or the best RCSB entry. The URLs come from the same lookups the
 * Mol* viewer uses (useAlphaFoldEntry, useStructureAvailability), and the
 * file is the one Mol* downloads.
 */
export function useModelCoordinates(uniprotId: string, source: StructureSource): ModelCoordinates {
  const alphafold = useAlphaFoldEntry(source === 'alphafold' ? uniprotId : '')
  const pdb = useStructureAvailability(source === 'pdb' ? uniprotId : '')
  const url =
    source === 'alphafold'
      ? alphafold.data?.cifUrl ?? null
      : pdb.pdbId
        ? pdbCifUrl(pdb.pdbId)
        : null
  const lookupPending = source === 'alphafold' ? alphafold.isLoading : pdb.loading
  const trace = useQuery<CaTrace>({
    queryKey: ['model-ca-trace', url],
    queryFn: () => fetchTrace(url!),
    enabled: !!url,
    staleTime: 86_400_000,
    retry: 1,
  })
  if (lookupPending || (url && trace.isLoading)) return { status: 'loading' }
  if (!url || !trace.data || trace.data.length === 0) return { status: 'none' }
  return { status: 'ready', trace: trace.data }
}
