import { useCallback, useEffect, useRef, type PointerEvent as ReactPointerEvent } from 'react'
import { motion, useAnimation, useMotionValue, useReducedMotion, type PanInfo } from 'framer-motion'
import type { PhotoCard } from '../../data/aboutCards'
import { playWhoosh } from '../../lib/arcadeAudio'
import { getActiveRunTicket, startArcadeRun } from '../../lib/arcadeScores'
import { clamp } from '../../lib/math'
import { PRIMARY } from '../../lib/theme'

const COARSE_POINTER = typeof window !== 'undefined' && window.matchMedia('(pointer: coarse)').matches
/** Below this release speed the card springs back instead of flying off. */
const THROW_SPEED_FLOOR = 300

/** Quadratic air drag coefficient (1/px). */
const DRAG_COEFF = 0.00038
/** Magnus lift coefficient coupling spin and velocity (1/rad). */
const MAGNUS_COEFF = 0.055
/** Rotational air damping rate (1/s). */
const ANGULAR_DRAG = 0.75
/** Cap angular velocity (rad/s) so extreme trackpad spikes stay readable and arc cleanly off-screen. */
const MAX_OMEGA = 22
const SIM_DT = 1 / 120
const MAX_FLIGHT_TIME = 1.4
const KEYFRAME_COUNT = 28

interface ThrowSample {
  lastTime: number
  lastVx: number
  lastVy: number
  peakSpeed: number
  peakAcceleration: number
}

interface GrabLever {
  rx: number
  ry: number
  width: number
  height: number
  captured: boolean
}

interface TrajectoryPlan {
  speed: number
  duration: number
  times: number[]
  x: number[]
  y: number[]
  rotate: number[]
  rotateX: number[]
  rotateY: number[]
}

function emptySample(): ThrowSample {
  return { lastTime: performance.now(), lastVx: 0, lastVy: 0, peakSpeed: 0, peakAcceleration: 0 }
}

function emptyGrab(): GrabLever {
  return { rx: 0, ry: 0, width: 0, height: 0, captured: false }
}

function pointerClientCoords(event: MouseEvent | TouchEvent | PointerEvent): { x: number; y: number } | null {
  if ('clientX' in event && typeof event.clientX === 'number') {
    return { x: event.clientX, y: event.clientY }
  }
  if ('touches' in event && event.touches.length > 0) {
    return { x: event.touches[0].clientX, y: event.touches[0].clientY }
  }
  return null
}

/**
 * Integrates a 2D rigid-body throw with grab-point torque, quadratic air drag,
 * Magnus lift (a = -cd * |v| * v + cm * (omega x v)), and subtle 3D banking.
 */
