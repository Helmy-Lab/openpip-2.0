import { useMemo } from 'react'
import { useSearchStore } from './searchStore'
import { filterProteinsAndInteractions } from './filterInteractions'
import { scoreBreakdown } from './scoreBreakdown'
import { getEdgeColorByOrder } from './network/cytoscapeElements'
import { useNetworkPalette } from './network/useNetworkPalette'
import { useText } from '../../text'

export interface ScoreBreakdownProps {
  /** The interactions on the canvas now. */
  visibleInteractionIds: number[]
}

const BAR_H = 44
const HEADING: React.CSSProperties = { fontSize: 12, fontWeight: 500, color: 'var(--text)', margin: '10px 0 6px' }
const SMALL: React.CSSProperties = { fontSize: 11, color: 'var(--text-muted)' }
const SR_ONLY: React.CSSProperties = {
  position: 'absolute',
  width: 1,
  height: 1,
  overflow: 'hidden',
  clip: 'rect(0 0 0 0)',
  whiteSpace: 'nowrap',
}

const range = (from: number, to: number) => `${from.toFixed(2)}–${to.toFixed(2)}`
const pct = (share: number) => `${Math.round(share * 100)}%`

/**
 * Under the Summary numbers: how the scores spread across the ring ranges,
 * shown against hidden by the minimum score, and which sources the shown
 * interactions come from.
 */
export function ScoreBreakdown({ visibleInteractionIds }: ScoreBreakdownProps) {
  const t = useText()
  const palette = useNetworkPalette()
  const allProteins = useSearchStore((s) => s.allProteins)
  const allInteractions = useSearchStore((s) => s.allInteractions)
  const queryProteinIds = useSearchStore((s) => s.queryProteinIds)
  const scoreFilter = useSearchStore((s) => s.scoreFilter)
  const categoryFilter = useSearchStore((s) => s.categoryFilter)
  const annotationFilter = useSearchStore((s) => s.annotationFilter)
  const filterMode = useSearchStore((s) => s.filterMode)
  const tissueFilter = useSearchStore((s) => s.tissueFilter)

  const { bins, categories } = useMemo(() => {
    // Every other filter applied, the score one set aside: what the slider decides over.
    const candidates = filterProteinsAndInteractions(
      allProteins,
      allInteractions,
      { scoreFilter: 0, categoryFilter, annotationFilter, filterMode, tissueFilter },
      queryProteinIds
    ).interactions
    return scoreBreakdown(candidates, new Set(visibleInteractionIds), scoreFilter)
  }, [allProteins, allInteractions, queryProteinIds, scoreFilter, categoryFilter, annotationFilter, filterMode, tissueFilter, visibleInteractionIds])

  const tallest = Math.max(1, ...bins.map((b) => b.shown + b.hidden))
  if (bins.every((b) => b.shown + b.hidden === 0)) return null

  return (
    <div>
      <div style={HEADING}>{t('search.summary.scores')}</div>
      <div aria-hidden="true" style={{ display: 'flex', gap: 6, alignItems: 'flex-end' }}>
        {bins.map((b) => (
          <div key={b.from} style={{ flex: 1, minWidth: 0, textAlign: 'center' }}>
            <div style={{ ...SMALL, marginBottom: 2 }}>{b.shown}{b.hidden > 0 && <span> +{b.hidden}</span>}</div>
            <div style={{ height: BAR_H, display: 'flex', flexDirection: 'column', justifyContent: 'flex-end' }}>
              <div style={{ height: (b.hidden / tallest) * BAR_H, background: 'var(--border-strong)', borderRadius: '2px 2px 0 0' }} />
              <div style={{ height: (b.shown / tallest) * BAR_H, background: 'var(--primary)' }} />
            </div>
            <div style={{ ...SMALL, fontSize: 10, marginTop: 3 }}>{range(b.from, b.to)}</div>
          </div>
        ))}
      </div>
      <div aria-hidden="true" style={{ display: 'flex', gap: 10, marginTop: 6, ...SMALL }}>
        <span><Swatch color="var(--primary)" /> {t('search.summary.shown')}</span>
        <span><Swatch color="var(--border-strong)" /> {t('search.summary.hidden')}</span>
      </div>
      {/* The same numbers for screen readers. */}
      <table style={SR_ONLY}>
        <caption>{t('search.summary.scores')}</caption>
        <thead>
          <tr>
            <th scope="col">{t('search.summary.range')}</th>
            <th scope="col">{t('search.summary.shown')}</th>
            <th scope="col">{t('search.summary.hidden')}</th>
          </tr>
        </thead>
        <tbody>
          {bins.map((b) => (
            <tr key={b.from}>
              <th scope="row">{range(b.from, b.to)}</th>
              <td>{b.shown}</td>
              <td>{b.hidden}</td>
            </tr>
          ))}
        </tbody>
      </table>

      {categories.length > 0 && (
        <>
          <div style={HEADING}>{t('search.summary.categoryMix')}</div>
          <div aria-hidden="true" style={{ display: 'flex', height: 8, borderRadius: 4, overflow: 'hidden' }}>
            {categories.map((c) => (
              <div key={c.name} style={{ width: pct(c.share), background: getEdgeColorByOrder(c.order, palette) }} />
            ))}
          </div>
          {/* Labels and percentages: the text equivalent of the bar. */}
          <ul style={{ listStyle: 'none', margin: '6px 0 0', padding: 0, display: 'flex', flexWrap: 'wrap', gap: '2px 12px' }}>
            {categories.map((c) => (
              <li key={c.name} style={SMALL}>
                <Swatch color={getEdgeColorByOrder(c.order, palette)} /> {c.name} {pct(c.share)}
              </li>
            ))}
          </ul>
        </>
      )}
    </div>
  )
}

function Swatch({ color }: { color: string }) {
  return (
    <span
      aria-hidden="true"
      style={{ display: 'inline-block', width: 8, height: 8, borderRadius: 2, background: color, verticalAlign: 'middle' }}
    />
  )
}
