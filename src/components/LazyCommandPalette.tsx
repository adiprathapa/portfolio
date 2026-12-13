import { lazy, Suspense, useEffect, useState } from 'react'

const CommandPaletteInner = lazy(() =>
  import('./CommandPalette').then((m) => ({ default: m.CommandPalette })),
)

/**
 * Keeps CommandPalette (and the full project index it searches) out of the
 * initial bundle until the visitor actually presses Cmd+K / Ctrl+K.
 */
export function LazyCommandPalette() {
  const [mounted, setMounted] = useState(false)

  useEffect(() => {
    if (mounted) return
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault()
        setMounted(true)
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [mounted])

  if (!mounted) return null
  return (
    <Suspense fallback={null}>
      <CommandPaletteInner initialOpen />
    </Suspense>
  )
}
