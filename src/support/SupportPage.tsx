import { useEffect, useRef, useState } from 'react'
import {
  AnimatePresence,
  motion,
  useMotionValue,
  useReducedMotion,
  useSpring,
  useTransform,
  useVelocity,
} from 'framer-motion'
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
  backWave: string
  foam: string
  steam: string
  caption: string
}> = {
  coffee: {
    label: 'coffee',
    plural: 'coffees',
    liquidTop: '#9E6E4E',
    liquidMid: '#704830',
    liquidDeep: '#482B1B',
    backWave: '#B48464',
    foam: '#EFE2D1',
    steam: 'rgba(6, 113, 164, 0.28)',
    caption: '',
  },
  matcha: {
    label: 'matcha',
    plural: 'matchas',
    liquidTop: '#99C270',
    liquidMid: '#70A347',
    liquidDeep: '#4A752B',
    backWave: '#B5D793',
    foam: '#E6F0D8',
    steam: 'rgba(6, 113, 164, 0.28)',
    caption: 'cornell matcha club approved',
  },
}

const CUP_COUNTS = [1, 3, 5] as const

// Seamless 180px-period wave paths (tiled across x = -40..500) for continuous liquid motion.
const FRONT_WAVE_PATH =
  'M -40 10 Q 5 0 50 10 T 140 10 T 230 10 T 320 10 T 410 10 T 500 10 L 500 220 L -40 220 Z'
const FRONT_FOAM_PATH =
  'M -40 10 Q 5 0 50 10 T 140 10 T 230 10 T 320 10 T 410 10 T 500 10 L 500 22 Q 455 32 410 22 T 320 22 T 230 22 T 140 22 T 50 22 T -40 22 Z'
const BACK_WAVE_PATH =
  'M -40 14 Q 5 23 50 14 T 140 14 T 230 14 T 320 14 T 410 14 T 500 14 L 500 220 L -40 220 Z'

