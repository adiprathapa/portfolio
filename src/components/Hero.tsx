import { useEffect, useRef, useState } from 'react'
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion'
import { AnimatedGradientBackground } from './ui/animated-gradient-background'
import { FluidCursor } from './ui/fluid-cursor'
import { LanguageTooltip } from './hero/LanguageTooltip'
import { MagnifierLens } from './hero/MagnifierLens'
import { ProfileCoin } from './hero/ProfileCoin'
import { renderSegments, useTypewriter } from './hero/useTypewriter'
import { ArrowIcon, GithubIcon, LinkedInIcon, MailIcon } from './ui/icons'
import { greetings } from '../data/greetings'
import { SITE } from '../data/site'
import { heroChild, heroStagger } from '../lib/animations'
import { posthog } from '../lib/analytics'
import { announceHomeSectionNavigation } from '../lib/homeSectionNavigation'
import { scrollToSection } from '../lib/scrollToSection'
import { COLOR, PRIMARY, TEXT } from '../lib/theme'
import { useInView } from '../hooks/useInView'
import { useMediaQuery } from '../hooks/useMediaQuery'

const HEADING_SIZE = 'clamp(2rem, 5vw, 4.5rem)'
/** The tooltip zone extends below the heading so the pointer can reach it without dismissing. */
const ZONE_PAD = 40
const ZONE_BOTTOM_EXTRA = 200

/** Dismisses the tooltip once the pointer leaves the heading plus its popover, or when the page scrolls. */
function useTooltipDismiss(active: boolean, headingRef: React.RefObject<HTMLElement | null>, dismiss: () => void) {
  useEffect(() => {
    if (!active) return
    const onMouseMove = (e: MouseEvent) => {
      const rect = headingRef.current?.getBoundingClientRect()
      if (!rect) return
      const inZone =
        e.clientX >= rect.left - ZONE_PAD &&
        e.clientX <= rect.right + ZONE_PAD &&
        e.clientY >= rect.top - ZONE_PAD &&
        e.clientY <= rect.bottom + ZONE_BOTTOM_EXTRA
      if (!inZone) dismiss()
    }
    const onScroll = () => dismiss()
    window.addEventListener('mousemove', onMouseMove)
    window.addEventListener('scroll', onScroll, { passive: true })
    window.addEventListener('blur', onScroll)
    return () => {
      window.removeEventListener('mousemove', onMouseMove)
      window.removeEventListener('scroll', onScroll)
      window.removeEventListener('blur', onScroll)
    }
  }, [active, headingRef, dismiss])
}

/** Edge gradient blending the hero into About: sideways on desktop, down on mobile. */
function EdgeFade() {
  const stop = 'var(--color-surface, #EFF3F8)'
  return (
    <>
      <div
        className="pointer-events-none absolute bottom-0 right-0 top-0 z-[5] hidden lg:block"
        style={{ width: '35%', background: `linear-gradient(to right, transparent, ${stop})` }}
      />
      <div
        className="pointer-events-none absolute bottom-0 left-0 right-0 z-[5] lg:hidden"
        style={{ height: '25%', background: `linear-gradient(to bottom, transparent, ${stop})` }}
      />
    </>
  )
}

