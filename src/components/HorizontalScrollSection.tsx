import { useEffect, useRef, useState } from 'react'
import { motion, useMotionValueEvent, useReducedMotion, useScroll, useSpring, useTransform } from 'framer-motion'
import { Hero } from './Hero'
import { About } from './About'
import { scrollToSection } from '../lib/scrollToSection'
import { COLOR, PRIMARY } from '../lib/theme'

export function HorizontalScrollSection() {
  const outerRef = useRef<HTMLDivElement>(null)
  const prefersReducedMotion = useReducedMotion()
  const [onAbout, setOnAbout] = useState(false)
  const [isDesktop, setIsDesktop] = useState(() =>
    typeof window === 'undefined' ? true : window.innerWidth >= 1024
  )

  useEffect(() => {
    const update = () => setIsDesktop(window.innerWidth >= 1024)
    update()
    window.addEventListener('resize', update)
    return () => window.removeEventListener('resize', update)
  }, [])

  const { scrollYProgress } = useScroll({
    target: outerRef,
    offset: ['start start', 'end end'],
  })

  const springProgress = useSpring(scrollYProgress, {
    stiffness: 220,
    damping: 32,
    mass: 0.35,
    restDelta: 0.0005,
  })
  const progress = prefersReducedMotion ? scrollYProgress : springProgress

  // 235vh outer -> 135vh travel:
  //   0..0.06  brief deadzone on Hero
  //   0.06..0.72 smooth sideways glide to About (~97vh, matching #about scroll target)
  //   0.72..1  dwell on About before vertical scrolling resumes into Projects
  const translateX = useTransform(progress, [0, 0.06, 0.72, 1], ['0%', '0%', '-50%', '-50%'])
  const barScaleX = useTransform(progress, [0.06, 0.72], [0, 1])

  useMotionValueEvent(scrollYProgress, 'change', (latest) => {
    setOnAbout(latest >= 0.68)
  })

  if (!isDesktop) {
    return (
      <>
        <Hero />
        <About />
      </>
    )
  }

  return (
    <div ref={outerRef} className="relative lg:z-20" style={{ height: '235vh' }}>
      <div className="sticky top-0 h-screen" style={{ overflowX: 'clip', overflowY: 'visible' }}>
        <motion.div
          className="flex h-screen"
          style={{ x: translateX, width: '200%', willChange: 'transform' }}
        >
          <div className="h-screen shrink-0" style={{ width: '50%' }}>
            <Hero />
          </div>
          <div className="h-screen shrink-0" style={{ width: '50%' }}>
            <About />
          </div>
        </motion.div>

        {/* Subtle sideways scroll cue + direct jump controls */}
        <div
          className="pointer-events-auto absolute bottom-5 left-1/2 z-30 flex -translate-x-1/2 items-center gap-2.5 rounded-full px-3.5 py-1.5 text-xs font-medium select-none"
          style={{
            backgroundColor: 'rgba(255, 255, 255, 0.72)',
            backdropFilter: 'blur(10px)',
            border: `1px solid ${PRIMARY.a25}`,
            color: COLOR.primary,
          }}
        >
          <button
            type="button"
            onClick={() => window.scrollTo({ top: 0, behavior: 'smooth' })}
            className="cursor-pointer transition-opacity hover:opacity-100"
            style={{ opacity: onAbout ? 0.55 : 1 }}
          >
            Intro
          </button>

          <span
            aria-hidden
            className="relative h-[3px] w-12 overflow-hidden rounded-full"
            style={{ backgroundColor: PRIMARY.a15 }}
          >
            <motion.span
              className="absolute inset-0 origin-left rounded-full"
              style={{ scaleX: barScaleX, backgroundColor: COLOR.primary }}
            />
          </span>

          {onAbout ? (
            <button
              type="button"
              onClick={() => scrollToSection('#projects')}
              className="cursor-pointer transition-opacity hover:opacity-75"
            >
              Projects ↓
            </button>
          ) : (
            <button
              type="button"
              onClick={() => scrollToSection('#about')}
              className="cursor-pointer transition-opacity hover:opacity-75"
            >
              About →
            </button>
          )}
        </div>
      </div>
    </div>
  )
}
