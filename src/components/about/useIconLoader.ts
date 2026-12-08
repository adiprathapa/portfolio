import { useCallback, useEffect, useRef, useState } from 'react'
import { hoverIconOf, type TechItem } from '../../data/tech'

const MAX_RETRIES = 2

interface LoadState {
  src: string
  loaded: boolean
  failed: boolean
  retryKey: number
}

/**
 * Loads a tech mark out of band so the card can reserve its layout before the
 * image arrives, retrying a couple of times with a cache-busting suffix before
 * giving up and rendering the name alone.
 */
export function useIconLoader(item: TechItem) {
  const baseSrc = item.icon
  const hoverSrc = hoverIconOf(item)
  const [state, setState] = useState<LoadState>({ src: baseSrc, loaded: false, failed: false, retryKey: 0 })
  const attempt = useRef(0)

  const current = state.src === baseSrc ? state : { src: baseSrc, loaded: false, failed: false, retryKey: 0 }

  useEffect(() => {
    let cancelled = false
    attempt.current = 0

    const tryLoad = () => {
      if (cancelled) return
      const img = new Image()
      img.src = attempt.current > 0 ? withRetry(baseSrc, attempt.current) : baseSrc
      img.onload = () => {
        if (!cancelled) setState({ src: baseSrc, loaded: true, failed: false, retryKey: attempt.current })
      }
      img.onerror = () => {
        if (cancelled) return
        if (attempt.current < MAX_RETRIES) {
          attempt.current += 1
          setTimeout(tryLoad, 700 * attempt.current)
        } else {
          setState({ src: baseSrc, loaded: true, failed: true, retryKey: attempt.current })
        }
      }
    }
    tryLoad()

    if (hoverSrc !== baseSrc) {
      const hoverImg = new Image()
      hoverImg.src = hoverSrc
    }

    return () => { cancelled = true }
  }, [baseSrc, hoverSrc])

  const handleImgError = useCallback(() => {
    if (attempt.current < MAX_RETRIES) {
      attempt.current += 1
      setState((prev) => ({
        src: baseSrc,
        loaded: prev.src === baseSrc ? prev.loaded : false,
        failed: false,
        retryKey: (prev.src === baseSrc ? prev.retryKey : 0) + 1,
      }))
    } else {
      setState({ src: baseSrc, loaded: true, failed: true, retryKey: attempt.current })
    }
  }, [baseSrc])

  return {
    showIcon: current.loaded && !current.failed,
    handleImgError,
    cacheBustSuffix: current.retryKey > 0 ? (baseSrc.includes('?') ? `&r=${current.retryKey}` : `?r=${current.retryKey}`) : '',
  }
}

function withRetry(src: string, n: number) {
  return `${src}${src.includes('?') ? '&' : '?'}r=${n}`
}
