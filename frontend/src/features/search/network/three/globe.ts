import {
  BufferAttribute,
  CatmullRomCurve3,
  Color,
  Group,
  Mesh,
  MeshLambertMaterial,
  SphereGeometry,
  TubeGeometry,
  Vector3,
} from 'three'
import { PLDDT_BANDS } from '../alphafold'
import type { CaTrace } from './mmcifCa'

/** The AlphaFold band colour for a pLDDT, as on the Proteins page. */
export function plddtColor(plddt: number): string {
  if (plddt > 90) return PLDDT_BANDS[0].color
  if (plddt > 70) return PLDDT_BANDS[1].color
  if (plddt > 50) return PLDDT_BANDS[2].color
  return PLDDT_BANDS[3].color
}

/** The translucent shell around a selected protein. Matte, like the nodes. */
export function buildGlobeShell(radius: number, color: string): Mesh {
  return new Mesh(
    new SphereGeometry(radius, 48, 32),
    new MeshLambertMaterial({ color, transparent: true, opacity: 0.16, depthWrite: false })
  )
}

/**
 * The backbone as a smooth tube through the Cα atoms, centred and scaled to
 * fit inside a globe of `radius`. AlphaFold models are coloured by pLDDT band
 * (stored in the B-factor column); PDB entries take the neutral colour.
 */
export function buildBackbone(trace: CaTrace, radius: number, mode: 'plddt' | 'neutral', neutral: string): Group {
  const group = new Group()
  const all = trace.flat()
  const centre = new Vector3()
  for (const r of all) centre.add(new Vector3(r.x, r.y, r.z))
  centre.divideScalar(all.length)
  let extent = 0
  for (const r of all) extent = Math.max(extent, centre.distanceTo(new Vector3(r.x, r.y, r.z)))
  const scale = extent > 0 ? (radius * 0.82) / extent : 1
  const tube = radius * 0.018
  const neutralColor = new Color(neutral)

  for (const run of trace) {
    if (run.length < 2) continue
    const points = run.map((r) => new Vector3(r.x, r.y, r.z).sub(centre).multiplyScalar(scale))
    const segments = Math.max(8, run.length * 4)
    const radial = 6
    const geometry = new TubeGeometry(new CatmullRomCurve3(points), segments, tube, radial, false)
    // One ring of radial+1 vertices per segment step; each step maps back to a residue.
    const colors = new Float32Array((segments + 1) * (radial + 1) * 3)
    const c = new Color()
    for (let i = 0; i <= segments; i++) {
      const residue = run[Math.round((i / segments) * (run.length - 1))]
      if (mode === 'plddt') c.set(plddtColor(residue.b))
      else c.copy(neutralColor)
      for (let j = 0; j <= radial; j++) c.toArray(colors, (i * (radial + 1) + j) * 3)
    }
    geometry.setAttribute('color', new BufferAttribute(colors, 3))
    group.add(new Mesh(geometry, new MeshLambertMaterial({ vertexColors: true })))
  }
  return group
}