function InteractiveCup({
  drink,
  cups,
  pourKey,
  onPour,
}: {
  drink: Drink
  cups: number
  pourKey: number
  onPour: () => void
}) {
  const cardRef = useRef<HTMLButtonElement>(null)
  const reduceMotion = useReducedMotion()

  const mx = useMotionValue(0)
  const my = useMotionValue(0)
  const mxVelocity = useVelocity(mx)

  // Smooth 3D ceramic tilt.
  const rotateX = useSpring(useTransform(my, [-0.5, 0.5], [11, -11]), { stiffness: 190, damping: 20 })
  const rotateY = useSpring(useTransform(mx, [-0.5, 0.5], [-13, 13]), { stiffness: 190, damping: 20 })

  // Liquid slosh reacts to both cursor position and sweep velocity.
  const rawSlosh = useTransform([mx, mxVelocity], ([x, v]: number[]) => {
    const clampedV = Math.max(-1.6, Math.min(1.6, v * 0.35))
    return Math.max(-14, Math.min(14, x * 11 + clampedV * 7))
  })
  const slosh = useSpring(rawSlosh, { stiffness: 115, damping: 11, mass: 0.7 })

  // Subtle dynamic ceramic sheen + shifting floor shadow synced to pointer.
  const sheenX = useSpring(useTransform(mx, [-0.5, 0.5], [-16, 22]), { stiffness: 170, damping: 24 })
  const shadowX = useSpring(useTransform(mx, [-0.5, 0.5], [10, -10]), { stiffness: 180, damping: 24 })

  const palette = DRINKS[drink]
  const fillRatio = cups === 1 ? 0.52 : cups === 3 ? 0.74 : 0.91
  const liquidY = 266 - fillRatio * 140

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

  return (
    <div className="flex flex-col items-center">
      <motion.button
        ref={cardRef}
        type="button"
        onClick={onPour}
        onPointerMove={handleMove}
        onPointerLeave={handleLeave}
        aria-label={`Pour ${palette.label}`}
        className="group relative cursor-pointer select-none focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[#0671A4]"
        style={{
          perspective: 960,
          rotateX: reduceMotion ? 0 : rotateX,
          rotateY: reduceMotion ? 0 : rotateY,
          transformStyle: 'preserve-3d',
        }}
        whileHover={reduceMotion ? undefined : { scale: 1.025 }}
        whileTap={reduceMotion ? undefined : { scale: 0.97 }}
        transition={{ type: 'spring', stiffness: 320, damping: 22 }}
      >
        <svg
          width="340"
          height="330"
          viewBox="0 0 320 320"
          fill="none"
          className="h-auto w-[260px] sm:w-[310px] lg:w-[350px]"
          aria-hidden="true"
        >
          <defs>
            <clipPath id="cup-interior">
              <path d="M76 116 L216 116 L202 254 C200 266 190 274 176 274 L116 274 C102 274 92 266 90 254 Z" />
            </clipPath>
            <clipPath id="cup-body-clip">
              <path d="M68 110 L224 110 L209 258 C207 273 194 282 178 282 L114 282 C98 282 85 273 83 258 Z" />
            </clipPath>
            <linearGradient id="cup-liquid" x1="0" y1="0" x2="0" y2="1">
              <motion.stop
                offset="0%"
                animate={{ stopColor: palette.liquidTop }}
                transition={{ duration: 0.55, ease: 'easeInOut' }}
              />
              <motion.stop
                offset="48%"
                animate={{ stopColor: palette.liquidMid }}
                transition={{ duration: 0.55, ease: 'easeInOut' }}
              />
              <motion.stop
                offset="100%"
                animate={{ stopColor: palette.liquidDeep }}
                transition={{ duration: 0.55, ease: 'easeInOut' }}
              />
            </linearGradient>
            <linearGradient id="cup-sheen" x1="0" y1="0" x2="1" y2="0">
              <stop offset="0%" stopColor="rgba(255,255,255,0)" />
              <stop offset="50%" stopColor="rgba(255,255,255,0.55)" />
              <stop offset="100%" stopColor="rgba(255,255,255,0)" />
            </linearGradient>
            <radialGradient id="cup-shadow" cx="50%" cy="50%" r="50%">
              <stop offset="0%" stopColor="rgba(6, 113, 164, 0.22)" />
              <stop offset="100%" stopColor="rgba(6, 113, 164, 0)" />
            </radialGradient>
          </defs>

          {/* Soft shifting floor shadow */}
          <motion.ellipse
            cx="148"
            cy="294"
            rx="84"
            ry="13"
            fill="url(#cup-shadow)"
            style={{ x: reduceMotion ? 0 : shadowX }}
          />

          {/* Organic swaying steam wisps */}
          {!reduceMotion && [
            { x: 116, delay: 0, drift: 5 },
            { x: 146, delay: 0.7, drift: -6 },
            { x: 176, delay: 1.4, drift: 4 },
          ].map(({ x, delay, drift }) => (
            <motion.path
              key={x}
              d={`M ${x} 96 C ${x - 10} 78 ${x + 10} 62 ${x - 4} 42 C ${x - 10} 32 ${x + 4} 22 ${x} 16`}
              stroke={palette.steam}
              strokeWidth="3.5"
              strokeLinecap="round"
              fill="none"
              initial={{ opacity: 0, y: 12, x: 0 }}
              animate={{
                opacity: [0, 0.75, 0.5, 0],
                y: [6, -8, -18, -28],
                x: [0, drift, -drift * 0.5, drift * 0.4],
              }}
              transition={{
                duration: 3.1,
                repeat: Infinity,
                delay,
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

          {/* Liquid interior: continuous dual-layer waves + velocity slosh + pour ripple */}
          <g clipPath="url(#cup-interior)">
            <motion.g
              animate={{ y: liquidY }}
              transition={{ type: 'spring', stiffness: 95, damping: 14, mass: 0.9 }}
              style={{
                rotate: reduceMotion ? 0 : slosh,
                originX: '146px',
                originY: '8px',
              }}
            >
              {/* Back translucent wave drifting right-to-left */}
              <motion.path
                d={BACK_WAVE_PATH}
                animate={{
                  fill: palette.backWave,
                  x: reduceMotion ? 0 : [0, -180],
                }}
                transition={{
                  fill: { duration: 0.55, ease: 'easeInOut' },
                  x: { duration: 4.8, repeat: Infinity, ease: 'linear' },
                }}
                opacity="0.52"
              />

              {/* Front rich wave + crema/foam drifting left-to-right */}
              <motion.g
                animate={{ x: reduceMotion ? 0 : [-180, 0] }}
                transition={{ duration: 3.4, repeat: Infinity, ease: 'linear' }}
              >
                <path d={FRONT_WAVE_PATH} fill="url(#cup-liquid)" />
                <motion.path
                  d={FRONT_FOAM_PATH}
                  animate={{ fill: palette.foam }}
                  transition={{ duration: 0.55, ease: 'easeInOut' }}
                  opacity="0.92"
                />
              </motion.g>
            </motion.g>

            {/* Subtle expanding surface ripple when pouring */}
            <AnimatePresence>
              {!reduceMotion && pourKey > 0 && (
                <motion.ellipse
                  key={`ripple-${pourKey}`}
                  cx="146"
                  cy={liquidY + 12}
                  rx="14"
                  ry="4"
                  stroke={palette.foam}
                  strokeWidth="2.2"
                  fill="none"
                  initial={{ scaleX: 0.4, scaleY: 0.5, opacity: 0.85 }}
                  animate={{ scaleX: 3.6, scaleY: 1.5, opacity: 0 }}
                  exit={{ opacity: 0 }}
                  transition={{ duration: 0.65, ease: 'easeOut' }}
                  style={{ originX: '146px', originY: `${liquidY + 12}px` }}
                />
              )}
            </AnimatePresence>
          </g>

          {/* Silky pour stream briefly entering from above the rim */}
          <AnimatePresence>
            {!reduceMotion && pourKey > 0 && (
              <motion.path
                key={`stream-${pourKey}`}
                d={`M 146 68 L 146 ${liquidY + 14}`}
                stroke={palette.liquidTop}
                strokeWidth="7"
                strokeLinecap="round"
                initial={{ pathLength: 0, opacity: 0.85 }}
                animate={{ pathLength: [0, 1, 1], opacity: [0.85, 0.85, 0] }}
                exit={{ opacity: 0 }}
                transition={{ duration: 0.48, ease: 'easeInOut' }}
              />
            )}
          </AnimatePresence>

          {/* Pointer-reactive ceramic specular sheen */}
          <g clipPath="url(#cup-body-clip)" pointerEvents="none">
            <motion.rect
              x="92"
              y="108"
              width="48"
              height="180"
              fill="url(#cup-sheen)"
              style={{ x: reduceMotion ? 0 : sheenX }}
              opacity="0.55"
            />
          </g>

          {/* Subtle glass highlight on mug edge */}
          <path
            d="M84 128 L94 252"
            stroke="rgba(255, 255, 255, 0.72)"
            strokeWidth="4.5"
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
          <motion.ellipse
            cx="146"
            cy="110"
            rx="68"
            ry="6"
            animate={{ fill: palette.foam }}
            transition={{ duration: 0.55, ease: 'easeInOut' }}
            opacity="0.55"
          />
        </svg>
      </motion.button>

      <div className="mt-1.5 flex h-5 items-center justify-center">
        <AnimatePresence mode="wait">
          {palette.caption && (
            <motion.p
              key={palette.caption}
              initial={{ opacity: 0, y: 4 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -4 }}
              transition={{ duration: 0.25, ease: 'easeOut' }}
              className="text-xs font-medium tracking-wide"
              style={{ color: PRIMARY.a75 }}
            >
              {palette.caption}
            </motion.p>
          )}
        </AnimatePresence>
      </div>
    </div>
  )
}

export function SupportPage() {
  const [drink, setDrink] = useState<Drink>('coffee')
  const [cups, setCups] = useState<number>(1)
  const [pourKey, setPourKey] = useState<number>(0)

  useEffect(() => {
    posthog?.capture('support_page_viewed')
  }, [])

  const selectCups = (count: number) => {
    setCups(count)
    setPourKey((k) => k + 1)
  }

  const cycleCups = () => {
    setCups((current) => {
      const idx = CUP_COUNTS.indexOf(current as (typeof CUP_COUNTS)[number])
      return CUP_COUNTS[(idx + 1) % CUP_COUNTS.length]
    })
    setPourKey((k) => k + 1)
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
                    onClick={() => selectCups(count)}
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
          <InteractiveCup drink={drink} cups={cups} pourKey={pourKey} onPour={cycleCups} />
        </div>
      </div>
    </div>
  )
}
