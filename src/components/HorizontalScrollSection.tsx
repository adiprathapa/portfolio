import { useEffect, useRef, useState } from 'react'
import { motion, useReducedMotion, useScroll, useSpring, useTransform } from 'framer-motion'
import { Hero } from './Hero'
import { About } from './About'

export function HorizontalScrollSection() {
  const outerRef = useRef<HTMLDivElement>(null)
  const prefersReducedMotion = useReducedMotion()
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
      </div>
    </div>
  )
}
