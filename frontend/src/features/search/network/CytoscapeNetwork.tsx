import { useRef, useState, useMemo, useEffect } from 'react'
import CytoscapeComponent from 'react-cytoscapejs'
import cytoscape from 'cytoscape'
import type { LayoutOptions } from 'cytoscape'
import cola from 'cytoscape-cola'
import type { Protein, Interaction } from '../../../types/api'
import { buildElements } from './cytoscapeElements'
import { buildStylesheet } from './cytoscapeStyles'
import { useCanvasBackground } from './canvasBackground'
import { useNetworkPalette } from './useNetworkPalette'
import { NetworkLegend } from './NetworkLegend'
import { NetworkTooltip, type TooltipTarget } from './NetworkTooltip'
import { useSearchStore } from '../searchStore'
import { useHoverDelay } from './useHoverDelay'
import { NetworkControls } from '../toolbar/NetworkControls'

// Register cytoscape-cola extension once at module level.
// Wrapped in try/catch to silently ignore double-registration errors
// (can happen during hot reload).
try {
  cytoscape.use(cola)
} catch {
  // already registered — safe to ignore
}

export type LayoutName = 'cola' | 'cose' | 'concentric' | 'circle' | 'grid'

interface CytoscapeNetworkProps {
  proteins: Protein[]
  interactions: Interaction[]
  queryProteinIds: number[]
  layout: LayoutName
  height?: number
  /**
   * The homepage example: a picture, not a workspace. No legend or controls,
   * and none of the search page's canvas state (background, tissue sizing,
   * enrichment highlight) reaches it.
   */
  preview?: boolean
  /** Filter and Confidence buttons; off under the ribbon, which carries them. */
  showFilters?: boolean
  onNodeClick?: (protein: Protein) => void
  onEdgeClick?: (interaction: Interaction) => void
  /**
   * Kept mounted but out of sight while the 3D view is shown, so coming back
   * finds the same layout rather than a fresh, random one.
   */
  hidden?: boolean
  /** The protein the page has selected, so a selection made in 3D carries over. */
  selectedProteinId?: number | null
}

interface TooltipState {
  x: number
  y: number
  target: TooltipTarget
}

// Stylesheet is static — node colors live in data(nodeColor), edge colors in data(color).
// Both are baked into element data by buildElements() so they update automatically
// when the palette changes, with no stylesheet hot-swap needed.
const STYLESHEET = buildStylesheet()
const NO_TISSUES: string[] = []

