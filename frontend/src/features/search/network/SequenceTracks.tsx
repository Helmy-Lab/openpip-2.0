import { useMemo, useRef, useState } from 'react'
import type { RefObject } from 'react'
import type { CaResidue } from './three/mmcifCa'
import type { UniprotFeature, UniprotFeatureKind } from './useUniprotEntry'
import type { ResidueRange, StructureViewerHandle } from './molstarSelection'
import { CONTACT_COLOR } from './molstarSelection'
import { binResidues, contactsOf, rangeStats, CONTACT_CUTOFF, CONTACT_MIN_SEPARATION } from './residues'
import { plddtBand, plddtColor } from './alphafold'
import { useText } from '../../../text'

export interface SequenceTracksProps {
  /** The AlphaFold model's residues; B is pLDDT. */
  residues: CaResidue[]
  /** The UniProt sequence, in the same numbering. */
  sequence: string | null
  features: UniprotFeature[]
  viewer: RefObject<StructureViewerHandle | null>
  /** The residue under the pointer, for the 3D globe to mark too. */
  onHoverResidue?: (seq: number | null) => void
  /** Told when this makes a selection, so another control (the PAE plot) can drop its own. */
  onSelect?: () => void
}

type Selection = { kind: 'residue' | 'feature'; start: number; end: number; key: string } | null

/** Long proteins get one bar per run of residues rather than per residue. */
const MAX_BARS = 300
const TRACK_H = 20
const LANE_H = 10

/** Feature colours: categorical data colours, like the pLDDT bands. */
const FEATURE_COLORS: Record<UniprotFeatureKind, string> = {
  domain: '#4f46e5',
  region: '#64748b',
  disordered: '#a8a29e',
  motif: '#0d9488',
  binding: '#db2777',
  active: '#dc2626',
}

const LABEL: React.CSSProperties = {
  fontSize: 10,
  fontWeight: 700,
  color: 'var(--text-muted)',
  textTransform: 'uppercase',
  letterSpacing: '.06em',
  margin: '12px 0 4px',
}
const SMALL: React.CSSProperties = { fontSize: 11, color: 'var(--text-muted)' }
const hex = (n: number) => `#${n.toString(16).padStart(6, '0')}`

/** Features into lanes so overlapping ones stack rather than hide each other. */
function lanes(features: UniprotFeature[]): { feature: UniprotFeature; lane: number; index: number }[] {
  const ends: number[] = []
  return features
    .map((feature, index) => ({ feature, index }))
    .sort((a, b) => a.feature.start - b.feature.start || b.feature.end - a.feature.end)
    .map(({ feature, index }) => {
      let lane = ends.findIndex((end) => end < feature.start)
      if (lane < 0) lane = ends.length
      ends[lane] = feature.end
      return { feature, lane, index }
    })
}

/**
 * The model's confidence along the sequence and UniProt's features beneath
 * it, both linked to the Mol* viewer: hovering marks a residue, clicking
 * selects and focuses it (and lists what it touches), a feature lights its
 * stretch and fades the rest.
 */
