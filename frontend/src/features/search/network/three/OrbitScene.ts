import {
  AmbientLight,
  BufferGeometry,
  Color,
  DirectionalLight,
  DynamicDrawUsage,
  Float32BufferAttribute,
  Group,
  InstancedMesh,
  Line,
  LineBasicMaterial,
  LineDashedMaterial,
  LineSegments,
  Matrix4,
  Mesh,
  MeshLambertMaterial,
  Object3D,
  PerspectiveCamera,
  Points,
  PointsMaterial,
  Quaternion,
  Scene,
  SphereGeometry,
  Vector3,
  WebGLRenderer,
  type InterleavedBufferAttribute,
} from 'three'
import { OrbitControls } from 'three/addons/controls/OrbitControls.js'
import { LineSegments2 } from 'three/addons/lines/LineSegments2.js'
import { LineSegmentsGeometry } from 'three/addons/lines/LineSegmentsGeometry.js'
import { LineMaterial } from 'three/addons/lines/LineMaterial.js'
import { Line2 } from 'three/addons/lines/Line2.js'
import { LineGeometry } from 'three/addons/lines/LineGeometry.js'
import { LabelLayer, type LabelPlacement, type LabelSpec } from './labels'
import { pickEdge, pickNode, SLOP, type Rect, type ScreenEdge, type ScreenNode } from './picking'
import { buildBackbone, GlobeShell, type GlobeStyle } from './globe'
import type { CaTrace } from './mmcifCa'
import type { CameraPreset } from '../../searchStore'

export interface SceneNode {
  id: number
  label: string
  x: number
  /** Height above the plane, 0 when on it. */
  y: number
  z: number
  /** Diameter in px at the default framing, as 2D sizes it; null for the default 36. */
  sizePx: number | null
  color: string
  /** Higher keeps its label when labels collide. */
  priority: number
  /** Draw a stem down to the plane (height is on and the node is lifted). */
  stem: boolean
}

export interface SceneEdge {
  id: number
  /** a === b for a protein that interacts with itself; drawn as a loop, as in 2D. */
  a: number
  b: number
  color: string
  /** Category order; one batched geometry per category. */
  group: number
}

export interface SceneData {
  nodes: SceneNode[]
  edges: SceneEdge[]
  rings: { radius: number; label: string }[]
  axis: { min: number; max: number; ticks: { y: number; label: string }[]; title: string } | null
  /** Plane radius to frame. */
  extent: number
}

export interface SceneTheme {
  background: string
  /** Rings, axis and stems. */
  line: string
  /** The PDB backbone. */
  neutral: string
  /** The theme's text colour; the globe's rings. */
  ink: string
  dark: boolean
}

export type GlobeContent =
  | { status: 'loading'; message: string }
  | { status: 'none'; message: string }
  | { status: 'ready'; trace: CaTrace; colour: 'plddt' | 'neutral' }

export interface SceneCallbacks {
  onHover: (hit: { kind: 'node' | 'edge'; id: number; clientX: number; clientY: number } | null) => void
  onNodeClick: (id: number) => void
  onEdgeClick: (id: number) => void
  onBackgroundClick: () => void
  onContextLost: () => void
  /** Floating panels and the legend, in canvas px: no label sits under them. */
  blockedRects: () => Rect[]
}

/** 2D draws nodes 36 px across; that is the size at the default framing. */
const NODE_PX = 36
const FOV = 35
const POLAR: Record<CameraPreset, number> = {
  angled: (58 * Math.PI) / 180,
  side: (86 * Math.PI) / 180,
  top: 0.0001,
}
/** 2D dims to opacity 0.2; mixing 80% of the way to the background matches it. */
const DIM = 0.8
const GLOBE_DIM = 0.88
/** How much of a node is left while it sits between the camera and a globe. */
const NEAR_OPACITY = 0.12
const FLIGHT_MS = 650
const CLICK_SLOP = 5
/** Radians of globe turn per px dragged. */
const TURN = 0.008
const LOOP_SEGMENTS = 18

const easeInOut = (t: number) => (t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2)

function disposeTree(obj: Object3D) {
  obj.traverse((o) => {
    const m = o as Mesh
    m.geometry?.dispose()
    const mat = m.material
    if (Array.isArray(mat)) mat.forEach((x) => x.dispose())
    else mat?.dispose()
  })
}

/** Mix toward the background in sRGB, as opacity over the canvas would. */
function mixSrgb(out: Color, base: Color, bg: Color, t: number): Color {
  const b = base.clone().convertLinearToSRGB()
  const g = bg.clone().convertLinearToSRGB()
  return out.copy(b.lerp(g, t)).convertSRGBToLinear()
}

/**
 * The 3D network: plain three.js, driven by Scene3D. Renders on demand only:
 * after a camera move, a data change or a hover, never in an idle loop.
 */
export class OrbitScene {
  private readonly renderer: WebGLRenderer
  private readonly scene = new Scene()
  private readonly camera = new PerspectiveCamera(FOV, 1, 0.5, 50000)
  private readonly controls: OrbitControls
  private readonly labels: LabelLayer
  private readonly data = new Group()
  private readonly ring: Line2
  private readonly ringMaterial: LineMaterial
  private readonly ro: ResizeObserver
  private readonly reducedMotion: boolean

