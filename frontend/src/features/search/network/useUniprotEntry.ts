import { useQuery } from '@tanstack/react-query'
import { baseAccession } from './uniprot'

export type UniprotFeatureKind = 'domain' | 'region' | 'disordered' | 'motif' | 'binding' | 'active'

/** A sequence feature, in UniProt (and AlphaFold model) residue numbering. */
export interface UniprotFeature {
  kind: UniprotFeatureKind
  start: number
  end: number
  description: string
}

/** The parts of a UniProt entry the summary tab and the structure tracks show. */
export interface UniprotEntry {
  organism: string | null
  length: number | null
  /** Daltons. */
  mass: number | null
  function: string | null
  keywords: string[]
  /** The canonical sequence, for the residue readout and copying a stretch. */
  sequence: string | null
  features: UniprotFeature[]
}

interface UniprotJson {
  organism?: { scientificName?: string; commonName?: string }
  sequence?: { length?: number; molWeight?: number; value?: string }
  comments?: { commentType: string; texts?: { value: string }[] }[]
  keywords?: { name: string; category: string }[]
  features?: {
    type: string
    description?: string
    location?: { start?: { value?: number }; end?: { value?: number } }
    ligand?: { name?: string }
  }[]
}

const FEATURE_KINDS: Record<string, UniprotFeatureKind> = {
  Domain: 'domain',
  Region: 'region',
  Motif: 'motif',
  'Binding site': 'binding',
  'Active site': 'active',
}

function parseFeatures(json: UniprotJson): UniprotFeature[] {
  return (json.features ?? []).flatMap((f) => {
    let kind = FEATURE_KINDS[f.type]
    const start = f.location?.start?.value
    const end = f.location?.end?.value
    // Positions can be unknown ('?'), which UniProt sends without a value.
    if (!kind || !Number.isFinite(start) || !Number.isFinite(end)) return []
    if (kind === 'region' && f.description === 'Disordered') kind = 'disordered'
    return [{ kind, start: start!, end: end!, description: f.description || f.ligand?.name || f.type }]
  })
}

export function parseUniprotEntry(json: UniprotJson): UniprotEntry {
  const { scientificName, commonName } = json.organism ?? {}
  return {
    organism: scientificName
      ? commonName ? `${scientificName} (${commonName})` : scientificName
      : null,
    length: json.sequence?.length ?? null,
    mass: json.sequence?.molWeight ?? null,
    function:
      json.comments
        ?.filter((c) => c.commentType === 'FUNCTION')
        .flatMap((c) => c.texts ?? [])
        .map((x) => x.value)
        .join(' ') || null,
    // "Technical term" keywords (3D-structure, Reference proteome) say nothing
    // about the protein's biology.
    keywords: (json.keywords ?? [])
      .filter((k) => k.category !== 'Technical term')
      .map((k) => k.name),
    sequence: json.sequence?.value ?? null,
    features: parseFeatures(json),
  }
}

async function fetchUniprotEntry(uniprotId: string): Promise<UniprotEntry> {
  const res = await fetch(
    `https://rest.uniprot.org/uniprotkb/${baseAccession(uniprotId)}.json` +
      '?fields=organism_name,length,mass,cc_function,keyword,sequence,' +
      'ft_domain,ft_region,ft_motif,ft_binding,ft_act_site'
  )
  if (!res.ok) throw new Error(`UniProt lookup failed: ${res.status}`)
  return parseUniprotEntry(await res.json())
}

export function useUniprotEntry(uniprotId: string) {
  return useQuery<UniprotEntry>({
    queryKey: ['uniprot-entry', uniprotId],
    queryFn: () => fetchUniprotEntry(uniprotId),
    staleTime: 86_400_000,
    retry: 1,
    enabled: !!uniprotId,
  })
}
