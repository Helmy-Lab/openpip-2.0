import {
  AdditiveBlending,
  BackSide,
  BufferAttribute,
  BufferGeometry,
  CatmullRomCurve3,
  Color,
  Float32BufferAttribute,
  Group,
  LineBasicMaterial,
  LineSegments,
  Mesh,
  MeshLambertMaterial,
  MeshPhysicalMaterial,
  NormalBlending,
  ShaderMaterial,
  SphereGeometry,
  TubeGeometry,
  Vector3,
} from 'three'
import { plddtColor } from '../alphafold'
import type { CaTrace } from './mmcifCa'
import type { GlobeStyle } from '../../searchStore'

// A rim that brightens toward the silhouette, in the protein's colour: the
// tint that makes the glass read as belonging to its node.
const FRESNEL_VERT = /* glsl */ `
  varying vec3 vN;
  varying vec3 vV;
  void main() {
    vec4 wp = modelMatrix * vec4(position, 1.0);
    vN = normalize(mat3(modelMatrix) * normal);
    vV = normalize(cameraPosition - wp.xyz);
    gl_Position = projectionMatrix * viewMatrix * wp;
  }`
const FRESNEL_FRAG = /* glsl */ `
  uniform vec3 uColor;
  uniform float uIntensity;
  uniform float uPower;
  varying vec3 vN;
  varying vec3 vV;
  void main() {
    float f = pow(1.0 - clamp(dot(normalize(vN), normalize(vV)), 0.0, 1.0), uPower);
    gl_FragColor = vec4(uColor, clamp(f * uIntensity, 0.0, 1.0));
  }`

/** Three great circles round the globe, so a turn of it can be seen. */
function armillary(): BufferGeometry {
  const seg = 96
  const pts: number[] = []
  const circle = (fn: (a: number) => [number, number, number]) => {
    for (let i = 0; i < seg; i++) pts.push(...fn((i / seg) * Math.PI * 2), ...fn(((i + 1) / seg) * Math.PI * 2))
  }
  circle((a) => [Math.cos(a), 0, Math.sin(a)])
  circle((a) => [Math.cos(a), Math.sin(a), 0])
  circle((a) => [0, Math.sin(a), Math.cos(a)])
  const g = new BufferGeometry()
  g.setAttribute('position', new Float32BufferAttribute(pts, 3))
  return g
}

export interface GlobeLook {
  dark: boolean
  /** The theme's text colour, for the rings. */
  ink: string
  /** The canvas colour, which the solid globe's tint is mixed toward. */
  background: string
}

export type { GlobeStyle }

/**
 * The glass globe a selected protein opens into, after the prototype: a
 * faint clear-coated shell, a rim tinted with the node's colour, and three
 * rings. The rings and the backbone sit in `holder`, which is what a drag
 * turns; the camera and the rest of the network stay where they are.
 */
export class GlobeShell {
  readonly group = new Group()
  readonly holder = new Group()
  private readonly glass: Mesh<SphereGeometry, MeshPhysicalMaterial>
  private readonly rim: Mesh<SphereGeometry, ShaderMaterial>
  /**
   * The solid style: only the sphere's far inner surface is painted, so the
   * globe reads as an opaque ball yet the backbone in front stays in view.
   */
  private readonly solid: Mesh<SphereGeometry, MeshLambertMaterial>
  private readonly rings: LineSegments<BufferGeometry, LineBasicMaterial>
  private backbone: Group | null = null
  /** Where the residue under a track's pointer sits, on the backbone. */
  private readonly marker: Mesh<SphereGeometry, MeshLambertMaterial>

  constructor(
    readonly radius: number,
    private readonly color: string,
    look: GlobeLook,
    style: GlobeStyle
  ) {
    const sphere = new SphereGeometry(1, 64, 40)
    this.glass = new Mesh(
      sphere,
      new MeshPhysicalMaterial({
        roughness: 0.16,
        metalness: 0,
        clearcoat: 0.6,
        clearcoatRoughness: 0.2,
        transparent: true,
        depthWrite: false,
      })
    )
    this.glass.scale.setScalar(radius)
    this.glass.renderOrder = 2
    this.rim = new Mesh(
      sphere.clone(),
      new ShaderMaterial({
        uniforms: { uColor: { value: new Color() }, uIntensity: { value: 1.1 }, uPower: { value: 3 } },
        vertexShader: FRESNEL_VERT,
        fragmentShader: FRESNEL_FRAG,
        transparent: true,
        depthWrite: false,
      })
    )
    this.rim.scale.setScalar(radius * 1.004)
    this.rim.renderOrder = 3
    this.solid = new Mesh(sphere.clone(), new MeshLambertMaterial({ side: BackSide }))
    this.solid.scale.setScalar(radius)
    this.rings = new LineSegments(armillary(), new LineBasicMaterial({ transparent: true, depthWrite: false }))
    this.rings.scale.setScalar(radius * 1.012)
    this.marker = new Mesh(
      new SphereGeometry(radius * 0.05, 16, 12),
      new MeshLambertMaterial({ transparent: true, opacity: 0.85, depthWrite: false })
    )
    this.marker.visible = false
    this.marker.renderOrder = 4
    this.holder.add(this.rings, this.marker)
    this.group.add(this.solid, this.glass, this.rim, this.holder)
    this.setLook(look)
    this.setStyle(style)
  }

  setStyle(style: GlobeStyle) {
    this.glass.visible = style === 'glass'
    this.solid.visible = style === 'solid'
  }

  setLook({ dark, ink, background }: GlobeLook) {
    // Light enough that the pLDDT colours of the backbone still read on it.
    this.solid.material.color.set(this.color).lerp(new Color(background), dark ? 0.45 : 0.6)
    this.glass.material.color.set(dark ? 0xdfe8ff : 0xc4cad6)
    this.glass.material.opacity = dark ? 0.1 : 0.2
    const rim = this.rim.material
    // Additive glow reads on a dark canvas; on a light one it would wash out.
    rim.blending = dark ? AdditiveBlending : NormalBlending
    rim.uniforms.uColor.value.set(this.color).lerp(new Color(dark ? 0xffffff : 0x000000), dark ? 0.5 : 0.4)
    rim.needsUpdate = true
    this.rings.material.color.set(ink)
    this.marker.material.color.set(ink)
    this.rings.material.opacity = dark ? 0.28 : 0.35
  }

  /** Mark a residue (label_seq_id) on the backbone, or nothing. */
  setMarker(seq: number | null) {
    const at = seq === null ? undefined : (this.backbone?.userData.positions as Map<number, Vector3> | undefined)?.get(seq)
    this.marker.visible = !!at
    if (at) this.marker.position.copy(at)
  }

  /** Swap the structure inside; null empties the globe. */
  setBackbone(backbone: Group | null) {
    if (this.backbone) {
      this.holder.remove(this.backbone)
      this.backbone.traverse((o) => {
        const m = o as Mesh
        m.geometry?.dispose()
        ;(m.material as MeshLambertMaterial | undefined)?.dispose()
      })
    }
    this.backbone = backbone
    if (backbone) this.holder.add(backbone)
  }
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
  const scale = extent > 0 ? (radius * 0.8) / extent : 1
  const tube = radius * 0.018
  const neutralColor = new Color(neutral)
  const positions = new Map<number, Vector3>()
  group.userData.positions = positions

  for (const run of trace) {
    if (run.length < 2) continue
    const points = run.map((r) => new Vector3(r.x, r.y, r.z).sub(centre).multiplyScalar(scale))
    run.forEach((r, i) => positions.set(r.seq, points[i]))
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
