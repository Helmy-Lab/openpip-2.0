import { act, renderHook } from '@testing-library/react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { useSearchStore } from '../searchStore'
import { HOVER_DELAY_MS, useHoverDelay } from './useHoverDelay'

beforeEach(() => vi.useFakeTimers())
afterEach(() => {
  vi.useRealTimers()
  useSearchStore.setState({ hoverHighlight: true })
})

it('lights a hovered element only after the pointer rests, and clears at once', () => {
  const { result, rerender } = renderHook(({ id }) => useHoverDelay(id), { initialProps: { id: 'p1' as string | null } })
  expect(result.current).toBeNull()
  act(() => vi.advanceTimersByTime(HOVER_DELAY_MS - 1))
  expect(result.current).toBeNull()
  act(() => vi.advanceTimersByTime(1))
  expect(result.current).toBe('p1')
  rerender({ id: null })
  expect(result.current).toBeNull()
  // Coming back waits again.
  rerender({ id: 'p1' })
  expect(result.current).toBeNull()
})

it('never lights while hover highlighting is off', () => {
  useSearchStore.setState({ hoverHighlight: false })
  const { result } = renderHook(() => useHoverDelay('p1'))
  act(() => vi.advanceTimersByTime(HOVER_DELAY_MS * 2))
  expect(result.current).toBeNull()
})