export function CytoscapeNetwork({
  proteins,
  interactions,
  queryProteinIds,
  layout,
  height = 500,
  preview = false,
  showFilters = true,
  onNodeClick,
  onEdgeClick,
  hidden = false,
  selectedProteinId = null,
}: CytoscapeNetworkProps) {
  // cy instance stored in a ref — not state — to avoid triggering re-renders.
  // Using `any` here because cytoscape-cola augments the cytoscape types in ways
  // that make strict typing impractical; see frontend/CLAUDE.md.
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const cyRef = useRef<any>(null)
  const [tooltip, setTooltip] = useState<TooltipState | null>(null)
  const [hoverId, setHoverId] = useState<string | null>(null)
  const storeHighlight = useSearchStore((s) => s.highlight)
  const storeHover = useSearchStore((s) => s.networkHover)
  const storeTissues = useSearchStore((s) => s.tissueFilter)
  const storeTissueNodeSize = useSearchStore((s) => s.tissueNodeSize)
  const storeTissueNodeColor = useSearchStore((s) => s.tissueNodeColor)
  const canvasBackground = useCanvasBackground()
  const highlight = preview ? null : storeHighlight
  const tissues = preview ? NO_TISSUES : storeTissues
  const tissueNodeSize = preview ? false : storeTissueNodeSize
  const tissueNodeColor = preview ? false : storeTissueNodeColor
  const background = (preview ? null : canvasBackground) ?? 'var(--bg)'

  const palette = useNetworkPalette(preview)

  const elements = useMemo(
    () =>
      buildElements(proteins, interactions, queryProteinIds, palette, {
        tissues,
        size: tissueNodeSize,
        color: tissueNodeColor,
      }),
    [proteins, interactions, queryProteinIds, palette, tissues, tissueNodeSize, tissueNodeColor]
  )

  // Re-run layout whenever elements or layout name change.
  // elements change on every new search; layout changes when the user picks a different algorithm.
  useEffect(() => {
    const cy = cyRef.current
    if (!cy || elements.length === 0) return
    cy.layout({ name: layout } as LayoutOptions).run()
  }, [elements, layout])

  // Bind tap and hover event handlers. Re-bind whenever proteins/interactions
  // or the click callbacks change so the closures stay fresh.
  useEffect(() => {
    const cy = cyRef.current
    if (!cy) return

    // Edge ids are "i<interaction_id>", node ids "p<protein_id>".
    const edgeIds = (edges: cytoscape.EdgeCollection) =>
      edges.map((edge) => parseInt(edge.id().slice(1), 10))

    // A tap lights what it touched: a node and its neighbours, or an edge and
    // its two ends. The homepage preview is a picture and lights nothing.
    const onNodeTap = (e: cytoscape.EventObject) => {
      const id = e.target.data('id') as string
      const proteinId = parseInt(id.slice(1), 10)
      const protein = proteins.find((p) => p.protein_id === proteinId)
      if (protein) onNodeClick?.(protein)
      if (!preview) {
        useSearchStore.getState().setHighlight({
          term: id,
          genes: [],
          interactionIds: edgeIds(e.target.connectedEdges()),
        })
      }
    }

    const onEdgeTap = (e: cytoscape.EventObject) => {
      const id = e.target.data('id') as string
      const intId = parseInt(id.slice(1), 10)
      const interaction = interactions.find((i) => i.interaction_id === intId)
      if (interaction) onEdgeClick?.(interaction)
      if (!preview) {
        useSearchStore.getState().setHighlight({ term: id, genes: [], interactionIds: [intId] })
      }
    }

    // A tap on empty canvas lets everything back up.
    const onBackgroundTap = (e: cytoscape.EventObject) => {
      if (e.target === cy && !preview) useSearchStore.getState().setHighlight(null)
    }

    const onNodeMouseover = (e: cytoscape.EventObject) => {
      const label = e.target.data('label') as string
      const { clientX, clientY } = e.originalEvent as MouseEvent
      setTooltip({ x: clientX, y: clientY, target: { kind: 'node', label, proteinId: parseInt((e.target.data('id') as string).slice(1), 10) } })
      if (!preview) setHoverId(e.target.data('id') as string)
    }

    const onNodeMouseout = () => {
      setTooltip(null)
      setHoverId(null)
    }

    cy.on('tap', 'node', onNodeTap)
    cy.on('tap', 'edge', onEdgeTap)
    cy.on('tap', onBackgroundTap)
    cy.on('mouseover', 'node', onNodeMouseover)
    cy.on('mouseout', 'node', onNodeMouseout)
    // An edge says what it joins and how strongly; the homepage picture does not.
    if (!preview) {
      cy.on('mouseover', 'edge', (e: cytoscape.EventObject) => {
        const { clientX, clientY } = e.originalEvent as MouseEvent
        setTooltip({ x: clientX, y: clientY, target: { kind: 'edge', interactionId: parseInt((e.target.data('id') as string).slice(1), 10) } })
      })
      cy.on('mouseout', 'edge', () => setTooltip(null))
    }

    return () => {
      cy.removeAllListeners()
    }
  }, [proteins, interactions, onNodeClick, onEdgeClick, preview])

  // Selecting an enrichment term dims the network and lights that term's
  // proteins plus the edges between them — legacy's setEnrichmentRowClickEvent.
  // Genes with no node (filtered out of the current graph) are skipped rather
  // than dereferenced, which is what legacy did before it threw.
  // Hovering a node lights it and its neighbours once the mouse has rested
  // there; leaving falls back to whatever is selected.
  // The pointer wins; otherwise a row focused in the Interactors table.
  const hoverKey = useHoverDelay(hoverId ?? (!preview && storeHover !== null ? `p${storeHover}` : null))
  useEffect(() => {
    const cy = cyRef.current
    if (!cy) return
    const hovered = hoverKey ? cy.getElementById(hoverKey) : null
    if (hovered?.nonempty()) {
      cy.elements().style({ opacity: 0.2 })
      hovered.closedNeighborhood().style({ opacity: 1 })
      return
    }
    if (!highlight) {
      cy.elements().style({ opacity: 1 })
      return
    }
    const genes = new Set(highlight.genes)
    let lit = cy.nodes().filter((n: { data: (k: string) => string }) => genes.has(n.data('label')))
    let litEdges = lit.edgesWith(lit)
    if (highlight.interactionIds) {
      const ids = new Set(highlight.interactionIds.map((id) => `i${id}`))
      litEdges = cy.edges().filter((edge: { id: () => string }) => ids.has(edge.id()))
      lit = lit.union(litEdges.connectedNodes())
    }
    cy.elements().style({ opacity: 0.2 })
    lit.style({ opacity: 1 })
    litEdges.style({ opacity: 1 })
  }, [highlight, hoverKey, elements])

  // Keep Cytoscape's selection in step with the page's selected protein.
  const wasHidden = useRef(hidden)
  useEffect(() => {
    const cy = cyRef.current
    const returning = wasHidden.current && !hidden
    wasHidden.current = hidden
    if (!cy || hidden || preview) return
    // A selection made elsewhere (in 3D, or from a panel's shared-partner
    // chip) shows here. A tap already selected its own node, so that is left
    // alone, and closing a panel leaves Cytoscape's selection as it always did.
    const node = selectedProteinId === null ? null : cy.getElementById(`p${selectedProteinId}`)
    if (node && !node.selected()) {
      cy.nodes(':selected').unselect()
      node.select()
    } else if (returning && selectedProteinId === null) {
      cy.nodes(':selected').unselect()
    }
  }, [hidden, selectedProteinId, preview])

  // Include palette values in the key so any color change forces a fresh
  // Cytoscape mount. react-cytoscapejs patches kept-element data on prop
  // changes, but Cytoscape doesn't always re-evaluate canvas styles for
  // data() references when data is mutated via .json() — remounting is
  // the only reliable path.
  const graphKey = [...Object.values(palette), ...tissues, tissueNodeSize, tissueNodeColor].join('-')

  return (
    <div
      aria-hidden={hidden || undefined}
      style={{
        position: hidden ? 'absolute' : 'relative',
        inset: hidden ? 0 : undefined,
        height,
        background,
        visibility: hidden ? 'hidden' : undefined,
      }}
    >
      <CytoscapeComponent
        key={graphKey}
        elements={elements}
        stylesheet={STYLESHEET}
        layout={{ name: layout } as Parameters<typeof CytoscapeComponent>[0]['layout']}
        style={{ width: '100%', height, background }}
        cy={(cy) => {
          if (cyRef.current === cy) return
          cyRef.current = cy
          if (!preview) useSearchStore.getState().setNetworkCy(cy)
        }}
      />

      {!preview && (
        <NetworkLegend
          interactions={interactions}
          palette={palette}
          tissues={tissues}
          tissueNodeSize={tissueNodeSize}
          tissueNodeColor={tissueNodeColor}
        />
      )}

      {/* Network controls, bottom right — out of the legend's way and away
          from the info panels, which anchor top left. Off on the homepage
          preview, which is a picture rather than a workspace. */}
      {!preview && <NetworkControls showFilters={showFilters} />}

      {tooltip && (
        <NetworkTooltip x={tooltip.x} y={tooltip.y} target={tooltip.target} withCoexpression={!preview} />
      )}
    </div>
  )
}
