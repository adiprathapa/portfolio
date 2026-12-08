import { useEffect, useRef, useState } from 'react'
import { AnimatePresence, motion, useMotionValue, useReducedMotion, useSpring, useTransform } from 'framer-motion'
import { ArrowIcon } from '../components/ui/icons'
import { SITE } from '../data/site'
import { posthog } from '../lib/analytics'
import { COLOR, PRIMARY, SHADOW, TEXT } from '../lib/theme'

type Drink = 'coffee' | 'matcha'

const DRINKS: Record<Drink, {
  label: string
  plural: string
  liquidTop: string
  liquidMid: string
  liquidDeep: string
  foam: string
  steam: string
  caption: string
}> = {
  coffee: {
    label: 'coffee',
    plural: 'coffees',
    liquidTop: '#9A6B4C',
    liquidMid: '#6E4730',
    liquidDeep: '#4B2E1E',
    foam: '#EFE2D1',
    steam: 'rgba(6, 113, 164, 0.35)',
    caption: 'click the cup to pour',
  },
  matcha: {
    label: 'matcha',
    plural: 'matchas',
    liquidTop: '#9BC572',
    liquidMid: '#73A649',
    liquidDeep: '#4E7A2E',
    foam: '#E6F0D8',
    steam: 'rgba(115, 166, 73, 0.45)',
    caption: 'cornell matcha club approved',
  },
}

const CUP_COUNTS = [1, 3, 5] as const

