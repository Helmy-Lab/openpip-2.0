/**
 * The Cα trace of a model, read straight from its mmCIF: enough to draw the
 * backbone as a tube in the 3D globe without loading Mol*'s parser.
 *
 * Reads only the `_atom_site` loop, only the first model, and only the first
 * alternate location of each Cα. Polymer residues only (ATOM records).
 */

export interface CaResidue {
  chain: string
  /** label_seq_id: the position along the entity sequence. */
  seq: number
  x: number
  y: number
  z: number
  /** B-factor column; AlphaFold stores per-residue pLDDT here. */
  b: number
}

/** One continuous run of Cα atoms: a chain, split wherever residues are missing. */
export type CaTrace = CaResidue[][]

// Quoted values may hold spaces; a quote only closes before whitespace.
const TOKEN = /'(?:[^']|'(?!\s|$))*'|"(?:[^"]|"(?!\s|$))*"|\S+/g

function unquote(v: string): string {
  return (v.startsWith("'") && v.endsWith("'")) || (v.startsWith('"') && v.endsWith('"')) ? v.slice(1, -1) : v
}

/** Cα more than this far apart (Å) are not neighbours; the gap breaks the tube. */
const MAX_CA_STEP = 4.5

export function parseCaTrace(cif: string): CaTrace {
  const lines = cif.split(/\r?\n/)
  let i = 0
  // Find the loop whose columns are _atom_site.*
  for (; i < lines.length; i++) {
    if (lines[i].trim() === 'loop_' && lines[i + 1]?.trim().startsWith('_atom_site.')) break
  }
  if (i >= lines.length) return []
  i++
  const cols: string[] = []
  while (i < lines.length && lines[i].trim().startsWith('_atom_site.')) {
    cols.push(lines[i].trim().slice('_atom_site.'.length).split(/\s/)[0])
    i++
  }
  const col = (name: string) => cols.indexOf(name)
  const iGroup = col('group_PDB')
  const iAtom = col('label_atom_id')
  const iAlt = col('label_alt_id')
  const iChain = col('auth_asym_id') >= 0 ? col('auth_asym_id') : col('label_asym_id')
  const iSeq = col('label_seq_id')
  const iX = col('Cartn_x')
  const iY = col('Cartn_y')
  const iZ = col('Cartn_z')
  const iB = col('B_iso_or_equiv')
  const iModel = col('pdbx_PDB_model_num')
  if ([iAtom, iChain, iSeq, iX, iY, iZ].some((c) => c < 0)) return []

  const residues: CaResidue[] = []
  const seen = new Set<string>()
  let firstModel: string | null = null
  // Rows may wrap across lines; gather tokens until a row is full.
  let row: string[] = []
  for (; i < lines.length; i++) {
    const line = lines[i]
    const trimmed = line.trim()
    if (!trimmed) continue
    if (row.length === 0 && (trimmed === '#' || trimmed === 'loop_' || trimmed.startsWith('_') || trimmed.startsWith('data_'))) break
    row.push(...(trimmed.match(TOKEN) ?? []).map(unquote))
    if (row.length < cols.length) continue
    const r = row
    row = []
    if (iModel >= 0) {
      firstModel ??= r[iModel]
      if (r[iModel] !== firstModel) break
    }
    if (iGroup >= 0 && r[iGroup] !== 'ATOM') continue
    if (r[iAtom] !== 'CA') continue
    const key = `${r[iChain]}:${r[iSeq]}`
    if (seen.has(key)) continue // a second alternate location
    if (iAlt >= 0 && r[iAlt] !== '.' && r[iAlt] !== '?' && r[iAlt] !== 'A') continue
    const seq = parseInt(r[iSeq], 10)
    const x = parseFloat(r[iX])
    const y = parseFloat(r[iY])
    const z = parseFloat(r[iZ])
    if (![seq, x, y, z].every(Number.isFinite)) continue
    seen.add(key)
    residues.push({ chain: r[iChain], seq, x, y, z, b: iB >= 0 ? parseFloat(r[iB]) || 0 : 0 })
  }

  const runs: CaTrace = []
  let run: CaResidue[] = []
  for (const res of residues) {
    const prev = run[run.length - 1]
    const broken =
      prev &&
      (prev.chain !== res.chain ||
        Math.hypot(res.x - prev.x, res.y - prev.y, res.z - prev.z) > MAX_CA_STEP)
    if (broken) {
      runs.push(run)
      run = []
    }
    run.push(res)
  }
  if (run.length) runs.push(run)
  return runs
}
