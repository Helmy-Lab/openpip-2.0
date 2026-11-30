import { useMemo } from 'react'
import { useEnrichment } from '../../../api/enrichment'
import { useSearchStore } from '../searchStore'
import { filterProteinsAndInteractions } from '../filterInteractions'

/**
 * The enrichment the result tables already run, read from the same cached
 * query: the gene list is built exactly as ResultTablePanel builds it, so the
 * query key matches and no second g:Profiler request is made.
 */
export function useNetworkEnrichment() {
  const allProteins = useSearchStore((s) => s.allProteins)
  const allInteractions = useSearchStore((s) => s.allInteractions)
  const queryProteinIds = useSearchStore((s) => s.queryProteinIds)
  const scoreFilter = useSearchStore((s) => s.scoreFilter)
  const categoryFilter = useSearchStore((s) => s.categoryFilter)
  const annotationFilter = useSearchStore((s) => s.annotationFilter)
  const filterMode = useSearchStore((s) => s.filterMode)
  const tissueFilter = useSearchStore((s) => s.tissueFilter)
  const geneNames = useMemo(
    () =>
      filterProteinsAndInteractions(
        allProteins,
        allInteractions,
        { scoreFilter, categoryFilter, annotationFilter, filterMode, tissueFilter },
        queryProteinIds
      ).proteins.map((p) => p.protein_gene_name),
    [allProteins, allInteractions, scoreFilter, categoryFilter, annotationFilter, filterMode, tissueFilter, queryProteinIds]
  )
  return useEnrichment(geneNames)
}