function InteractiveCup({
  drink,
  cups,
  onPour,
}: {
  drink: Drink
  cups: number
  onPour: () => void
}) {
  const cardRef = useRef<HTMLButtonElement>(null)
  const reduceMotion = useReducedMotion()
  const [pourCount, setPourCount] = useState(0)

  const mx = useMotionValue(0)
  const my = useMotionValue(0)
  const rotateX = useSpring(useTransform(my, [-0.5, 0.5], [10, -10]), { stiffness: 220, damping: 22 })
  const rotateY = useSpring(useTransform(mx, [-0.5, 0.5], [-12, 12]), { stiffness: 220, damping: 22 })
  const slosh = useSpring(useTransform(mx, [-0.5, 0.5], [-6, 6]), { stiffness: 160, damping: 14 })

  const palette = DRINKS[drink]
  // Liquid level rises with selected cup count (1 -> 48%, 3 -> 72%, 5 -> 92%).
  const fillRatio = cups === 1 ? 0.52 : cups === 3 ? 0.74 : 0.92
  // Cup interior spans y=118 (rim) to y=268 (base) -> 150px height.
  const liquidY = 268 - fillRatio * 142

  const handleMove = (e: React.PointerEvent<HTMLButtonElement>) => {
    if (reduceMotion) return
    const rect = cardRef.current?.getBoundingClientRect()
    if (!rect) return
    mx.set((e.clientX - rect.left) / rect.width - 0.5)
    my.set((e.clientY - rect.top) / rect.height - 0.5)
  }

  const handleLeave = () => {
    mx.set(0)
    my.set(0)
  }

  const handleClick = () => {
    setPourCount((c) => c + 1)
    onPour()
  }

  return (
    <div className="flex flex-col items-center">
      <motion.button
        ref={cardRef}
        type="button"
        onClick={handleClick}
        onPointerMove={handleMove}
        onPointerLeave={handleLeave}
        aria-label={`Pour more ${palette.label}`}
        className="group relative cursor-pointer select-none focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[#0671A4]"
        style={{
          perspective: 900,
          rotateX: reduceMotion ? 0 : rotateX,
          rotateY: reduceMotion ? 0 : rotateY,
          transformStyle: 'preserve-3d',
        }}
        whileTap={reduceMotion ? undefined : { scale: 0.96 }}
        transition={{ type: 'spring', stiffness: 360, damping: 22 }}
      >
        <svg
          width="320"
          height="320"
          viewBox="0 0 320 320"
          fill="none"
          className="h-auto w-[250px] sm:w-[300px] lg:w-[340px]"
          aria-hidden="true"
        >
          <defs>
            <clipPath id="cup-interior">
              <path d="M76 116 L216 116 L202 254 C200 266 190 274 176 274 L116 274 C102 274 92 266 90 254 Z" />
            </clipPath>
            <linearGradient id="cup-liquid" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor={palette.liquidTop} />
              <stop offset="48%" stopColor={palette.liquidMid} />
              <stop offset="100%" stopColor={palette.liquidDeep} />
            </linearGradient>
            <radialGradient id="cup-shadow" cx="50%" cy="50%" r="50%">
              <stop offset="0%" stopColor="rgba(6, 113, 164, 0.22)" />
              <stop offset="100%" stopColor="rgba(6, 113, 164, 0)" />
            </radialGradient>
          </defs>

          {/* Soft floor shadow */}
          <ellipse cx="148" cy="292" rx="84" ry="14" fill="url(#cup-shadow)" />

          {/* Rising steam wisps */}
          {!reduceMotion && [114, 146, 178].map((x, idx) => (
            <motion.path
              key={`${drink}-${x}`}
              d={`M ${x} 96 Q ${x - 9} 78 ${x} 60 T ${x} 26`}
              stroke={palette.steam}
              strokeWidth="4"
              strokeLinecap="round"
              fill="none"
              initial={{ opacity: 0, y: 10 }}
              animate={{ opacity: [0, 0.8, 0], y: [-2, -16, -26] }}
              transition={{
                duration: 2.6,
                repeat: Infinity,
                delay: idx * 0.55,
                ease: 'easeInOut',
              }}
            />
          ))}

          {/* Ceramic mug handle */}
          <path
            d="M210 144 C252 144 256 218 205 224"
            stroke="#FFFFFF"
            strokeWidth="22"
            strokeLinecap="round"
            fill="none"
          />
          <path
            d="M210 144 C252 144 256 218 205 224"
            stroke="rgba(6, 113, 164, 0.18)"
            strokeWidth="2"
            strokeLinecap="round"
            fill="none"
          />

          {/* Ceramic mug body */}
          <path
            d="M68 110 L224 110 L209 258 C207 273 194 282 178 282 L114 282 C98 282 85 273 83 258 Z"
            fill="#FFFFFF"
            stroke="rgba(6, 113, 164, 0.2)"
            strokeWidth="2"
          />

          {/* Liquid interior with animated level + slosh */}
          <g clipPath="url(#cup-interior)">
            <motion.g
              animate={{ y: liquidY }}
              transition={{ type: 'spring', stiffness: 120, damping: 18 }}
              style={{ rotate: reduceMotion ? 0 : slosh, originX: '146px', originY: '0px' }}
            >
              <path
                d="M40 8 Q 95 -6 146 8 T 252 8 L252 220 L40 220 Z"
                fill="url(#cup-liquid)"
              />
              {/* Foam / crema layer */}
              <path
                d="M40 8 Q 95 -6 146 8 T 252 8 L252 22 Q 198 34 146 22 T 40 22 Z"
                fill={palette.foam}
                opacity="0.92"
              />
            </motion.g>

            {/* Subtle splash drops on click */}
            <AnimatePresence>
              {!reduceMotion && pourCount > 0 && (
                <motion.g
                  key={pourCount}
                  initial={{ opacity: 0.9, y: liquidY - 24, scale: 0.6 }}
                  animate={{ opacity: 0, y: liquidY - 58, scale: 1.15 }}
                  exit={{ opacity: 0 }}
                  transition={{ duration: 0.55, ease: 'easeOut' }}
                >
                  <circle cx="126" cy="0" r="4" fill={palette.foam} />
                  <circle cx="148" cy="-8" r="5" fill={palette.liquidTop} />
                  <circle cx="168" cy="-2" r="3.5" fill={palette.foam} />
                </motion.g>
              )}
            </AnimatePresence>
          </g>

          {/* Subtle glass highlight on mug */}
          <path
            d="M84 128 L94 252"
            stroke="rgba(255, 255, 255, 0.7)"
            strokeWidth="5"
            strokeLinecap="round"
          />

          {/* Rim ellipse */}
          <ellipse
            cx="146"
            cy="110"
            rx="78"
            ry="10"
            fill="#F7FAFC"
            stroke="rgba(6, 113, 164, 0.22)"
            strokeWidth="2"
          />
          <ellipse cx="146" cy="110" rx="68" ry="6" fill={palette.foam} opacity="0.55" />
        </svg>
      </motion.button>

      <p className="mt-1 text-xs font-medium tracking-wide" style={{ color: COLOR.muted }}>
        {palette.caption}
      </p>
    </div>
  )
}

