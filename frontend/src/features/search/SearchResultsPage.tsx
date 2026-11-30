import { useEffect, useState, useCallback, useRef, useMemo } from 'react'
import { useParams, useSearchParams } from 'react-router-dom'
import { useSearch } from '../../api/search'
import { useSettings } from '../../api/settings'
import { useSearchStore, selectHasResult, type ViewState, type CanvasView } from './searchStore'
import { filterProteinsAndInteractions } from './filterInteractions'
import { CytoscapeNetwork } from './network/CytoscapeNetwork'
import { ViewToggle } from './network/ViewToggle'
import { useScene3D } from './network/scene3dLoader'
import { isWebGL2Available } from './network/webgl'
import { resolveCentre } from './network/orbitLayout'
import { ResultTablePanel } from './tables/ResultTablePanel'
import { OverlaySystem } from './modals/OverlaySystem'
import { SearchSidebar } from './SearchSidebar'
import { QueryPanel } from './QueryPanel'
import { NodeInfoPanel } from './NodeInfoPanel'
import { EdgeInfoPanel } from './EdgeInfoPanel'
import type { Protein, Interaction } from '../../types/api'
import type { SearchResult } from '../../types/search'
import { useText } from '../../text'
import { CONTROL_BG } from './toolbar/LayoutDropdown'

const ARROW_STYLE: React.CSSProperties = {
  display: 'flex',
  alignItems: 'center',
  background: 'none',
  border: 'none',
  padding: '0 4px',
  cursor: 'pointer',
  color: 'var(--text-soft)',
}

const MIN_NETWORK_H = 150
const MAX_NETWORK_H = window.innerHeight - 56 - 120
/** How far the handle may move before a mouse-up counts as a drag, not a click. */
const DRAG_SLOP = 4

const clampHeight = (h: number) => Math.min(MAX_NETWORK_H, Math.max(MIN_NETWORK_H, h))
/** Canvas and tables split the space under the navbar 85:15 to start with. */
const DEFAULT_NETWORK_H = clampHeight(Math.round((window.innerHeight - 56) * 0.85))
const screenFraction = (f: number) => clampHeight(Math.round(window.innerHeight * f))
/** Below this much room, the tables count as collapsed by the resize bar. */
const MIN_TABLES_H = 140

const SR_ONLY: React.CSSProperties = {
  position: 'absolute',
  width: 1,
  height: 1,
  overflow: 'hidden',
  clip: 'rect(0 0 0 0)',
  whiteSpace: 'nowrap',
}

const isCanvasView = (v: string | null): v is CanvasView => v === '2d' || v === '3d'

interface SearchResultsPageProps {
  /** Overrides the route parameter, for a network opened from a shared view. */
  term?: string
  /** Filters and layout to restore once the results land. */
  viewState?: Partial<ViewState>
  /** Rendered above the results — who shared this, and their note. */
  banner?: React.ReactNode
  /** Results already in hand — a saved snapshot — so no live search runs. */
  result?: SearchResult
}

