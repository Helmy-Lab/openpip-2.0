import { useMemo } from 'react'
import { useSettings } from '../../../api/settings'
import { useCanvasStyleStore, type CanvasStyle } from './canvasBackground'
import type { NodeEdgePalette } from './cytoscapeElements'

const NO_STYLE: CanvasStyle = {}

/**
 * The network's node and edge colours. The viewer's colours win over the
 * admin's, which win over the built-ins. The 2D and 3D views both read this,
 * so they can never disagree on a colour. The homepage preview passes
 * `ignoreViewer` so a visitor's own colours do not reach it.
 */
export function useNetworkPalette(ignoreViewer = false): NodeEdgePalette {
  const { data: settings } = useSettings()
  const storeStyle = useCanvasStyleStore((s) => s.style)
  const userStyle = ignoreViewer ? NO_STYLE : storeStyle
  return useMemo(
    () => ({
      queryNode: userStyle.queryNode ?? settings?.queryNodeColor ?? '#e11d48',
      interactorNode: userStyle.interactorNode ?? settings?.interactorNodeColor ?? '#2563eb',
      published: userStyle.published ?? settings?.publishedEdgeColor ?? '#38761d',
      validated: userStyle.validated ?? settings?.validatedEdgeColor ?? '#1155cc',
      verified: userStyle.verified ?? settings?.verifiedEdgeColor ?? '#cc0000',
      literature: userStyle.literature ?? settings?.literatureEdgeColor ?? '#0ea5e9',
    }),
    [
      userStyle,
      settings?.queryNodeColor,
      settings?.interactorNodeColor,
      settings?.publishedEdgeColor,
      settings?.validatedEdgeColor,
      settings?.verifiedEdgeColor,
      settings?.literatureEdgeColor,
    ]
  )
}
