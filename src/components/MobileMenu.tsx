import { useEffect, useRef } from 'react'
import { AnimatePresence, motion } from 'framer-motion'
import { Button } from './ui/button'
import { ArrowIcon } from './ui/icons'
import { scrollToSection } from '../lib/scrollToSection'
import { warmCalendarPage } from '../lib/prefetch'
import { SITE } from '../data/site'

interface MobileMenuProps {
  isOpen: boolean
  onClose: () => void
  links: { label: string; href: string }[]
  activeSection?: string | null
  currentPage?: 'home' | 'projects' | 'anime' | 'support' | 'arcade'
  /** Set off the homepage: section links hand off to the homepage instead of scrolling. */
  onSectionLink?: (hash: string) => void
}

export function MobileMenu({
  isOpen,
  onClose,
  links,
  activeSection,
  currentPage,
  onSectionLink,
}: MobileMenuProps) {
  const dialogRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (!isOpen) return

    const opener = document.activeElement instanceof HTMLElement ? document.activeElement : null
    const scrollY = window.scrollY
    const html = document.documentElement
    const body = document.body
    const prev = {
      htmlOverflow: html.style.overflow,
      bodyOverflow: body.style.overflow,
      bodyPosition: body.style.position,
      bodyTop: body.style.top,
      bodyLeft: body.style.left,
      bodyRight: body.style.right,
      bodyWidth: body.style.width,
    }

    html.style.overflow = 'hidden'
    body.style.overflow = 'hidden'
    body.style.position = 'fixed'
    body.style.top = `-${scrollY}px`
    body.style.left = '0'
    body.style.right = '0'
    body.style.width = '100%'

    const getFocusables = (): HTMLElement[] => {
      const nodes = dialogRef.current?.querySelectorAll<HTMLElement>(
        'a[href], button:not([disabled]), [tabindex]:not([tabindex="-1"])',
      )
      const list = nodes ? Array.from(nodes) : []
      if (opener && !list.includes(opener)) return [opener, ...list]
      return list
    }

    const focusFirst = requestAnimationFrame(() => {
      const firstInDialog = dialogRef.current?.querySelector<HTMLElement>('a[href], button:not([disabled])')
      firstInDialog?.focus()
    })

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault()
        onClose()
        return
      }
      if (e.key === 'Tab') {
        const focusables = getFocusables()
        if (focusables.length === 0) return
        const first = focusables[0]
        const last = focusables[focusables.length - 1]
        const active = document.activeElement as HTMLElement | null
        if (e.shiftKey) {
          if (active === first || !active || !focusables.includes(active)) {
            e.preventDefault()
            last.focus()
          }
        } else if (active === last || !active || !focusables.includes(active)) {
          e.preventDefault()
          first.focus()
        }
      }
    }
    window.addEventListener('keydown', onKeyDown)

    return () => {
      cancelAnimationFrame(focusFirst)
      window.removeEventListener('keydown', onKeyDown)
      html.style.overflow = prev.htmlOverflow
      body.style.overflow = prev.bodyOverflow
      body.style.position = prev.bodyPosition
      body.style.top = prev.bodyTop
      body.style.left = prev.bodyLeft
      body.style.right = prev.bodyRight
      body.style.width = prev.bodyWidth
      window.scrollTo(0, scrollY)
      opener?.focus()
    }
  }, [isOpen, onClose])

  return (
    <AnimatePresence>
      {isOpen && (
        <motion.div
          ref={dialogRef}
          role="dialog"
          aria-modal="true"
          aria-label="Mobile navigation"
          className="fixed inset-x-0 bottom-0 z-[999] flex flex-col justify-between overflow-y-auto overscroll-contain lg:hidden"
          style={{
            top: 'calc(4rem + env(safe-area-inset-top))',
            background: 'rgba(255,255,255,0.96)',
            backdropFilter: 'blur(24px)',
            WebkitBackdropFilter: 'blur(24px)',
          }}
          initial={{ opacity: 0, y: -8 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0, y: -8 }}
          transition={{ duration: 0.2, ease: [0.22, 1, 0.36, 1] }}
        >
          <nav className="flex flex-col divide-y divide-black/[0.06] px-6 pt-2">
            {links.map((link) => {
              const isHash = link.href.startsWith('#')
              const isActive = isHash
                ? activeSection === link.href.slice(1)
                : link.href === SITE.support && currentPage === 'support'

              return (
                <a
                  key={link.href}
                  href={onSectionLink && isHash ? `/${link.href}` : link.href}
                  onClick={(e) => {
                    if (isHash) {
                      e.preventDefault()
                      onClose()
                      if (onSectionLink) {
                        onSectionLink(link.href)
                        return
                      }
                      // Wait a tick for body scroll lock to restore before smooth-scrolling.
                      setTimeout(() => scrollToSection(link.href), 60)
                      return
                    }
                    onClose()
                  }}
                  className={`flex h-[52px] items-center justify-between text-[17px] transition-colors ${
                    isActive
                      ? 'font-semibold text-primary'
                      : 'font-medium text-heading hover:text-primary'
                  }`}
                >
                  <span>{link.label}</span>
                  <svg
                    width="16"
                    height="16"
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="2"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    aria-hidden="true"
                    className={isActive ? 'text-primary/70' : 'text-heading/30'}
                  >
                    <path d="m9 18 6-6-6-6" />
                  </svg>
                </a>
              )
            })}
          </nav>

          <div
            className="border-t border-black/[0.06] px-6 pt-5 pb-[max(1.75rem,env(safe-area-inset-bottom))]"
            onMouseEnter={warmCalendarPage}
            onFocus={warmCalendarPage}
            onTouchStart={warmCalendarPage}
          >
            <Button
              variant="primary"
              href={SITE.calendar}
              onClick={onClose}
              className="flex h-12 w-full items-center justify-center gap-1.5 rounded-xl text-[16px]!"
            >
              <span>Let's talk</span>
              <ArrowIcon hovered={false} />
            </Button>
          </div>
        </motion.div>
      )}
    </AnimatePresence>
  )
}
