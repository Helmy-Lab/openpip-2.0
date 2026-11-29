import { cullLabels, type Rect } from './picking'

export type LabelKind = 'node' | 'ring' | 'axis' | 'globe'

export interface LabelSpec {
  id: string
  text: string
  kind: LabelKind
  /** Higher wins when labels collide. */
  priority: number
}

export interface LabelPlacement {
  x: number
  y: number
  /** False when behind the camera or off the canvas. */
  onScreen: boolean
  /** Dimmed with its node, as 2D dims the whole element. */
  opacity: number
}

interface Item {
  spec: LabelSpec
  span: HTMLSpanElement
  w: number
  h: number
  shown: boolean
  x: number
  y: number
  opacity: number
}

// 2D draws gene names white with a 1 px #333 outline, centred on the node.
const NODE_STYLE = 'color:#fff;font-size:10px;text-shadow:-1px 0 #333,1px 0 #333,0 -1px #333,0 1px #333;'
const MUTED_STYLE = 'color:var(--text-muted);font-size:10px;'
const GLOBE_STYLE =
  'color:var(--text-muted);font-size:12px;background:var(--surface);border:1px solid var(--border);border-radius:4px;padding:2px 8px;'

/**
 * Labels in a DOM layer over the WebGL canvas: crisp text, the site's fonts,
 * and nothing for the GPU to rasterise. Labels that would overlap a stronger
 * one, or sit under a floating panel, are hidden and come back as the camera
 * moves.
 */
export class LabelLayer {
  readonly el: HTMLDivElement
  private items = new Map<string, Item>()
  private order: Item[] = []
  /** Labels that win every collision for now: the hovered and selected nodes. */
  private boost = new Set<string>()

  constructor(parent: HTMLElement) {
    this.el = document.createElement('div')
    this.el.style.cssText = 'position:absolute;inset:0;overflow:hidden;pointer-events:none;'
    this.el.setAttribute('aria-hidden', 'true')
    parent.appendChild(this.el)
  }

  setLabels(specs: LabelSpec[]) {
    const keep = new Set(specs.map((s) => s.id))
    for (const [id, item] of this.items) {
      if (!keep.has(id)) {
        item.span.remove()
        this.items.delete(id)
      }
    }
    for (const spec of specs) {
      let item = this.items.get(spec.id)
      if (!item) {
        const span = document.createElement('span')
        span.style.cssText = 'position:absolute;left:0;top:0;white-space:nowrap;line-height:1;visibility:hidden;'
        this.el.appendChild(span)
        item = { spec, span, w: 0, h: 0, shown: false, x: 0, y: 0, opacity: 1 }
        this.items.set(spec.id, item)
      }
      if (item.spec.text !== spec.text || item.spec.kind !== spec.kind || item.w === 0) {
        item.span.textContent = spec.text
        item.span.style.cssText =
          'position:absolute;left:0;top:0;white-space:nowrap;line-height:1;visibility:hidden;' +
          (spec.kind === 'node' ? NODE_STYLE : spec.kind === 'globe' ? GLOBE_STYLE : MUTED_STYLE)
        item.w = 0
      }
      item.spec = spec
    }
    this.sort()
  }

  setBoost(ids: string[]) {
    this.boost = new Set(ids)
    this.sort()
  }

  private sort() {
    const rank = (i: Item) => (this.boost.has(i.spec.id) ? 1 : 0)
    this.order = [...this.items.values()].sort((a, b) => rank(b) - rank(a) || b.spec.priority - a.spec.priority)
  }

  update(place: (id: string) => LabelPlacement | null, blocked: Rect[], width: number, height: number) {
    const candidates: { id: string; rect: Rect }[] = []
    for (const item of this.order) {
      const p = place(item.spec.id)
      if (!p || !p.onScreen || p.opacity <= 0) continue
      if (item.w === 0) {
        item.w = item.span.offsetWidth
        item.h = item.span.offsetHeight
      }
      item.x = p.x
      item.y = p.y
      item.opacity = p.opacity
      const rect = { left: p.x - item.w / 2, right: p.x + item.w / 2, top: p.y - item.h / 2, bottom: p.y + item.h / 2 }
      if (rect.right < 0 || rect.left > width || rect.bottom < 0 || rect.top > height) continue
      candidates.push({ id: item.spec.id, rect })
    }
    const kept = cullLabels(candidates, blocked)
    for (const item of this.order) {
      const show = kept.has(item.spec.id)
      if (show) {
        item.span.style.transform = `translate(${item.x - item.w / 2}px,${item.y - item.h / 2}px)`
        item.span.style.opacity = String(item.opacity)
      }
      if (show !== item.shown) {
        item.span.style.visibility = show ? 'visible' : 'hidden'
        item.shown = show
      }
    }
  }

  /** What is on screen now, for drawing into an exported image. */
  visible(): { text: string; kind: LabelKind; x: number; y: number; opacity: number }[] {
    return this.order
      .filter((i) => i.shown)
      .map((i) => ({ text: i.spec.text, kind: i.spec.kind, x: i.x, y: i.y, opacity: i.opacity }))
  }

  dispose() {
    this.el.remove()
    this.items.clear()
    this.order = []
  }
}