export function Hero() {
  const prefersReducedMotion = useReducedMotion()
  const sectionRef = useRef<HTMLElement>(null)
  const headingRef = useRef<HTMLHeadingElement>(null)

  const [tooltipActive, setTooltipActive] = useState(false)
  const [headingHovered, setHeadingHovered] = useState(false)
  const [hoveredWordIndex, setHoveredWordIndex] = useState<number | null>(null)
  const [cursor, setCursor] = useState({ x: 0, y: 0 })

  const isMobile = !useMediaQuery('(min-width: 768px)')
  const effectsActive = useInView(sectionRef, { rootMargin: '120px 0px', threshold: 0.01 })
  const { displayText, current } = useTypewriter(
    greetings,
    tooltipActive || !effectsActive,
    Boolean(prefersReducedMotion),
  )

  const dismissTooltip = () => {
    setTooltipActive(false)
    setHeadingHovered(false)
    setHoveredWordIndex(null)
  }

  useTooltipDismiss(tooltipActive || headingHovered, headingRef, dismissTooltip)

  return (
    <section
      ref={sectionRef}
      className="relative flex min-h-svh items-center justify-center overflow-hidden lg:h-full"
    >
      <AnimatedGradientBackground active={effectsActive && !prefersReducedMotion} />
      <FluidCursor active={effectsActive && !prefersReducedMotion} />

      <motion.div
        className="relative z-10 flex w-full max-w-5xl flex-col-reverse items-center gap-8 px-6 text-center md:flex-row md:items-center md:gap-12 md:text-left"
        variants={heroStagger}
        initial="hidden"
        animate="visible"
      >
        <div className="min-w-0 flex-1 xl:-ml-5">
          <motion.div
            variants={heroChild}
            className="relative mb-6 inline-block"
            data-nosnippet=""
            onMouseEnter={() => {
              if (isMobile) return
              setTooltipActive(true)
              posthog?.capture('hero_language_tooltip_viewed', { language: current.subtitle })
            }}
          >
            <h1
              ref={headingRef}
              className="whitespace-nowrap font-heading font-bold tracking-tight text-heading"
              style={{ lineHeight: 1.3, minHeight: '2.6em', fontSize: HEADING_SIZE }}
            >
              <span className="sr-only">Aditya (Adi) Prathapa</span>
              <span
                className="text-primary"
                style={{ cursor: headingHovered ? 'none' : undefined }}
                onMouseEnter={(e) => {
                  if (isMobile) return
                  setCursor({ x: e.clientX, y: e.clientY })
                  setHeadingHovered(true)
                }}
                onMouseLeave={() => { setHeadingHovered(false); setHoveredWordIndex(null) }}
                onMouseMove={(e) => {
                  if (isMobile) return
                  setCursor({ x: e.clientX, y: e.clientY })
                  const word = (e.target as HTMLElement).closest('[data-word-index]')
                  setHoveredWordIndex(word ? Number(word.getAttribute('data-word-index')) : null)
                }}
              >
                {renderSegments(displayText, current.segments)}
                <span className={`ml-0.5 text-primary/60 ${tooltipActive ? 'opacity-100' : 'animate-pulse'}`}>|</span>
              </span>
            </h1>

            <AnimatePresence>
              {tooltipActive && <LanguageTooltip greeting={current} hoveredWordIndex={hoveredWordIndex} />}
            </AnimatePresence>
          </motion.div>

          <div
            style={{
              // Slide the subtitle + CTA down with transform (not margin) so the
              // centered hero flex layout never shifts the heading under the cursor.
              transform: !isMobile && tooltipActive ? 'translateY(104px)' : 'translateY(0px)',
              transition: 'transform 260ms cubic-bezier(0.22, 1, 0.36, 1)',
            }}
          >
            <motion.p
              variants={heroChild}
              className="mx-auto mb-6 max-w-md text-black md:mx-0"
              style={{
                // Pull the subtitle into the h1's reserved second line, scaled to
                // the heading so tall scripts (Telugu) still clear it on tablets.
                marginTop: isMobile ? '-20px' : `calc(-0.75 * ${HEADING_SIZE} - 24px)`,
                fontSize: TEXT.body,
              }}
            >
              I'm a Computer Science student at Cornell University minoring in AI, building graph ML and full stack systems.
            </motion.p>

            <motion.div
              variants={heroChild}
              className="flex flex-wrap items-center justify-center gap-2 sm:gap-3 md:justify-start"
            >
              <a
                href="#projects"
                onClick={(e) => {
                  e.preventDefault()
                  announceHomeSectionNavigation('#projects')
                  scrollToSection('#projects')
                  const target = document.getElementById('projects-intro') ?? document.getElementById('projects')
                  target?.focus({ preventScroll: true })
                  posthog?.capture('hero_projects_cta_clicked')
                }}
                className="group inline-flex shrink-0 whitespace-nowrap items-center gap-1.5 rounded-xl px-3.5 py-2 text-[13px] font-medium transition-colors sm:px-5 sm:py-2.5 sm:text-sm md:text-[15px]"
                style={{ backgroundColor: COLOR.primary, color: COLOR.white }}
                onMouseEnter={(e) => { e.currentTarget.style.backgroundColor = '#055a84' }}
                onMouseLeave={(e) => { e.currentTarget.style.backgroundColor = COLOR.primary }}
              >
                <span>View projects</span>
                <ArrowIcon size={14} />
              </a>

              {[
                { href: SITE.github, label: 'GitHub', icon: <GithubIcon size={17} />, external: true },
                { href: SITE.linkedin, label: 'LinkedIn', icon: <LinkedInIcon size={17} />, external: true },
                { href: `mailto:${SITE.email}`, label: 'Email', icon: <MailIcon size={17} />, external: false },
              ].map((item) => (
                <a
                  key={item.label}
                  href={item.href}
                  aria-label={item.label}
                  title={item.label}
                  {...(item.external ? { target: '_blank', rel: 'noopener noreferrer' } : {})}
                  className="inline-flex h-9 w-9 items-center justify-center rounded-xl transition-colors sm:h-10 sm:w-10"
                  style={{
                    backgroundColor: 'rgba(255, 255, 255, 0.55)',
                    color: COLOR.primary,
                    border: `1.5px solid ${PRIMARY.a25}`,
                    backdropFilter: 'blur(8px)',
                  }}
                  onMouseEnter={(e) => {
                    e.currentTarget.style.backgroundColor = 'rgba(255, 255, 255, 0.85)'
                    e.currentTarget.style.borderColor = COLOR.primary
                  }}
                  onMouseLeave={(e) => {
                    e.currentTarget.style.backgroundColor = 'rgba(255, 255, 255, 0.55)'
                    e.currentTarget.style.borderColor = PRIMARY.a25
                  }}
                  onClick={() => posthog?.capture('hero_social_clicked', { network: item.label.toLowerCase() })}
                >
                  {item.icon}
                </a>
              ))}
            </motion.div>
          </div>
        </div>

        <motion.div variants={heroChild} className="shrink-0">
          <ProfileCoin isMobile={isMobile} />
        </motion.div>
      </motion.div>

      <AnimatePresence>
        {headingHovered && (
          <MagnifierLens
            headingRef={headingRef}
            cursor={cursor}
            text={displayText}
            greeting={current}
          />
        )}
      </AnimatePresence>

      <EdgeFade />
    </section>
  )
}