export function SearchResultsPage({ term: termProp, viewState, banner, result }: SearchResultsPageProps = {}) {
  const { term: routeTerm = '' } = useParams<{ term: string }>()
  const term = termProp ?? routeTerm
  const t = useText()
  const [networkHeight, setNetworkHeight] = useState(DEFAULT_NETWORK_H)
  const networkRef = useRef<HTMLDivElement>(null)
  const [isFullscreen, setIsFullscreen] = useState(false)
  const [selectedProtein, setSelectedProtein] = useState<Protein | null>(null)
  const [selectedInteraction, setSelectedInteraction] = useState<Interaction | null>(null)
  // Removed nodes are scoped to the current search term - automatically clears on new search
  const [removed, setRemoved] = useState<{ term: string; ids: number[] }>({ term: '', ids: [] })
  const removedProteinIds = removed.term === term ? removed.ids : []
  const [searchParams, setSearchParams] = useSearchParams()
  const canvasView = useSearchStore((s) => s.canvasView)
  const setCanvasView = useSearchStore((s) => s.setCanvasView)
  const [webgl2] = useState(isWebGL2Available)
  const scene3d = useScene3D(canvasView === '3d' && webgl2)
  const show3d = canvasView === '3d' && scene3d.Scene3D !== null
  const [canvasNotice, setCanvasNotice] = useState<string | null>(null)
  const [announcement, setAnnouncement] = useState('')

  // ?view=3d opens the 3D view; with no parameter the current choice stands.
  useEffect(() => {
    const v = searchParams.get('view')
    if (isCanvasView(v)) useSearchStore.getState().setCanvasView(v)
    // Read once, on arrival; afterwards the store writes the URL.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  // The URL follows the view, replaced rather than pushed so Back still
  // leaves the page instead of flipping views.
  useEffect(() => {
    const want = canvasView === '3d' ? '3d' : null
    if (searchParams.get('view') === want) return
    setSearchParams(
      (prev) => {
        const next = new URLSearchParams(prev)
        if (want) next.set('view', want)
        else next.delete('view')
        return next
      },
      { replace: true }
    )
  }, [canvasView, searchParams, setSearchParams])

  // Without WebGL 2 the 3D chunk is never fetched and 2D stays up; if the
  // chunk fails to load, 2D stays up with a notice.
  const loadFailed = canvasView === '3d' && scene3d.failed
  const notice = canvasNotice ?? (loadFailed ? t('search.view.loadFailed') : null)
  const { retry: retry3d } = scene3d
  const changeView = useCallback(
    (v: CanvasView) => {
      setCanvasNotice(null)
      setCanvasView(v)
      if (v === '3d' && loadFailed) retry3d()
      setAnnouncement(t(v === '3d' ? 'search.view.announce3d' : 'search.view.announce2d'))
    },
    [setCanvasView, t, loadFailed, retry3d]
  )
  const dismissNotice = () => {
    setCanvasNotice(null)
    if (loadFailed) setCanvasView('2d')
  }
  const handleContextLost = useCallback(() => {
    setCanvasView('2d')
    setCanvasNotice(t('search.view.contextLost'))
  }, [setCanvasView, t])

  const handleNodeClick = useCallback((p: Protein) => {
    setSelectedProtein(p)
    setSelectedInteraction(null)
    setAnnouncement(t('search.view.announceSelected', { gene: p.protein_gene_name || p.protein_uniprot_id }))
  }, [t])
  const handleEdgeClick = useCallback((ix: Interaction) => {
    setSelectedInteraction(ix)
    setSelectedProtein(null)
  }, [])
  const handleRemoveNode = useCallback((id: number) => {
    setRemoved((prev) => ({ term, ids: [...(prev.term === term ? prev.ids : []), id] }))
    setSelectedProtein(null)
  }, [term])

  // The grip both drags and clicks: a mouse-up that never moved is a click, and
  // a click resets to the default height.
  function startDrag(e: React.MouseEvent) {
    e.preventDefault()
    const startY = e.clientY
    const startH = networkHeight
    let dragged = false

    const onMove = (ev: MouseEvent) => {
      if (Math.abs(ev.clientY - startY) > DRAG_SLOP) dragged = true
      setNetworkHeight(clampHeight(startH + ev.clientY - startY))
    }
    const onUp = () => {
      if (!dragged) setNetworkHeight(DEFAULT_NETWORK_H)
      document.removeEventListener('mousemove', onMove)
      document.removeEventListener('mouseup', onUp)
    }
    document.addEventListener('mousemove', onMove)
    document.addEventListener('mouseup', onUp)
  }

  // Fullscreen is the browser's, so Esc and F11 stay in charge of leaving it —
  // the flag only follows what actually happened.
  useEffect(() => {
    const onChange = () => {
      setIsFullscreen(document.fullscreenElement === networkRef.current)
      // Cytoscape sizes its canvas once; the new box has to be announced.
      useSearchStore.getState().networkCy?.resize()
    }
    document.addEventListener('fullscreenchange', onChange)
    return () => document.removeEventListener('fullscreenchange', onChange)
  }, [])

  const toggleFullscreen = () => {
    if (document.fullscreenElement) document.exitFullscreen()
    else networkRef.current?.requestFullscreen?.()
  }
  const { data: settings } = useSettings()
  // Sidebar down the left, or a ribbon under the navbar — the deployment's
  // choice, set in Admin → Settings → Search.
  const ribbon = settings?.horizontalFilterBar === true
  const search = useSearch(term, !result)
  const data = result ?? search.data
  const isLoading = !result && search.isLoading
  const isError = !result && search.isError

  const {
    setSearchData,
    allProteins,
    allInteractions,
    queryProteinIds,
    selectedLayout,
    scoreFilter,
    categoryFilter,
    annotationFilter,
    filterMode,
    tissueFilter,
    unfoundSummary,
    applyViewState,
    clearSearchData,
  } = useSearchStore()
  const hasResult = useSearchStore(selectHasResult)

  // Back on a bare /search, the last term's results must not linger in the
  // tables under the blank canvas.
  useEffect(() => {
    if (!term) clearSearchData()
  }, [term, clearSearchData])

  useEffect(() => {
    if (!data) return
    setSearchData(data)
    // After, not before: setSearchData rebuilds the category filter and clears
    // the highlight, which would undo a restored view.
    if (viewState) applyViewState(viewState)
  }, [data, setSearchData, viewState, applyViewState])

  // Memoised so an unrelated store change (a highlight, a tab) does not hand
  // the canvas new arrays and make it rebuild.
  const removedKey = removedProteinIds.join(',')
  const { proteins, interactions } = useMemo(() => {
    const removedIds = removedKey ? removedKey.split(',').map(Number) : []
    const { proteins: filteredProteins, interactions: filteredInteractions } = filterProteinsAndInteractions(
      allProteins,
      allInteractions,
      { scoreFilter, categoryFilter, annotationFilter, filterMode, tissueFilter },
      queryProteinIds
    )
    return {
      proteins: removedIds.length
        ? filteredProteins.filter((p) => !removedIds.includes(p.protein_id))
        : filteredProteins,
      // A removed protein takes its interactions with it, so the network, Save
      // Network and the downloads all agree on what is shown.
      interactions: removedIds.length
        ? filteredInteractions.filter(
            (i) =>
              !removedIds.includes(i.interactor_A.protein_id) &&
              !removedIds.includes(i.interactor_B.protein_id)
          )
        : filteredInteractions,
    }
  }, [allProteins, allInteractions, scoreFilter, categoryFilter, annotationFilter, filterMode, tissueFilter, queryProteinIds, removedKey])

  const centreChoices = useMemo(
    () => queryProteinIds.map((id) => proteins.find((p) => p.protein_id === id)).filter((p): p is Protein => !!p),
    [queryProteinIds, proteins]
  )
  const centreProteinId = useSearchStore((s) => s.centreProteinId)
  const setCentreProteinId = useSearchStore((s) => s.setCentreProteinId)

  // In 3D a click also brings the Protein Info tab into view if the resize
  // bar has squeezed the tables shut.
  const handleNodeClickInView = useCallback(
    (p: Protein) => {
      handleNodeClick(p)
      if (window.innerHeight - 56 - networkHeight < MIN_TABLES_H) setNetworkHeight(screenFraction(0.6))
    },
    [handleNodeClick, networkHeight]
  )
  const closeSelection = useCallback(() => setSelectedProtein(null), [])

  // A protein picked from a panel (a shared-partner chip) is selected as if
  // its node had been clicked in whichever view is showing, lighting it too.
  const selectFromPanel = useCallback(
    (p: Protein) => {
      if (show3d) handleNodeClickInView(p)
      else handleNodeClick(p)
      useSearchStore.getState().setHighlight({
        term: `p${p.protein_id}`,
        genes: [],
        interactionIds: interactions
          .filter((ix) => ix.interactor_A.protein_id === p.protein_id || ix.interactor_B.protein_id === p.protein_id)
          .map((ix) => ix.interaction_id),
      })
    },
    [show3d, handleNodeClickInView, handleNodeClick, interactions]
  )

  // The Interactors table selects through this, in whichever view is up.
  useEffect(() => {
    const store = useSearchStore.getState()
    store.setSelectProtein(selectFromPanel)
    return () => {
      if (useSearchStore.getState().selectProtein === selectFromPanel) useSearchStore.getState().setSelectProtein(null)
    }
  }, [selectFromPanel])

  // Say how many partners a filter change leaves, for screen readers.
  const partnerCount = proteins.filter((p) => !queryProteinIds.includes(p.protein_id)).length
  const lastPartners = useRef<{ term: string; n: number } | null>(null)
  useEffect(() => {
    const last = lastPartners.current
    lastPartners.current = { term, n: partnerCount }
    if (last && last.term === term && last.n !== partnerCount) {
      setAnnouncement(t('search.view.announcePartners', { n: partnerCount }))
    }
  }, [partnerCount, term, t])

  const visibleInteractionIds = interactions.map((ix) => ix.interaction_id)

  const renderMain = () => {
    // Nothing searched yet: the canvas carries the query box itself rather
    // than pointing at one somewhere else on the page.
    const emptyPrompt = (
        <div style={{
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
          justifyContent: 'center',
          height: '100%',
          minHeight: 400,
          gap: 18,
          padding: 48,
        }}>
          <div style={{ textAlign: 'center' }}>
            <div style={{ fontSize: 15, fontWeight: 500, color: 'var(--text)' }}>
              Search for a protein to see its interaction network.
            </div>
            <div style={{ fontSize: 13, color: 'var(--text-muted)', marginTop: 4 }}>
              Enter a gene symbol or UniProt ID, or start from an example.
            </div>
          </div>
          <div style={{
            width: '100%',
            maxWidth: 340,
            background: 'var(--surface)',
            border: '1px solid var(--border)',
            borderRadius: 12,
            padding: 18,
            boxShadow: 'var(--shadow-md)',
          }}>
            <QueryPanel term="" idPrefix="canvas-gene" />
          </div>
        </div>
    )
    if (term && isLoading) {
      return (
        <div style={{
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
          justifyContent: 'center',
          height: '100%',
          minHeight: 400,
          gap: 20,
        }}>
          <div style={{
            width: 34,
            height: 34,
            borderRadius: '50%',
            border: '2px solid var(--border)',
            borderTopColor: 'var(--primary)',
            animation: 'spin .8s linear infinite',
          }} />
          <div style={{ textAlign: 'center' }}>
            <div style={{ fontFamily: 'var(--mono)', fontSize: 13, fontWeight: 500, color: 'var(--text)' }}>
              {term}
            </div>
            <div style={{ fontSize: 12, color: 'var(--text-muted)', marginTop: 4 }}>
              Querying interactome...
            </div>
          </div>
        </div>
      )
    }

    if (term && isError) {
      return (
        <div style={{
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
          justifyContent: 'center',
          height: '100%',
          minHeight: 400,
          gap: 6,
        }}>
          <div style={{ fontSize: 13, color: 'var(--text-muted)' }}>{t('search.error.unreachable')}</div>
          <div style={{ fontSize: 12, color: 'var(--text-soft)' }}>{t('search.error.retry')}</div>
        </div>
      )
    }

    if (!isLoading && allProteins.length === 0 && term) {
      const names = unfoundSummary ? unfoundSummary.split('<br>').filter(Boolean) : [term]
      return (
        <div style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          height: '100%',
          minHeight: 400,
        }}>
          <div style={{
            display: 'flex',
            alignItems: 'center',
            gap: 14,
            padding: '14px 18px',
            borderRadius: 16,
            background: '#fff1f2',
            border: '1px solid #fecdd3',
            maxWidth: 480,
          }}>
            <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="#e11d48" strokeWidth="2" style={{ flexShrink: 0 }} aria-hidden="true">
              <circle cx="11" cy="11" r="7" />
              <path d="m20 20-3.5-3.5" />
              <path d="M11 8v3M11 14h.01" />
            </svg>
            <div>
              <div style={{ fontSize: 13, fontWeight: 600, color: '#be123c', marginBottom: 4 }}>
                Not found: {names.join(', ')}
              </div>
              <div style={{ fontSize: 11, color: '#9f1239' }}>
                Check the spelling or try a UniProt ID.
              </div>
            </div>
          </div>
        </div>
      )
    }

    return (
      <>
        {/* Network - blank, with the query box in it, until something is searched */}
        <div ref={networkRef} data-network-box="" style={{ position: 'relative', flexShrink: 0, background: 'var(--bg)' }}>
          {!term ? (
            <div style={{ height: networkHeight, overflowY: 'auto' }}>{emptyPrompt}</div>
          ) : (
          <>
          <button
            type="button"
            onClick={toggleFullscreen}
            title={isFullscreen ? t('search.fullscreenExit') : t('search.fullscreen')}
            aria-label={isFullscreen ? t('search.fullscreenExit') : t('search.fullscreen')}
            className="op-btn"
            style={{
              position: 'absolute',
              top: 12,
              left: 12,
              // Above the info panels, which share this corner.
              zIndex: 20,
              height: 30,
              padding: '0 7px',
              lineHeight: 0,
              background: CONTROL_BG,
            }}
          >
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
              {isFullscreen ? (
                <path d="M9 3v6H3M15 3v6h6M9 21v-6H3M15 21v-6h6" />
              ) : (
                <path d="M3 9V3h6M21 9V3h-6M3 15v6h6M21 15v6h-6" />
              )}
            </svg>
          </button>
          <ViewToggle
            view={show3d ? '3d' : '2d'}
            onChange={changeView}
            loading={canvasView === '3d' && webgl2 && !scene3d.Scene3D && !scene3d.failed}
            unavailable={webgl2 ? null : t('search.view.unavailable')}
            centreChoices={centreChoices}
            centreId={resolveCentre(allProteins, queryProteinIds, centreProteinId)}
            onCentre={setCentreProteinId}
          />
          {notice && (
            <div
              role="status"
              style={{
                position: 'absolute',
                top: 52,
                left: '50%',
                transform: 'translateX(-50%)',
                zIndex: 15,
                display: 'flex',
                alignItems: 'center',
                gap: 8,
                maxWidth: 'calc(100% - 24px)',
                padding: '6px 10px',
                fontSize: 12,
                color: 'var(--text)',
                background: 'var(--surface)',
                border: '1px solid var(--border)',
                borderRadius: 6,
                boxShadow: 'var(--shadow-md)',
              }}
            >
              {notice}
              <button
                type="button"
                className="op-btn ghost"
                onClick={dismissNotice}
                style={{ fontSize: 12, height: 22, padding: '0 6px' }}
              >
                {t('search.view.dismiss')}
              </button>
            </div>
          )}
          <CytoscapeNetwork
            proteins={proteins}
            interactions={interactions}
            queryProteinIds={queryProteinIds}
            layout={selectedLayout}
            height={isFullscreen ? window.innerHeight : networkHeight}
            onNodeClick={handleNodeClick}
            onEdgeClick={handleEdgeClick}
            showFilters={!ribbon}
            hidden={show3d}
            selectedProteinId={selectedProtein?.protein_id ?? null}
          />
          {show3d && scene3d.Scene3D && (
            <scene3d.Scene3D
              proteins={proteins}
              interactions={interactions}
              queryProteinIds={queryProteinIds}
              height={isFullscreen ? window.innerHeight : networkHeight}
              selectedProtein={selectedProtein}
              selectedInteraction={selectedInteraction}
              onNodeClick={handleNodeClickInView}
              onEdgeClick={handleEdgeClick}
              onEscape={closeSelection}
              onContextLost={handleContextLost}
              showFilters={!ribbon}
            />
          )}
          <div aria-live="polite" style={SR_ONLY}>{announcement}</div>
          {selectedProtein && (
            <NodeInfoPanel
              key={selectedProtein.protein_id}
              protein={selectedProtein}
              networkInteractions={interactions}
              onClose={() => setSelectedProtein(null)}
              onRemove={handleRemoveNode}
            />
          )}
          {selectedInteraction && (
            <EdgeInfoPanel
              key={selectedInteraction.interaction_id}
              interaction={selectedInteraction}
              onClose={() => setSelectedInteraction(null)}
              networkInteractions={interactions}
              onSelectProtein={selectFromPanel}
            />
          )}
          </>
          )}
        </div>

        {/* Resize bar. The arrows point the way the divider travels: up shrinks
            the canvas to a fifth of the screen, down grows it to three quarters. */}
        <div
          style={{
            height: 14,
            flexShrink: 0,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            gap: 10,
            background: 'var(--surface)',
            borderTop: '1px solid var(--border)',
            borderBottom: '1px solid var(--border)',
            userSelect: 'none',
          }}
        >
          <button
            type="button"
            onClick={() => setNetworkHeight(screenFraction(0.2))}
            title={t('search.resizeShort')}
            aria-label={t('search.resizeShort')}
            style={ARROW_STYLE}
          >
            <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" aria-hidden="true">
              <path d="m6 15 6-6 6 6" />
            </svg>
          </button>

          <div
            onMouseDown={startDrag}
            role="separator"
            aria-orientation="horizontal"
            title={t('search.resizeHint')}
            style={{ cursor: 'row-resize', display: 'flex', alignItems: 'center', padding: '0 4px' }}
          >
            <svg width="20" height="6" viewBox="0 0 20 6" fill="none" aria-hidden="true">
              <circle cx="4"  cy="3" r="1.5" fill="var(--text-soft)" />
              <circle cx="10" cy="3" r="1.5" fill="var(--text-soft)" />
              <circle cx="16" cy="3" r="1.5" fill="var(--text-soft)" />
            </svg>
          </div>

          <button
            type="button"
            onClick={() => setNetworkHeight(screenFraction(0.75))}
            title={t('search.resizeTall')}
            aria-label={t('search.resizeTall')}
            style={ARROW_STYLE}
          >
            <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" aria-hidden="true">
              <path d="m6 9 6 6 6-6" />
            </svg>
          </button>
        </div>

        {/* Tables */}
        <ResultTablePanel selectedProtein={selectedProtein} />

        {/* Modals */}
        {term && <OverlaySystem />}
      </>
    )
  }

  return (
    <div style={{
      display: 'flex',
      flexDirection: ribbon ? 'column' : 'row',
      height: 'calc(100vh - 56px)',
    }}>
      {/* Controls - down the left, or in a row above the results */}
      <SearchSidebar
        key={term}
        term={term}
        visibleInteractionIds={visibleInteractionIds}
        visibleProteinIds={proteins.map((p) => p.protein_id)}
        variant={ribbon ? 'ribbon' : 'sidebar'}
        disabled={!hasResult}
      />

      {/* Main - scrolls vertically */}
      {/* Main is a fixed column: network on top at whatever height was set,
          results underneath with their own scrollbar. Nothing scrolls the
          canvas out of view because the page itself does not scroll. */}
      <main style={{
        flex: 1,
        minWidth: 0,
        minHeight: 0,
        background: 'var(--bg)',
        display: 'flex',
        flexDirection: 'column',
        overflow: 'hidden',
      }}>
        {banner}
        {renderMain()}
      </main>
    </div>
  )
}
