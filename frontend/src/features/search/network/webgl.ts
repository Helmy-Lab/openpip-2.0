let cached: boolean | null = null

/** Whether this browser can draw the 3D view (WebGL 2). Checked once. */
export function isWebGL2Available(): boolean {
  if (cached !== null) return cached
  try {
    const canvas = document.createElement('canvas')
    const gl = canvas.getContext('webgl2')
    cached = !!gl
    gl?.getExtension('WEBGL_lose_context')?.loseContext()
  } catch {
    cached = false
  }
  return cached
}
