import type { CaResidue, CaTrace } from './three/mmcifCa'

/**
 * Per-residue structure data for the sequence tracks: the first chain of a
 * model, in label_seq_id order. For an AlphaFold model that is the whole
 * protein in UniProt numbering, and B is the residue's pLDDT.
 */
export function residueTable(trace: CaTrace): CaResidue[] {
  const chain = trace[0]?.[0]?.chain
  return trace.flat().filter((r) => r.chain === chain).sort((a, b) => a.seq - b.seq)
}

export interface ResidueBin {
  start: number
  end: number
  /** Mean pLDDT over the bin. */
  mean: number
}

/** One bar per residue, or per run of residues when there are more than `maxBars`. */
export function binResidues(residues: CaResidue[], maxBars: number): ResidueBin[] {
  const size = Math.max(1, Math.ceil(residues.length / Math.max(1, maxBars)))
  const bins: ResidueBin[] = []
  for (let i = 0; i < residues.length; i += size) {
    const chunk = residues.slice(i, i + size)
    bins.push({
      start: chunk[0].seq,
      end: chunk[chunk.length - 1].seq,
      mean: chunk.reduce((sum, r) => sum + r.b, 0) / chunk.length,
    })
  }
  return bins
}

export interface RangeStats {
  count: number
  mean: number
  min: number
  max: number
}

/** pLDDT over the residues from start to end, inclusive; null when none are modelled. */
export function rangeStats(residues: CaResidue[], start: number, end: number): RangeStats | null {
  const inRange = residues.filter((r) => r.seq >= start && r.seq <= end)
  if (!inRange.length) return null
  const bs = inRange.map((r) => r.b)
  return {
    count: inRange.length,
    mean: bs.reduce((a, b) => a + b, 0) / bs.length,
    min: Math.min(...bs),
    max: Math.max(...bs),
  }
}

/** Contacts: Cα within this many ångström… */
export const CONTACT_CUTOFF = 8
/** …of a residue at least this many positions away along the chain. */
export const CONTACT_MIN_SEPARATION = 3

/** The residues in contact with `seq`, in sequence order. */
export function contactsOf(residues: CaResidue[], seq: number): number[] {
  const at = residues.find((r) => r.seq === seq)
  if (!at) return []
  return residues
    .filter(
      (r) =>
        Math.abs(r.seq - seq) >= CONTACT_MIN_SEPARATION &&
        Math.hypot(r.x - at.x, r.y - at.y, r.z - at.z) <= CONTACT_CUTOFF
    )
    .map((r) => r.seq)
}

export interface PaeMatrix {
  /** Residues along each side. */
  n: number
  /** The plot's colour scale tops out here (Å). */
  max: number
  /** Row-major: values[(aligned - 1) * n + (scored - 1)]. */
  values: Float32Array
}

/**
 * The AlphaFold DB PAE file: an array holding one object with
 * `predicted_aligned_error` (rows = aligned residue, columns = scored
 * residue) and `max_predicted_aligned_error`. Null for anything else.
 */
export function parsePae(json: unknown): PaeMatrix | null {
  const doc = (Array.isArray(json) ? json[0] : json) as
    | { predicted_aligned_error?: number[][]; max_predicted_aligned_error?: number }
    | undefined
  const rows = doc?.predicted_aligned_error
  if (!Array.isArray(rows) || rows.length === 0) return null
  const n = rows.length
  const values = new Float32Array(n * n)
  let max = 0
  for (let i = 0; i < n; i++) {
    if (!Array.isArray(rows[i]) || rows[i].length !== n) return null
    for (let j = 0; j < n; j++) {
      values[i * n + j] = rows[i][j]
      max = Math.max(max, rows[i][j])
    }
  }
  return { n, max: doc?.max_predicted_aligned_error ?? max, values }
}

/** Mean PAE over aligned a..b × scored c..d (1-based, inclusive). */
export function paeBoxMean(pae: PaeMatrix, a: number, b: number, c: number, d: number): number {
  let sum = 0
  let count = 0
  for (let i = a; i <= b; i++) {
    for (let j = c; j <= d; j++) {
      sum += pae.values[(i - 1) * pae.n + (j - 1)]
      count++
    }
  }
  return count ? sum / count : 0
}
