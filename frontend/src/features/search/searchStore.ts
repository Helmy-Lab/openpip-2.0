import { create } from 'zustand'
import type { Protein, Interaction } from '../../types/api'
import type { SearchResult } from '../../types/search'

type LayoutName = 'cola' | 'cose' | 'concentric' | 'circle' | 'grid'
type ModalName = 'cyRest' | 'directDownload'
export type CanvasView = '2d' | '3d'
export type HeightMode = 'off' | 'specificity' | 'expression'
export type StructureSource = 'alphafold' | 'pdb'
export type ImageExporter = (format: 'png' | 'jpg') => void
export type CameraPreset = 'angled' | 'side' | 'top'
/**
 * How a selected protein's globe is drawn, chosen in the canvas settings:
 * see-through glass with a tinted rim, or a solid ball in the node's colour.
 */
export type GlobeStyle = 'glass' | 'solid'

/**
 * What it takes to look at a network the way someone else was looking at it:
 * the filters and layout, not the data. A saved or shared view carries this
 * and re-runs the search, so it always shows current data.
 */
/**
 * What is lit up in the network. Genes light their nodes; interactionIds, when
 * given, light exactly those edges and both their ends, rather than every edge
 * among the lit genes.
 */
export interface Highlight {
  term: string
  genes: string[]
  interactionIds?: number[]
}

export interface ViewState {
  scoreFilter: number
  categoryFilter: Record<string, boolean>
  annotationFilter: Record<string, boolean>
  filterMode: 'None' | 'query_query' | 'query_interactor'
  tissueFilter: string[]
  selectedLayout: LayoutName
  highlight: Highlight | null
  activeTableTab: string
  canvasView: CanvasView
}

const VIEW_STATE_KEYS: (keyof ViewState)[] = [
  'scoreFilter',
  'categoryFilter',
  'annotationFilter',
  'filterMode',
  'tissueFilter',
  'selectedLayout',
  'highlight',
  'activeTableTab',
  'canvasView',
]

interface SearchState {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  networkCy: any | null
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  setNetworkCy: (cy: any) => void
  allProteins: Protein[]
  allInteractions: Interaction[]
  queryProteinIds: number[]
  searchTerm: string
  foundSummary: string
  unfoundSummary: string
  scoreFilter: number
  categoryFilter: Record<string, boolean>
  annotationFilter: Record<string, boolean>
  filterMode: 'None' | 'query_query' | 'query_interactor'
  /** Selected tissues, ANDed: a protein must be expressed in every one. */
  tissueFilter: string[]
  setTissueFilter: (tissue: string, on: boolean) => void
  clearTissueFilter: () => void
  /** Legacy "Show tissue expression" (node size) and "Reflect tissue specificity" (node color). */
  tissueNodeSize: boolean
  tissueNodeColor: boolean
  setTissueDisplay: (which: 'tissueNodeSize' | 'tissueNodeColor', on: boolean) => void
  selectedLayout: LayoutName
  /**
   * The enrichment term whose proteins are lit up in the network, with the
   * genes it covers. One selection across every enrichment table, as in legacy:
   * picking a term anywhere replaces whatever was picked before.
   */
  highlight: Highlight | null
  setHighlight: (h: Highlight | null) => void
  activeModal: ModalName | null
  activeTableTab: string
  /** Which renderer draws the network. Kept in the URL as ?view=3d. */
  canvasView: CanvasView
  setCanvasView: (v: CanvasView) => void
  /** 3D only: what lifts nodes off the plane. Reads the sidebar's tissues. */
  heightMode: HeightMode
  setHeightMode: (m: HeightMode) => void
  /** 3D only: a selected protein's globe, see-through tinted glass or solid. */
  globeStyle: GlobeStyle
  setGlobeStyle: (s: GlobeStyle) => void
  /** Both views: hovering a node dims the rest of the network. */
  hoverHighlight: boolean
  setHoverHighlight: (on: boolean) => void
  /** 3D only: the dashed confidence rings on the plane. */
  showRings: boolean
  setShowRings: (on: boolean) => void
  /** 3D only: the query protein at the centre; null means the first query. */
  centreProteinId: number | null
  setCentreProteinId: (id: number | null) => void
  /**
   * AlphaFold or PDB, for the protein it was chosen on. Shared by the node
   * panel, the Protein Info tab and the 3D globe so they always agree; any
   * other protein starts from AlphaFold. Read it with selectStructureSource.
   */
  structureChoice: { proteinId: number; source: StructureSource } | null
  setStructureSource: (proteinId: number, source: StructureSource) => void
  /** 3D only: the camera framing picked in the gear. */
  cameraPreset: CameraPreset
  setCameraPreset: (p: CameraPreset) => void
  /** 3D only: re-frames the camera; set by the 3D view while it is up. */
  resetCamera: (() => void) | null
  setResetCamera: (fn: (() => void) | null) => void
  /** The 3D view's PNG/JPG download, set while it is up; 2D uses networkCy. */
  imageExporter: ImageExporter | null
  /**
   * A protein lit as if hovered, from outside the canvas (the Interactors
   * table's focused row): both views highlight its neighbourhood.
   */
  networkHover: number | null
  setNetworkHover: (id: number | null) => void
  /** Select a protein as a click on its node would; registered by the page. */
  selectProtein: ((p: Protein) => void) | null
  setSelectProtein: (fn: ((p: Protein) => void) | null) => void
  /** The residue under the pointer on a structure track, for the 3D globe to mark. */
  structureHover: { proteinId: number; seq: number } | null
  setStructureHover: (h: { proteinId: number; seq: number } | null) => void
  setImageExporter: (fn: ImageExporter | null) => void
  setSearchData: (result: SearchResult) => void
  /** Drops the last search's results, keeping filters and layout. */
  clearSearchData: () => void
  setScoreFilter: (n: number) => void
  setCategoryFilter: (name: string, val: boolean) => void
  setAnnotationFilter: (name: string, val: boolean) => void
  setFilterMode: (mode: 'None' | 'query_query' | 'query_interactor') => void
  setLayout: (name: LayoutName) => void
  setModal: (name: ModalName | null) => void
  setTableTab: (name: string) => void
  applyViewState: (v: Partial<ViewState>) => void
  reset: () => void
}

