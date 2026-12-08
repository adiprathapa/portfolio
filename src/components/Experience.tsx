import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { AnimatePresence, motion } from 'framer-motion'
import { Section } from './ui/section'
import { GradientText } from './ui/gradient-text'
import { ArrowIcon } from './ui/icons'
import {
  CARD_GAP,
  CARD_W,
  ExperienceCarouselCard,
  ExperienceMobileCard,
} from './experience/ExperienceCard'
import { useInfiniteCarousel } from './experience/useInfiniteCarousel'
import { experienceEntries } from '../data/experience'
import { COLOR, PRIMARY, SURFACE, TEXT } from '../lib/theme'
import { useInView } from '../hooks/useInView'
import { useTabVisible } from '../hooks/useMediaQuery'

const ROTATION_MS = 7000
const TOTAL = experienceEntries.length

/** Round arrow control that floats over the desktop rail. */
function RailArrow({ side, label, onClick, children }: {
  side: 'left' | 'right'
  label: string
  onClick: () => void
  children: React.ReactNode
}) {
  return (
    <button
      aria-label={label}
      onClick={onClick}
      className={`group absolute ${side === 'left' ? 'left-[16px]' : 'right-[16px]'} top-1/2 z-30 flex -translate-y-1/2 cursor-pointer select-none items-center justify-center`}
      style={{
        width: 48,
        height: 48,
        borderRadius: '50%',
        background: PRIMARY.a25,
        backdropFilter: 'blur(8px)',
        border: `1px solid ${PRIMARY.a30}`,
        color: COLOR.white,
        transition: 'background 0.2s ease',
      }}
      onMouseEnter={(e) => { e.currentTarget.style.background = 'rgba(6,113,164,0.45)' }}
      onMouseLeave={(e) => { e.currentTarget.style.background = PRIMARY.a25 }}
    >
      {children}
    </button>
  )
}

function MobileArrow({ label, disabled, onClick, children }: {
  label: string
  disabled: boolean
  onClick: () => void
  children: React.ReactNode
}) {
  return (
    <button
      className="group flex h-10 w-10 cursor-pointer items-center justify-center rounded-full"
      style={{ backgroundColor: PRIMARY.a10, opacity: disabled ? 0.4 : 1, transition: 'opacity 0.2s' }}
      aria-label={label}
      disabled={disabled}
      onClick={onClick}
    >
      {children}
    </button>
  )
}

/**
 * Reads `--mobile-card-inset` (a clamp of vw) as pixels, for the drag math.
 * Returns the inset and the probe element to render.
 */
function useMobileCardInset() {
  const probeRef = useRef<HTMLDivElement>(null)
  const [inset, setInset] = useState(48)

  useEffect(() => {
    const read = () => {
      const width = probeRef.current?.offsetWidth
      if (width && width > 0) setInset(width)
    }
    read()
    window.addEventListener('resize', read)
    const ro = new ResizeObserver(read)
    if (probeRef.current) ro.observe(probeRef.current)
    return () => {
      window.removeEventListener('resize', read)
      ro.disconnect()
    }
  }, [])

  const probe = (
    <div
      ref={probeRef}
      aria-hidden
      style={{ position: 'absolute', visibility: 'hidden', pointerEvents: 'none', height: 1, width: 'var(--mobile-card-inset)' }}
    />
  )

  return { inset, probe }
}

function useViewportWidth() {
  const [width, setWidth] = useState(() => (typeof window === 'undefined' ? 390 : window.innerWidth))
  useEffect(() => {
    const onResize = () => setWidth(window.innerWidth)
    window.addEventListener('resize', onResize)
    return () => window.removeEventListener('resize', onResize)
  }, [])
  return width
}

