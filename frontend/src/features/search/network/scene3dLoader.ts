import { useEffect, useState, type ComponentType } from 'react'
import type { Scene3DProps } from './Scene3D'

type Scene3DComponent = ComponentType<Scene3DProps>

let pending: Promise<Scene3DComponent> | null = null
let loaded: Scene3DComponent | null = null

/** three.js and the 3D view, as their own chunk, fetched the first time 3D is chosen. */
function load(): Promise<Scene3DComponent> {
  pending ??= import('./Scene3D').then(
    (m) => (loaded = m.Scene3D),
    (err) => {
      pending = null // let a later attempt retry
      throw err
    }
  )
  return pending
}

/**
 * The 3D view component once its chunk is in, else null while it loads.
 * `failed` is set when the chunk could not be fetched.
 */
export function useScene3D(enabled: boolean): {
  Scene3D: Scene3DComponent | null
  failed: boolean
  retry: () => void
} {
  const [state, setState] = useState<{ Scene3D: Scene3DComponent | null; failed: boolean }>({
    Scene3D: loaded,
    failed: false,
  })
  const [attempt, setAttempt] = useState(0)
  useEffect(() => {
    if (!enabled || state.Scene3D || state.failed) return
    let cancelled = false
    load().then(
      (Scene3D) => !cancelled && setState({ Scene3D, failed: false }),
      () => !cancelled && setState({ Scene3D: null, failed: true })
    )
    return () => {
      cancelled = true
    }
  }, [enabled, state.Scene3D, state.failed, attempt])
  return {
    ...state,
    retry: () => {
      setState({ Scene3D: loaded, failed: false })
      setAttempt((n) => n + 1)
    },
  }
}
