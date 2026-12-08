import { lazy, memo, Suspense, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { motion, useScroll, useTransform, type MotionValue } from 'framer-motion'
import { ProjectStackCard } from './ui/project-stack-card'
import { ArrowIcon } from './ui/icons'
import { Experience } from './Experience'
import { Education } from './Education'
import { featuredProjects, type Project } from '../data/projects'

const preloadProjectsGame = () => import('./ProjectsGame')
const ProjectsGame = lazy(() => preloadProjectsGame().then((m) => ({ default: m.ProjectsGame })))
import { HOME_SECTION_NAVIGATION_EVENT } from '../lib/homeSectionNavigation'
import { stackCardY } from '../lib/projectStack'
import { posthog } from '../lib/analytics'
import { warmDocument } from '../lib/prefetch'
import { clamp, rootFontSize } from '../lib/math'
import { COLOR, DESKTOP_BP, PRIMARY, SURFACE } from '../lib/theme'
import { useIsMobile } from '../hooks/useMediaQuery'

const cardCount = featuredProjects.length

const StackCard = memo(function StackCard({
  project,
  index,
  cardProgress,
  lastY,
  spacing,
  stagger,
  interactive,
}: {
  project: Project
  index: number
  cardProgress: MotionValue<number>
  lastY: MotionValue<number>
  spacing: number
  stagger: number
  interactive: boolean
}) {
  const yValue = useTransform(cardProgress, (p) => stackCardY(index, p, cardCount, spacing, stagger))
  // Earlier cards disappear once the last card has covered them.
  const hideOpacity = useTransform(lastY, (y) => Number(y > stagger * index))
  // Full size once the card's top reaches the bottom of the previous card (~500px),
  // smallest at 1120px away, linear ramp between
  const scale = useTransform(yValue, (y) => {
    const minScale = 0.85
    const fullSizeAt = 500
    if (y <= fullSizeAt) return 1
    const t = Math.min((y - fullSizeAt) / (1120 - fullSizeAt), 1)
    return 1 - t * (1 - minScale)
  })
  const isLast = index === cardCount - 1

  return (
    <motion.div
      data-project-card={project.slug}
      className="absolute inset-x-0 top-0 w-full origin-bottom"
      style={{
        y: yValue,
        scale,
        zIndex: index + 1,
        ...(isLast ? {} : { opacity: hideOpacity }),
        willChange: 'transform',
        contain: 'layout style',
      }}
    >
      <ProjectStackCard
        project={project}
        position={index + 1}
        cardHeight="var(--project-stack-card-h)"
        enableBackground
        interactive={interactive}
      />
    </motion.div>
  )
})

function readStickyPtPx() {
  const raw = getComputedStyle(document.documentElement)
    .getPropertyValue('--project-sticky-pt').trim()
  if (raw.endsWith('vh')) return window.innerHeight * (parseFloat(raw) / 100)
  if (raw.endsWith('rem')) return parseFloat(raw) * rootFontSize()
  return parseFloat(raw) || 0
}

/** Gap between the last card and the Experience heading that follows it. */
const EXPERIENCE_GAP = 96
const FALLBACK_EXPERIENCE_H = 550

function fallbackCardHeight(mobile: boolean) {
  return mobile ? clamp(window.innerHeight * 0.52, 360, 470) : 500
}

/** Vertical distance between consecutive cards in the stack. */
function cardSpacing(cardH: number, mobile: boolean) {
  return mobile ? cardH + Math.round(cardH * 0.15) : cardH + 150
}

/** How far Experience extends past the viewport once the cards have landed. */
function experienceOverflow(cardH: number, experienceH: number, stickyPt: number) {
  return Math.max(0, stickyPt + cardH + EXPERIENCE_GAP + experienceH - window.innerHeight)
}

export function Projects() {
  const containerRef = useRef<HTMLDivElement>(null)
  const cardHProbeRef = useRef<HTMLDivElement>(null)
  const experienceRef = useRef<HTMLDivElement>(null)
  const isMobile = useIsMobile(true)
  const [metrics, setMetrics] = useState(() => ({
    cardH: typeof window !== 'undefined' ? fallbackCardHeight(window.innerWidth < DESKTOP_BP) : 500,
    experienceH: FALLBACK_EXPERIENCE_H,
    overflow: 0,
    sectionHeight: 'calc(100dvh + clamp(8rem, 20dvh, 12rem))',
  }))

  // Size the sticky rail from the same travel distance the cards animate over,
  // so Experience is never pulled up before the last card has landed.
  // Cached in state on resize/layout changes only — zero DOM reads during scroll.
  useLayoutEffect(() => {
    const compute = () => {
      const mobile = window.innerWidth < DESKTOP_BP
      const cardH = cardHProbeRef.current?.offsetHeight || fallbackCardHeight(mobile)
      const travel = cardSpacing(cardH, mobile) * Math.max(0, cardCount - 1)
      const experienceH = experienceRef.current?.offsetHeight || FALLBACK_EXPERIENCE_H
      const stickyPt = readStickyPtPx()
      const overflow = experienceOverflow(cardH, experienceH, stickyPt)
      const sectionHeight = `${Math.ceil(window.innerHeight + travel + overflow)}px`
      setMetrics((prev) =>
        prev.cardH === cardH &&
        prev.experienceH === experienceH &&
        prev.overflow === overflow &&
        prev.sectionHeight === sectionHeight
          ? prev
          : { cardH, experienceH, overflow, sectionHeight },
      )
    }
    compute()

    // iOS Safari fires resize when the URL bar collapses; recomputing on those
    // scroll-driven resizes causes layout jerks, so only width changes count.
    let lastWidth = window.innerWidth
    const onResize = () => {
      if (window.innerWidth === lastWidth) return
      lastWidth = window.innerWidth
      compute()
    }
    window.addEventListener('resize', onResize, { passive: true })
    const ro = new ResizeObserver(compute)
    if (cardHProbeRef.current) ro.observe(cardHProbeRef.current)
    if (experienceRef.current) ro.observe(experienceRef.current)
    return () => {
      window.removeEventListener('resize', onResize)
      ro.disconnect()
    }
  }, [])

  const { scrollYProgress } = useScroll({ target: containerRef, offset: ['start start', 'end end'] })

  const { cardH, overflow, sectionHeight } = metrics
  const spacing = cardSpacing(cardH, isMobile)
  // Scale the stagger with the card so mobile matches desktop's 28/500 ratio
  // instead of eating a disproportionate slice of the smaller card.
  const stagger = isMobile ? Math.max(14, Math.round(cardH * 0.056)) : 28

  // Two-phase scroll over one sticky section: phase 1 stacks the cards, phase 2
  // lifts the whole group so Experience fills the viewport.
  const cardRail = Math.max(0, cardCount - 1) * spacing
  const totalRail = cardRail + overflow
  // Keep phase 1's input range non-empty even with a single card.
  const cardAnimationEnd = clamp(totalRail > 0 ? cardRail / totalRail : 1, 0.0001, 0.9999)

  const cardProgress = useTransform(scrollYProgress, [0, cardAnimationEnd], [0, 1])
  const lastY = useTransform(cardProgress, (p) => stackCardY(cardCount - 1, p, cardCount, spacing, stagger))
  const phase2Offset = useTransform(scrollYProgress, [cardAnimationEnd, 1], [0, -overflow])
  // Both ride the phase-2 wrapper, so their gap to the last card stays constant.
  const experienceInsideY = useTransform(lastY, (y: number) => y + cardH + EXPERIENCE_GAP)
  const seeAllY = useTransform(lastY, (y: number) => y + cardH + 24)

  const [playingPlatformer, setPlayingPlatformer] = useState(false)

  useEffect(() => {
    const start = () => setPlayingPlatformer(true)
    const onNav = (e: Event) => {
      if ((e as CustomEvent<string>).detail === '#projects-platformer') {
        window.setTimeout(() => setPlayingPlatformer(true), 420)
      }
    }
    window.addEventListener('start-projects-platformer', start)
    window.addEventListener(HOME_SECTION_NAVIGATION_EVENT, onNav)
    if (window.location.hash === '#projects-platformer') {
      window.setTimeout(() => setPlayingPlatformer(true), 550)
    }
    return () => {
      window.removeEventListener('start-projects-platformer', start)
      window.removeEventListener(HOME_SECTION_NAVIGATION_EVENT, onNav)
    }
  }, [])

  const warmProjects = () => warmDocument('/projects/')

  return (
    <>
    {playingPlatformer && (
      <Suspense fallback={null}>
        <ProjectsGame onExit={() => setPlayingPlatformer(false)} />
      </Suspense>
    )}
    <div id="projects-rail" ref={containerRef} className="relative" style={{ height: sectionHeight, zIndex: 5, ...(isMobile ? {} : { backgroundColor: SURFACE.tint }) }}>
      <section id="projects" className="sticky top-16 h-[calc(100vh-4rem)] lg:top-0 lg:h-screen pt-[var(--project-sticky-pt)] px-6" style={{ clipPath: `inset(-200px 0px ${isMobile ? '-420px' : '-600px'} 0px)` }}>
        {/* Phase 2 wrapper: scrolls cards + Experience up together after
            the card animation ends, keeping the 48px gap constant. */}
        <motion.div style={{ y: phase2Offset, position: 'relative', willChange: 'transform' }}>
          <div
            className="relative z-[4] mb-2 flex justify-end"
            style={{ maxWidth: isMobile ? 'calc(100vw - var(--mobile-card-inset))' : 1280, marginLeft: 'auto', marginRight: 'auto' }}
          >
            <button
              type="button"
              onPointerDown={() => { void preloadProjectsGame() }}
              onMouseEnter={() => { void preloadProjectsGame() }}
              onClick={() => setPlayingPlatformer(true)}
              className="flex min-h-[36px] shrink-0 cursor-pointer select-none items-center gap-1.5 rounded-lg border-0 bg-transparent px-2 py-1.5 text-xs transition-opacity hover:opacity-75 lg:text-sm"
              style={{ color: PRIMARY.a75 }}
            >
              <svg width="14" height="14" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" className="size-3.5 lg:size-4">
                <path d="M3.5 14.5h5M11.5 11.5h5" />
                <circle cx="6.5" cy="9" r="2" fill="currentColor" stroke="none" />
                <path d="M14 5.5v6M14 5.5l3 1.5-3 1.5" />
              </svg>
              <span>Platformer</span>
            </button>
          </div>
          <div className="relative z-[3]" style={{ maxWidth: isMobile ? 'calc(100vw - var(--mobile-card-inset))' : 1280, marginLeft: 'auto', marginRight: 'auto', height: isMobile ? 'var(--project-stack-card-h)' : 500, overflow: 'visible' }}>
            {featuredProjects.map((project, i) => (
              <StackCard
                key={project.slug}
                project={project}
                index={i}
                cardProgress={cardProgress}
                lastY={lastY}
                spacing={spacing}
                stagger={stagger}
                interactive={!isMobile}
              />
            ))}
          </div>
          {/* See all projects: rides in the gap under the last card */}
          <motion.div
            className="pointer-events-none absolute inset-x-0 top-0 flex justify-center"
            style={{ y: seeAllY, zIndex: cardCount + 1, willChange: 'transform' }}
          >
            <a
              href="/projects/"
              className="group pointer-events-auto inline-flex items-center gap-1.5 rounded-xl px-5 py-2.5 text-[15px] font-medium transition-colors lg:text-base bg-[#0671A4] hover:bg-[#055a84]"
              style={{ color: COLOR.white, border: '2px solid transparent' }}
              onMouseEnter={warmProjects}
              onFocus={warmProjects}
              onTouchStart={warmProjects}
              onClick={() => posthog?.capture('projects_index_link_clicked', { source: 'home_stack_button' })}
            >
              <span>See all projects</span>
              <ArrowIcon />
            </a>
          </motion.div>
          {/* Experience follows the last card; the shared wrapper keeps the gap constant. */}
          <motion.div
            style={{
              position: 'absolute',
              top: 0,
              left: '-1.5rem',
              right: '-1.5rem',
              y: experienceInsideY,
              zIndex: cardCount + 1,
              willChange: 'transform',
            }}
          >
            <div ref={experienceRef}>
              <Experience />
            </div>
          </motion.div>
        </motion.div>
        {/* Hidden probe */}
        <div
          ref={cardHProbeRef}
          aria-hidden
          style={{
            position: 'absolute',
            visibility: 'hidden',
            pointerEvents: 'none',
            width: 1,
            height: 'var(--project-stack-card-h)',
          }}
        />
      </section>
    </div>
    <div className="relative" style={{ backgroundColor: SURFACE.tint }}>
      <Education />
    </div>
    </>
  )
}
