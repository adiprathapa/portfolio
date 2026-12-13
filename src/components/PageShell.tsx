import { useEffect, type ReactNode } from 'react'
import { MotionConfig } from 'framer-motion'
import { Analytics } from '@vercel/analytics/react'
import { LazyCommandPalette } from './LazyCommandPalette'
import { Navbar } from './Navbar'
import { Footer } from './Footer'

/** Layout for pages other than the homepage: shared navbar and footer in cross-page mode. */
export function PageShell({ children, page = 'projects' }: { children: ReactNode; page?: 'projects' | 'anime' | 'support' | 'arcade' }) {
  useEffect(() => {
    const loadDevConsole = () => {
      void import('../lib/devConsole').then((m) => m.initDevConsole())
    }
    if (typeof window.requestIdleCallback === 'function') {
      const id = window.requestIdleCallback(loadDevConsole, { timeout: 3000 })
      return () => window.cancelIdleCallback(id)
    }
    const timer = window.setTimeout(loadDevConsole, 1200)
    return () => window.clearTimeout(timer)
  }, [])

  return (
    <MotionConfig reducedMotion="user">
      <Analytics />
      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-[100] focus:rounded-lg focus:bg-[#0671A4] focus:px-4 focus:py-2 focus:text-sm focus:font-medium focus:text-white focus:outline-2 focus:outline-offset-2 focus:outline-white"
      >
        Skip to main content
      </a>
      <Navbar page={page} />
      <main id="main-content" className="min-h-screen pt-24 pb-28 lg:pt-28" style={{ background: '#E4EFF5' }}>
        {children}
      </main>
      <Footer page={page} />
      <LazyCommandPalette />
    </MotionConfig>
  )
}
