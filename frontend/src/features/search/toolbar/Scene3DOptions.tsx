import { useSearchStore, type CameraPreset, type GlobeStyle, type HeightMode } from '../searchStore'
import { useText } from '../../../text'
import { HEADING, ROW } from './panelStyles'

const HEIGHTS: { value: HeightMode; textKey: string }[] = [
  { value: 'off', textKey: 'search.scene.heightOff' },
  { value: 'specificity', textKey: 'search.scene.heightSpecificity' },
  { value: 'expression', textKey: 'search.scene.heightExpression' },
]

const PRESETS: { value: CameraPreset; textKey: string }[] = [
  { value: 'angled', textKey: 'search.scene.angled' },
  { value: 'side', textKey: 'search.scene.side' },
  { value: 'top', textKey: 'search.scene.top' },
]

const GLOBES: { value: GlobeStyle; textKey: string }[] = [
  { value: 'glass', textKey: 'search.scene.globeGlass' },
  { value: 'solid', textKey: 'search.scene.globeSolid' },
]

const SMALL_BTN: React.CSSProperties = { fontSize: 12, height: 24, padding: '0 8px' }

/**
 * The gear's left column in 3D: Height, Camera, Show and the selected
 * protein's globe style, in place of Layout.
 * Height reads the tissues picked under Tissue expression in the sidebar;
 * there is no second tissue picker here.
 */
export function Scene3DOptions() {
  const t = useText()
  const heightMode = useSearchStore((s) => s.heightMode)
  const setHeightMode = useSearchStore((s) => s.setHeightMode)
  const tissues = useSearchStore((s) => s.tissueFilter)
  const preset = useSearchStore((s) => s.cameraPreset)
  const setPreset = useSearchStore((s) => s.setCameraPreset)
  const resetCamera = useSearchStore((s) => s.resetCamera)
  const showRings = useSearchStore((s) => s.showRings)
  const setShowRings = useSearchStore((s) => s.setShowRings)
  const globeStyle = useSearchStore((s) => s.globeStyle)
  const setGlobeStyle = useSearchStore((s) => s.setGlobeStyle)
  const noTissue = tissues.length === 0

  return (
    <div>
      <div role="radiogroup" aria-label={t('search.scene.height')}>
        <div style={{ ...HEADING, marginTop: 0 }}>{t('search.scene.height')}</div>
        {HEIGHTS.map(({ value, textKey }) => {
          const disabled = value !== 'off' && noTissue
          return (
            <label key={value} style={{ ...ROW, justifyContent: 'flex-start', opacity: disabled ? 0.5 : 1 }}>
              <input
                type="radio"
                name="scene-height"
                checked={heightMode === value}
                disabled={disabled}
                onChange={() => setHeightMode(value)}
                style={{ accentColor: 'var(--primary)' }}
              />
              {t(textKey)}
            </label>
          )
        })}
        {noTissue && (
          <div style={{ fontSize: 11, color: 'var(--text-muted)', lineHeight: 1.4 }}>
            {t('search.scene.heightNeedsTissue')}
          </div>
        )}
      </div>

      <div style={HEADING}>{t('search.scene.camera')}</div>
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 4 }}>
        {PRESETS.map(({ value, textKey }) => (
          <button
            key={value}
            type="button"
            className={preset === value ? 'op-btn primary' : 'op-btn'}
            aria-pressed={preset === value}
            onClick={() => setPreset(value)}
            style={SMALL_BTN}
          >
            {t(textKey)}
          </button>
        ))}
        <button
          type="button"
          className="op-btn"
          disabled={!resetCamera}
          onClick={() => resetCamera?.()}
          style={SMALL_BTN}
        >
          {t('search.scene.reset')}
        </button>
      </div>

      <div style={HEADING}>{t('search.scene.show')}</div>
      <label style={{ ...ROW, justifyContent: 'flex-start' }}>
        <input
          type="checkbox"
          checked={showRings}
          onChange={(e) => setShowRings(e.target.checked)}
          style={{ accentColor: 'var(--primary)' }}
        />
        {t('search.scene.rings')}
      </label>

      <div role="radiogroup" aria-label={t('search.scene.globe')}>
        <div style={HEADING}>{t('search.scene.globe')}</div>
        {GLOBES.map(({ value, textKey }) => (
          <label key={value} style={{ ...ROW, justifyContent: 'flex-start' }}>
            <input
              type="radio"
              name="scene-globe"
              checked={globeStyle === value}
              onChange={() => setGlobeStyle(value)}
              style={{ accentColor: 'var(--primary)' }}
            />
            {t(textKey)}
          </label>
        ))}
      </div>
    </div>
  )
}
