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
import { buildBackbone, buildGlobeShell } from './globe'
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
}


export type GlobeContent =
  | { status: 'loading'; message: string }
  | { status: 'none'; message: string }
  | { status: 'ready'; trace: CaTrace; colour: 'plddt' | 'neutral' }

export interface SceneCallbacks {
  onHover: (hit: { id: number; clientX: number; clientY: number } | null) => void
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
const FLIGHT_MS = 650
const CLICK_SLOP = 5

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
  private baseColors: Color[] = []
  private edges: SceneEdge[] = []
  private edgeBatches: { mesh: LineSegments2; edges: SceneEdge[] }[] = []
  private selectedEdgeLine: LineSegments2 | null = null
  private lineMaterials: LineMaterial[] = []
  private decor: (LineBasicMaterial | LineDashedMaterial | PointsMaterial)[] = []
  private labelPos = new Map<string, Vector3>()
  private extent = 1
  private yExtent = 0
  private worldPerPx = 1

  private lit: { nodes: Set<number> | null; edges: Set<number> | null } = { nodes: null, edges: null }
  private selectedNode: number | null = null
  private selectedEdge: number | null = null
  private theme: SceneTheme = { background: '#ffffff', line: '#999999', neutral: '#888888' }
  private bg = new Color('#ffffff')

  private readonly ringMaterial: LineMaterial
  private globe: { id: number; radius: number; group: Group; distance: number } | null = null
  /** With a globe open: nodes between it and the camera, hidden so they do not block it. */
  private near = new Set<number>()
  private globeMessage: string | null = null

  private down: { x: number; y: number; type: string } | null = null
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
    // the lit side always faces the viewer. Nothing glows.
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
    const ringMaterial = new LineMaterial({ color: '#ffff00', linewidth: 2 })
    this.ring = new Line2(ringGeometry, ringMaterial)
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

    this.ringMaterial = ringMaterial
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
    const pos = (id: number) => {
      const n = this.nodes[this.nodeIndex.get(id)!]
      return new Vector3(n.x, n.y, n.z)
    }

    // Nodes: one instanced mesh.
    this.nodeRadius = data.nodes.map((n) => ((n.sizePx ?? NODE_PX) / 2) * this.worldPerPx)
    this.baseColors = data.nodes.map((n) => new Color(n.color))
    if (data.nodes.length) {
      const mesh = new InstancedMesh(new SphereGeometry(1, 24, 16), new MeshLambertMaterial(), data.nodes.length)
      mesh.instanceMatrix.setUsage(DynamicDrawUsage)
      data.nodes.forEach((n, i) => {
        mesh.setMatrixAt(i, this.nodeMatrix(i))
        mesh.setColorAt(i, this.baseColors[i])
      })
      this.nodeMesh = mesh
      this.data.add(mesh)
    } else {
      this.nodeMesh = null
    }

    // Edges: one batch per category, 2 px at 0.8 opacity like 2D.
    const byGroup = new Map<number, SceneEdge[]>()
    for (const e of data.edges) {
      if (!this.nodeIndex.has(e.a) || !this.nodeIndex.has(e.b)) continue
      byGroup.set(e.group, [...(byGroup.get(e.group) ?? []), e])
    }
    for (const edges of [...byGroup.entries()].sort((a, b) => a[0] - b[0]).map(([, v]) => v)) {
      const geometry = new LineSegmentsGeometry()
      geometry.setPositions(edges.flatMap((e) => [...pos(e.a).toArray(), ...pos(e.b).toArray()]))
      geometry.setColors(edges.flatMap((e) => { const c = new Color(e.color).toArray(); return [...c, ...c] }))
      const material = this.lineMaterial(2, 0.8)
      material.vertexColors = true
      const mesh = new LineSegments2(geometry, material)
      this.edgeBatches.push({ mesh, edges })
      this.data.add(mesh)
    }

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
    const specs: LabelSpec[] = [
      ...data.nodes.map((n) => ({ id: `n:${n.id}`, text: n.label, kind: 'node' as const, priority: n.priority })),
      ...data.rings.map((r, i) => ({ id: `ring:${i}`, text: r.label, kind: 'ring' as const, priority: -1 })),
      ...(data.axis
        ? [
            { id: 'axis', text: data.axis.title, kind: 'axis' as const, priority: 1e9 },
            ...data.axis.ticks.map((t, i) => ({ id: `tick:${i}`, text: t.label, kind: 'axis' as const, priority: 1e8 })),
          ]
        : []),
    ]
    this.labelSpecs = specs
    this.labels.setLabels(this.globeLabelSpecs())

