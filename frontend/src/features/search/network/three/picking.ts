/**
 * Picking by distance on screen rather than by ray: forgiving for small,
 * distant nodes and thin lines, and generous enough for a finger.
 */

export interface ScreenNode {
  id: number
  x: number
  y: number
  /** Drawn radius in CSS px. */
  r: number
  /** Camera distance, so the nearer of two overlapping nodes wins. */
  depth: number
}

export interface ScreenEdge {
  id: number
  ax: number
  ay: number
  bx: number
  by: number
}

/** Extra reach beyond the drawn shape, in CSS px. */
export const SLOP = { mouse: 6, touch: 18 } as const

export function pickNode(nodes: ScreenNode[], x: number, y: number, slop: number): number | null {
  let best: ScreenNode | null = null
  let bestScore = Infinity
  for (const n of nodes) {
    const d = Math.hypot(n.x - x, n.y - y)
    if (d > n.r + slop) continue
    // Inside a node beats near one; among those, the nearer to the camera.
    const score = (d <= n.r ? 0 : d - n.r) * 1e6 + n.depth
    if (score < bestScore) {
      bestScore = score
      best = n
    }
  }
  return best?.id ?? null
}

function segmentDistance(e: ScreenEdge, x: number, y: number): number {
  const dx = e.bx - e.ax
  const dy = e.by - e.ay
  const len2 = dx * dx + dy * dy
  const t = len2 === 0 ? 0 : Math.max(0, Math.min(1, ((x - e.ax) * dx + (y - e.ay) * dy) / len2))
  return Math.hypot(e.ax + t * dx - x, e.ay + t * dy - y)
}

export function pickEdge(edges: ScreenEdge[], x: number, y: number, slop: number): number | null {
  let best: number | null = null
  let bestD = slop
  for (const e of edges) {
    const d = segmentDistance(e, x, y)
    if (d <= bestD) {
      bestD = d
      best = e.id
    }
  }
  return best
}

export interface Rect {
  left: number
  top: number
  right: number
  bottom: number
}

export const overlaps = (a: Rect, b: Rect) =>
  a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top

/**
 * Which labels to show: in priority order, each label is kept unless it would
 * overlap one already kept or sit under a floating panel. Returns the kept ids.
 */
export function cullLabels(
  labels: { id: string; rect: Rect }[],
  blocked: Rect[]
): Set<string> {
  const kept: Rect[] = []
  const out = new Set<string>()
  for (const l of labels) {
    if (blocked.some((b) => overlaps(l.rect, b))) continue
    if (kept.some((k) => overlaps(l.rect, k))) continue
    kept.push(l.rect)
    out.add(l.id)
  }
  return out
}
