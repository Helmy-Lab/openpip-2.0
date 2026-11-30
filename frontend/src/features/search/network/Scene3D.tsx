import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import type { Protein, Interaction } from '../../../types/api'
import { useSearchStore, selectStructureSource } from '../searchStore'
import { useHoverDelay } from './useHoverDelay'
import { useSettings } from '../../../api/settings'
import { useDarkMode } from '../../../store/darkModeStore'
import { useText } from '../../../text'
import { tissueLabel } from '../../../lib/tissues'
import { saveImageDataUri } from '../../../lib/download'
import { useCanvasBackground } from './canvasBackground'
import { useNetworkPalette } from './useNetworkPalette'
import { getEdgeColorByOrder, nodeAppearance } from './cytoscapeElements'
import { NetworkLegend } from './NetworkLegend'
import { NetworkTooltip, type TooltipTarget } from './NetworkTooltip'
import { NetworkControls } from '../toolbar/NetworkControls'
import { emphasisFor } from './emphasis'
import { PLDDT_BANDS } from './alphafold'
import { useModelCoordinates } from './useModelCoordinates'
import {
  H,
  R0,
  RING_SCORES,
  SPAN,
  axisTicks,
  heightFor,
  heightScale,
  planarLayout,
  radiusForScore,
  resolveCentre,
} from './orbitLayout'
import { OrbitScene, type SceneData } from './three/OrbitScene'
import type { Rect } from './three/picking'

export interface Scene3DProps {
  proteins: Protein[]
  interactions: Interaction[]
  queryProteinIds: number[]
  height: number
  selectedProtein: Protein | null
  selectedInteraction: Interaction | null
  onNodeClick: (protein: Protein) => void
  onEdgeClick: (interaction: Interaction) => void
  /** Esc with a protein open: the page closes its panel, which closes the globe. */
  onEscape: () => void
  onContextLost: () => void
  showFilters: boolean
}

interface TooltipState {
  x: number
  y: number
  target: TooltipTarget
}

const LEGEND_TEXT: React.CSSProperties = { fontSize: 11, color: 'var(--text-muted)', whiteSpace: 'nowrap' }

function cssVar(name: string, fallback: string): string {
  return getComputedStyle(document.documentElement).getPropertyValue(name).trim() || fallback
}

/** Resolve "var(--x)" (or a plain colour) to a colour three.js can read. */
function resolveColour(value: string, fallback: string): string {
  const m = /^var\((--[\w-]+)\)$/.exec(value.trim())
  return m ? cssVar(m[1], fallback) : value
}

/**
 * The 3D view. A second renderer for exactly what 2D draws: the same filtered
 * proteins and interactions, the same palette, legend, panels and controls.
 * Distance from the centre shows score; height, when on, shows tissue data.
 */