const initialState = {
  networkCy: null as null,
  allProteins: [] as Protein[],
  allInteractions: [] as Interaction[],
  queryProteinIds: [] as number[],
  searchTerm: '',
  foundSummary: '',
  unfoundSummary: '',
  scoreFilter: 0,
  categoryFilter: {
    Published: true,
    Validated: true,
    Verified: true,
    Literature: true,
  } as Record<string, boolean>,
  annotationFilter: {} as Record<string, boolean>,
  filterMode: 'None' as const,
  tissueFilter: [] as string[],
  tissueNodeSize: false,
  tissueNodeColor: false,
  selectedLayout: 'cola' as LayoutName,
  highlight: null as Highlight | null,
  activeModal: null as ModalName | null,
  activeTableTab: 'interactions',
  canvasView: '2d' as CanvasView,
  heightMode: 'off' as HeightMode,
  showRings: true,
  hoverHighlight: true,
  globeStyle: 'glass' as GlobeStyle,
  centreProteinId: null as number | null,
  structureChoice: null as { proteinId: number; source: StructureSource } | null,
  imageExporter: null as ImageExporter | null,
  structureHover: null as { proteinId: number; seq: number } | null,
  networkHover: null as number | null,
  selectProtein: null as ((p: Protein) => void) | null,
  cameraPreset: 'angled' as CameraPreset,
  resetCamera: null as (() => void) | null,
}