function simulateThrow(
  info: PanInfo,
  sample: ThrowSample,
  grab: GrabLever,
  rect: DOMRect | undefined,
  startX: number,
  startY: number,
  baseRotation: number,
): TrajectoryPlan {
  const rawVx = info.velocity.x
  const rawVy = info.velocity.y
  const speed = Math.hypot(rawVx, rawVy)

  if (speed <= THROW_SPEED_FLOOR) {
    return { speed, duration: 0, times: [0], x: [startX], y: [startY], rotate: [baseRotation], rotateX: [0], rotateY: [0] }
  }

  const releaseForce = clamp((speed - THROW_SPEED_FLOOR) / 1800, 0, 1)
  const peakForce = clamp((sample.peakSpeed - THROW_SPEED_FLOOR) / 2600, 0, 1)
  const accelerationForce = clamp((sample.peakAcceleration - 1800) / 22000, 0, 1)
  const throwForce = Math.pow(
    clamp(releaseForce * 0.45 + peakForce * 0.3 + accelerationForce * 0.25, 0, 1),
    0.72,
  )

  const dirX = rawVx / speed
  const dirY = rawVy / speed
  const width = grab.width || rect?.width || 400
  const height = grab.height || rect?.height || 420
  const centerX = rect ? rect.left + rect.width / 2 : window.innerWidth / 2
  const centerY = rect ? rect.top + rect.height / 2 : window.innerHeight / 2
  const cardRadius = Math.hypot(width, height) * 0.5
  const exitMargin = cardRadius + 64

  const exitX = dirX > 0 ? (window.innerWidth + exitMargin - centerX) / dirX : dirX < 0 ? (-exitMargin - centerX) / dirX : Infinity
  const exitY = dirY > 0 ? (window.innerHeight + exitMargin - centerY) / dirY : dirY < 0 ? (-exitMargin - centerY) / dirY : Infinity
  const clearDistance = Number.isFinite(Math.min(exitX, exitY))
    ? clamp(Math.min(exitX, exitY), cardRadius * 1.6, 3600)
    : clamp(Math.hypot(window.innerWidth, window.innerHeight) * 0.72, 680, 1300)

  // Guarantee enough launch speed to clear the viewport under quadratic drag within ~1.0s.
  const minClearSpeed = (Math.exp(DRAG_COEFF * clearDistance) - 1) / (DRAG_COEFF * 1.0)

  const speedFloor = 1200
  const speedCeiling = 45000
  const speedRange = Math.log(clamp(speed, speedFloor, speedCeiling) / speedFloor) / Math.log(speedCeiling / speedFloor)
  const desiredSpeed = 1250 + throwForce * 1150 + Math.pow(speedRange, 0.6) * 1800
  const launchSpeed = Math.max(desiredSpeed, minClearSpeed)

  let vx = dirX * launchSpeed
  let vy = dirY * launchSpeed

  // Uniform rectangular lamina moment of inertia (unit mass): I = (w^2 + h^2) / 12.
  const inertia = (width * width + height * height) / 12
  // 2D cross product r x v in screen coords (+x right, +y down -> +z clockwise, matching CSS rotate).
  const torque = grab.rx * vy - grab.ry * vx
  let omega = clamp(torque / inertia, -MAX_OMEGA, MAX_OMEGA)

  let px = startX
  let py = startY
  let angleDeg = baseRotation
  let t = 0

  const rawStates: Array<{ t: number; x: number; y: number; rotate: number; rotateX: number; rotateY: number }> = [
    { t: 0, x: px, y: py, rotate: angleDeg, rotateX: 0, rotateY: 0 },
  ]

  const accel = (cvx: number, cvy: number, cOmega: number) => {
    const spd = Math.hypot(cvx, cvy)
    // a = -cd * |v| * v + cm * (omega x v), where omega x v = (-omega * vy, omega * vx)
    return {
      ax: -DRAG_COEFF * spd * cvx + MAGNUS_COEFF * (-cOmega * cvy),
      ay: -DRAG_COEFF * spd * cvy + MAGNUS_COEFF * (cOmega * cvx),
    }
  }

  while (t < MAX_FLIGHT_TIME) {
    const { ax, ay } = accel(vx, vy, omega)
    const vxMid = vx + 0.5 * ax * SIM_DT
    const vyMid = vy + 0.5 * ay * SIM_DT
    const omegaMid = omega * (1 - 0.5 * ANGULAR_DRAG * SIM_DT)
    const { ax: axMid, ay: ayMid } = accel(vxMid, vyMid, omegaMid)

    px += vxMid * SIM_DT
    py += vyMid * SIM_DT
    vx += axMid * SIM_DT
    vy += ayMid * SIM_DT
    angleDeg += ((omegaMid * 180) / Math.PI) * SIM_DT
    omega *= Math.exp(-ANGULAR_DRAG * SIM_DT)
    t += SIM_DT

    // Subtle 3D perspective banking coupled to flight velocity and spin-induced Magnus lift.
    const bankRamp = clamp(t / 0.12, 0, 1)
    const rotateY = clamp((vx / 220 + (omega * vy) / 1400) * bankRamp, -22, 22)
    const rotateX = clamp((-vy / 260 + (omega * vx) / 1600) * bankRamp, -18, 18)

    rawStates.push({ t, x: px, y: py, rotate: angleDeg, rotateX, rotateY })

    const screenX = centerX + (px - startX)
    const screenY = centerY + (py - startY)
    if (
      screenX < -exitMargin ||
      screenX > window.innerWidth + exitMargin ||
      screenY < -exitMargin ||
      screenY > window.innerHeight + exitMargin
    ) {
      break
    }
  }

  const totalT = rawStates[rawStates.length - 1].t || SIM_DT
  const duration = Math.max(totalT, 0.22)
  const sampleCount = Math.min(KEYFRAME_COUNT, rawStates.length)
  const times: number[] = []
  const x: number[] = []
  const y: number[] = []
  const rotate: number[] = []
  const rotateX: number[] = []
  const rotateY: number[] = []

  for (let i = 0; i < sampleCount; i++) {
    const idx = sampleCount === 1 ? 0 : Math.round((i / (sampleCount - 1)) * (rawStates.length - 1))
    const s = rawStates[idx]
    times.push(i === sampleCount - 1 ? 1 : s.t / totalT)
    x.push(s.x)
    y.push(s.y)
    rotate.push(s.rotate)
    rotateX.push(s.rotateX)
    rotateY.push(s.rotateY)
  }

  return { speed, duration, times, x, y, rotate, rotateX, rotateY }
}

