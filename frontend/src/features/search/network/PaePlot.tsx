import { useEffect, useRef, useState } from 'react'
import type { RefObject } from 'react'
import type { PaeMatrix } from './residues'
import { paeBoxMean } from './residues'
import type { StructureViewerHandle } from './molstarSelection'
import { useText } from '../../../text'

export interface PaePlotProps {
  pae: PaeMatrix
  viewer: RefObject<StructureViewerHandle | null>
  /** Told when a box is drawn, so the sequence tracks can drop their own selection. */
  onSelect?: () => void
}

/** AlphaFold DB's PAE scale: dark green for confident, white at the cap. */
const LOW: [number, number, number] = [0, 68, 27]
const HIGH: [number, number, number] = [255, 255, 255]

type Cell = { aligned: number; scored: number }
type Box = { a: number; b: number; c: number; d: number }

const boxOf = (p: Cell, q: Cell): Box => ({
  a: Math.min(p.aligned, q.aligned),
  b: Math.max(p.aligned, q.aligned),
  c: Math.min(p.scored, q.scored),
  d: Math.max(p.scored, q.scored),
})

/**
 * The PAE matrix drawn from AlphaFold's own numbers, so it can answer back:
 * hovering reads the value under the pointer, and dragging a box lights the
 * aligned range and the scored range together in the structure.
 * Rows are the aligned residue, columns the scored one, as AlphaFold plots it.
 */
export function PaePlot({ pae, viewer, onSelect }: PaePlotProps) {
  const t = useText()
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const [hover, setHover] = useState<Cell | null>(null)
  const [drag, setDrag] = useState<{ from: Cell; to: Cell } | null>(null)
  const [box, setBox] = useState<Box | null>(null)

  useEffect(() => {
    const canvas = canvasRef.current
    const ctx = canvas?.getContext('2d')
    if (!canvas || !ctx) return
    canvas.width = pae.n
    canvas.height = pae.n
    const img = ctx.createImageData(pae.n, pae.n)
    for (let i = 0; i < pae.values.length; i++) {
      const k = Math.min(1, pae.values[i] / pae.max)
      img.data[i * 4] = LOW[0] + (HIGH[0] - LOW[0]) * k
      img.data[i * 4 + 1] = LOW[1] + (HIGH[1] - LOW[1]) * k
      img.data[i * 4 + 2] = LOW[2] + (HIGH[2] - LOW[2]) * k
      img.data[i * 4 + 3] = 255
    }
    ctx.putImageData(img, 0, 0)
  }, [pae])

  const cellAt = (e: React.PointerEvent): Cell | null => {
    const r = canvasRef.current?.getBoundingClientRect()
    if (!r || r.width === 0) return null
    const clamp = (v: number) => Math.min(pae.n, Math.max(1, v))
    return {
      scored: clamp(Math.floor(((e.clientX - r.left) / r.width) * pae.n) + 1),
      aligned: clamp(Math.floor(((e.clientY - r.top) / r.height) * pae.n) + 1),
    }
  }

  const finish = (b: Box) => {
    setBox(b)
    onSelect?.()
    const ranges = [
      { start: b.a, end: b.b },
      { start: b.c, end: b.d },
    ]
    const v = viewer.current
    v?.paint(null)
    v?.select(ranges)
    v?.emphasise(ranges)
    v?.focus(ranges)
  }

  const clear = () => {
    setBox(null)
    viewer.current?.clear()
  }

  const shown = drag ? boxOf(drag.from, drag.to) : box
  const pct = (v: number) => `${((v - 1) / pae.n) * 100}%`
  const value = (c: Cell) => pae.values[(c.aligned - 1) * pae.n + (c.scored - 1)]

  return (
    <div>
      <div style={{ position: 'relative', width: '100%', maxWidth: 360, aspectRatio: '1 / 1', touchAction: 'none' }}>
        <canvas
          ref={canvasRef}
          role="img"
          aria-label={t('search.pae.label')}
          style={{ width: '100%', height: '100%', imageRendering: 'pixelated', border: '1px solid var(--border)', borderRadius: 4, cursor: 'crosshair', display: 'block' }}
          onPointerDown={(e) => {
            const c = cellAt(e)
            if (!c) return
            e.currentTarget.setPointerCapture?.(e.pointerId)
            setDrag({ from: c, to: c })
          }}
          onPointerMove={(e) => {
            const c = cellAt(e)
            setHover(c)
            if (drag && c) setDrag({ ...drag, to: c })
          }}
          onPointerUp={() => {
            if (drag) finish(boxOf(drag.from, drag.to))
            setDrag(null)
          }}
          onPointerLeave={() => setHover(null)}
        />
        {shown && (
          <div
            aria-hidden="true"
            style={{
              position: 'absolute',
              left: pct(shown.c),
              top: pct(shown.a),
              width: `${((shown.d - shown.c + 1) / pae.n) * 100}%`,
              height: `${((shown.b - shown.a + 1) / pae.n) * 100}%`,
              border: '1.5px solid var(--primary)',
              background: 'color-mix(in srgb, var(--primary) 15%, transparent)',
              pointerEvents: 'none',
            }}
          />
        )}
      </div>
      <div style={{ display: 'flex', alignItems: 'center', gap: 6, marginTop: 6, fontSize: 10, color: 'var(--text-muted)' }}>
        <span>0</span>
        <span aria-hidden="true" style={{ flex: 1, maxWidth: 160, height: 6, borderRadius: 3, background: `linear-gradient(to right, rgb(${LOW}), rgb(${HIGH}))`, border: '1px solid var(--border)' }} />
        <span>{pae.max.toFixed(0)}</span>
        <span>{t('search.pae.scale')}</span>
      </div>
      <div aria-live="polite" style={{ fontSize: 11, color: 'var(--text-muted)', fontFamily: 'var(--mono)', marginTop: 4, minHeight: 16 }}>
        {hover && !drag
          ? t('search.pae.hover', { aligned: hover.aligned, scored: hover.scored, value: value(hover).toFixed(1) })
          : shown
            ? t('search.pae.box', { a: shown.a, b: shown.b, c: shown.c, d: shown.d, mean: paeBoxMean(pae, shown.a, shown.b, shown.c, shown.d).toFixed(1) })
            : t('search.pae.hint')}
      </div>
      {box && (
        <button type="button" className="op-btn" onClick={clear} style={{ fontSize: 11, height: 22, padding: '0 8px', marginTop: 4 }}>
          {t('search.tracks.clear')}
        </button>
      )}
    </div>
  )
}