export const useSearchStore = create<SearchState>()((set) => ({
  ...initialState,
  setNetworkCy: (cy) => set({ networkCy: cy }),
  setSearchData: (result) =>
    set((s) => {
      const categoryFilter = { ...s.categoryFilter }
      for (const ix of result.all_interactions) {
        const cat = ix.interaction_category_array.highest_category_status
        if (cat && !(cat in categoryFilter)) categoryFilter[cat] = true
      }
      return {
        allProteins: result.all_proteins,
        allInteractions: result.all_interactions,
        queryProteinIds: result.query_protein_id_array,
        searchTerm: result.search_term,
        foundSummary: result.found_protein_summary,
        unfoundSummary: result.unfound_protein_summary,
        categoryFilter,
        // A term from the previous network means nothing in this one.
        highlight: null,
        centreProteinId: null,
      }
    }),
  clearSearchData: () =>
    set({
      allProteins: [],
      allInteractions: [],
      queryProteinIds: [],
      searchTerm: '',
      foundSummary: '',
      unfoundSummary: '',
      highlight: null,
    }),
  setScoreFilter: (n) => set({ scoreFilter: n }),
  setCategoryFilter: (name, val) =>
    set((s) => ({ categoryFilter: { ...s.categoryFilter, [name]: val } })),
  setAnnotationFilter: (name, val) =>
    set((s) => ({ annotationFilter: { ...s.annotationFilter, [name]: val } })),
  setFilterMode: (mode) => set({ filterMode: mode }),
  // While either tissue display is on, tissues pick one at a time, as in legacy.
  setTissueFilter: (tissue, on) =>
    set((s) => ({
      tissueFilter: on
        ? s.tissueNodeSize || s.tissueNodeColor
          ? [tissue]
          : [...s.tissueFilter, tissue]
        : s.tissueFilter.filter((t) => t !== tissue),
    })),
  // Legacy clears a multi-tissue selection when a display is switched on.
  setTissueDisplay: (which, on) =>
    set((s) => ({
      [which]: on,
      ...(on && s.tissueFilter.length > 1 && { tissueFilter: [] }),
    })),
  clearTissueFilter: () => set({ tissueFilter: [] }),
  setLayout: (name) => set({ selectedLayout: name }),
  setHighlight: (h) => set({ highlight: h }),
  setModal: (name) => set({ activeModal: name }),
  setTableTab: (name) => set({ activeTableTab: name }),
  setCanvasView: (v) => set({ canvasView: v }),
  setHeightMode: (m) => set({ heightMode: m }),
  setShowRings: (on) => set({ showRings: on }),
  setHoverHighlight: (on) => set({ hoverHighlight: on }),
  setGlobeStyle: (s) => set({ globeStyle: s }),
  setCentreProteinId: (id) => set({ centreProteinId: id }),
  setStructureSource: (proteinId, source) => set({ structureChoice: { proteinId, source } }),
  setImageExporter: (fn) => set({ imageExporter: fn }),
  setStructureHover: (h) => set({ structureHover: h }),
  setNetworkHover: (id) => set({ networkHover: id }),
  setSelectProtein: (fn) => set({ selectProtein: fn }),
  setCameraPreset: (p) => set({ cameraPreset: p }),
  setResetCamera: (fn) => set({ resetCamera: fn }),
  // Only the view-state keys, so a saved payload can never overwrite the
  // proteins and interactions the current search just loaded.
  applyViewState: (v) =>
    set(
      Object.fromEntries(
        VIEW_STATE_KEYS.filter((k) => v[k] !== undefined).map((k) => [k, v[k]]),
      ),
    ),
  reset: () => set(initialState),
}))

/**
 * Whether a search has loaded anything. Until it has, the page offers only the
 * query box and its examples; every other control is inert.
 */
export const selectHasResult = (s: SearchState) => s.allProteins.length > 0

/** AlphaFold or PDB for this protein: the last choice made on it, else AlphaFold. */
export const selectStructureSource = (proteinId: number) => (s: SearchState): StructureSource =>
  s.structureChoice?.proteinId === proteinId ? s.structureChoice.source : 'alphafold'

/** The current filters and layout, ready to save or share. */
export function captureViewState(): ViewState {
  const {
    scoreFilter,
    categoryFilter,
    annotationFilter,
    filterMode,
    tissueFilter,
    selectedLayout,
    highlight,
    activeTableTab,
    canvasView,
  } = useSearchStore.getState()
  return {
    canvasView,
    scoreFilter,
    categoryFilter,
    annotationFilter,
    filterMode,
    tissueFilter,
    selectedLayout,
    highlight,
    activeTableTab,
  }
}

// Static method for test resets - exposes initial state snapshot
;(useSearchStore as unknown as { getInitialState: () => typeof initialState }).getInitialState =
  () => ({ ...initialState })