export function SupportPage() {
  const [drink, setDrink] = useState<Drink>('coffee')
  const [cups, setCups] = useState<number>(1)

  useEffect(() => {
    posthog?.capture('support_page_viewed')
  }, [])

  const cycleCups = () => {
    setCups((current) => {
      const idx = CUP_COUNTS.indexOf(current as (typeof CUP_COUNTS)[number])
      return CUP_COUNTS[(idx + 1) % CUP_COUNTS.length]
    })
  }

  const palette = DRINKS[drink]
  const cupWord = cups === 1 ? palette.label : palette.plural

  return (
    <div className="mx-auto flex min-h-[calc(100svh-10rem)] max-w-7xl flex-col justify-center px-6">
      <div className="grid grid-cols-1 items-center gap-12 lg:grid-cols-12 lg:gap-16">
        <div className="lg:col-span-6">
          <a
            href="/"
            className="inline-block text-sm font-medium transition-colors hover:text-primary"
            style={{ color: COLOR.body }}
          >
            &larr; Home
          </a>

          <h1
            className="gradient-text mt-6 font-normal"
            style={{ fontSize: TEXT.h1, lineHeight: 1.1 }}
          >
            Buy me a {palette.label}
          </h1>

          <p
            className="mt-5 max-w-lg leading-relaxed"
            style={{ color: COLOR.body, fontSize: TEXT.body }}
          >
            Everything I build and open source is free. If a project, benchmark, or PR helped you out,
            you can fuel the next late-night build.
          </p>

          {/* Drink + cup selector */}
          <div className="mt-8 flex flex-wrap items-center gap-3">
            <div
              className="inline-flex rounded-xl p-1"
              style={{ backgroundColor: 'rgba(255, 255, 255, 0.6)', border: `1px solid ${PRIMARY.a15}` }}
              role="group"
              aria-label="Choose drink"
            >
              {(['coffee', 'matcha'] as const).map((option) => {
                const active = drink === option
                return (
                  <button
                    key={option}
                    type="button"
                    onClick={() => setDrink(option)}
                    className="cursor-pointer rounded-lg px-3.5 py-1.5 text-sm font-medium capitalize transition-colors"
                    style={{
                      backgroundColor: active ? COLOR.primary : 'transparent',
                      color: active ? COLOR.white : COLOR.body,
                    }}
                  >
                    {option}
                  </button>
                )
              })}
            </div>

            <div
              className="inline-flex items-center gap-1.5 rounded-xl p-1"
              style={{ backgroundColor: 'rgba(255, 255, 255, 0.6)', border: `1px solid ${PRIMARY.a15}` }}
              role="group"
              aria-label="Number of cups"
            >
              {CUP_COUNTS.map((count) => {
                const active = cups === count
                return (
                  <button
                    key={count}
                    type="button"
                    onClick={() => setCups(count)}
                    className="cursor-pointer rounded-lg px-3 py-1.5 text-sm font-medium transition-colors"
                    style={{
                      backgroundColor: active ? COLOR.primary : 'transparent',
                      color: active ? COLOR.white : COLOR.body,
                    }}
                  >
                    {count}x
                  </button>
                )
              })}
            </div>
          </div>

          <div className="mt-7 flex flex-wrap items-center gap-5">
            <a
              href={SITE.buyMeACoffee}
              target="_blank"
              rel="noopener noreferrer"
              onClick={() => posthog?.capture('support_bmc_clicked', { drink, cups })}
              className="group inline-flex items-center gap-2 rounded-xl px-5 py-3 font-medium transition-colors"
              style={{ backgroundColor: COLOR.primary, color: COLOR.white, boxShadow: SHADOW.button }}
              onMouseEnter={(e) => { e.currentTarget.style.backgroundColor = '#055a84' }}
              onMouseLeave={(e) => { e.currentTarget.style.backgroundColor = COLOR.primary }}
            >
              <span>Buy {cups} {cupWord}</span>
              <ArrowIcon size={16} />
              <span className="sr-only"> (opens in a new tab)</span>
            </a>

            <a
              href={SITE.github}
              target="_blank"
              rel="noopener noreferrer"
              className="text-sm font-medium underline decoration-[#0671A4]/40 underline-offset-4 transition-opacity hover:opacity-75"
              style={{ color: COLOR.primary }}
            >
              Or star a repo on GitHub
            </a>
          </div>
        </div>

        <div className="flex justify-center lg:col-span-6">
          <InteractiveCup drink={drink} cups={cups} onPour={cycleCups} />
        </div>
      </div>
    </div>
  )
}