export function Scene3D({
  proteins,
  interactions,
  queryProteinIds,
  height,
  selectedProtein,
  selectedInteraction,
  onNodeClick,
  onEdgeClick,
  onEscape,
  onContextLost,
  showFilters,
}: Scene3DProps) {
  const t = useText()
  const rootRef = useRef<HTMLDivElement>(null)
  const hostRef = useRef<HTMLDivElement>(null)
  const sceneRef = useRef<OrbitScene | null>(null)
  /** The frameKey the current scene was last framed for. */
  const framed = useRef<string | null>(null)
  const [tooltip, setTooltip] = useState<TooltipState | null>(null)
  const [hoverId, setHoverId] = useState<number | null>(null)

  const highlight = useSearchStore((s) => s.highlight)
  const tissues = useSearchStore((s) => s.tissueFilter)
  const tissueNodeSize = useSearchStore((s) => s.tissueNodeSize)
  const tissueNodeColor = useSearchStore((s) => s.tissueNodeColor)
  const heightMode = useSearchStore((s) => s.heightMode)
  const showRings = useSearchStore((s) => s.showRings)
  const chosenCentre = useSearchStore((s) => s.centreProteinId)
  const cameraPreset = useSearchStore((s) => s.cameraPreset)
  const searchTerm = useSearchStore((s) => s.searchTerm)
  const structureSource = useSearchStore(selectStructureSource(selectedProtein?.protein_id ?? -1))
  const palette = useNetworkPalette()
  const canvasBackground = useCanvasBackground()
  const dark = useDarkMode((s) => s.dark)
  const { data: settings } = useSettings()

  // Placement and the height scale come from the whole loaded result, not the
  // filtered part of it, so no filter (score, category, tissue, removal) can
  // move a node: filtered proteins and links simply leave.
  const allProteins = useSearchStore((s) => s.allProteins)
  const allInteractions = useSearchStore((s) => s.allInteractions)
  const centre = resolveCentre(allProteins, queryProteinIds, chosenCentre)
  const centreGene = allProteins.find((p) => p.protein_id === centre)?.protein_gene_name ?? ''
  const layout = useMemo(() => planarLayout(allProteins, allInteractions, centre), [allProteins, allInteractions, centre])
  const scale = useMemo(() => heightScale(allProteins, heightMode, tissues), [allProteins, heightMode, tissues])

  const sceneData = useMemo<SceneData>(() => {
    const querySet = new Set(queryProteinIds)
    const tissueDisplay = { tissues, size: tissueNodeSize, color: tissueNodeColor }
    const nodes = proteins.map((p) => {
      const pos = layout.get(p.protein_id)!
      const isQuery = querySet.has(p.protein_id)
      const { color, size } = nodeAppearance(p, isQuery, palette, tissueDisplay)
      const y = heightFor(p, scale, tissues)
      return {
        id: p.protein_id,
        label: p.protein_gene_name,
        x: pos.x,
        y: y ?? 0,
        z: pos.z,
        sizePx: size,
        color,
        // Query names first, then the closest (highest scoring) partners.
        priority: (isQuery ? 1e6 : 0) - pos.radius,
        stem: y !== null,
      }
    })
    const edges = interactions.map((ix) => ({
      id: ix.interaction_id,
      a: ix.interactor_A.protein_id,
      b: ix.interactor_B.protein_id,
      color: getEdgeColorByOrder(ix.interaction_category_array.highest_order, palette),
      group: ix.interaction_category_array.highest_order,
    }))
    // The whole result's extent, for the same reason: filters never reframe.
    const extent = Math.max(R0 + SPAN, ...[...layout.values()].map((p) => p.radius)) + 16
    return {
      nodes,
      edges,
      rings: showRings ? RING_SCORES.map((s) => ({ radius: radiusForScore(s), label: s.toFixed(2) })) : [],
      axis: scale
        ? {
            min: scale.mode === 'specificity' ? -H : 0,
            max: H,
            ticks: axisTicks(scale).map((tk) => ({
              y: tk.y,
              label: scale.mode === 'specificity' && tk.value > 0 ? `+${tk.value}` : String(tk.value),
            })),
            title: t(scale.mode === 'specificity' ? 'search.scene.axisSpecificity' : 'search.scene.axisExpression', {
              tissue: tissueLabel(scale.tissue),
            }),
          }
        : null,
      extent,
    }
  }, [proteins, interactions, queryProteinIds, layout, palette, tissues, tissueNodeSize, tissueNodeColor, scale, showRings, t])

  // Latest props for the scene's callbacks, which are bound once.
  const latest = useRef({ proteins, interactions, onNodeClick, onEdgeClick, onContextLost })
  useLayoutEffect(() => {
    latest.current = { proteins, interactions, onNodeClick, onEdgeClick, onContextLost }
  })

  // Create the scene once; tear down every GPU resource on unmount.
  useEffect(() => {
    const host = hostRef.current!
    const scene = new OrbitScene(host, {
      onHover: (hit) => {
        if (!hit) {
          setTooltip(null)
          setHoverId(null)
          return
        }
        if (hit.kind === 'edge') {
          setTooltip({ x: hit.clientX, y: hit.clientY, target: { kind: 'edge', interactionId: hit.id } })
          setHoverId(null)
          return
        }
        const p = latest.current.proteins.find((x) => x.protein_id === hit.id)
        setTooltip(p ? { x: hit.clientX, y: hit.clientY, target: { kind: 'node', label: p.protein_gene_name, proteinId: p.protein_id } } : null)
        setHoverId(hit.id)
      },
      onNodeClick: (id) => {
        const { proteins: ps, interactions: ixs } = latest.current
        const p = ps.find((x) => x.protein_id === id)
        if (p) latest.current.onNodeClick(p)
        // As a 2D tap: light the node, its edges and their ends.
        useSearchStore.getState().setHighlight({
          term: `p${id}`,
          genes: [],
          interactionIds: ixs
            .filter((ix) => ix.interactor_A.protein_id === id || ix.interactor_B.protein_id === id)
            .map((ix) => ix.interaction_id),
        })
      },
      onEdgeClick: (id) => {
        const ix = latest.current.interactions.find((x) => x.interaction_id === id)
        if (ix) latest.current.onEdgeClick(ix)
        useSearchStore.getState().setHighlight({ term: `i${id}`, genes: [], interactionIds: [id] })
      },
      onBackgroundClick: () => useSearchStore.getState().setHighlight(null),
      onContextLost: () => latest.current.onContextLost(),
      blockedRects: () => {
        const box = rootRef.current?.closest('[data-network-box]') ?? rootRef.current
        if (!box) return []
        const origin = host.getBoundingClientRect()
        return [...box.querySelectorAll('[data-canvas-overlay]')].map((el): Rect => {
          const r = el.getBoundingClientRect()
          return { left: r.left - origin.left, right: r.right - origin.left, top: r.top - origin.top, bottom: r.bottom - origin.top }
        })
      },
    })
    sceneRef.current = scene
    // A new scene has not been framed yet, whatever an earlier one saw.
    framed.current = null
    const store = useSearchStore.getState()
    const exporter = (format: 'png' | 'jpg') =>
      saveImageDataUri(scene.exportImage(format, getComputedStyle(host).fontFamily || 'sans-serif'), format)
    const reset = () => scene.resetView()
    store.setImageExporter(exporter)
    store.setResetCamera(reset)
    return () => {
      const s = useSearchStore.getState()
      if (s.imageExporter === exporter) s.setImageExporter(null)
      if (s.resetCamera === reset) s.setResetCamera(null)
      scene.dispose()
      sceneRef.current = null
    }
  }, [])

  // Colours follow the theme, the canvas background setting and admin theming.
  useEffect(() => {
    const scene = sceneRef.current
    if (!scene) return
    scene.setTheme({
      background: resolveColour(canvasBackground ?? 'var(--bg)', dark ? '#0f172a' : '#ffffff'),
      line: cssVar('--text-soft', '#94a3b8'),
      neutral: cssVar('--text-muted', '#64748b'),
      ink: cssVar('--text', dark ? '#e2e8f0' : '#0f172a'),
      dark,
    })
  }, [canvasBackground, dark, settings])

  useEffect(() => {
    sceneRef.current?.setData(sceneData)
  }, [sceneData])

  // Frame the whole network when it first appears, and again for a new search,
  // a new centre or when height comes on or off. Filters never move the camera.
  const frameKey = `${searchTerm}|${centre}|${scale ? 'h' : ''}`
  useEffect(() => {
    const scene = sceneRef.current
    if (!scene || framed.current === frameKey) return
    scene.setPreset(cameraPreset, framed.current !== null)
    framed.current = frameKey
  }, [frameKey, cameraPreset])

  const presetSeen = useRef(cameraPreset)
  useEffect(() => {
    if (presetSeen.current === cameraPreset) return
    presetSeen.current = cameraPreset
    sceneRef.current?.setPreset(cameraPreset)
  }, [cameraPreset])

  // The pointer wins; otherwise a row focused in the Interactors table.
  // Lit once the pointer rests, so a sweep across the globes does not strobe.
  const storeHover = useSearchStore((s) => s.networkHover)
  const litHover = useHoverDelay(hoverId ?? storeHover)
  useEffect(() => {
    sceneRef.current?.setEmphasis(emphasisFor(highlight, litHover, proteins, interactions))
    sceneRef.current?.setHover(litHover)
  }, [highlight, litHover, proteins, interactions])

  // Selection: framing first moves clear of the panel that is opening, then
  // the camera flies to the selected protein's globe.
  const selectedId = selectedProtein?.protein_id ?? null
  const selectedEdgeId = selectedInteraction?.interaction_id ?? null
  useEffect(() => {
    const scene = sceneRef.current
    if (!scene) return
    const frame = requestAnimationFrame(() => {
      const box = rootRef.current?.closest('[data-network-box]')
      const host = hostRef.current
      let inset = 0
      if (box && host && (selectedId !== null || selectedEdgeId !== null)) {
        const left = host.getBoundingClientRect().left
        for (const el of box.querySelectorAll('[data-canvas-overlay]')) {
          const r = el.getBoundingClientRect()
          // The info panels anchor top left and run down the canvas.
          if (r.left - left < 40 && r.height > 120) inset = Math.max(inset, r.right - left + 12)
        }
      }
      scene.setLeftInset(inset)
      scene.setSelection(selectedId, selectedEdgeId)
      scene.setGlobe(selectedId)
    })
    return () => cancelAnimationFrame(frame)
  }, [selectedId, selectedEdgeId])

  const coords = useModelCoordinates(selectedProtein?.protein_uniprot_id ?? '', structureSource)
  useEffect(() => {
    const scene = sceneRef.current
    if (!scene || selectedId === null) return
    const frame = requestAnimationFrame(() =>
      scene.setGlobeContent(
        coords.status === 'ready'
          ? { status: 'ready', trace: coords.trace, colour: structureSource === 'alphafold' ? 'plddt' : 'neutral' }
          : { status: coords.status, message: t(coords.status === 'loading' ? 'search.globe.loading' : 'search.globe.none') }
      )
    )
    return () => cancelAnimationFrame(frame)
  }, [coords, selectedId, structureSource, t])

  const globeStyle = useSearchStore((s) => s.globeStyle)
  useEffect(() => {
    sceneRef.current?.setGlobeStyle(globeStyle)
  }, [globeStyle])

  // A residue hovered on the Protein Info tracks shows on the open globe too.
  const structureHover = useSearchStore((s) => s.structureHover)
  useEffect(() => {
    const seq = structureHover && structureHover.proteinId === selectedId ? structureHover.seq : null
    sceneRef.current?.setGlobeMarker(seq)
  }, [structureHover, selectedId, coords])

  useEffect(() => {
    if (selectedId === null) return
    const onKey = (e: KeyboardEvent) => {
      // An Escape a dropdown over the canvas already used is not for the globe.
      if (e.key === 'Escape' && !e.defaultPrevented) onEscape()
    }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [selectedId, onEscape])

  const globeLegend = selectedId !== null && structureSource === 'alphafold' && coords.status === 'ready'

  return (
    <div ref={rootRef} style={{ position: 'relative', height }}>
      <div
        ref={hostRef}
        role="img"
        aria-label={t('search.view.canvasLabel', {
          proteins: proteins.length,
          interactions: interactions.length,
          centre: centreGene,
        })}
        style={{ position: 'absolute', inset: 0 }}
      />

      <NetworkLegend
        interactions={interactions}
        palette={palette}
        tissues={tissues}
        tissueNodeSize={tissueNodeSize}
        tissueNodeColor={tissueNodeColor}
        extra={
          <>
            <span style={LEGEND_TEXT}>{t('search.legend.distance')}</span>
            {scale && (
              <span style={LEGEND_TEXT}>
                {t(scale.mode === 'specificity' ? 'search.legend.heightSpecificity' : 'search.legend.heightExpression', {
                  tissue: tissueLabel(scale.tissue),
                })}
              </span>
            )}
            {globeLegend && (
              <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                <span style={{ display: 'inline-flex', gap: 1, flexShrink: 0 }}>
                  {PLDDT_BANDS.map((b) => (
                    <span key={b.key} title={`${b.label} (${b.range})`} style={{ width: 4, height: 10, background: b.color }} />
                  ))}
                </span>
                <span style={LEGEND_TEXT}>{t('search.legend.globe')}</span>
              </div>
            )}
          </>
        }
      />

      <NetworkControls showFilters={showFilters} />

      {tooltip && <NetworkTooltip x={tooltip.x} y={tooltip.y} target={tooltip.target} />}
    </div>
  )
}
