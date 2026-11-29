import { useState } from 'react'
import type { Protein } from '../../../types/api'
import {
  DETECTED,
  OTHER_SYSTEM,
  TISSUE_SYSTEMS,
  specificityCategory,
  tissueLabel,
  tissueSystem,
} from '../../../lib/tissues'
import { useText } from '../../../text'

export interface TissueProfileProps {
  protein: Protein
}

const SYSTEM_ORDER = [...TISSUE_SYSTEMS.map((g) => g.system), OTHER_SYSTEM]
const tissueOrder = (key: string) => {
  const i = TISSUE_SYSTEMS.flatMap((g) => g.tissues).indexOf(key)
  return i < 0 ? Number.MAX_SAFE_INTEGER : i
}

/**
 * Every tissue the protein has a value for, grouped by organ system, on a log
 * scale (expression spans orders of magnitude), with the Human Protein Atlas
 * style category computed from the same values.
 */
export function TissueProfile({ protein }: TissueProfileProps) {
  const t = useText()
  const [hover, setHover] = useState<string | null>(null)

  const values: Record<string, number> = {}
  for (const [key, raw] of Object.entries(protein.tissue_expression_array ?? {})) {
    const v = parseFloat(String(raw).trim())
    if (Number.isFinite(v)) values[key] = v
  }
  const keys = Object.keys(values)
  const category = specificityCategory(values)
  if (!category) return null

  const max = Math.max(...keys.map((k) => values[k]))
  const width = (v: number) => (max > 0 ? (Math.log10(1 + Math.max(0, v)) / Math.log10(1 + max)) * 100 : 0)
  const groups = SYSTEM_ORDER.map((system) => ({
    system,
    tissues: keys
      .filter((k) => tissueSystem(k) === system)
      .sort((a, b) => tissueOrder(a) - tissueOrder(b) || a.localeCompare(b)),
  })).filter((g) => g.tissues.length > 0)

  const named = category.tissues.map(tissueLabel).join(', ')

  return (
    <div>
      <div style={{ fontSize: 12, color: 'var(--text)', marginBottom: 2 }}>
        <span style={{ fontWeight: 600 }}>{t(`search.profile.category.${category.category}`)}</span>
        {named && <span style={{ color: 'var(--text-muted)' }}> · {named}</span>}
      </div>
      <div style={{ fontSize: 11, color: 'var(--text-soft)', marginBottom: 8 }}>{t('search.profile.note', { detected: DETECTED })}</div>

      <div aria-live="polite" style={{ fontSize: 11, color: 'var(--text-muted)', fontFamily: 'var(--mono)', minHeight: 16, marginBottom: 4 }}>
        {hover
          ? t(values[hover] >= DETECTED ? 'search.profile.readoutDetected' : 'search.profile.readoutNotDetected', {
              tissue: tissueLabel(hover),
              value: values[hover].toFixed(1),
            })
          : ''}
      </div>

      {groups.map(({ system, tissues }) => (
        <div key={system} style={{ marginBottom: 8 }}>
          <div style={{ fontSize: 10, fontWeight: 700, color: 'var(--text-muted)', textTransform: 'uppercase', letterSpacing: '.06em', marginBottom: 3 }}>
            {system}
          </div>
          {tissues.map((key) => {
            const v = values[key]
            const detected = v >= DETECTED
            const isNamed = category.tissues.includes(key)
            return (
              <div
                key={key}
                onMouseEnter={() => setHover(key)}
                onMouseLeave={() => setHover(null)}
                style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '1px 0' }}
              >
                <div style={{ width: 160, fontSize: 12, color: 'var(--text)', textAlign: 'right', flexShrink: 0, fontWeight: isNamed ? 600 : 400 }}>
                  {tissueLabel(key)}
                </div>
                {/* --primary-deep is the brand colour derived per theme, so it reads in both. */}
                <div style={{ flex: 1, height: 8, background: 'var(--border)', borderRadius: 4, overflow: 'hidden' }}>
                  <div
                    style={{
                      height: '100%',
                      width: `${Math.max(detected ? 2 : 0, width(v))}%`,
                      background: detected ? 'var(--primary-deep)' : 'var(--border-strong)',
                      borderRadius: 4,
                    }}
                  />
                </div>
                <div style={{ width: 48, fontSize: 11, color: 'var(--text-muted)', textAlign: 'right', fontFamily: 'var(--mono)', flexShrink: 0 }}>
                  {v.toFixed(1)}
                </div>
              </div>
            )
          })}
        </div>
      ))}
    </div>
  )
}