function backgroundFor(card: PhotoCard, loaded: boolean) {
  if (loaded) {
    return card.topLeftBlue
      ? `linear-gradient(145deg, rgba(6,113,164,0.5) 0%, rgba(56,189,248,0.3) 36%, transparent 65%), url('${card.image}')`
      : `linear-gradient(135deg, rgba(6,113,164,0.3), rgba(56,189,248,0.2), transparent 60%), url('${card.image}')`
  }
  return card.topLeftBlue
    ? 'linear-gradient(145deg, rgba(6,113,164,0.34), rgba(56,189,248,0.22), rgba(6,113,164,0.1))'
    : 'linear-gradient(135deg, rgba(6,113,164,0.22), rgba(56,189,248,0.14), rgba(6,113,164,0.08))'
}

interface ThrowableCardProps {
  card: PhotoCard
  zIndex: number
  imageLoaded: boolean
  onGone: (id: string) => void
  onGrab?: () => void
  onThrowSpeed?: (speed: number) => void
  registerActions?: (id: string, actions: { fling: () => Promise<void>; nudge: () => Promise<void> } | null) => void
}

export function ThrowableCard({ card, zIndex, imageLoaded, onGone, onGrab, onThrowSpeed, registerActions }: ThrowableCardProps) {
  const controls = useAnimation()
  const prefersReducedMotion = useReducedMotion()
  const cardRef = useRef<HTMLDivElement>(null)
  const sample = useRef<ThrowSample>(emptySample())
  const grabLever = useRef<GrabLever>(emptyGrab())
  const flyingRef = useRef(false)
  const isMountedRef = useRef(true)
  const dragX = useMotionValue(0)
  const dragY = useMotionValue(0)
  const { rotation } = card

  useEffect(() => {
    isMountedRef.current = true
    if (!getActiveRunTicket('throw')) void startArcadeRun('throw')
    return () => {
      isMountedRef.current = false
    }
  }, [])

  const captureGrabLever = useCallback((clientX: number, clientY: number) => {
    const rect = cardRef.current?.getBoundingClientRect()
    if (!rect || rect.width <= 0 || rect.height <= 0) return
    const centerX = rect.left + rect.width / 2
    const centerY = rect.top + rect.height / 2
    grabLever.current = {
      rx: clamp(clientX - centerX, -rect.width / 2, rect.width / 2),
      ry: clamp(clientY - centerY, -rect.height / 2, rect.height / 2),
      width: rect.width,
      height: rect.height,
      captured: true,
    }
  }, [])

  const handlePointerDown = useCallback(
    (e: ReactPointerEvent<HTMLDivElement>) => {
      captureGrabLever(e.clientX, e.clientY)
      if (!getActiveRunTicket('throw')) void startArcadeRun('throw')
    },
    [captureGrabLever],
  )

  const flingOff = useCallback(async () => {
    if (flyingRef.current) return
    flyingRef.current = true
    try {
      playWhoosh(900)
      if (prefersReducedMotion) {
        await controls.start({ opacity: 0, transition: { duration: 0.15, ease: 'easeOut' } })
        if (!isMountedRef.current) return
        onGone(card.id)
        controls.set({ x: 0, y: 0, rotate: rotation, rotateX: 0, rotateY: 0, scale: 1 })
        await controls.start({ opacity: 1, transition: { duration: 0.15, ease: 'easeOut' } })
        return
      }
      const dir = rotation >= 0 ? 1 : -1
      const distance = clamp(window.innerWidth * 0.72, 520, 960)
      await controls.start({
        x: dir * distance,
        y: -80,
        rotate: rotation + dir * 18,
        rotateY: dir * 10,
        transition: { duration: 0.26, ease: [0.32, 0, 0.67, 0] },
      })
      if (!isMountedRef.current) return
      onGone(card.id)
      controls.set({ x: 0, y: 0, rotate: rotation, rotateX: 0, rotateY: 0, scale: 0.95 })
      await controls.start({ opacity: 1, scale: 1, transition: { duration: 0.2, ease: 'easeOut' } })
    } finally {
      flyingRef.current = false
    }
  }, [controls, card.id, onGone, prefersReducedMotion, rotation])

  const nudge = useCallback(async () => {
    if (prefersReducedMotion) {
      await controls.start({
        opacity: [1, 0.85, 1],
        transition: { duration: 0.2, ease: 'easeOut' },
      })
      return
    }
    await controls.start({
      y: [0, -14, 0],
      scale: [1, 1.045, 1],
      rotate: [rotation, rotation - 3.5, rotation + 3, rotation],
      transition: { duration: 0.42, ease: 'easeOut' },
    })
  }, [controls, prefersReducedMotion, rotation])

  useEffect(() => {
    registerActions?.(card.id, { fling: flingOff, nudge })
    return () => registerActions?.(card.id, null)
  }, [card.id, flingOff, nudge, registerActions])

  const startSampling = useCallback(
    (event: MouseEvent | TouchEvent | PointerEvent) => {
      sample.current = emptySample()
      if (!grabLever.current.captured) {
        const coords = pointerClientCoords(event)
        if (coords) captureGrabLever(coords.x, coords.y)
      }
      if (!getActiveRunTicket('throw')) void startArcadeRun('throw')
      onGrab?.()
    },
    [captureGrabLever, onGrab],
  )

  const sampleMotion = useCallback((_: unknown, info: PanInfo) => {
    const now = performance.now()
    const s = sample.current
    const dt = Math.max((now - s.lastTime) / 1000, 0.016)
    const speed = Math.hypot(info.velocity.x, info.velocity.y)
    const acceleration = Math.hypot(info.velocity.x - s.lastVx, info.velocity.y - s.lastVy) / dt

    s.lastTime = now
    s.lastVx = info.velocity.x
    s.lastVy = info.velocity.y
    s.peakSpeed = Math.max(s.peakSpeed, speed)
    s.peakAcceleration = Math.max(s.peakAcceleration, acceleration)
  }, [])

  const handleDragEnd = useCallback(
    async (_: unknown, info: PanInfo) => {
      if (flyingRef.current) return
      const grab = grabLever.current
      grabLever.current = emptyGrab()

      const startX = dragX.get()
      const startY = dragY.get()
      const plan = simulateThrow(info, sample.current, grab, cardRef.current?.getBoundingClientRect(), startX, startY, rotation)

      if (plan.speed <= THROW_SPEED_FLOOR) {
        controls.start({
          x: 0,
          y: 0,
          rotate: rotation,
          rotateX: 0,
          rotateY: 0,
          transition: prefersReducedMotion
            ? { duration: 0.12, ease: 'easeOut' }
            : { type: 'spring', stiffness: 300, damping: 25 },
        })
        return
      }

      flyingRef.current = true
      try {
        onThrowSpeed?.(Math.round(plan.speed))
        if (!getActiveRunTicket('throw')) void startArcadeRun('throw')
        playWhoosh(plan.speed)

        if (prefersReducedMotion) {
          await controls.start({ opacity: 0, transition: { duration: 0.15, ease: 'easeOut' } })
          if (!isMountedRef.current) return
          onGone(card.id)
          controls.set({ x: 0, y: 0, rotate: rotation, rotateX: 0, rotateY: 0, scale: 1 })
          await controls.start({ opacity: 1, transition: { duration: 0.15, ease: 'easeOut' } })
          return
        }

        await controls.start({
          x: plan.x,
          y: plan.y,
          rotate: plan.rotate,
          rotateX: plan.rotateX,
          rotateY: plan.rotateY,
          transition: { duration: plan.duration, times: plan.times, ease: 'linear' },
        })
        if (!isMountedRef.current) return

        // Re-enter at the back of the stack.
        onGone(card.id)
        controls.set({ x: 0, y: 0, rotate: rotation, rotateX: 0, rotateY: 0, scale: 0.95 })
        await controls.start({ opacity: 1, scale: 1, transition: { duration: 0.25, ease: 'easeOut' } })
      } finally {
        flyingRef.current = false
      }
    },
    [controls, card.id, dragX, dragY, onGone, onThrowSpeed, prefersReducedMotion, rotation],
  )

  return (
    <motion.div
      ref={cardRef}
      drag={COARSE_POINTER ? 'x' : true}
      dragDirectionLock={COARSE_POINTER}
      onPointerDown={handlePointerDown}
      onDragStart={startSampling}
      onDrag={sampleMotion}
      dragElastic={0.8}
      dragConstraints={{ left: 0, right: 0, top: 0, bottom: 0 }}
      onDragEnd={handleDragEnd}
      animate={controls}
      initial={{ rotate: rotation, rotateX: 0, rotateY: 0 }}
      whileDrag={prefersReducedMotion ? { cursor: 'grabbing' } : { scale: 1.05, cursor: 'grabbing' }}
      className="group absolute inset-0 cursor-grab overflow-hidden rounded-2xl"
      style={{
        zIndex,
        x: dragX,
        y: dragY,
        rotate: rotation,
        transformPerspective: 900,
        ...(COARSE_POINTER ? { touchAction: 'pan-y' as const } : {}),
        border: `1.5px solid ${PRIMARY.a30}`,
        boxSizing: 'border-box',
        backgroundClip: 'padding-box',
        backgroundImage: backgroundFor(card, imageLoaded),
        backgroundSize: card.bgSize ?? 'cover',
        backgroundPosition: card.bgPosition ?? 'center',
        filter: 'saturate(1.3) contrast(1.1) brightness(1.05)',
        transition: 'background-image 0.25s ease',
      }}
    >
      {!imageLoaded && (
        <div className="absolute inset-0 animate-pulse" style={{ background: 'rgba(255, 255, 255, 0.22)' }} />
      )}
      <span className="absolute bottom-0 left-0 right-0 rounded-b-2xl bg-gradient-to-t from-[rgba(6,113,164,0.7)] to-transparent px-4 py-3 text-xs font-medium text-white opacity-0 transition-opacity duration-300 group-hover:opacity-100 [@media(hover:none)]:opacity-100">
        {card.caption}
      </span>
    </motion.div>
  )
}
