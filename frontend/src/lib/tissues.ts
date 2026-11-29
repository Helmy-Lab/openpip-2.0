/**
 * Display names for the tissue_expression annotation keys.
 *
 * Cosmetic only. *Which* tissues exist comes from the loaded data — see
 * tissuesWithData in features/search/filterInteractions — so a deployment
 * carrying tissues we have no label for still works; those keys just get
 * prettified instead. This map only makes the ones we do know read better.
 *
 * Transcribed from `annotation_type.fields` in the database, which has carried
 * them since legacy but stores them inverted ({label: key}) and is exposed by
 * no API. Worth serving from the backend if a deployment ever loads a tissue
 * set of its own; until something can import tissue annotations at all, that
 * would be a round trip to relabel constants.
 *
 * brain_0/1/2 are the reason this exists. They are YARN's PCoA clusters, not an
 * ordering anyone chose by hand, so underscore-prettifying them produced
 * "Brain 0 / 1 / 2" on screen — meaningless to a biologist. See
 * docs/project/DATA_PROVENANCE_QUESTIONS.md §5.
 */
export const TISSUE_LABELS: Record<string, string> = {
  adipose_subcutaneous: 'Adipose Subcutaneous',
  adipose_visceral_omentum: 'Adipose Visceral Omentum',
  adrenal_gland: 'Adrenal Gland',
  artery_aorta: 'Artery Aorta',
  artery_coronary: 'Artery Coronary',
  artery_tibial: 'Artery Tibial',
  brain_0: 'Brain basal ganglia',
  brain_1: 'Brain cerebellum',
  brain_2: 'Brain other',
  breast_mammary_tissue: 'Breast Mammary Tissue',
  colon_sigmoid: 'Colon Sigmoid',
  colon_transverse: 'Colon Transverse',
  esophagus_gastroesophageal_junction: 'Esophagus Gastroesophageal Junction',
  esophagus_mucosa: 'Esophagus Mucosa',
  esophagus_muscularis: 'Esophagus Muscularis',
  heart_atrial_appendage: 'Heart Atrial Appendage',
  heart_left_ventricle: 'Heart Left Ventricle',
  kidney_cortex: 'Kidney Cortex',
  liver: 'Liver',
  lung: 'Lung',
  minor_salivary_gland: 'Minor Salivary Gland',
  muscle_skeletal: 'Muscle Skeletal',
  nerve_tibial: 'Nerve Tibial',
  ovary: 'Ovary',
  pancreas: 'Pancreas',
  pituitary: 'Pituitary',
  prostate: 'Prostate',
  skin: 'Skin',
  small_intestine_terminal_ileum: 'Small Intestine Terminal Ileum',
  spleen: 'Spleen',
  stomach: 'Stomach',
  testis: 'Testis',
  thyroid: 'Thyroid',
  uterus: 'Uterus',
  vagina: 'Vagina',
  whole_blood: 'Whole Blood',
}

/**
 * A tissue key's display name. Falls back to prettifying the key, so a dataset
 * that arrives with tissues we have no label for still reads sensibly.
 */
export function tissueLabel(key: string): string {
  return (
    TISSUE_LABELS[key] ?? key.replace(/_/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase())
  )
}

/**
 * Tissue labels matching a typed prefix, for suggesting in the search box.
 *
 * Typing "in liver" only works if you already know "liver" is a tissue openPIP
 * holds. Offering the list as you type is what makes the phrase search
 * discoverable rather than a syntax to memorise — and it keeps the user to
 * names that exist, so the parser will recognise whatever they pick.
 */
export function searchTissues(prefix: string, limit = 6): string[] {
  const needle = prefix.trim().toLowerCase()
  if (needle.length < 2) return []
  const labels = Object.keys(TISSUE_LABELS).map(tissueLabel)
  const starts = labels.filter((l) => l.toLowerCase().startsWith(needle))
  const contains = labels.filter(
    (l) => !l.toLowerCase().startsWith(needle) && l.toLowerCase().includes(needle)
  )
  return [...starts, ...contains].slice(0, limit)
}

// Legacy saves the tissue filter in interaction_network.tissue_expression_array.
const SAVED_TISSUES_MAX = 100

/** As many of the selected tissues as fit legacy's 100-character column. */
export function tissuesThatFit(tissues: string[]): string {
  const kept: string[] = []
  for (const tissue of tissues) {
    if ([...kept, tissue].join(',').length > SAVED_TISSUES_MAX) break
    kept.push(tissue)
  }
  return kept.join(',')
}