  private width = 1
  private height = 1
  private leftInset = 0
  private frame = 0
  private flight: { from: [Vector3, Vector3]; to: [Vector3, Vector3]; start: number; ms: number } | null = null
  private home: [Vector3, Vector3] | null = null
  private preset: CameraPreset = 'angled'

  private nodes: SceneNode[] = []
  private nodeIndex = new Map<number, number>()
  private nodeRadius: number[] = []
  private nodeMesh: InstancedMesh | null = null
  /** Nodes between the camera and an open globe, drawn faint here instead. */
  private fadeMesh: InstancedMesh | null = null
  private baseColors: Color[] = []
  private edges: SceneEdge[] = []
  /** Per category: the batch, and which edge each of its segments belongs to. */
  private edgeBatches: { mesh: LineSegments2; owners: SceneEdge[] }[] = []
  private selectedEdgeLine: LineSegments2 | null = null
  private lineMaterials: LineMaterial[] = []
  private decor: (LineBasicMaterial | LineDashedMaterial | PointsMaterial)[] = []
  private labelPos = new Map<string, Vector3>()
  private labelSpecs: LabelSpec[] = []
  private extent = 1
  private yExtent = 0
  private worldPerPx = 1

  private lit: { nodes: Set<number> | null; edges: Set<number> | null } = { nodes: null, edges: null }
  private selectedNode: number | null = null
  private selectedEdge: number | null = null
  private hoverNode: number | null = null
  private theme: SceneTheme = { background: '#ffffff', line: '#999999', neutral: '#888888', ink: '#111111', dark: false }
  private bg = new Color('#ffffff')

  private globe: { id: number; shell: GlobeShell; distance: number } | null = null
  private globeStyle: GlobeStyle = 'glass'
  private globeMessage: string | null = null
  private near = new Set<number>()

  private down: { x: number; y: number; type: string } | null = null
  private turning: { x: number; y: number } | null = null
  private hoverFrame = 0

