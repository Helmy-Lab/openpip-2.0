import { useSearchStore } from '../searchStore'
import { SettingsDropdown } from './SettingsDropdown'
import { FilterDropdown } from './FilterDropdown'
import { ConfidenceDropdown } from './ConfidenceDropdown'
import { useText } from '../../../text'
import cytoscapeLogo from '../../../assets/cytoscape.svg'
import { CONTROL_BG, CONTROL_HEIGHT } from './LayoutDropdown'

export interface NetworkControlsProps {
  /** Filter and Confidence buttons; off under the ribbon, which carries them. */
  showFilters: boolean
}

/**
 * The control row over the canvas, bottom right: Filter, Confidence, the gear
 * and Cytoscape. The same row in the 2D and 3D views.
 */
export function NetworkControls({ showFilters }: NetworkControlsProps) {
  const t = useText()
  const setModal = useSearchStore((s) => s.setModal)
  return (
    <div
      data-canvas-overlay=""
      style={{
        position: 'absolute',
        bottom: 12,
        right: 12,
        zIndex: 10,
        display: 'flex',
        gap: 6,
      }}
    >
      {showFilters && <FilterDropdown />}

      {showFilters && <ConfidenceDropdown />}

      <SettingsDropdown />

      {/* Hand the network to a desktop Cytoscape over CyREST. Icon-only
          beside the layout button, matched to its height; the name is on
          hover. */}
      <button
        type="button"
        className="op-btn"
        title={t('search.download.cytoscape')}
        aria-label={t('search.download.cytoscape')}
        onClick={() => setModal('cyRest')}
        style={{
          height: CONTROL_HEIGHT,
          padding: '0 6px',
          lineHeight: 0,
          background: CONTROL_BG,
        }}
      >
        <img src={cytoscapeLogo} alt="" width={22} height={22} />
      </button>
    </div>
  )
}