export function SequenceTracks({ residues, sequence, features, viewer, onHoverResidue, onSelect }: SequenceTracksProps) {
  const t = useText()
  const [hover, setHover] = useState<number | null>(null)
  const [selection, setSelection] = useState<Selection>(null)
  const [copied, setCopied] = useState(false)
  const trackRef = useRef<SVGSVGElement>(null)

  const first = residues[0]?.seq ?? 1
  const last = residues[residues.length - 1]?.seq ?? 1
  const span = Math.max(1, last - first + 1)
  const bins = useMemo(() => binResidues(residues, MAX_BARS), [residues])
  const bySeq = useMemo(() => new Map(residues.map((r) => [r.seq, r])), [residues])
  const placed = useMemo(() => lanes(features.filter((f) => f.end >= first && f.start <= last)), [features, first, last])
  const laneCount = Math.max(0, ...placed.map((p) => p.lane + 1))

  const contacts = selection?.kind === 'residue' ? contactsOf(residues, selection.start) : []
  const stats = selection ? rangeStats(residues, selection.start, selection.end) : null
  const x = (seq: number) => ((seq - first) / span) * 100

  const seqAt = (clientX: number) => {
    const box = trackRef.current?.getBoundingClientRect()
    if (!box || box.width === 0) return null
    const seq = first + Math.floor(((clientX - box.left) / box.width) * span)
    return Math.min(last, Math.max(first, seq))
  }

  const markHover = (seq: number | null) => {
    setHover(seq)
    viewer.current?.highlight(seq === null ? null : [{ start: seq, end: seq }])
    onHoverResidue?.(seq)
  }

  const clear = () => {
    setSelection(null)
    viewer.current?.clear()
  }

  const selectResidue = (seq: number) => {
    if (selection?.kind === 'residue' && selection.start === seq) return clear()
    const range: ResidueRange = { start: seq, end: seq }
    setSelection({ kind: 'residue', start: seq, end: seq, key: `r${seq}` })
    setCopied(false)
    onSelect?.()
    const v = viewer.current
    v?.emphasise(null)
    v?.select([range])
    v?.focus([range])
    v?.paint(contactsOf(residues, seq).map((c) => ({ start: c, end: c })))
  }

  const selectFeature = (f: UniprotFeature, index: number) => {
    const key = `f${index}`
    if (selection?.key === key) return clear()
    const range: ResidueRange = { start: f.start, end: f.end }
    setSelection({ kind: 'feature', start: f.start, end: f.end, key })
    setCopied(false)
    onSelect?.()
    const v = viewer.current
    v?.paint(null)
    v?.select([range])
    v?.emphasise([range])
    v?.focus([range])
  }

  const onTrackKey = (e: React.KeyboardEvent) => {
    const at = hover ?? selection?.start ?? first
    if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') {
      e.preventDefault()
      markHover(Math.min(last, Math.max(first, at + (e.key === 'ArrowRight' ? 1 : -1))))
    } else if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault()
      selectResidue(at)
    } else if (e.key === 'Escape') {
      clear()
    }
  }

  const copy = async () => {
    if (!sequence || !selection) return
    try {
      await navigator.clipboard.writeText(sequence.slice(selection.start - 1, selection.end))
      setCopied(true)
    } catch {
      setCopied(false)
    }
  }

  const hovered = hover === null ? null : bySeq.get(hover)

  return (
    <div>
      <div style={LABEL}>{t('search.tracks.plddt')}</div>
      <svg
        ref={trackRef}
        role="slider"
        tabIndex={0}
        aria-label={t('search.tracks.plddtLabel')}
        aria-valuemin={first}
        aria-valuemax={last}
        aria-valuenow={hover ?? selection?.start ?? first}
        aria-valuetext={
          hovered ? t('search.tracks.readout', { pos: hovered.seq, aa: sequence?.[hovered.seq - 1] ?? '', plddt: hovered.b.toFixed(1), band: plddtBand(hovered.b).label }) : undefined
        }
        viewBox="0 0 100 20"
        preserveAspectRatio="none"
        width="100%"
        height={TRACK_H}
        style={{ display: 'block', cursor: 'crosshair', outlineOffset: 2 }}
        onPointerMove={(e) => markHover(seqAt(e.clientX))}
        onPointerLeave={() => markHover(null)}
        onClick={(e) => {
          const seq = seqAt(e.clientX)
          if (seq !== null) selectResidue(seq)
        }}
        onKeyDown={onTrackKey}
        onBlur={() => markHover(null)}
      >
        {bins.map((b) => (
          <rect key={b.start} x={x(b.start)} width={Math.max(0.2, x(b.end + 1) - x(b.start))} y={0} height={20} fill={plddtColor(b.mean)} />
        ))}
        {selection && (
          <rect x={x(selection.start)} width={Math.max(0.4, x(selection.end + 1) - x(selection.start))} y={0} height={20} strokeWidth={0.6} vectorEffect="non-scaling-stroke" style={{ fill: 'none', stroke: 'var(--text)' }} />
        )}
        {hover !== null && <rect x={x(hover)} width={Math.max(0.3, 100 / span)} y={0} height={20} opacity={0.5} style={{ fill: 'var(--text)' }} />}
      </svg>
      <div style={{ ...SMALL, minHeight: 16, marginTop: 3, fontFamily: 'var(--mono)' }} aria-live="polite">
        {hovered
          ? t('search.tracks.readout', { pos: hovered.seq, aa: sequence?.[hovered.seq - 1] ?? '', plddt: hovered.b.toFixed(1), band: plddtBand(hovered.b).label })
          : t('search.tracks.hint')}
      </div>

      {placed.length > 0 && (
        <>
          <div style={LABEL}>{t('search.tracks.features')}</div>
          <svg
            aria-hidden="true"
            viewBox={`0 0 100 ${laneCount * LANE_H}`}
            preserveAspectRatio="none"
            width="100%"
            height={laneCount * LANE_H}
            style={{ display: 'block' }}
          >
            {placed.map(({ feature: f, lane, index }) => (
              <rect
                key={index}
                x={x(Math.max(first, f.start))}
                width={Math.max(0.5, x(Math.min(last, f.end) + 1) - x(Math.max(first, f.start)))}
                y={lane * LANE_H + 1}
                height={LANE_H - 2}
                fill={FEATURE_COLORS[f.kind]}
                opacity={selection && selection.key !== `f${index}` ? 0.35 : 1}
                style={{ cursor: 'pointer' }}
                onClick={() => selectFeature(f, index)}
              >
                <title>{`${f.description} (${f.start}–${f.end})`}</title>
              </rect>
            ))}
          </svg>
          <ul style={{ listStyle: 'none', margin: '6px 0 0', padding: 0, display: 'flex', flexDirection: 'column', gap: 2 }}>
            {features.map((f, index) => {
              const on = selection?.key === `f${index}`
              return (
                <li key={index}>
                  <button
                    type="button"
                    aria-pressed={on}
                    onClick={() => selectFeature(f, index)}
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      gap: 8,
                      width: '100%',
                      padding: '3px 6px',
                      border: '1px solid',
                      borderColor: on ? 'var(--border-strong)' : 'transparent',
                      borderRadius: 4,
                      background: on ? 'var(--surface-2)' : 'transparent',
                      color: 'var(--text)',
                      fontFamily: 'inherit',
                      fontSize: 12,
                      textAlign: 'left',
                      cursor: 'pointer',
                    }}
                  >
                    <span aria-hidden="true" style={{ width: 10, height: 10, borderRadius: 2, flexShrink: 0, background: FEATURE_COLORS[f.kind] }} />
                    <span style={{ flex: 1, minWidth: 0 }}>{f.description}</span>
                    <span style={{ ...SMALL, fontFamily: 'var(--mono)' }}>{t(`search.tracks.kind.${f.kind}`)} {f.start}–{f.end}</span>
                  </button>
                </li>
              )
            })}
          </ul>
        </>
      )}

      {selection && stats && (
        <div style={{ marginTop: 10, padding: '8px 10px', border: '1px solid var(--border)', borderRadius: 6, background: 'var(--surface-2)' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
            <span style={{ fontSize: 12, fontWeight: 600, color: 'var(--text)' }}>
              {selection.start === selection.end
                ? t('search.tracks.selectedResidue', { pos: selection.start })
                : t('search.tracks.selectedRange', { start: selection.start, end: selection.end })}
            </span>
            <span style={{ marginLeft: 'auto', display: 'flex', gap: 4 }}>
              {sequence && (
                <button type="button" className="op-btn" onClick={copy} style={{ fontSize: 11, height: 22, padding: '0 8px' }}>
                  {copied ? t('search.tracks.copied') : t('search.tracks.copy')}
                </button>
              )}
              <button type="button" className="op-btn" onClick={clear} style={{ fontSize: 11, height: 22, padding: '0 8px' }}>
                {t('search.tracks.clear')}
              </button>
            </span>
          </div>
          <div style={{ ...SMALL, marginTop: 4, fontFamily: 'var(--mono)' }}>
            {stats.count === 1
              ? t('search.tracks.statsOne', { plddt: stats.mean.toFixed(1), band: plddtBand(stats.mean).label })
              : t('search.tracks.stats', {
                  count: stats.count,
                  mean: stats.mean.toFixed(1),
                  min: stats.min.toFixed(1),
                  max: stats.max.toFixed(1),
                })}
          </div>

          {selection.kind === 'residue' && (
            <>
              <div style={{ ...SMALL, marginTop: 8 }}>
                <span aria-hidden="true" style={{ display: 'inline-block', width: 8, height: 8, borderRadius: 2, background: hex(CONTACT_COLOR), marginRight: 6 }} />
                {t('search.tracks.contacts', { cutoff: CONTACT_CUTOFF, apart: CONTACT_MIN_SEPARATION })}
              </div>
              {contacts.length > 0 ? (
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: 4, marginTop: 4 }}>
                  {contacts.map((c) => (
                    <button key={c} type="button" className="op-chip" onClick={() => selectResidue(c)} style={{ cursor: 'pointer', fontFamily: 'var(--mono)' }}>
                      {sequence?.[c - 1] ?? ''}{c}
                    </button>
                  ))}
                </div>
              ) : (
                <div style={{ ...SMALL, marginTop: 4 }}>{t('search.tracks.noContacts')}</div>
              )}
            </>
          )}
        </div>
      )}
    </div>
  )
}