  constructor(
    private readonly container: HTMLElement,
    private readonly callbacks: SceneCallbacks
  ) {
    this.renderer = new WebGLRenderer({ antialias: true })
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2))
    const canvas = this.renderer.domElement
    canvas.style.cssText = 'display:block;width:100%;height:100%;touch-action:none;outline:none;'
    container.appendChild(canvas)
    this.labels = new LabelLayer(container)
    this.reducedMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false

    // Matte shading: an even ambient plus one light riding on the camera, so
    // the lit side always faces the viewer.
    this.scene.add(new AmbientLight(0xffffff, 1.7))
    const key = new DirectionalLight(0xffffff, 1.4)
    key.position.set(0.4, 1, 1)
    this.camera.add(key)
    this.scene.add(this.camera)
    this.scene.add(this.data)

    // 2D's selected border: 2 px of #ffff00, whatever the node's size on screen.
    const circle: number[] = []
    for (let k = 0; k <= 64; k++) circle.push(Math.cos((k / 64) * Math.PI * 2), Math.sin((k / 64) * Math.PI * 2), 0)
    const ringGeometry = new LineGeometry()
    ringGeometry.setPositions(circle)
    this.ringMaterial = new LineMaterial({ color: '#ffff00', linewidth: 2 })
    this.ring = new Line2(ringGeometry, this.ringMaterial)
    this.ring.visible = false
    this.scene.add(this.ring)

    this.controls = new OrbitControls(this.camera, canvas)
    this.controls.enableDamping = true
    this.controls.dampingFactor = 0.12
    this.controls.screenSpacePanning = true
    this.controls.addEventListener('change', this.requestRender)

    canvas.addEventListener('pointerdown', this.onPointerDown)
    canvas.addEventListener('pointermove', this.onPointerMove)
    canvas.addEventListener('pointerup', this.onPointerUp)
    canvas.addEventListener('pointerleave', this.onPointerLeave)
    canvas.addEventListener('webglcontextlost', this.onContextLost)

    this.ro = new ResizeObserver(() => this.resize())
    this.ro.observe(container)
    this.resize()
  }

  get canvas(): HTMLCanvasElement {
    return this.renderer.domElement
  }

  // ---------------------------------------------------------------- data

  setData(data: SceneData) {
    disposeTree(this.data)
    this.data.clear()
    this.lineMaterials = []
    this.decor = []
    this.edgeBatches = []
    this.selectedEdgeLine = null
    this.labelPos.clear()
    this.near = new Set()

    this.nodes = data.nodes
    this.edges = data.edges
    this.nodeIndex = new Map(data.nodes.map((n, i) => [n.id, i]))
    this.extent = data.extent
    this.yExtent = data.axis ? Math.max(Math.abs(data.axis.min), Math.abs(data.axis.max)) : 0
    // One world unit per px at the default framing, so 36 px stays 36 px.
    this.worldPerPx = this.visibleHeightAt(this.fitDistance()) / this.height

    // Nodes: one instanced mesh, plus a faint copy for nodes near a globe.
    this.nodeRadius = data.nodes.map((n) => ((n.sizePx ?? NODE_PX) / 2) * this.worldPerPx)
    this.baseColors = data.nodes.map((n) => new Color(n.color))
    this.nodeMesh = null
    this.fadeMesh = null
    if (data.nodes.length) {
      const sphere = new SphereGeometry(1, 24, 16)
      const mesh = new InstancedMesh(sphere, new MeshLambertMaterial(), data.nodes.length)
      mesh.instanceMatrix.setUsage(DynamicDrawUsage)
      data.nodes.forEach((_, i) => {
        mesh.setMatrixAt(i, this.nodeMatrix(i))
        mesh.setColorAt(i, this.baseColors[i])
      })
      this.nodeMesh = mesh
      const fade = new InstancedMesh(
        sphere.clone(),
        new MeshLambertMaterial({ transparent: true, opacity: NEAR_OPACITY, depthWrite: false }),
        data.nodes.length
      )
      fade.instanceMatrix.setUsage(DynamicDrawUsage)
      fade.count = 0
      this.fadeMesh = fade
      this.data.add(mesh, fade)
    }

    this.buildEdges()

    // Confidence rings: dashed circles on the plane, read as ellipses at an angle.
    const lineColor = new Color(this.theme.line)
    data.rings.forEach((r, i) => {
      const pts: number[] = []
      for (let k = 0; k <= 160; k++) {
        const a = (k / 160) * Math.PI * 2
        pts.push(Math.cos(a) * r.radius, 0, Math.sin(a) * r.radius)
      }
      const g = new BufferGeometry()
      g.setAttribute('position', new Float32BufferAttribute(pts, 3))
      const m = new LineDashedMaterial({ color: lineColor, dashSize: 5 * this.worldPerPx, gapSize: 4 * this.worldPerPx, transparent: true, opacity: 0.7 })
      this.decor.push(m)
      const line = new Line(g, m)
      line.computeLineDistances()
      this.data.add(line)
      this.labelPos.set(`ring:${i}`, new Vector3(0, 0, r.radius))
    })

    // Height: an axis with ticks, and a stem and foot under each lifted node.
    if (data.axis) {
      const { min, max, ticks } = data.axis
      const tick = 6 * this.worldPerPx
      const seg = [0, min, 0, 0, max, 0, ...ticks.flatMap((t) => [-tick, t.y, 0, tick, t.y, 0])]
      const g = new BufferGeometry()
      g.setAttribute('position', new Float32BufferAttribute(seg, 3))
      const m = new LineBasicMaterial({ color: lineColor })
      this.decor.push(m)
      this.data.add(new LineSegments(g, m))
      ticks.forEach((t, i) => this.labelPos.set(`tick:${i}`, new Vector3(tick * 3, t.y, 0)))
      this.labelPos.set('axis', new Vector3(0, max + 14 * this.worldPerPx, 0))
    }
    const stems = data.nodes.filter((n) => n.stem && n.y !== 0)
    if (stems.length) {
      const g = new BufferGeometry()
      g.setAttribute('position', new Float32BufferAttribute(stems.flatMap((n) => [n.x, n.y, n.z, n.x, 0, n.z]), 3))
      const m = new LineBasicMaterial({ color: lineColor, transparent: true, opacity: 0.6 })
      this.decor.push(m)
      this.data.add(new LineSegments(g, m))
      const fg = new BufferGeometry()
      fg.setAttribute('position', new Float32BufferAttribute(stems.flatMap((n) => [n.x, 0, n.z]), 3))
      const fm = new PointsMaterial({ color: lineColor, size: 4, sizeAttenuation: false })
      this.decor.push(fm)
      this.data.add(new Points(fg, fm))
    }

    for (const n of data.nodes) this.labelPos.set(`n:${n.id}`, new Vector3(n.x, n.y, n.z))
    this.labelSpecs = [
      ...data.nodes.map((n) => ({ id: `n:${n.id}`, text: n.label, kind: 'node' as const, priority: n.priority })),
      ...data.rings.map((r, i) => ({ id: `ring:${i}`, text: r.label, kind: 'ring' as const, priority: -1 })),
      ...(data.axis
        ? [
            { id: 'axis', text: data.axis.title, kind: 'axis' as const, priority: 1e9 },
            ...data.axis.ticks.map((t, i) => ({ id: `tick:${i}`, text: t.label, kind: 'axis' as const, priority: 1e8 })),
          ]
        : []),
    ]

    if (this.globe && !this.nodeIndex.has(this.globe.id)) this.closeGlobe(false)
    if (this.globe) {
      // Height may have moved it; the globe follows its node.
      const n = this.nodes[this.nodeIndex.get(this.globe.id)!]
      this.globe.shell.group.position.set(n.x, n.y, n.z)
      this.labelPos.set('globe', this.globe.shell.group.position.clone())
    }
    this.labels.setLabels(this.currentLabelSpecs())
    this.applyColours()
    this.updateSelectedEdge()
    this.requestRender()
  }

  /**
   * Edges: one batch per category, 2 px at 0.8 opacity like 2D. Rebuilt when
   * a globe opens or closes, since edges joined to it stop at its surface.
   */
  private buildEdges() {
    for (const { mesh } of this.edgeBatches) {
      this.data.remove(mesh)
      this.lineMaterials = this.lineMaterials.filter((m) => m !== mesh.material)
      disposeTree(mesh)
    }
    this.edgeBatches = []
    const byGroup = new Map<number, SceneEdge[]>()
    for (const e of this.edges) {
      if (!this.nodeIndex.has(e.a) || !this.nodeIndex.has(e.b)) continue
      byGroup.set(e.group, [...(byGroup.get(e.group) ?? []), e])
    }
    for (const edges of [...byGroup.entries()].sort((a, b) => a[0] - b[0]).map(([, v]) => v)) {
      const positions: number[] = []
      const colors: number[] = []
      const owners: SceneEdge[] = []
      for (const e of edges) {
        const seg = this.edgeSegments(e)
        const c = new Color(e.color).toArray()
        for (let k = 0; k < seg.length; k += 6) {
          positions.push(...seg.slice(k, k + 6))
          colors.push(...c, ...c)
          owners.push(e)
        }
      }
      if (!positions.length) continue
      const geometry = new LineSegmentsGeometry()
      geometry.setPositions(positions)
      geometry.setColors(colors)
      const material = this.lineMaterial(2, 0.8)
      material.vertexColors = true
      const mesh = new LineSegments2(geometry, material)
      this.edgeBatches.push({ mesh, owners })
      this.data.add(mesh)
    }
  }

  private currentLabelSpecs(): LabelSpec[] {
    return this.globe && this.globeMessage
      ? [...this.labelSpecs, { id: 'globe', text: this.globeMessage, kind: 'globe', priority: 2e9 }]
      : this.labelSpecs
  }

  private nodeMatrix(i: number): Matrix4 {
    const n = this.nodes[i]
    const hidden = this.globe?.id === n.id || this.near.has(n.id)
    const r = hidden ? 1e-6 : this.nodeRadius[i]
    return new Matrix4().compose(new Vector3(n.x, n.y, n.z), new Quaternion(), new Vector3(r, r, r))
  }

  /**
   * An edge as line segments: one straight segment, or for a protein that
   * interacts with itself a loop standing out from the node, as 2D draws it.
   */
  private edgeSegments(e: SceneEdge): number[] {
    const ia = this.nodeIndex.get(e.a)!
    const a = this.nodes[ia]
    const globeId = this.globe?.id
    // An open globe's own loop would sit inside it; leave it out.
    if (e.a === e.b && e.a === globeId) return []
    if (e.a !== e.b) {
      const b = this.nodes[this.nodeIndex.get(e.b)!]
      const pa = new Vector3(a.x, a.y, a.z)
      const pb = new Vector3(b.x, b.y, b.z)
      // Edges joined to an open globe stop at its surface, not its centre.
      if (this.globe && (e.a === globeId || e.b === globeId)) {
        const [inside, other] = e.a === globeId ? [pa, pb] : [pb, pa]
        const r = this.globe.shell.radius
        if (inside.distanceTo(other) <= r) return []
        inside.add(other.clone().sub(inside).setLength(r))
      }
      return [...pa.toArray(), ...pb.toArray()]
    }
    const r = this.nodeRadius[ia]
    const out = new Vector3(a.x, 0, a.z)
    if (out.lengthSq() < 1e-6) out.set(1, 0, 0)
    out.normalize()
    // The loop sits up and out from the node, through its rim, standing in
    // the plane the preset cameras look at, so it reads as a loop from the
    // default views rather than edge-on.
    const dir = new Vector3(out.x, 1, 0).normalize()
    const centre = new Vector3(a.x, a.y, a.z).addScaledVector(dir, r * 1.15)
    const loopR = r * 0.75
    const pts: Vector3[] = []
    for (let k = 0; k <= LOOP_SEGMENTS; k++) {
      const t = (k / LOOP_SEGMENTS) * Math.PI * 2
      pts.push(centre.clone().add(new Vector3(Math.cos(t) * loopR, Math.sin(t) * loopR, 0)))
    }
    const seg: number[] = []
    for (let k = 0; k < LOOP_SEGMENTS; k++) seg.push(...pts[k].toArray(), ...pts[k + 1].toArray())
    return seg
  }

  private lineMaterial(width: number, opacity: number): LineMaterial {
    const m = new LineMaterial({ linewidth: width, transparent: opacity < 1, opacity, depthWrite: false })
    m.resolution.set(this.width, this.height)
    this.lineMaterials.push(m)
    return m
  }

  // ------------------------------------------------------------ emphasis

  /** What is lit: null lights everything. Dims the rest as 2D does. */
  setEmphasis(lit: { nodes: Set<number> | null; edges: Set<number> | null }) {
    this.lit = lit
    this.applyColours()
    this.requestRender()
  }

  setSelection(nodeId: number | null, edgeId: number | null) {
    this.selectedNode = nodeId
    this.selectedEdge = edgeId
    this.updateBoost()
    this.updateSelectedEdge()
    this.requestRender()
  }

  /** The hovered node's name wins any label collision while it is hovered. */
  setHover(nodeId: number | null) {
    if (this.hoverNode === nodeId) return
    this.hoverNode = nodeId
    this.updateBoost()
    this.requestRender()
  }

  private updateBoost() {
    this.labels.setBoost([this.hoverNode, this.selectedNode].filter((x) => x !== null).map((id) => `n:${id}`))
  }

  setTheme(theme: SceneTheme) {
    this.theme = theme
    this.bg = new Color(theme.background)
    this.renderer.setClearColor(this.bg)
    const line = new Color(theme.line)
    for (const m of this.decor) m.color.copy(line)
    this.globe?.shell.setLook(theme)
    this.applyColours()
    this.requestRender()
  }

  private nodeDim(id: number): number {
    if (this.globe) return id === this.globe.id ? 0 : GLOBE_DIM
    return this.lit.nodes === null || this.lit.nodes.has(id) ? 0 : DIM
  }

  private edgeDim(e: SceneEdge): number {
    if (this.globe) return GLOBE_DIM
    return this.lit.edges === null || this.lit.edges.has(e.id) ? 0 : DIM
  }

  private applyColours() {
    const mesh = this.nodeMesh
    if (mesh) {
      const c = new Color()
      this.nodes.forEach((n, i) => mesh.setColorAt(i, mixSrgb(c, this.baseColors[i], this.bg, this.nodeDim(n.id))))
      if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true
    }
    for (const { mesh: line, owners } of this.edgeBatches) {
      const attr = line.geometry.attributes.instanceColorStart as InterleavedBufferAttribute
      const arr = attr.data.array as Float32Array
      const c = new Color()
      owners.forEach((e, i) => {
        mixSrgb(c, new Color(e.color), this.bg, this.edgeDim(e))
        c.toArray(arr, i * 6)
        c.toArray(arr, i * 6 + 3)
      })
      attr.data.needsUpdate = true
    }
  }

  private updateSelectedEdge() {
    if (this.selectedEdgeLine) {
      this.data.remove(this.selectedEdgeLine)
      disposeTree(this.selectedEdgeLine)
      this.lineMaterials = this.lineMaterials.filter((m) => m !== this.selectedEdgeLine!.material)
      this.selectedEdgeLine = null
    }
    const e = this.edges.find((x) => x.id === this.selectedEdge)
    if (!e || !this.nodeIndex.has(e.a) || !this.nodeIndex.has(e.b)) return
    const g = new LineSegmentsGeometry()
    g.setPositions(this.edgeSegments(e))
    const m = this.lineMaterial(4, 1)
    m.color.set(e.color)
    this.selectedEdgeLine = new LineSegments2(g, m)
    this.data.add(this.selectedEdgeLine)
  }

  // -------------------------------------------------------------- camera

  private freeWidth() {
    return Math.max(1, this.width - this.leftInset)
  }

  private visibleHeightAt(distance: number) {
    return 2 * distance * Math.tan((FOV * Math.PI) / 360)
  }

  /**
   * The closest distance at which the plane's rim (and the axis, when height
   * is on) all project inside the free area, seen from the preset's angle.
   * Exact under perspective, where the near rim looms larger than the far.
   */
  private fitDistance(polar = POLAR[this.preset]): number {
    const margin = 0.9
    const tanV = Math.tan((FOV * Math.PI) / 360) * margin
    const tanH = Math.tan((FOV * Math.PI) / 360) * (this.freeWidth() / this.height) * margin
    const pts: [number, number, number][] = []
    for (let k = 0; k < 48; k++) {
      const a = (k / 48) * Math.PI * 2
      pts.push([Math.cos(a) * this.extent, 0, Math.sin(a) * this.extent])
    }
    if (this.yExtent) pts.push([0, this.yExtent, 0], [0, -this.yExtent, 0])
    // Camera basis for azimuth 0: z toward the camera, x to the right.
    const cy = Math.cos(polar)
    const sz = Math.sin(polar)
    const fits = (d: number) =>
      pts.every(([x, y, z]) => {
        const ry = y - cy * d
        const rz = z - sz * d
        const depth = -(ry * cy + rz * sz)
        if (depth <= 0) return false
        const up = ry * sz - rz * cy
        return Math.abs(x) / depth <= tanH && Math.abs(up) / depth <= tanV
      })
    let lo = this.extent * 0.2
    let hi = this.extent * 60
    for (let i = 0; i < 30; i++) {
      const mid = (lo + hi) / 2
      if (fits(mid)) hi = mid
      else lo = mid
    }
    return hi
  }

  private presetPose(preset: CameraPreset): [Vector3, Vector3] {
    const d = this.fitDistance(POLAR[preset])
    const polar = POLAR[preset]
    return [new Vector3(0, Math.cos(polar) * d, Math.sin(polar) * d), new Vector3(0, 0, 0)]
  }

  /** Fly to a preset framing of the whole network. */
  setPreset(preset: CameraPreset, animate = true) {
    this.preset = preset
    const d = this.fitDistance()
    this.controls.minDistance = d * 0.03
    this.controls.maxDistance = d * 3
    const pose = this.presetPose(preset)
    if (this.globe) {
      // Leaving the globe returns to this framing.
      this.home = pose
      return
    }
    this.flyTo(pose, animate)
  }

  resetView() {
    this.setPreset(this.preset)
  }

  /** The canvas width hidden under a panel on the left; framing avoids it. */
  setLeftInset(px: number) {
    if (Math.abs(px - this.leftInset) < 1) return
    this.leftInset = px
    this.applyViewOffset()
    this.requestRender()
  }

  private applyViewOffset() {
    this.camera.aspect = this.width / this.height
    if (this.leftInset > 0) {
      this.camera.setViewOffset(this.width, this.height, -this.leftInset / 2, 0, this.width, this.height)
    } else {
      this.camera.clearViewOffset()
    }
    this.camera.updateProjectionMatrix()
  }

  private flyTo([pos, target]: [Vector3, Vector3], animate: boolean) {
    if (!animate || this.reducedMotion) {
      this.flight = null
      this.camera.position.copy(pos)
      this.controls.target.copy(target)
      this.controls.update()
      this.requestRender()
      return
    }
    this.flight = {
      from: [this.camera.position.clone(), this.controls.target.clone()],
      to: [pos.clone(), target.clone()],
      start: performance.now(),
      ms: FLIGHT_MS,
    }
    this.requestRender()
  }

  // --------------------------------------------------------------- globe

  /**
   * Open the selected protein as a glass globe and fly to it, or (null) fly
   * back to where the camera was before. While a globe is open, dragging turns
   * the globe, not the camera; scrolling still zooms.
   */
  setGlobe(id: number | null) {
    if (id === null) {
      this.closeGlobe(true)
      return
    }
    const i = this.nodeIndex.get(id)
    if (i === undefined) return
    if (this.globe?.id === id) return
    if (this.globe) this.closeGlobe(false)
    else this.home = [this.camera.position.clone(), this.controls.target.clone()]
    const n = this.nodes[i]
    const radius = this.nodeRadius[i] * 2.6
    const shell = new GlobeShell(radius, n.color, this.theme, this.globeStyle)
    shell.group.position.set(n.x, n.y, n.z)
    this.scene.add(shell.group)
    const v = (FOV * Math.PI) / 180
    // The globe fills a little over half of the free area.
    const fit = Math.min(v, 2 * Math.atan(Math.tan(v / 2) * (this.freeWidth() / this.height)))
    const distance = radius / Math.sin(fit / 2) / 0.55
    this.globe = { id, shell, distance }
    this.buildEdges()
    this.updateSelectedEdge()
    this.controls.enableRotate = false
    this.controls.enablePan = false
    this.nodeMesh?.setMatrixAt(i, this.nodeMatrix(i))
    if (this.nodeMesh) this.nodeMesh.instanceMatrix.needsUpdate = true
    const target = new Vector3(n.x, n.y, n.z)
    const dir = this.camera.position.clone().sub(this.controls.target).normalize()
    this.flyTo([target.clone().add(dir.multiplyScalar(distance)), target], true)
    this.applyColours()
  }

  setGlobeContent(content: GlobeContent) {
    if (!this.globe) return
    const { shell } = this.globe
    if (content.status === 'ready') {
      shell.setBackbone(buildBackbone(content.trace, shell.radius, content.colour, this.theme.neutral))
      this.globeMessage = null
    } else {
      shell.setBackbone(null)
      this.globeMessage = content.message
    }
    this.labelPos.set('globe', shell.group.position.clone())
    this.labels.setLabels(this.currentLabelSpecs())
    this.requestRender()
  }

  /** Glass or solid, for the open globe and any opened later. */
  setGlobeStyle(style: GlobeStyle) {
    this.globeStyle = style
    this.globe?.shell.setStyle(style)
    this.requestRender()
  }

  /** Mark a residue on the open globe's backbone, as the structure tracks hover it. */
  setGlobeMarker(seq: number | null) {
    if (!this.globe) return
    this.globe.shell.setMarker(seq)
    this.requestRender()
  }

  private closeGlobe(flyBack: boolean) {
    if (!this.globe) return
    const { id, shell } = this.globe
    this.scene.remove(shell.group)
    disposeTree(shell.group)
    this.globe = null
    this.globeMessage = null
    this.turning = null
    this.buildEdges()
    this.updateSelectedEdge()
    this.controls.enableRotate = true
    this.controls.enablePan = true
    const restore = [id, ...this.near]
    this.near = new Set()
    if (this.fadeMesh) this.fadeMesh.count = 0
    if (this.nodeMesh) {
      for (const nid of restore) {
        const k = this.nodeIndex.get(nid)
        if (k !== undefined) this.nodeMesh.setMatrixAt(k, this.nodeMatrix(k))
      }
      this.nodeMesh.instanceMatrix.needsUpdate = true
    }
    this.labels.setLabels(this.labelSpecs)
    if (flyBack && this.home) this.flyTo(this.home, true)
    this.home = null
    this.applyColours()
    this.requestRender()
  }

  /** Nodes between the camera and the open globe fade right down so they do not block it. */
  private updateNear() {
    const globe = this.globe!
    const cam = this.camera.position
    const limit = cam.distanceTo(globe.shell.group.position) - globe.shell.radius
    const near = new Set<number>()
    for (const n of this.nodes) {
      if (n.id !== globe.id && cam.distanceTo(new Vector3(n.x, n.y, n.z)) < limit) near.add(n.id)
    }
    const changed = near.size !== this.near.size || [...near].some((id) => !this.near.has(id))
    if (!changed || !this.nodeMesh || !this.fadeMesh) return
    const was = this.near
    this.near = near
    for (const id of new Set([...was, ...near])) {
      const k = this.nodeIndex.get(id)!
      this.nodeMesh.setMatrixAt(k, this.nodeMatrix(k))
    }
    this.nodeMesh.instanceMatrix.needsUpdate = true
    let slot = 0
    for (const id of near) {
      const k = this.nodeIndex.get(id)!
      const n = this.nodes[k]
      const r = this.nodeRadius[k]
      this.fadeMesh.setMatrixAt(slot, new Matrix4().compose(new Vector3(n.x, n.y, n.z), new Quaternion(), new Vector3(r, r, r)))
      this.fadeMesh.setColorAt(slot, this.baseColors[k])
      slot++
    }
    this.fadeMesh.count = slot
    this.fadeMesh.instanceMatrix.needsUpdate = true
    if (this.fadeMesh.instanceColor) this.fadeMesh.instanceColor.needsUpdate = true
  }

  // ------------------------------------------------------------- render

  readonly requestRender = () => {
    if (!this.frame) this.frame = requestAnimationFrame(this.renderNow)
  }

  private readonly renderNow = () => {
    this.frame = 0
    let more = false
    if (this.flight) {
      const t = Math.min(1, (performance.now() - this.flight.start) / this.flight.ms)
      const k = easeInOut(t)
      this.camera.position.lerpVectors(this.flight.from[0], this.flight.to[0], k)
      this.controls.target.lerpVectors(this.flight.from[1], this.flight.to[1], k)
      if (t >= 1) this.flight = null
      else more = true
    }
    this.controls.update()
    if (this.globe) this.updateNear()
    this.draw()
    if (more) this.requestRender()
  }

  private draw() {
    const sel = this.selectedNode === null ? undefined : this.nodeIndex.get(this.selectedNode)
    if (sel !== undefined) {
      const n = this.nodes[sel]
      const r = this.globe?.id === n.id ? this.globe.shell.radius : this.nodeRadius[sel]
      const pos = new Vector3(n.x, n.y, n.z)
      // One world unit at this depth in px, so the ring hugs the outline.
      const px = this.visibleHeightAt(this.camera.position.distanceTo(pos)) / this.height
      this.ring.position.copy(pos)
      this.ring.scale.setScalar(r + px)
      this.ring.quaternion.copy(this.camera.quaternion)
      this.ring.visible = true
    } else {
      this.ring.visible = false
    }
    this.renderer.render(this.scene, this.camera)
    this.labels.update((id) => this.placeLabel(id), this.callbacks.blockedRects(), this.width, this.height)
  }

  private project(v: Vector3): { x: number; y: number; onScreen: boolean } {
    const p = v.clone().project(this.camera)
    return {
      x: ((p.x + 1) / 2) * this.width,
      y: ((1 - p.y) / 2) * this.height,
      onScreen: p.z > -1 && p.z < 1,
    }
  }

  private placeLabel(id: string): LabelPlacement | null {
    const world = this.labelPos.get(id)
    if (!world) return null
    if (id.startsWith('n:')) {
      const nodeId = Number(id.slice(2))
      if (this.globe?.id === nodeId) {
        // The name sits on top of the globe rather than in the middle of it.
        const top = this.project(world.clone().add(new Vector3(0, this.globe.shell.radius * 1.15, 0)))
        return { ...top, opacity: 1 }
      }
      // Dimmed 80% toward the background is 2D's opacity 0.2.
      const opacity = this.near.has(nodeId) ? NEAR_OPACITY : 1 - this.nodeDim(nodeId)
      return { ...this.project(world), opacity }
    }
    if (this.globe && id !== 'globe') return { ...this.project(world), opacity: 0.25 }
    return { ...this.project(world), opacity: 1 }
  }

  // ------------------------------------------------------------ picking

  private screenNodes(): ScreenNode[] {
    const out: ScreenNode[] = []
    const k = this.height / this.visibleHeightAt(1)
    this.nodes.forEach((n, i) => {
      if (this.near.has(n.id)) return
      const w = new Vector3(n.x, n.y, n.z)
      const p = this.project(w)
      if (!p.onScreen) return
      const depth = this.camera.position.distanceTo(w)
      const radius = this.globe?.id === n.id ? this.globe.shell.radius : this.nodeRadius[i]
      out.push({ id: n.id, x: p.x, y: p.y, r: (radius / depth) * k, depth })
    })
    return out
  }

  private screenEdges(): ScreenEdge[] {
    const out: ScreenEdge[] = []
    for (const e of this.edges) {
      if (!this.nodeIndex.has(e.a) || !this.nodeIndex.has(e.b)) continue
      const seg = this.edgeSegments(e)
      for (let k = 0; k < seg.length; k += 6) {
        const a = this.project(new Vector3(seg[k], seg[k + 1], seg[k + 2]))
        const b = this.project(new Vector3(seg[k + 3], seg[k + 4], seg[k + 5]))
        if (a.onScreen && b.onScreen) out.push({ id: e.id, ax: a.x, ay: a.y, bx: b.x, by: b.y })
      }
    }
    return out
  }

  private local(e: PointerEvent) {
    const r = this.canvas.getBoundingClientRect()
    return { x: e.clientX - r.left, y: e.clientY - r.top }
  }

  private readonly onPointerDown = (e: PointerEvent) => {
    const at = this.local(e)
    this.down = { ...at, type: e.pointerType }
    if (this.globe && e.button === 0) {
      this.turning = at
      this.canvas.setPointerCapture?.(e.pointerId)
    }
    this.callbacks.onHover(null)
  }

  private readonly onPointerMove = (e: PointerEvent) => {
    if (this.turning && this.globe && e.buttons !== 0) {
      // Turn the globe about the screen's axes: across turns it left/right,
      // up and down tips it toward or away from the viewer.
      const { x, y } = this.local(e)
      const dx = x - this.turning.x
      const dy = y - this.turning.y
      this.turning = { x, y }
      const up = new Vector3(0, 1, 0).applyQuaternion(this.camera.quaternion)
      const right = new Vector3(1, 0, 0).applyQuaternion(this.camera.quaternion)
      const holder = this.globe.shell.holder
      holder.quaternion.premultiply(new Quaternion().setFromAxisAngle(up, dx * TURN))
      holder.quaternion.premultiply(new Quaternion().setFromAxisAngle(right, dy * TURN))
      this.requestRender()
      return
    }
    if (e.buttons !== 0 || e.pointerType === 'touch') return
    const { clientX, clientY } = e
    const { x, y } = this.local(e)
    cancelAnimationFrame(this.hoverFrame)
    this.hoverFrame = requestAnimationFrame(() => {
      const node = pickNode(this.screenNodes(), x, y, SLOP.mouse)
      if (node !== null) return this.callbacks.onHover({ kind: 'node', id: node, clientX, clientY })
      const edge = pickEdge(this.screenEdges(), x, y, SLOP.mouse)
      this.callbacks.onHover(edge === null ? null : { kind: 'edge', id: edge, clientX, clientY })
    })
  }

  private readonly onPointerUp = (e: PointerEvent) => {
    const down = this.down
    this.down = null
    this.turning = null
    if (!down) return
    const { x, y } = this.local(e)
    if (Math.hypot(x - down.x, y - down.y) > CLICK_SLOP) return
    const slop = down.type === 'touch' || down.type === 'pen' ? SLOP.touch : SLOP.mouse
    const node = pickNode(this.screenNodes(), x, y, slop)
    if (node !== null) return this.callbacks.onNodeClick(node)
    const edge = pickEdge(this.screenEdges(), x, y, slop)
    if (edge !== null) return this.callbacks.onEdgeClick(edge)
    this.callbacks.onBackgroundClick()
  }

  private readonly onPointerLeave = () => {
    cancelAnimationFrame(this.hoverFrame)
    this.callbacks.onHover(null)
  }

  private readonly onContextLost = (e: Event) => {
    e.preventDefault()
    this.callbacks.onContextLost()
  }

  // ------------------------------------------------------------- resize

  private resize() {
    const w = Math.max(1, this.container.clientWidth)
    const h = Math.max(1, this.container.clientHeight)
    if (w === this.width && h === this.height) return
    this.width = w
    this.height = h
    this.renderer.setSize(w, h, false)
    for (const m of this.lineMaterials) m.resolution.set(w, h)
    this.ringMaterial.resolution.set(w, h)
    this.applyViewOffset()
    this.requestRender()
  }

  // ------------------------------------------------------------- export

  /**
   * One frame as an image, labels included. Read straight after rendering,
   * in the same task, so the drawing buffer need not be preserved.
   */
  exportImage(format: 'png' | 'jpg', font: string): string {
    this.renderer.render(this.scene, this.camera)
    const src = this.renderer.domElement
    const out = document.createElement('canvas')
    out.width = src.width
    out.height = src.height
    const ctx = out.getContext('2d')!
    ctx.fillStyle = this.theme.background
    ctx.fillRect(0, 0, out.width, out.height)
    ctx.drawImage(src, 0, 0)
    const k = out.width / this.width
    ctx.textAlign = 'center'
    ctx.textBaseline = 'middle'
    const muted = getComputedStyle(this.container).getPropertyValue('--text-muted').trim() || '#666'
    for (const l of this.labels.visible()) {
      ctx.globalAlpha = l.opacity
      ctx.font = `${(l.kind === 'globe' ? 12 : 10) * k}px ${font}`
      if (l.kind === 'node') {
        ctx.lineWidth = 2 * k
        ctx.strokeStyle = '#333333'
        ctx.strokeText(l.text, l.x * k, l.y * k)
        ctx.fillStyle = '#ffffff'
      } else {
        ctx.fillStyle = muted
      }
      ctx.fillText(l.text, l.x * k, l.y * k)
    }
    ctx.globalAlpha = 1
    return format === 'png' ? out.toDataURL('image/png') : out.toDataURL('image/jpeg', 0.92)
  }

  // ------------------------------------------------------------ dispose

  dispose() {
    cancelAnimationFrame(this.frame)
    cancelAnimationFrame(this.hoverFrame)
    this.ro.disconnect()
    const canvas = this.renderer.domElement
    canvas.removeEventListener('pointerdown', this.onPointerDown)
    canvas.removeEventListener('pointermove', this.onPointerMove)
    canvas.removeEventListener('pointerup', this.onPointerUp)
    canvas.removeEventListener('pointerleave', this.onPointerLeave)
    canvas.removeEventListener('webglcontextlost', this.onContextLost)
    this.controls.removeEventListener('change', this.requestRender)
    this.controls.dispose()
    if (this.globe) disposeTree(this.globe.shell.group)
    disposeTree(this.scene)
    this.renderer.dispose()
    canvas.remove()
    this.labels.dispose()
  }
}
