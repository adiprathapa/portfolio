import { useCallback, useEffect, useRef, useState } from 'react'

/** Copies of the entry list laid end to end, so rapid clicking never runs out of track. */
const REPEAT = 21

/**
 * Track position for a rail that loops forever. The list is repeated `REPEAT`
 * times and silently recenters into the middle lane only after a slide
 * transition finishes, so rapid clicks retarget smoothly with zero stall.
 */
export function useInfiniteCarousel(count: number) {
  const baseOffset = count * Math.floor(REPEAT / 2)
  const [visualIdx, setVisualIdx] = useState(baseOffset)
  const [skipTransition, setSkipTransition] = useState(false)
  const visualIdxRef = useRef(baseOffset)
  const rafRef = useRef<number | null>(null)

  const cancelPendingRaf = useCallback(() => {
    if (rafRef.current !== null) {
      cancelAnimationFrame(rafRef.current)
      rafRef.current = null
    }
  }, [])

  useEffect(() => cancelPendingRaf, [cancelPendingRaf])

  const setVisualIndex = useCallback((next: number) => {
    visualIdxRef.current = next
    setVisualIdx(next)
  }, [])

  const withoutTransition = useCallback((next: number) => {
    cancelPendingRaf()
    setSkipTransition(true)
    setVisualIndex(next)
    rafRef.current = requestAnimationFrame(() => {
      rafRef.current = requestAnimationFrame(() => {
        rafRef.current = null
        setSkipTransition(false)
      })
    })
  }, [cancelPendingRaf, setVisualIndex])

  /** Silently recenter into the middle lane once the CSS slide finishes. */
  const onTransitionEnd = useCallback(() => {
    if (count === 0) return
    const current = visualIdxRef.current
    const min = count * 2
    const max = count * (REPEAT - 2)
    if (current > min && current < max) return
    const realIdx = ((current % count) + count) % count
    const centered = baseOffset + realIdx
    if (centered !== current) withoutTransition(centered)
  }, [baseOffset, count, withoutTransition])

  const step = useCallback((delta: number) => {
    if (count === 0) return
    const next = visualIdxRef.current + delta
    const minBound = count
    const maxBound = count * (REPEAT - 1) - 1
    if (next < minBound || next > maxBound) {
      const realIdx = ((next % count) + count) % count
      withoutTransition(baseOffset + realIdx)
      return
    }
    cancelPendingRaf()
    setSkipTransition(false)
    setVisualIndex(next)
  }, [baseOffset, cancelPendingRaf, count, setVisualIndex, withoutTransition])

  /** Glides directly to the clicked card index on the rail. */
  const goTo = useCallback((targetVisualIdx: number) => {
    if (count === 0) return
    cancelPendingRaf()
    setSkipTransition(false)
    setVisualIndex(targetVisualIdx)
  }, [cancelPendingRaf, count, setVisualIndex])

  /** Direct jump with no animation, if ever needed. */
  const snapTo = useCallback((realIdx: number) => {
    withoutTransition(baseOffset + realIdx)
  }, [baseOffset, withoutTransition])

  return { visualIdx, skipTransition, repeat: REPEAT, step, goTo, snapTo, onTransitionEnd }
}
