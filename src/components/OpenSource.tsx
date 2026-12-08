import { useCallback, useEffect, useRef, useState } from 'react'
import { AnimatePresence, motion, useMotionValue, useReducedMotion, useSpring } from 'framer-motion'
import { Section } from './ui/section'
import { GradientText } from './ui/gradient-text'
import { ArrowIcon } from './ui/icons'
import { contributions, type Contribution } from '../data/openSource'
import { COLOR, SURFACE, TEXT } from '../lib/theme'

interface DiffParticle {
  id: number
  symbol: '+' | '-' | '✓'
  x: number
  y: number
  rot: number
  color: string
}

const PARTICLE_PRESETS: Array<{ symbol: '+' | '-' | '✓'; dx: number; dy: number; rot: number; color: string }> = [
  { symbol: '+', dx: -34, dy: -46, rot: -18, color: '#15803d' },
  { symbol: '+', dx: -12, dy: -58, rot: -6, color: '#16a34a' },
  { symbol: '-', dx: 10, dy: -44, rot: 12, color: '#dc2626' },
  { symbol: '+', dx: 30, dy: -52, rot: 20, color: '#15803d' },
  { symbol: '✓', dx: 4, dy: -66, rot: 0, color: '#0671A4' },
  { symbol: '+', dx: -24, dy: -32, rot: -26, color: '#16a34a' },
]

