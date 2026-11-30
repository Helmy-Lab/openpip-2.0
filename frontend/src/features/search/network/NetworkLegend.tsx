import type { Interaction } from '../../../types/api'
import { specificityRamp, type NodeEdgePalette } from './cytoscapeElements'
import { legendItems } from './legendItems'
import { tissueLabel } from '../../../lib/tissues'
import { CONTROL_BG } from '../toolbar/LayoutDropdown'
import { useText } from '../../../text'

const LABEL: React.CSSProperties = { fontSize: 11, color: 'var(--text-muted)', whiteSpace: 'nowrap' }
const ROW: React.CSSProperties = { display: 'flex', alignItems: 'center', gap: 8 }

export interface NetworkLegendProps {
  interactions: Interaction[]
  palette: NodeEdgePalette
  tissues: string[]
  tissueNodeSize: boolean
  tissueNodeColor: boolean
  /** Rows only one view has (the 3D distance, height and globe rows). */
  extra?: React.ReactNode
}

/** The floating legend, top right of the canvas, in both views. */
export function NetworkLegend({
  interactions,
  palette,
  tissues,
  tissueNodeSize,
  tissueNodeColor,
  extra,
}: NetworkLegendProps) {
  const t = useText()
  const ramp = specificityRamp(palette.interactorNode)
  const tissueNames = tissues.map(tissueLabel).join(', ')
  return (
    <div
      data-canvas-overlay=""
      style={{
        position: 'absolute',
        top: 12,
        right: 12,
        zIndex: 10,
        background: CONTROL_BG,
        border: '1px solid var(--border)',
        borderRadius: 6,
        padding: '10px 14px',
        display: 'flex',
        flexDirection: 'column',
        gap: 7,
        pointerEvents: 'none',
      }}
    >
      {legendItems(interactions, palette, t).map(({ label, color, shape }) => (
        <div key={label} style={ROW}>
          <span
            style={{
              width: shape === 'circle' ? 10 : 16,
              height: shape === 'circle' ? 10 : 3,
              borderRadius: shape === 'circle' ? '50%' : 2,
              background: color,
              flexShrink: 0,
            }}
          />
          <span style={LABEL}>{label}</span>
        </div>
      ))}
      {tissues.length > 0 && tissueNodeSize && (
        <span style={LABEL}>{t('search.legend.nodeSize', { tissues: tissueNames })}</span>
      )}
      {tissues.length > 0 && tissueNodeColor && (
        <div style={ROW}>
          <span
            style={{
              width: 16,
              height: 10,
              borderRadius: 2,
              background: `linear-gradient(to right, ${ramp[0]}, ${ramp[8]})`,
              flexShrink: 0,
            }}
          />
          <span style={LABEL}>{t('search.legend.specificity', { tissues: tissueNames })}</span>
        </div>
      )}
      {extra}
    </div>
  )
}
