import { useEffect, useState } from 'react'
import { useSearchStore } from '../searchStore'

/** Rest this long on an element before the network dims around it. */
export const HOVER_DELAY_MS = 500

/**
 * The hovered element to light, once the pointer has rested on it. Sweeping
 * across a dense network passes over many elements; lighting each at once
 * strobes the whole canvas. Clears at once, and stays null while the viewer
 * has hover highlighting switched off.
 */
export function useHoverDelay<T>(hovered: T | null): T | null {
  const enabled = useSearchStore((s) => s.hoverHighlight)
  const [rested, setRested] = useState<T | null>(null)
  useEffect(() => {
    if (hovered === null || !enabled) return
    const timer = setTimeout(() => setRested(hovered), HOVER_DELAY_MS)
    return () => {
      clearTimeout(timer)
      setRested(null)
    }
  }, [hovered, enabled])
  return enabled && rested === hovered ? rested : null
}
