import { useEffect, useRef, useState } from 'react'
import {
  AnimatePresence,
  motion,
  useMotionValue,
  useReducedMotion,
  useSpring,
  useTransform,
} from 'framer-motion'
import { ArrowIcon } from '../components/ui/icons'
import { SITE } from '../data/site'
import { posthog } from '../lib/analytics'
import { loadSimWasm, type SimWasm } from '../lib/simWasm'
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
    caption: 'cornell matcha club approved',
  },
}

const CUP_COUNTS = [1, 3, 5] as const

const COLS = 36
const LEFT_X = 68
const RIGHT_X = 224
const BOTTOM_Y = 286
const MAX_DROPS = 14
const FOAM_SPECKS = [0.16, 0.28, 0.41, 0.54, 0.67, 0.79, 0.88]

interface Drop {
  active: boolean
  x: number
  y: number
  vx: number
  vy: number
  r: number
}

function buildWavePath(xs: ArrayLike<number>, ys: ArrayLike<number>, closeBottom: boolean, foamThickness = 0): string {
  const n = xs.length
  let d = `M ${xs[0].toFixed(1)} ${ys[0].toFixed(1)}`
  for (let i = 0; i < n - 1; i++) {
    const mx = (xs[i] + xs[i + 1]) * 0.5
    const my = (ys[i] + ys[i + 1]) * 0.5
    d += ` Q ${xs[i].toFixed(1)} ${ys[i].toFixed(1)} ${mx.toFixed(1)} ${my.toFixed(1)}`
  }
  d += ` L ${xs[n - 1].toFixed(1)} ${ys[n - 1].toFixed(1)}`

  if (closeBottom) {
    return `${d} L ${RIGHT_X} ${BOTTOM_Y} L ${LEFT_X} ${BOTTOM_Y} Z`
  }

  // Closed ribbon following the exact wave contour for the crema / matcha foam crest.
  d += ` L ${xs[n - 1].toFixed(1)} ${(ys[n - 1] + foamThickness).toFixed(1)}`
  for (let i = n - 1; i > 0; i--) {
    const mx = (xs[i] + xs[i - 1]) * 0.5
    const my = (ys[i] + ys[i - 1]) * 0.5 + foamThickness
    d += ` Q ${xs[i].toFixed(1)} ${(ys[i] + foamThickness).toFixed(1)} ${mx.toFixed(1)} ${my.toFixed(1)}`
  }
  d += ` L ${xs[0].toFixed(1)} ${(ys[0] + foamThickness).toFixed(1)} Z`
  return d
}