/**
 * Organ systems for the tissue profile, so related tissues sit together.
 * Keys follow TISSUE_LABELS; a tissue missing here goes under OTHER_SYSTEM.
 */
export const TISSUE_SYSTEMS: { system: string; tissues: string[] }[] = [
  { system: 'Nervous system', tissues: ['brain_0', 'brain_1', 'brain_2', 'nerve_tibial'] },
  { system: 'Endocrine', tissues: ['adrenal_gland', 'pituitary', 'thyroid'] },
  {
    system: 'Cardiovascular',
    tissues: ['artery_aorta', 'artery_coronary', 'artery_tibial', 'heart_atrial_appendage', 'heart_left_ventricle'],
  },
  { system: 'Respiratory', tissues: ['lung'] },
  {
    system: 'Digestive',
    tissues: [
      'minor_salivary_gland',
      'esophagus_mucosa',
      'esophagus_muscularis',
      'esophagus_gastroesophageal_junction',
      'stomach',
      'small_intestine_terminal_ileum',
      'colon_transverse',
      'colon_sigmoid',
      'liver',
      'pancreas',
    ],
  },
  { system: 'Urinary', tissues: ['kidney_cortex'] },
  {
    system: 'Reproductive',
    tissues: ['breast_mammary_tissue', 'ovary', 'uterus', 'vagina', 'testis', 'prostate'],
  },
  { system: 'Blood and immune', tissues: ['whole_blood', 'spleen'] },
  {
    system: 'Muscle, skin and fat',
    tissues: ['muscle_skeletal', 'skin', 'adipose_subcutaneous', 'adipose_visceral_omentum'],
  },
]
export const OTHER_SYSTEM = 'Other'

/** A tissue's organ system. */
export function tissueSystem(key: string): string {
  return TISSUE_SYSTEMS.find((g) => g.tissues.includes(key))?.system ?? OTHER_SYSTEM
}

export type SpecificityCategory =
  | 'tissueEnriched'
  | 'groupEnriched'
  | 'tissueEnhanced'
  | 'lowSpecificity'
  | 'notDetected'

/** Expression at or above this counts as detected (HPA: 1 nTPM). */
export const DETECTED = 1
/** How many times higher counts as enriched or enhanced (HPA: four-fold). */
export const FOLD = 4

/**
 * The Human Protein Atlas's RNA tissue specificity category, computed from the
 * expression values openPIP holds (HPA defines these on nTPM; the values are
 * used as they are). Checked in this order, the first that holds wins:
 *
 * - Not detected: below DETECTED in every tissue.
 * - Tissue enriched: the highest tissue is detected and at least FOLD times
 *   the second highest.
 * - Group enriched: for a group of the top 2–5 tissues, every one detected and
 *   their mean at least FOLD times the highest tissue outside the group.
 * - Tissue enhanced: at least one detected tissue at least FOLD times the mean
 *   of all tissues.
 * - Low tissue specificity: detected somewhere, none of the above.
 *
 * Returns the category and the tissues it names (the enriched, group or
 * enhanced ones; none for the last two). Null when there are no values.
 */
export function specificityCategory(
  values: Record<string, number>
): { category: SpecificityCategory; tissues: string[] } | null {
  const sorted = Object.entries(values)
    .filter(([, v]) => Number.isFinite(v))
    .sort((a, b) => b[1] - a[1])
  if (sorted.length === 0) return null
  const [top, second] = sorted
  if (top[1] < DETECTED) return { category: 'notDetected', tissues: [] }
  if (top[1] >= FOLD * (second?.[1] ?? 0)) return { category: 'tissueEnriched', tissues: [top[0]] }
  for (let k = 2; k <= Math.min(5, sorted.length - 1); k++) {
    const group = sorted.slice(0, k)
    if (group.some(([, v]) => v < DETECTED)) break
    const mean = group.reduce((s, [, v]) => s + v, 0) / k
    if (mean >= FOLD * sorted[k][1]) return { category: 'groupEnriched', tissues: group.map(([t]) => t) }
  }
  const overall = sorted.reduce((s, [, v]) => s + v, 0) / sorted.length
  const enhanced = sorted.filter(([, v]) => v >= DETECTED && v >= FOLD * overall).map(([t]) => t)
  if (enhanced.length) return { category: 'tissueEnhanced', tissues: enhanced }
  return { category: 'lowSpecificity', tissues: [] }
}
