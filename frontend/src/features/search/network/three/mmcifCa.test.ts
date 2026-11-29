import { describe, it, expect } from 'vitest'
import { parseCaTrace } from './mmcifCa'

const CIF = `data_TEST
#
_entry.id TEST
#
loop_
_atom_site.group_PDB
_atom_site.id
_atom_site.type_symbol
_atom_site.label_atom_id
_atom_site.label_alt_id
_atom_site.label_comp_id
_atom_site.label_asym_id
_atom_site.label_seq_id
_atom_site.Cartn_x
_atom_site.Cartn_y
_atom_site.Cartn_z
_atom_site.B_iso_or_equiv
_atom_site.auth_asym_id
_atom_site.pdbx_PDB_model_num
ATOM 1 N N . MET A 1 0.0 0.0 0.0 91.0 A 1
ATOM 2 C CA . MET A 1 1.0 0.0 0.0 91.5 A 1
ATOM 3 C CA A ALA A 2 4.8 0.0 0.0 72.0 A 1
ATOM 4 C CA B ALA A 2 4.9 0.1 0.0 72.0 A 1
ATOM 5 C "C1'" . ALA A 2 5.0 0.0 0.0 72.0 A 1
ATOM 6 C CA . GLY A 3 8.6 0.0 0.0 40.0 A 1
ATOM 7 C CA . GLY A 9 30.0 0.0 0.0 40.0 A 1
HETATM 8 C CA . HOH A . 0.0 0.0 0.0 10.0 A 1
ATOM 9 C CA . MET B 1 0.0 5.0 0.0 80.0 B 1
ATOM 10 C CA . MET A 1 9.0 9.0 9.0 10.0 A 2
#
`

describe('parseCaTrace', () => {
  it('reads Cα of the first model, first alternate location only', () => {
    const runs = parseCaTrace(CIF)
    const all = runs.flat()
    expect(all.map((r) => `${r.chain}${r.seq}`)).toEqual(['A1', 'A2', 'A3', 'A9', 'B1'])
    expect(all[0]).toMatchObject({ x: 1, y: 0, z: 0, b: 91.5 })
    expect(all[1].x).toBe(4.8)
  })

  it('breaks the trace at chain changes and at gaps', () => {
    const runs = parseCaTrace(CIF)
    expect(runs.map((r) => r.length)).toEqual([3, 1, 1])
  })

  it('returns nothing when there is no atom_site loop', () => {
    expect(parseCaTrace('data_X\n_entry.id X\n')).toEqual([])
  })
})