function InteractiveCup({
  drink,
  cups,
  onClickCup,
}: {
  drink: Drink
  cups: number
  onClickCup: () => void
}) {
  const cardRef = useRef<HTMLButtonElement>(null)
  const svgRef = useRef<SVGSVGElement>(null)
  const backPathRef = useRef<SVGPathElement>(null)
  const frontPathRef = useRef<SVGPathElement>(null)
  const foamPathRef = useRef<SVGPathElement>(null)
  const dropRefs = useRef<(SVGCircleElement | null)[]>([])
  const speckRefs = useRef<(SVGCircleElement | null)[]>([])

  const reduceMotion = useReducedMotion()

  const mx = useMotionValue(0)
  const my = useMotionValue(0)
  const rotateX = useSpring(useTransform(my, [-0.5, 0.5], [10, -10]), { stiffness: 190, damping: 20 })
  const rotateY = useSpring(useTransform(mx, [-0.5, 0.5], [-12, 12]), { stiffness: 190, damping: 20 })
  const sheenX = useSpring(useTransform(mx, [-0.5, 0.5], [-16, 22]), { stiffness: 170, damping: 24 })
  const shadowX = useSpring(useTransform(mx, [-0.5, 0.5], [10, -10]), { stiffness: 180, damping: 24 })

  const palette = DRINKS[drink]
  const fillRatio = cups === 1 ? 0.52 : cups === 3 ? 0.72 : 0.87
  const targetSurfaceY = 266 - fillRatio * 136

  // Mutable physics state stored in refs for 60fps simulation with zero React re-renders.
  const simRef = useRef({
    baseY: targetSurfaceY,
    targetY: targetSurfaceY,
    h: new Float32Array(COLS),
    v: new Float32Array(COLS) as Float32Array<ArrayBufferLike>,
    backH: new Float32Array(COLS),
    pointer: { active: false, x: 146, y: 180, vx: 0, vy: 0 },
    drops: Array.from({ length: MAX_DROPS }, (): Drop => ({
      active: false, x: 146, y: 180, vx: 0, vy: 0, r: 3,
    })),
    speckOffset: new Float32Array(FOAM_SPECKS.length),
    tiltSlope: 0,
    targetTiltSlope: 0,
    gx: 0,
    gy: 1,
    lastTilt: null as number | null,
    lastPitch: null as number | null,
  })
  const orientationHandlerRef = useRef<((e: DeviceOrientationEvent) => void) | null>(null)

  const bindDeviceOrientation = () => {
    if (orientationHandlerRef.current || typeof window === 'undefined' || !('DeviceOrientationEvent' in window)) return
    const onOrientation = (e: DeviceOrientationEvent) => {
      if (e.gamma === null && e.beta === null) return
      const sim = simRef.current
      const gamma = e.gamma ?? 0
      const beta = e.beta ?? 0
      // Project device gamma/beta into screen-plane tilt (+tilt = right edge lowered) across portrait & landscape.
      const legacyOrientation = (window as Window & { orientation?: number }).orientation ?? 0
      const angle = (((window.screen?.orientation?.angle ?? legacyOrientation) % 360) + 360) % 360
      let tiltDeg = gamma
      let pitchDeg = beta
      if (angle === 90) {
        tiltDeg = -beta
        pitchDeg = gamma
      } else if (angle === 180) {
        tiltDeg = -gamma
        pitchDeg = -beta
      } else if (angle === 270) {
        tiltDeg = beta
        pitchDeg = -gamma
      }

      const tiltRad = (Math.max(-75, Math.min(75, tiltDeg)) * Math.PI) / 180
      sim.gx = Math.sin(tiltRad)
      sim.gy = Math.cos(tiltRad)
      // Exaggerated free-surface slope perpendicular to gravity (applied as restH = -t * tiltSlope in SVG +y-down).
      sim.targetTiltSlope = sim.gx * 76

      // Angular velocity from quick wrist tilts excites sloshing waves toward the lowered wall.
      if (sim.lastTilt !== null) {
        const dTilt = Math.max(-18, Math.min(18, tiltDeg - sim.lastTilt))
        const dPitch = sim.lastPitch !== null ? Math.max(-18, Math.min(18, pitchDeg - sim.lastPitch)) : 0
        if (Math.abs(dTilt) > 0.5 || Math.abs(dPitch) > 0.8) {
          for (let i = 0; i < COLS; i++) {
            const t = i / (COLS - 1) - 0.5
            sim.v[i] += -t * dTilt * 0.55 + Math.sin(i * 0.4) * dPitch * 0.14
          }
        }
      }
      sim.lastTilt = tiltDeg
      sim.lastPitch = pitchDeg
    }
    orientationHandlerRef.current = onOrientation
    window.addEventListener('deviceorientation', onOrientation, { passive: true })
  }

  // Auto-bind on devices that don't require an explicit iOS permission prompt, and clean up on unmount.
  useEffect(() => {
    if (!reduceMotion && typeof window !== 'undefined' && 'DeviceOrientationEvent' in window) {
      const DOE = DeviceOrientationEvent as typeof DeviceOrientationEvent & {
        requestPermission?: () => Promise<'granted' | 'denied'>
      }
      if (typeof DOE.requestPermission !== 'function') {
        bindDeviceOrientation()
      }
    }
    return () => {
      if (orientationHandlerRef.current) {
        window.removeEventListener('deviceorientation', orientationHandlerRef.current)
        orientationHandlerRef.current = null
      }
    }
  }, [reduceMotion])

  // Update target liquid level & give a gentle slosh whenever cup count or drink changes.
  useEffect(() => {
    const sim = simRef.current
    const delta = sim.targetY - targetSurfaceY
    sim.targetY = targetSurfaceY
    if (Math.abs(delta) > 1) {
      for (let i = 0; i < COLS; i++) {
        const t = i / (COLS - 1)
        sim.v[i] += Math.sin(t * Math.PI) * (delta > 0 ? -3.4 : 2.6)
      }
    }
  }, [targetSurfaceY])

  useEffect(() => {
    const sim = simRef.current
    // Swirl ripple when switching coffee <-> matcha.
    for (let i = 0; i < COLS; i++) {
      sim.v[i] += Math.sin((i / (COLS - 1)) * Math.PI * 2) * 2.4
    }
  }, [drink])

  useEffect(() => {
    const xs = Array.from({ length: COLS }, (_, i) => LEFT_X + (i / (COLS - 1)) * (RIGHT_X - LEFT_X))
    const frontYs = new Array<number>(COLS)
    const backYs = new Array<number>(COLS)

    const renderStatic = () => {
      const y = simRef.current.targetY
      for (let i = 0; i < COLS; i++) {
        frontYs[i] = y + Math.sin(i * 0.35) * 2
        backYs[i] = y + 4 - Math.sin(i * 0.35) * 2
      }
      frontPathRef.current?.setAttribute('d', buildWavePath(xs, frontYs, true))
      foamPathRef.current?.setAttribute('d', buildWavePath(xs, frontYs, false, 7))
      backPathRef.current?.setAttribute('d', buildWavePath(xs, backYs, true))
    }

    if (reduceMotion) {
      renderStatic()
      return
    }

    let raf = 0
    let tick = 0
    let lastScrollY = window.scrollY
    let wasmSim: SimWasm | null = null
    let cancelled = false
    const leftD = new Float32Array(COLS)
    const rightD = new Float32Array(COLS)

    void loadSimWasm().then((mod) => {
      if (cancelled || !mod) return
      mod.liquidReset()
      // Sync any initial velocities into WASM linear memory so all impulses write directly to Rust.
      mod.v.set(simRef.current.v)
      simRef.current.v = mod.v
      wasmSim = mod
    })

    const onWindowScroll = () => {
      const sy = window.scrollY
      const dy = sy - lastScrollY
      lastScrollY = sy
      if (Math.abs(dy) < 0.5) return
      if (wasmSim) {
        wasmSim.liquidScrollKick(dy)
        return
      }
      const sim = simRef.current
      const clamped = Math.max(-24, Math.min(24, dy))
      for (let i = 0; i < COLS; i++) {
        const t = i / (COLS - 1) - 0.5
        const bell = Math.cos(t * Math.PI)
        sim.v[i] += clamped * 0.14 * (bell - 0.64) - t * clamped * 0.22
      }
    }
    window.addEventListener('scroll', onWindowScroll, { passive: true })

    const step = () => {
      tick += 0.045
      const sim = simRef.current
      const { h, v, backH, pointer, drops, speckOffset } = sim

      // Ease overall liquid level and gravity tilt smoothly.
      sim.baseY += (sim.targetY - sim.baseY) * 0.09
      sim.tiltSlope += (sim.targetTiltSlope - sim.tiltSlope) * 0.14

      let activeFrontYs: ArrayLike<number> = frontYs
      let activeBackYs: ArrayLike<number> = backYs

      if (wasmSim) {
        wasmSim.liquidStep(
          tick,
          sim.baseY,
          sim.tiltSlope,
          pointer.active ? 1 : 0,
          pointer.x,
          pointer.y,
          pointer.vx,
        )
        if (pointer.active) {
          pointer.vx *= 0.82
          pointer.vy *= 0.82
        }
        activeFrontYs = wasmSim.frontYs
        activeBackYs = wasmSim.backYs
      } else {
        // Subtle living ambient micro-swell.
        const ambientEdge = Math.sin(tick * 1.15) * 0.08
        v[0] += ambientEdge
        v[COLS - 1] -= ambientEdge * 0.8

        // Cursor repulsion field: liquid parts & ducks away from the cursor, plus horizontal wake!
        if (pointer.active) {
          const px = pointer.x
          const py = pointer.y
          const surfaceDistY = Math.abs(py - sim.baseY)
          const verticalReach = Math.max(0, 1 - surfaceDistY / 115)

          if (verticalReach > 0) {
            for (let i = 0; i < COLS; i++) {
              const dx = xs[i] - px
              const distSq = dx * dx
              const sigma = 26
              const core = Math.exp(-distSq / (2 * sigma * sigma))
              const rim = Math.exp(-Math.pow(Math.abs(dx) - 34, 2) / (2 * 16 * 16))
              const repelDown = core * 3.8 * verticalReach
              const rimLift = -rim * 0.85 * verticalReach
              const wake = core * Math.max(-3.5, Math.min(3.5, pointer.vx * 0.14)) * (dx >= 0 ? -1 : 1)
              v[i] += repelDown + rimLift + wake
            }
          }
          pointer.vx *= 0.82
          pointer.vy *= 0.82
        }

        // 1D coupled spring-mass surface integration.
        const stiffness = 0.028
        const damping = 0.945
        for (let i = 0; i < COLS; i++) {
          const restH = -(i / (COLS - 1) - 0.5) * sim.tiltSlope
          const force = -stiffness * (h[i] - restH)
          v[i] = (v[i] + force) * damping
          h[i] += v[i]
          if (h[i] > 58) { h[i] = 58; v[i] *= -0.3 }
          if (h[i] < -54) { h[i] = -54; v[i] *= -0.3 }
        }

        // Neighbor wave propagation (4 sub-passes).
        const spread = 0.24
        for (let pass = 0; pass < 4; pass++) {
          for (let i = 0; i < COLS; i++) {
            if (i > 0) {
              leftD[i] = spread * (h[i] - h[i - 1])
              v[i - 1] += leftD[i]
            }
            if (i < COLS - 1) {
              rightD[i] = spread * (h[i] - h[i + 1])
              v[i + 1] += rightD[i]
            }
          }
          for (let i = 0; i < COLS; i++) {
            if (i > 0) h[i - 1] += leftD[i] * 0.5
            if (i < COLS - 1) h[i + 1] += rightD[i] * 0.5
          }
        }

        // Lagged back-wave layer for 3D liquid depth.
        for (let i = 0; i < COLS; i++) {
          const mirror = h[COLS - 1 - i] * 0.45 + h[i] * 0.25 + Math.sin(tick * 1.4 + i * 0.35) * 2.2
          backH[i] += (mirror - backH[i]) * 0.14
          frontYs[i] = sim.baseY + h[i]
          backYs[i] = sim.baseY + 4 + backH[i]
        }
      }

      frontPathRef.current?.setAttribute('d', buildWavePath(xs, activeFrontYs, true))
      foamPathRef.current?.setAttribute('d', buildWavePath(xs, activeFrontYs, false, 7.5))
      backPathRef.current?.setAttribute('d', buildWavePath(xs, activeBackYs, true))

      // Update floating foam specks riding the wave + repelled by cursor.
      for (let s = 0; s < FOAM_SPECKS.length; s++) {
        const el = speckRefs.current[s]
        if (!el) continue
        const homeX = LEFT_X + 12 + FOAM_SPECKS[s] * (RIGHT_X - LEFT_X - 24)
        if (pointer.active) {
          const dx = homeX + speckOffset[s] - pointer.x
          if (Math.abs(dx) < 42) {
            speckOffset[s] += (dx >= 0 ? 1 : -1) * (42 - Math.abs(dx)) * 0.08
          }
        }
        speckOffset[s] *= 0.93
        const sx = Math.max(LEFT_X + 12, Math.min(RIGHT_X - 12, homeX + speckOffset[s]))
        const colF = ((sx - LEFT_X) / (RIGHT_X - LEFT_X)) * (COLS - 1)
        const c0 = Math.max(0, Math.min(COLS - 1, Math.floor(colF)))
        const sy = activeFrontYs[c0] + 4 + Math.sin(tick * 2 + s) * 1.2
        el.setAttribute('cx', sx.toFixed(1))
        el.setAttribute('cy', sy.toFixed(1))
      }

      // Update gravity-simulated splash droplets; landing creates secondary surface ripples!
      for (let d = 0; d < MAX_DROPS; d++) {
        const drop = drops[d]
        const el = dropRefs.current[d]
        if (!el) continue
        if (!drop.active) {
          el.setAttribute('opacity', '0')
          continue
        }
        drop.vx += sim.gx * 0.22
        drop.vy += Math.max(0.12, sim.gy * 0.28)
        drop.x += drop.vx
        drop.y += drop.vy
        if (drop.x < LEFT_X + 10) { drop.x = LEFT_X + 10; drop.vx *= -0.6 }
        if (drop.x > RIGHT_X - 10) { drop.x = RIGHT_X - 10; drop.vx *= -0.6 }

        const colIdx = Math.max(0, Math.min(COLS - 1, Math.round(((drop.x - LEFT_X) / (RIGHT_X - LEFT_X)) * (COLS - 1))))
        if (drop.vy > 0 && drop.y >= activeFrontYs[colIdx] + 2) {
          drop.active = false
          v[colIdx] += Math.min(6, drop.vy * 0.75)
          if (colIdx > 0) v[colIdx - 1] += drop.vy * 0.35
          if (colIdx < COLS - 1) v[colIdx + 1] += drop.vy * 0.35
          el.setAttribute('opacity', '0')
        } else {
          el.setAttribute('cx', drop.x.toFixed(1))
          el.setAttribute('cy', drop.y.toFixed(1))
          el.setAttribute('r', drop.r.toFixed(1))
          el.setAttribute('opacity', '0.9')
        }
      }

      raf = requestAnimationFrame(step)
    }

    const onVisibility = () => {
      if (document.hidden) {
        cancelAnimationFrame(raf)
        raf = 0
      } else if (!raf) {
        raf = requestAnimationFrame(step)
      }
    }
    document.addEventListener('visibilitychange', onVisibility)

    raf = requestAnimationFrame(step)
    return () => {
      cancelled = true
      cancelAnimationFrame(raf)
      document.removeEventListener('visibilitychange', onVisibility)
      window.removeEventListener('scroll', onWindowScroll)
    }
  }, [reduceMotion])

  const projectToSvg = (clientX: number, clientY: number) => {
    const svg = svgRef.current
    if (!svg) return null
    const rect = svg.getBoundingClientRect()
    return {
      x: ((clientX - rect.left) / rect.width) * 320,
      y: ((clientY - rect.top) / rect.height) * 320,
    }
  }

  const handleMove = (e: React.PointerEvent<HTMLButtonElement>) => {
    if (reduceMotion) return
    const rect = cardRef.current?.getBoundingClientRect()
    if (rect) {
      mx.set((e.clientX - rect.left) / rect.width - 0.5)
      my.set((e.clientY - rect.top) / rect.height - 0.5)
    }
    const pt = projectToSvg(e.clientX, e.clientY)
    if (!pt) return
    const p = simRef.current.pointer
    if (p.active) {
      p.vx = pt.x - p.x
      p.vy = pt.y - p.y
    }
    p.x = pt.x
    p.y = pt.y
    p.active = true
  }

  const handleLeave = () => {
    mx.set(0)
    my.set(0)
    simRef.current.pointer.active = false
  }

  const handleClick = (e: React.MouseEvent<HTMLButtonElement>) => {
    if (!orientationHandlerRef.current && typeof window !== 'undefined' && 'DeviceOrientationEvent' in window) {
      const DOE = DeviceOrientationEvent as typeof DeviceOrientationEvent & {
        requestPermission?: () => Promise<'granted' | 'denied'>
      }
      if (typeof DOE.requestPermission === 'function') {
        DOE.requestPermission().then((res) => {
          if (res === 'granted') bindDeviceOrientation()
        }).catch(() => {})
      } else {
        bindDeviceOrientation()
      }
    }
    const pt = projectToSvg(e.clientX, e.clientY)
    if (!reduceMotion && pt) {
      const sim = simRef.current
      const clampedX = Math.max(LEFT_X + 14, Math.min(RIGHT_X - 14, pt.x))
      const centerCol = Math.round(((clampedX - LEFT_X) / (RIGHT_X - LEFT_X)) * (COLS - 1))

      // Shockwave crater at click point + upward collar around it.
      for (let i = 0; i < COLS; i++) {
        const dist = Math.abs(i - centerCol)
        if (dist <= 3) sim.v[i] += (4 - dist) * 5.2
        else if (dist <= 7) sim.v[i] -= (8 - dist) * 1.9
      }

      // Launch physics-simulated splash droplets from the impact spot.
      let spawned = 0
      for (let d = 0; d < MAX_DROPS && spawned < 8; d++) {
        const drop = sim.drops[d]
        if (drop.active) continue
        const spreadAngle = (spawned / 7 - 0.5) * 2.1 + (Math.random() - 0.5) * 0.35
        drop.active = true
        drop.x = clampedX + (Math.random() - 0.5) * 16
        drop.y = sim.baseY + sim.h[centerCol] - 2
        drop.vx = spreadAngle * (2.2 + Math.random() * 1.8)
        drop.vy = -(4.6 + Math.random() * 3.4)
        drop.r = 2.2 + Math.random() * 2.4
        spawned++
      }
    }
    onClickCup()
  }

  return (
    <div className="flex flex-col items-center">
      <motion.button
        ref={cardRef}
        type="button"
        onClick={handleClick}
        onPointerMove={handleMove}
        onPointerLeave={handleLeave}
        aria-label={`Splash ${palette.label}`}
        className="group relative cursor-pointer select-none focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[#0671A4]"
        style={{
          perspective: 960,
          rotateX: reduceMotion ? 0 : rotateX,
          rotateY: reduceMotion ? 0 : rotateY,
          transformStyle: 'preserve-3d',
          touchAction: 'pan-y',
        }}
        whileHover={reduceMotion ? undefined : { scale: 1.02 }}
        whileTap={reduceMotion ? undefined : { scale: 0.975 }}
        transition={{ type: 'spring', stiffness: 320, damping: 22 }}
      >
        <svg
          ref={svgRef}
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
            <clipPath id="cup-splash-zone">
              <path d="M52 24 L240 24 L202 254 C200 266 190 274 176 274 L116 274 C102 274 92 266 90 254 Z" />
            </clipPath>
            <clipPath id="cup-body-clip">
              <path d="M68 110 L224 110 L209 258 C207 273 194 282 178 282 L114 282 C98 282 85 273 83 258 Z" />
            </clipPath>
            <linearGradient id="cup-liquid" x1="0" y1="0" x2="0" y2="1">
              <motion.stop
                offset="0%"
                animate={{ stopColor: palette.liquidTop }}
                transition={{ duration: 0.5, ease: 'easeInOut' }}
              />
              <motion.stop
                offset="48%"
                animate={{ stopColor: palette.liquidMid }}
                transition={{ duration: 0.5, ease: 'easeInOut' }}
              />
              <motion.stop
                offset="100%"
                animate={{ stopColor: palette.liquidDeep }}
                transition={{ duration: 0.5, ease: 'easeInOut' }}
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

          {/* Coupled spring-column wave liquid inside the mug */}
          <g clipPath="url(#cup-interior)">
            <motion.path
              ref={backPathRef}
              animate={{ fill: palette.backWave }}
              transition={{ duration: 0.5, ease: 'easeInOut' }}
              opacity="0.52"
            />
            <path ref={frontPathRef} fill="url(#cup-liquid)" />
            <motion.path
              ref={foamPathRef}
              animate={{ fill: palette.foam }}
              transition={{ duration: 0.5, ease: 'easeInOut' }}
              opacity="0.9"
            />
            {FOAM_SPECKS.map((_, i) => (
              <motion.circle
                key={`speck-${i}`}
                ref={(el) => { speckRefs.current[i] = el }}
                r={i % 2 === 0 ? 2.4 : 1.7}
                animate={{ fill: palette.foam }}
                transition={{ duration: 0.5, ease: 'easeInOut' }}
                opacity="0.72"
              />
            ))}
          </g>

          {/* Splash droplets that arc above the rim and fall back into the liquid */}
          <g clipPath="url(#cup-splash-zone)" pointerEvents="none">
            {Array.from({ length: MAX_DROPS }, (_, i) => (
              <motion.circle
                key={`drop-${i}`}
                ref={(el) => { dropRefs.current[i] = el }}
                r="3"
                opacity="0"
                animate={{ fill: i % 3 === 0 ? palette.foam : palette.liquidTop }}
                transition={{ duration: 0.5, ease: 'easeInOut' }}
              />
            ))}
          </g>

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
            transition={{ duration: 0.5, ease: 'easeInOut' }}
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

function initialCupsFromUrl(): number {
  if (typeof window === 'undefined') return 1
  const raw = Number(new URLSearchParams(window.location.search).get('cups'))
  return CUP_COUNTS.includes(raw as (typeof CUP_COUNTS)[number]) ? raw : 1
}

export function SupportPage() {
  const [drink, setDrink] = useState<Drink>('coffee')
  const [cups, setCups] = useState<number>(initialCupsFromUrl)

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
    <div className="mx-auto flex min-h-[calc(100svh-10rem)] max-w-7xl flex-col justify-center px-6 pb-8 pt-6 lg:py-0">
      <div className="grid grid-cols-1 items-center gap-10 lg:grid-cols-12 lg:gap-16">
        <div className="lg:col-span-6">
          <a
            href="/"
            className="group inline-flex min-h-[36px] items-center gap-1.5 py-1.5 text-sm font-medium transition-colors hover:text-primary"
            style={{ color: COLOR.body }}
          >
            <ArrowIcon direction="left" size={14} />
            <span>Home</span>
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
          <div className="mt-7 grid grid-cols-2 gap-3 sm:flex sm:flex-wrap sm:items-center">
            <div
              className="grid grid-cols-2 rounded-xl p-1 sm:inline-flex"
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
                    className="cursor-pointer rounded-lg px-2.5 py-1.5 text-center text-sm font-medium capitalize transition-colors sm:min-w-[82px] sm:px-3.5"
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
              className="grid grid-cols-3 items-center gap-1 rounded-xl p-1 sm:inline-flex sm:gap-1.5"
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
                    className="cursor-pointer rounded-lg px-2 py-1.5 text-center text-sm font-medium transition-colors sm:px-3"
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

          <div className="mt-4 grid grid-cols-2 gap-3 sm:mt-7 sm:flex sm:flex-wrap sm:items-center">
            <a
              href={SITE.buyMeACoffee}
              target="_blank"
              rel="noopener noreferrer"
              onClick={() => posthog?.capture('support_bmc_clicked', { drink, cups })}
              className="group inline-flex items-center justify-center gap-1.5 rounded-xl border border-transparent px-3 py-3 text-sm font-medium whitespace-nowrap tabular-nums transition-colors sm:min-w-[186px] sm:gap-2 sm:px-5 sm:text-base"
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
              onClick={() => posthog?.capture('support_github_clicked')}
              className="group inline-flex items-center justify-center gap-1.5 rounded-xl border border-primary/25 bg-white/60 px-3 py-3 text-sm font-medium whitespace-nowrap text-primary transition-all duration-200 hover:border-primary/45 hover:bg-white/85 sm:min-w-[186px] sm:gap-2 sm:px-5 sm:text-base"
            >
              <svg
                width="16"
                height="16"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="round"
                strokeLinejoin="round"
                className="shrink-0 transition-transform duration-200 group-hover:scale-110 group-hover:fill-primary/20"
                aria-hidden="true"
              >
                <polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2" />
              </svg>
              <span>Star on GitHub</span>
              <span className="sr-only"> (opens in a new tab)</span>
            </a>
          </div>
        </div>

        <div className="flex justify-center lg:col-span-6">
          <InteractiveCup drink={drink} cups={cups} onClickCup={cycleCups} />
        </div>
      </div>
    </div>
  )
}