function ContributionColumn({ item }: { item: Contribution }) {
  const reduceMotion = useReducedMotion()
  const [hovered, setHovered] = useState(false)
  const [particles, setParticles] = useState<DiffParticle[]>([])
  const [popTick, setPopTick] = useState(0)
  const nextId = useRef(0)
  const timers = useRef<number[]>([])

  const rawX = useMotionValue(0)
  const rawY = useMotionValue(0)
  const rawRot = useMotionValue(0)
  const x = useSpring(rawX, { stiffness: 280, damping: 18, mass: 0.5 })
  const y = useSpring(rawY, { stiffness: 280, damping: 18, mass: 0.5 })
  const rotate = useSpring(rawRot, { stiffness: 280, damping: 18, mass: 0.5 })

  useEffect(() => {
    const activeTimers = timers.current
    return () => {
      activeTimers.forEach((id) => window.clearTimeout(id))
    }
  }, [])

  const handleLogoMove = useCallback(
    (e: React.MouseEvent<HTMLButtonElement>) => {
      if (reduceMotion) return
      const rect = e.currentTarget.getBoundingClientRect()
      const cx = rect.left + rect.width / 2
      const cy = rect.top + rect.height / 2
      const dx = (e.clientX - cx) / (rect.width / 2)
      const dy = (e.clientY - cy) / (rect.height / 2)
      rawX.set(dx * 7)
      rawY.set(dy * 7)
      rawRot.set(dx * 8)
    },
    [rawRot, rawX, rawY, reduceMotion],
  )

  const handleLogoLeave = useCallback(() => {
    rawX.set(0)
    rawY.set(0)
    rawRot.set(0)
  }, [rawRot, rawX, rawY])

  const handleLogoClick = useCallback(() => {
    if (reduceMotion) return
    setPopTick((n) => n + 1)
    const batchId = nextId.current
    nextId.current += PARTICLE_PRESETS.length
    const spawned: DiffParticle[] = PARTICLE_PRESETS.map((p, i) => ({
      id: batchId + i,
      symbol: p.symbol,
      x: p.dx + (Math.random() - 0.5) * 14,
      y: p.dy + (Math.random() - 0.5) * 12,
      rot: p.rot + (Math.random() - 0.5) * 16,
      color: p.color,
    }))
    setParticles((prev) => [...prev.slice(-12), ...spawned])
    const timer = window.setTimeout(() => {
      const ids = new Set(spawned.map((p) => p.id))
      setParticles((prev) => prev.filter((p) => !ids.has(p.id)))
    }, 780)
    timers.current.push(timer)
  }, [reduceMotion])

  return (
    <div
      className="flex flex-col"
      onMouseEnter={() => setHovered(true)}
      onMouseLeave={() => setHovered(false)}
    >
      <div className="relative flex h-12 w-12 items-center justify-center">
        <AnimatePresence>
          {particles.map((p) => (
            <motion.span
              key={p.id}
              aria-hidden="true"
              initial={{ opacity: 0.95, x: 0, y: 0, scale: 0.65, rotate: 0 }}
              animate={{ opacity: 0, x: p.x, y: p.y, scale: 1.05, rotate: p.rot }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.72, ease: [0.16, 1, 0.3, 1] }}
              className="pointer-events-none absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 select-none font-mono text-sm font-semibold"
              style={{ color: p.color }}
            >
              {p.symbol}
            </motion.span>
          ))}
        </AnimatePresence>

        <motion.button
          type="button"
          onClick={handleLogoClick}
          onMouseMove={handleLogoMove}
          onMouseLeave={handleLogoLeave}
          aria-label={`${item.name} logo`}
          className="relative flex h-12 w-12 cursor-pointer items-center justify-center rounded-xl focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[#0671A4]"
          style={{ x, y, rotate }}
        >
          <motion.span
            key={popTick}
            className="flex h-12 w-12 items-center justify-center"
            initial={popTick > 0 ? { scale: 0.88 } : false}
            animate={popTick > 0 ? { scale: [0.88, 1.16, 0.96, 1] } : undefined}
            transition={{ duration: 0.36, ease: [0.22, 1, 0.36, 1] }}
          >
            <img
              src={item.logoSrc}
              alt={item.name}
              width={48}
              height={48}
              loading="lazy"
              decoding="async"
              className="h-12 w-12 object-contain transition-[filter,opacity] duration-300"
              style={{
                filter: hovered ? (item.logoHoverFilter ?? 'none') : item.logoFilter,
                opacity: hovered ? 1 : 0.85,
                mixBlendMode: item.logoBlendMode ?? 'multiply',
              }}
            />
          </motion.span>
        </motion.button>
      </div>

      <h3
        className="mt-6 font-medium leading-tight transition-colors duration-200"
        style={{
          color: hovered ? COLOR.primary : COLOR.heading,
          fontSize: 'clamp(1.125rem, 0.6vw + 0.85rem, 1.375rem)',
        }}
      >
        {item.name}
      </h3>
      <p className="mt-3 leading-relaxed" style={{ color: COLOR.prose, fontSize: 'clamp(1rem, 0.4vw + 0.8rem, 1.125rem)' }}>
        {item.description}
      </p>
      {item.note && (
        <p className="mt-2 text-sm italic leading-relaxed" style={{ color: COLOR.muted }}>
          {item.note}
        </p>
      )}
      <a
        href={item.prListUrl}
        target="_blank"
        rel="noopener noreferrer"
        className="group mt-auto inline-flex items-center gap-2 self-start pt-6 font-medium transition-opacity hover:opacity-75"
        style={{ color: COLOR.primary, fontSize: 'clamp(1.0625rem, 0.4vw + 0.9rem, 1.1875rem)' }}
      >
        <span>View PRs</span>
        <ArrowIcon size={16} hovered={hovered} />
      </a>
    </div>
  )
}

export function OpenSource() {
  return (
    <Section
      id="open-source"
      className="open-source-section relative scroll-mt-20"
      style={{
        background: SURFACE.page,
        paddingTop: 'clamp(2.5rem, 6vh, 5rem)',
        paddingBottom: 'clamp(7rem, 14vh, 11rem)',
        contentVisibility: 'auto',
        containIntrinsicSize: '1px 640px',
      }}
    >
      <div className="mx-auto max-w-3xl text-center">
        <GradientText as="h2" className="font-normal" style={{ fontSize: TEXT.h2 }}>
          Open Source Contributions
        </GradientText>
      </div>

      <div className="mt-16 grid grid-cols-1 gap-12 md:grid-cols-2 lg:grid-cols-4 lg:gap-12">
        {contributions.map((item) => (
          <ContributionColumn key={item.id} item={item} />
        ))}
      </div>
    </Section>
  )
}
