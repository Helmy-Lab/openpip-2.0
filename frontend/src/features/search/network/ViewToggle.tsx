import { useEffect, useRef, useState } from 'react'
import type { Protein } from '../../../types/api'
import type { CanvasView } from '../searchStore'
import { useText } from '../../../text'
import { CONTROL_BG, CONTROL_HEIGHT } from '../toolbar/LayoutDropdown'

export interface ViewToggleProps {
  view: CanvasView
  onChange: (view: CanvasView) => void
  /** The 3D chunk is on its way. */
  loading: boolean
  /** Why 3D cannot be offered, or null when it can. */
  unavailable: string | null
  /** Query proteins to centre on; the switcher shows only for two or more. */
  centreChoices: Protein[]
  centreId: number | null
  onCentre: (id: number) => void
}

const VIEWS: CanvasView[] = ['2d', '3d']
/** Below this canvas width the legend reaches the centre; the toggle moves left. */
const NARROW_PX = 600

function segmentStyle(on: boolean, disabled: boolean): React.CSSProperties {
  return {
    display: 'inline-flex',
    alignItems: 'center',
    gap: 6,
    height: CONTROL_HEIGHT - 2,
    padding: '0 12px',
    border: 'none',
    borderRadius: 5,
    fontFamily: 'inherit',
    fontSize: 12,
    fontWeight: 600,
    cursor: disabled ? 'not-allowed' : 'pointer',
    opacity: disabled ? 0.45 : 1,
    background: on ? 'var(--color-button, var(--primary))' : 'transparent',
    color: on ? '#fff' : 'var(--text-muted)',
  }
}

/**
 * 2D | 3D at the top centre of the canvas, a radio group: arrow keys move
 * between the two, and only the checked one is in the tab order.
 */
export function ViewToggle({
  view,
  onChange,
  loading,
  unavailable,
  centreChoices,
  centreId,
  onCentre,
}: ViewToggleProps) {
  const t = useText()
  const refs = useRef<Record<CanvasView, HTMLButtonElement | null>>({ '2d': null, '3d': null })
  const enabled = (v: CanvasView) => v === '2d' || !unavailable
  const rootRef = useRef<HTMLDivElement>(null)
  const [narrow, setNarrow] = useState(false)
  useEffect(() => {
    const canvas = rootRef.current?.parentElement
    if (!canvas) return
    const ro = new ResizeObserver(() => setNarrow(canvas.clientWidth < NARROW_PX))
    ro.observe(canvas)
    return () => ro.disconnect()
  }, [])

  const onKeyDown = (e: React.KeyboardEvent) => {
    if (!['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(e.key)) return
    e.preventDefault()
    const next = VIEWS[(VIEWS.indexOf(view) + 1) % VIEWS.length]
    if (!enabled(next)) return
    onChange(next)
    refs.current[next]?.focus()
  }

  return (
    <div
      ref={rootRef}
      data-canvas-overlay=""
      style={{
        position: 'absolute',
        top: 12,
        // Centred; on a narrow canvas, beside the fullscreen button instead.
        left: narrow ? 52 : '50%',
        transform: narrow ? undefined : 'translateX(-50%)',
        zIndex: 15,
        display: 'flex',
        flexDirection: 'column',
        alignItems: narrow ? 'flex-start' : 'center',
        gap: 6,
      }}
    >
      <div
        role="radiogroup"
        aria-label={t('search.view.label')}
        onKeyDown={onKeyDown}
        style={{
          display: 'inline-flex',
          padding: 1,
          gap: 1,
          background: CONTROL_BG,
          border: '1px solid var(--border-strong)',
          borderRadius: 6,
        }}
      >
        {VIEWS.map((v) => {
          const on = view === v
          const disabled = !enabled(v)
          const busy = v === '3d' && loading
          return (
            <button
              key={v}
              ref={(el) => {
                refs.current[v] = el
              }}
              type="button"
              role="radio"
              aria-checked={on}
              aria-disabled={disabled || undefined}
              aria-busy={busy || undefined}
              tabIndex={on ? 0 : -1}
              title={disabled ? unavailable ?? undefined : busy ? t('search.view.loading') : undefined}
              onClick={() => !disabled && !on && onChange(v)}
              style={segmentStyle(on, disabled)}
            >
              {busy && (
                <span
                  aria-hidden="true"
                  style={{
                    width: 10,
                    height: 10,
                    borderRadius: '50%',
                    border: '2px solid currentColor',
                    borderTopColor: 'transparent',
                    animation: 'spin .8s linear infinite',
                  }}
                />
              )}
              {t(v === '2d' ? 'search.view.2d' : 'search.view.3d')}
            </button>
          )
        })}
      </div>

      {view === '3d' && centreChoices.length >= 2 && (
        <div role="group" aria-label={t('search.view.centredOn')} style={{ display: 'flex', alignItems: 'center', gap: 4, flexWrap: 'wrap', justifyContent: 'center' }}>
          <span style={{ fontSize: 11, color: 'var(--text-muted)' }}>{t('search.view.centredOn')}</span>
          {centreChoices.map((p) => {
            const on = p.protein_id === centreId
            return (
              <button
                key={p.protein_id}
                type="button"
                className={on ? 'op-chip primary' : 'op-chip'}
                aria-pressed={on}
                onClick={() => onCentre(p.protein_id)}
                style={{ cursor: 'pointer', fontFamily: 'inherit' }}
              >
                {p.protein_gene_name || p.protein_uniprot_id}
              </button>
            )
          })}
        </div>
      )}
    </div>
  )
}