    if (this.globe && !this.nodeIndex.has(this.globe.id)) this.closeGlobe(false)
    if (this.globe) {
      // Height may have moved it; the globe follows its node.
      const n = this.nodes[this.nodeIndex.get(this.globe.id)!]
      this.globe.group.position.set(n.x, n.y, n.z)
      this.labelPos.set('globe', this.globe.group.position.clone())
    }
    this.applyColours()
    this.updateSelectedEdge()
    this.requestRender()
  }

  private labelSpecs: LabelSpec[] = []

  private globeLabelSpecs(): LabelSpec[] {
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
    this.updateSelectedEdge()
    this.requestRender()
  }

  setTheme(theme: SceneTheme) {
    this.theme = theme
    this.bg = new Color(theme.background)
    this.renderer.setClearColor(this.bg)
    const line = new Color(theme.line)
    for (const m of this.decor) m.color.copy(line)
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
    for (const { mesh: line, edges } of this.edgeBatches) {
      const attr = line.geometry.attributes.instanceColorStart as InterleavedBufferAttribute
      const arr = attr.data.array as Float32Array
      const c = new Color()
      edges.forEach((e, i) => {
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
    const a = this.nodes[this.nodeIndex.get(e.a)!]
    const b = this.nodes[this.nodeIndex.get(e.b)!]
    const g = new LineSegmentsGeometry()
    g.setPositions([a.x, a.y, a.z, b.x, b.y, b.z])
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
        const rx = x
        const ry = y - cy * d
        const rz = z - sz * d
        const depth = -(ry * cy + rz * sz)
        if (depth <= 0) return false
        const up = ry * sz - rz * cy
        return Math.abs(rx) / depth <= tanH && Math.abs(up) / depth <= tanV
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
    const d = this.fitDistance()
    const polar = POLAR[preset]
    const target = new Vector3(0, 0, 0)
    return [new Vector3(0, Math.cos(polar) * d, Math.sin(polar) * d), target]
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
   * back to where the camera was before.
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
    const group = new Group()
    group.position.set(n.x, n.y, n.z)
    group.add(buildGlobeShell(radius, n.color))
    this.scene.add(group)
    const v = (FOV * Math.PI) / 180
    // The globe fills a little over half of the free area.
    const fit = Math.min(v, 2 * Math.atan(Math.tan(v / 2) * (this.freeWidth() / this.height)))
    const distance = radius / Math.sin(fit / 2) / 0.55
    this.globe = { id, radius, group, distance }
    this.nodeMesh?.setMatrixAt(i, this.nodeMatrix(i))
    if (this.nodeMesh) this.nodeMesh.instanceMatrix.needsUpdate = true
    const target = new Vector3(n.x, n.y, n.z)
    const dir = this.camera.position.clone().sub(this.controls.target).normalize()
    this.flyTo([target.clone().add(dir.multiplyScalar(distance)), target], true)
    this.applyColours()
  }

  setGlobeContent(content: GlobeContent) {
    if (!this.globe) return
    const { group, radius } = this.globe
    while (group.children.length > 1) {
      const child = group.children[1]
      group.remove(child)
      disposeTree(child)
    }
    if (content.status === 'ready') {
      group.add(buildBackbone(content.trace, radius, content.colour, this.theme.neutral))
      this.globeMessage = null
    } else {
      this.globeMessage = content.message
    }
    this.labelPos.set('globe', group.position.clone())
    this.labels.setLabels(this.globeLabelSpecs())
    this.requestRender()
  }

  private closeGlobe(flyBack: boolean) {
    if (!this.globe) return
    const { id, group } = this.globe
    this.scene.remove(group)
    disposeTree(group)
    this.globe = null
    this.globeMessage = null
    const hidden = [...this.near]
    this.near = new Set()
    if (this.nodeMesh) {
      for (const nid of hidden) {
        const k = this.nodeIndex.get(nid)
        if (k !== undefined) this.nodeMesh.setMatrixAt(k, this.nodeMatrix(k))
      }
      this.nodeMesh.instanceMatrix.needsUpdate = true
    }
    this.labels.setLabels(this.labelSpecs)
    const i = this.nodeIndex.get(id)
    if (i !== undefined && this.nodeMesh) {
      this.nodeMesh.setMatrixAt(i, this.nodeMatrix(i))
      this.nodeMesh.instanceMatrix.needsUpdate = true
    }
    if (flyBack && this.home) this.flyTo(this.home, true)
    this.home = null
    this.applyColours()
    this.requestRender()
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

  /** Hide whatever sits between the camera and the open globe. */
  private updateNear() {
    const globe = this.globe!
    const cam = this.camera.position
    const limit = cam.distanceTo(globe.group.position) - globe.radius
    const near = new Set<number>()
    for (const n of this.nodes) {
      if (n.id !== globe.id && cam.distanceTo(new Vector3(n.x, n.y, n.z)) < limit) near.add(n.id)
    }
    const changed = near.size !== this.near.size || [...near].some((id) => !this.near.has(id))
    if (!changed || !this.nodeMesh) return
    const was = this.near
    this.near = near
    for (const id of new Set([...was, ...near])) this.nodeMesh.setMatrixAt(this.nodeIndex.get(id)!, this.nodeMatrix(this.nodeIndex.get(id)!))
    this.nodeMesh.instanceMatrix.needsUpdate = true
  }

  private draw() {
    const sel = this.selectedNode === null ? undefined : this.nodeIndex.get(this.selectedNode)
    if (sel !== undefined) {
      const n = this.nodes[sel]
      const r = this.globe?.id === n.id ? this.globe.radius : this.nodeRadius[sel]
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
        const top = this.project(world.clone().add(new Vector3(0, this.globe.radius * 1.15, 0)))
        return { ...top, opacity: 1 }
      }
      const dim = this.near.has(nodeId) ? 1 : this.nodeDim(nodeId)
      // Dimmed 80% toward the background is 2D's opacity 0.2.
      return { ...this.project(world), opacity: 1 - dim }
    }
    if (this.globe && id !== 'globe') return { ...this.project(world), opacity: 0.25 }
    return { ...this.project(world), opacity: 1 }
  }

  // ------------------------------------------------------------ picking

  private screenNodes(): ScreenNode[] {
    const out: ScreenNode[] = []
    const k = this.height / this.visibleHeightAt(1)
    this.nodes.forEach((n, i) => {
      const w = new Vector3(n.x, n.y, n.z)
      const p = this.project(w)
      if (!p.onScreen) return
      const depth = this.camera.position.distanceTo(w)
      const radius = this.globe?.id === n.id ? this.globe.radius : this.nodeRadius[i]
      out.push({ id: n.id, x: p.x, y: p.y, r: (radius / depth) * k, depth })
    })
    return out
  }

  private screenEdges(): ScreenEdge[] {
    const out: ScreenEdge[] = []
    for (const e of this.edges) {
      const ia = this.nodeIndex.get(e.a)
      const ib = this.nodeIndex.get(e.b)
      if (ia === undefined || ib === undefined) continue
      const a = this.project(new Vector3(this.nodes[ia].x, this.nodes[ia].y, this.nodes[ia].z))
      const b = this.project(new Vector3(this.nodes[ib].x, this.nodes[ib].y, this.nodes[ib].z))
      if (!a.onScreen || !b.onScreen) continue
      out.push({ id: e.id, ax: a.x, ay: a.y, bx: b.x, by: b.y })
    }
    return out
  }

  private local(e: PointerEvent) {
    const r = this.canvas.getBoundingClientRect()
    return { x: e.clientX - r.left, y: e.clientY - r.top }
  }

  private readonly onPointerDown = (e: PointerEvent) => {
    this.down = { ...this.local(e), type: e.pointerType }
    this.callbacks.onHover(null)
  }

  private readonly onPointerMove = (e: PointerEvent) => {
    if (e.buttons !== 0 || e.pointerType === 'touch') return
    const { clientX, clientY } = e
    const { x, y } = this.local(e)
    cancelAnimationFrame(this.hoverFrame)
    this.hoverFrame = requestAnimationFrame(() => {
      const id = pickNode(this.screenNodes(), x, y, SLOP.mouse)
      this.callbacks.onHover(id === null ? null : { id, clientX, clientY })
    })
  }

  private readonly onPointerUp = (e: PointerEvent) => {
    const down = this.down
    this.down = null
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
    if (this.globe) disposeTree(this.globe.group)
    disposeTree(this.scene)
    this.renderer.dispose()
    canvas.remove()
    this.labels.dispose()
  }
}