export function Experience() {
  const [paused, setPaused] = useState(false)
  const [mobileIdx, setMobileIdx] = useState(0)
  const sectionRef = useRef<HTMLDivElement>(null)

  const vw = useViewportWidth()
  const { inset, probe } = useMobileCardInset()
  const rail = useInfiniteCarousel(TOTAL)
  const inView = useInView(sectionRef, { threshold: 0.3 })
  const tabVisible = useTabVisible()

  const displayEntries = useMemo(
    () => Array.from({ length: rail.repeat }, () => experienceEntries).flat(),
    [rail.repeat],
  )

  const isMobileView = vw < 768
  // inset = 2*peek + 2*gap, split so the peek stays visible and the gap subtle.
  const mobileGap = inset / 6
  const mobileStep = vw - inset + mobileGap

  const stopRotation = useCallback(() => setPaused(true), [])

  const advance = useCallback((delta: 1 | -1) => {
    rail.step(delta)
  }, [rail])

  const selectCard = useCallback((visualIdx: number) => {
    rail.goTo(visualIdx)
    stopRotation()
  }, [rail, stopRotation])

  const running = !paused && inView && tabVisible

  useEffect(() => {
    if (!running) return
    const id = setInterval(() => advance(1), ROTATION_MS)
    return () => clearInterval(id)
  }, [advance, running])

  return (
    <Section
      id="experience"
      className="experience-section scroll-mt-20"
      style={{
        backgroundColor: SURFACE.page,
        paddingBottom: isMobileView ? 32 : 0,
        marginBottom: isMobileView ? 0 : -48,
      }}
    >
      <div ref={sectionRef}>
        <div>
          <GradientText as="h2" className="font-normal" style={{ fontSize: TEXT.h2 }}>Experience</GradientText>
          <p className="mt-3 max-w-2xl leading-relaxed" style={{ color: COLOR.body, fontSize: TEXT.body }}>
            I have experience in software engineering, research, and full stack development.
            Looking for software and AI/ML engineering co-ops and off cycle internships.
          </p>
        </div>

        <AnimatePresence mode="wait">
          <motion.div
            key="carousel"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.25 }}
          >
            {/* Desktop: full-bleed infinite rail */}
            <div
              className="relative mt-10 hidden md:block"
              style={{ width: '100vw', marginLeft: 'calc(-50vw + 50%)', overflow: 'hidden' }}
            >
              <RailArrow side="left" label="Previous experience" onClick={() => { advance(-1); stopRotation() }}>
                <ArrowIcon direction="left" size={20} strokeWidth={2.4} />
              </RailArrow>
              <RailArrow side="right" label="Next experience" onClick={() => { advance(1); stopRotation() }}>
                <ArrowIcon direction="right" size={20} strokeWidth={2.4} />
              </RailArrow>
              <div
                className="flex will-change-transform"
                style={{
                  gap: CARD_GAP,
                  transform: `translate3d(calc(max(1.5rem, (100vw - 80rem) / 2) - ${rail.visualIdx * (CARD_W + CARD_GAP)}px), 0, 0)`,
                  transition: rail.skipTransition ? 'none' : 'transform 0.32s cubic-bezier(0.22, 1, 0.36, 1)',
                }}
                onTransitionEnd={(e) => {
                  if (e.target === e.currentTarget && e.propertyName === 'transform') {
                    rail.onTransitionEnd()
                  }
                }}
              >
                {displayEntries.map((item, i) => (
                  <ExperienceCarouselCard
                    key={`card-${i}`}
                    item={item}
                    isActive={i === rail.visualIdx}
                    onClick={() => selectCard(i)}
                    paused={!running}
                    rotationMs={ROTATION_MS}
                    skipTransition={rail.skipTransition}
                  />
                ))}
              </div>
            </div>

            {/* Mobile: centered peek carousel with equal side peeks */}
            <div className="mt-10 overflow-hidden md:hidden" style={{ margin: '40px -24px 0' }}>
              {probe}
              <motion.div
                className="flex touch-pan-y"
                style={{ gap: `${mobileGap}px` }}
                drag="x"
                dragElastic={0.2}
                dragMomentum={false}
                dragConstraints={{ left: inset / 2 - (TOTAL - 1) * mobileStep, right: inset / 2 }}
                onDragStart={stopRotation}
                onDragEnd={(_, info) => {
                  const pastThreshold = Math.abs(info.offset.x) > mobileStep / 4 || Math.abs(info.velocity.x) > 400
                  if (!pastThreshold) return
                  const delta = info.offset.x < 0 || info.velocity.x < 0 ? 1 : -1
                  setMobileIdx((current) => Math.min(TOTAL - 1, Math.max(0, current + delta)))
                }}
                animate={{ x: inset / 2 - mobileIdx * mobileStep }}
                transition={{ type: 'spring', stiffness: 300, damping: 30 }}
              >
                {experienceEntries.map((item, i) => (
                  <div
                    key={item.id}
                    className="shrink-0 cursor-pointer"
                    style={{
                      width: vw - inset,
                      opacity: i === mobileIdx ? 1 : 0.7,
                      transform: i === mobileIdx ? 'scale(1)' : 'scale(0.95)',
                      transition: 'opacity 0.3s, transform 0.3s',
                    }}
                    onClick={() => { if (i !== mobileIdx) setMobileIdx(i) }}
                  >
                    <ExperienceMobileCard item={item} />
                  </div>
                ))}
              </motion.div>

              <div className="mt-9 flex justify-end gap-3 px-4">
                <MobileArrow
                  label="Previous experience"
                  disabled={mobileIdx === 0}
                  onClick={() => setMobileIdx((i) => Math.max(0, i - 1))}
                >
                  <ArrowIcon direction="left" size={18} strokeWidth={2.4} stroke={COLOR.primary} />
                </MobileArrow>
                <MobileArrow
                  label="Next experience"
                  disabled={mobileIdx === TOTAL - 1}
                  onClick={() => setMobileIdx((i) => Math.min(TOTAL - 1, i + 1))}
                >
                  <ArrowIcon direction="right" size={18} strokeWidth={2.4} stroke={COLOR.primary} />
                </MobileArrow>
              </div>
            </div>
          </motion.div>
        </AnimatePresence>
      </div>
    </Section>
  )
}
