import { useCallback, useEffect, useRef, useState } from 'react'
import { PlatformerEnd, PlatformerIntro } from './platformer/PlatformerModals'
import { TouchControls } from './platformer/TouchControls'
import { isOver, type PlatformerPhase } from './platformer/usePlatformer'
import {
  CAPOO_H,
  CAPOO_W,
  CARD_TIME_MS,
  COYOTE_MS,
  FINAL_PROJECT_SLUG,
  GRAVITY,
  JUMP_BUFFER_MS,
  JUMP_CUT_VY,
  JUMP_VY,
  LAND_TOLERANCE,
  MOVE_SPEED,
  PROJECT_SLUGS,
  START_DELAY_MS,
  TELEPORT_MS,
  easeInOutSine,
  findCard,
  firstWordOfCard,
  flagRects,
  isNextCardTouching,
  isWordCovered,
  scrollPerCard,
  wordRects,
} from './platformer/level'
import { useIsMobile } from '../hooks/useMediaQuery'
import { playStreak, playWinChime } from '../lib/arcadeAudio'
import { clearActiveRunTicket, recordArcadeScore, startArcadeRun } from '../lib/arcadeScores'
import { loadSimWasm, type SimWasm } from '../lib/simWasm'
import { launchThemeConfetti, THEME_CONFETTI_COLORS } from '../lib/themeConfetti'
import { COLOR, PRIMARY } from '../lib/theme'

interface ScrollAnimation {
  from: number
  to: number
  startedAt: number
  duration: number
}

interface FxParticle {
  x: number
  y: number
  vx: number
  vy: number
  r: number
  color: string
  life: number
  maxLife: number
}

interface FxRing {
  x: number
  y: number
  r: number
  life: number
  maxLife: number
}

interface FxPopup {
  x: number
  y: number
  text: string
  color: string
  life: number
  maxLife: number
}

interface CardStar {
  id: string
  wordIndex: number
  collected: boolean
}

const STAR_BONUS_MS = 500
const GHOST_STORAGE_KEY = 'adi-portfolio-platformer-pb-ghost-v1'
const GHOST_SAMPLE_MS = 50 // ~20Hz
const MAX_GHOST_FRAMES = 1200

interface GhostKeyframe {
  t: number
  x: number
  y: number
  facing: 1 | -1
}

interface StoredGhostPayload {
  v: 1
  totalMs: number
  vw: number
  flagSplits: Record<string, number>
  frames: string
}

interface LoadedGhost {
  totalMs: number
  vw: number
  flagSplits: Record<string, number>
  frames: GhostKeyframe[]
}

function encodeGhostKeyframes(frames: GhostKeyframe[]): string {
  const n = Math.min(frames.length, MAX_GHOST_FRAMES)
  const arr = new Int16Array(n * 3)
  let prevT = 0
  let prevX = 0
  let prevY = 0
  for (let i = 0; i < n; i++) {
    const f = frames[i]
    const tQ = Math.max(prevT, Math.round(f.t))
    const xQ = Math.round(f.x)
    const yQ = Math.round(f.y)
    const dt = Math.min(16383, tQ - prevT)
    const dx = Math.max(-32768, Math.min(32767, xQ - prevX))
    const dy = Math.max(-32768, Math.min(32767, yQ - prevY))
    const base = i * 3
    arr[base] = (dt << 1) | (f.facing === 1 ? 1 : 0)
    arr[base + 1] = dx
    arr[base + 2] = dy
    prevT = tQ
    prevX = xQ
    prevY = yQ
  }
  const bytes = new Uint8Array(arr.buffer)
  let bin = ''
  for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i])
  return btoa(bin)
}

function decodeGhostKeyframes(b64: string): GhostKeyframe[] {
  const bin = atob(b64)
  if (bin.length === 0 || bin.length % 6 !== 0) return []
  const bytes = new Uint8Array(bin.length)
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i)
  const arr = new Int16Array(bytes.buffer)
  const count = arr.length / 3
  const out: GhostKeyframe[] = new Array(count)
  let t = 0
  let x = 0
  let y = 0
  for (let i = 0; i < count; i++) {
    const base = i * 3
    const packed = arr[base] & 0xffff
    const facing: 1 | -1 = (packed & 1) === 1 ? 1 : -1
    const dt = packed >>> 1
    t += dt
    x += arr[base + 1]
    y += arr[base + 2]
    out[i] = { t, x, y, facing }
  }
  return out
}

function loadPbGhost(): LoadedGhost | null {
  if (typeof window === 'undefined') return null
  try {
    const raw = window.localStorage.getItem(GHOST_STORAGE_KEY)
    if (!raw) return null
    const parsed = JSON.parse(raw) as Partial<StoredGhostPayload>
    if (parsed.v !== 1 || typeof parsed.frames !== 'string' || !Number.isFinite(parsed.totalMs)) {
      return null
    }
    const frames = decodeGhostKeyframes(parsed.frames)
    if (frames.length === 0) return null
    const flagSplits: Record<string, number> = {}
    if (parsed.flagSplits && typeof parsed.flagSplits === 'object') {
      for (const [k, v] of Object.entries(parsed.flagSplits)) {
        if (typeof v === 'number' && Number.isFinite(v)) flagSplits[k] = v
      }
    }
    return {
      totalMs: parsed.totalMs as number,
      vw: typeof parsed.vw === 'number' && parsed.vw > 0 ? parsed.vw : 0,
      flagSplits,
      frames,
    }
  } catch {
    return null
  }
}

function savePbGhost(
  totalMs: number,
  vw: number,
  flagSplits: Record<string, number>,
  frames: GhostKeyframe[],
): LoadedGhost | null {
  if (typeof window === 'undefined' || frames.length === 0) return null
  try {
    const encoded = encodeGhostKeyframes(frames)
    const payload: StoredGhostPayload = {
      v: 1,
      totalMs,
      vw,
      flagSplits: { ...flagSplits },
      frames: encoded,
    }
    window.localStorage.setItem(GHOST_STORAGE_KEY, JSON.stringify(payload))
    return {
      totalMs,
      vw,
      flagSplits: { ...flagSplits },
      frames: decodeGhostKeyframes(encoded),
    }
  } catch {
    return null
  }
}

function formatSplitDelta(deltaMs: number): string {
  const rounded = Math.round((deltaMs / 1000) * 10) / 10
  if (rounded === 0) return '0.0s'
  return `${rounded > 0 ? '+' : ''}${rounded.toFixed(1)}s`
}

function formatRunClock(ms: number) {
  const sec = Math.max(0, ms) / 1000
  return `${sec.toFixed(1)}s`
}

export function ProjectsGame({ onExit }: { onExit: () => void }) {
  const [phase, setPhase] = useState<PlatformerPhase>('intro')
  const [flagsReached, setFlagsReached] = useState(0)
  const [starsCollected, setStarsCollected] = useState(0)
  const [liveMs, setLiveMs] = useState(0)
  const [elapsedMs, setElapsedMs] = useState<number | null>(null)
  const [pbGhost, setPbGhost] = useState<LoadedGhost | null>(() => loadPbGhost())
  const [lastSplit, setLastSplit] = useState<{ text: string; ahead: boolean } | null>(null)
  const isMobile = useIsMobile()

  const phaseRef = useRef<PlatformerPhase>('intro')
  const capooRef = useRef<HTMLDivElement>(null)
  const ghostCapooRef = useRef<HTMLDivElement>(null)
  const fxCanvasRef = useRef<HTMLCanvasElement>(null)
  const runStartedAtRef = useRef<number>(0)
  const safeUntilRef = useRef<number>(0)
  const starsCountRef = useRef<number>(0)
  const timersRef = useRef<number[]>([])
  const pbGhostRef = useRef<LoadedGhost | null>(pbGhost)
  const runKeyframesRef = useRef<GhostKeyframe[]>([])
  const lastGhostSampleAtRef = useRef<number>(0)
  const runFlagSplitsRef = useRef<Record<string, number>>({})
  const ghostCursorRef = useRef<number>(0)
  const reducedMotionRef = useRef<boolean>(false)

  useEffect(() => { pbGhostRef.current = pbGhost }, [pbGhost])

  useEffect(() => {
    const mq = window.matchMedia('(prefers-reduced-motion: reduce)')
    reducedMotionRef.current = mq.matches
    const onChange = (e: MediaQueryListEvent) => { reducedMotionRef.current = e.matches }
    mq.addEventListener('change', onChange)
    return () => mq.removeEventListener('change', onChange)
  }, [])

  const clearTimers = useCallback(() => {
    for (const id of timersRef.current) window.clearTimeout(id)
    timersRef.current = []
  }, [])

  const schedule = useCallback((fn: () => void, ms: number) => {
    const id = window.setTimeout(() => {
      timersRef.current = timersRef.current.filter((t) => t !== id)
      fn()
    }, ms)
    timersRef.current.push(id)
    return id
  }, [])

  // Position, physics, and juice
  const x = useRef(0)
  const y = useRef(40)
  const vy = useRef(0)
  const facing = useRef<1 | -1>(1)
  const moveLeft = useRef(false)
  const moveRight = useRef(false)
  const wasGrounded = useRef(false)
  const lastGroundedAt = useRef(0)
  const airJumpsLeft = useRef(1)
  const jumpBufferedUntil = useRef(0)
  const dropThroughUntil = useRef(0)
  const jumpHeld = useRef(false)
  const squash = useRef(0) // +1 stretch on jump, -1 squash on landing
  const lastFrame = useRef<number | null>(null)

  // FX collections
  const particles = useRef<FxParticle[]>([])
  const rings = useRef<FxRing[]>([])
  const popups = useRef<FxPopup[]>([])
  const wasmSimRef = useRef<SimWasm | null>(null)
  const starsByCard = useRef<Record<string, CardStar[]>>({})

  useEffect(() => {
    let active = true
    void loadSimWasm().then((mod) => { if (active) wasmSimRef.current = mod })
    return () => { active = false }
  }, [])

  // Progress through the stack
  const cardIdx = useRef(0)
  const reachedSlug = useRef<string | null>(null)
  const reachedFlags = useRef<Set<string>>(new Set())
  const teleporting = useRef(false)
  const scrollAnim = useRef<ScrollAnimation | null>(null)
  const railTop = useRef(0)

  const restartRef = useRef<() => void>(() => {})
  const advanceRef = useRef<() => void>(() => {})
  const placeRafRef = useRef(0)

  const spawnBurst = useCallback((bx: number, by: number, color: string, count: number) => {
    for (let i = 0; i < count; i++) {
      const ang = Math.random() * Math.PI * 2
      const spd = 60 + Math.random() * 170
      particles.current.push({
        x: bx,
        y: by,
        vx: Math.cos(ang) * spd,
        vy: Math.sin(ang) * spd - 35,
        r: 2.5 + Math.random() * 3,
        color,
        life: 0.42 + Math.random() * 0.2,
        maxLife: 0.62,
      })
    }
  }, [])

  const spawnRing = useCallback((rx: number, ry: number) => {
    rings.current.push({ x: rx, y: ry, r: 8, life: 0.28, maxLife: 0.28 })
  }, [])

  const spawnPopup = useCallback((px: number, py: number, text: string, color: string) => {
    popups.current.push({ x: px, y: py, text, color, life: 0.85, maxLife: 0.85 })
  }, [])

  const setPhaseSync = useCallback((next: PlatformerPhase) => {
    phaseRef.current = next
    setPhase(next)
    if (isOver(next)) scrollAnim.current = null
  }, [])

  const drawCapoo = useCallback(() => {
    if (!capooRef.current) return
    const stretchY = 1 + squash.current * 0.16
    const stretchX = 1 - squash.current * 0.11
    const moveTilt = moveLeft.current ? -7 : moveRight.current ? 7 : 0
    // capoo-run.webp faces left natively, so -facing faces right when facing === 1
    capooRef.current.style.transform =
      `translate3d(${(x.current - CAPOO_W / 2).toFixed(1)}px, ${y.current.toFixed(1)}px, 0) ` +
      `rotate(${moveTilt}deg) scale(${(-facing.current * stretchX).toFixed(3)}, ${stretchY.toFixed(3)})`
  }, [])

  const drawGhost = useCallback((rawElapsed: number) => {
    const el = ghostCapooRef.current
    if (!el) return
    const ghost = pbGhostRef.current
    if (!ghost || ghost.frames.length === 0 || phaseRef.current !== 'playing') {
      el.style.visibility = 'hidden'
      return
    }
    const frames = ghost.frames
    let cur = ghostCursorRef.current
    while (cur + 1 < frames.length && frames[cur + 1].t <= rawElapsed) {
      cur++
    }
    ghostCursorRef.current = cur
    if (cur >= frames.length - 1) {
      el.style.visibility = 'hidden'
      return
    }
    const a = frames[cur]
    const b = frames[cur + 1]
    const span = Math.max(1, b.t - a.t)
    const alpha = reducedMotionRef.current ? 0 : Math.min(1, Math.max(0, (rawElapsed - a.t) / span))
    const jumpDist = Math.hypot(b.x - a.x, b.y - a.y)
    const gx = jumpDist > 220 ? a.x : a.x + (b.x - a.x) * alpha
    const gy = jumpDist > 220 ? a.y : a.y + (b.y - a.y) * alpha
    const xOffset = ghost.vw > 0 ? (window.innerWidth - ghost.vw) / 2 : 0
    el.style.visibility = 'visible'
    el.style.transform =
      `translate3d(${(gx + xOffset - CAPOO_W / 2).toFixed(1)}px, ${gy.toFixed(1)}px, 0) ` +
      `scale(${-a.facing}, 1)`
  }, [])

  const resetGhostRun = useCallback(() => {
    runKeyframesRef.current = [{ t: 0, x: x.current, y: y.current, facing: facing.current }]
    lastGhostSampleAtRef.current = 0
    runFlagSplitsRef.current = {}
    ghostCursorRef.current = 0
    setLastSplit(null)
  }, [])

  const placeOnFirstWord = useCallback((slug: string) => {
    const first = firstWordOfCard(slug)
    if (!first) return false
    x.current = (first.rect.left + first.rect.right) / 2
    y.current = first.rect.top - CAPOO_H
    return true
  }, [])

  const initStarsForCard = useCallback((slug: string) => {
    if (starsByCard.current[slug]) return
    const words = wordRects().filter((w) => w.key === slug)
    if (words.length < 4) {
      starsByCard.current[slug] = []
      return
    }
    const idxA = Math.floor(words.length * 0.34)
    const idxB = Math.floor(words.length * 0.68)
    starsByCard.current[slug] = [
      { id: `${slug}-a`, wordIndex: idxA, collected: false },
      { id: `${slug}-b`, wordIndex: idxB, collected: false },
    ]
  }, [])

  const scrollYForCard = useCallback((idx: number) => railTop.current + idx * scrollPerCard(), [])

  const startCardRace = useCallback((idx: number) => {
    const isLast = idx >= PROJECT_SLUGS.length - 1
    const from = scrollYForCard(idx)
    const to = isLast ? from + 260 : scrollYForCard(idx + 1)
    scrollAnim.current = {
      from,
      to,
      startedAt: performance.now(),
      duration: CARD_TIME_MS,
    }
  }, [scrollYForCard])

  const advanceToNextCard = useCallback(() => {
    const nextIdx = cardIdx.current + 1
    if (nextIdx >= PROJECT_SLUGS.length) return

    cardIdx.current = nextIdx
    reachedSlug.current = PROJECT_SLUGS[nextIdx]
    teleporting.current = true
    vy.current = 0
    airJumpsLeft.current = 1
    facing.current = 1

    scrollAnim.current = {
      from: window.scrollY,
      to: scrollYForCard(nextIdx),
      startedAt: performance.now(),
      duration: TELEPORT_MS,
    }
    schedule(() => {
      if (phaseRef.current !== 'playing') return
      teleporting.current = false
      safeUntilRef.current = performance.now() + 450
      initStarsForCard(PROJECT_SLUGS[nextIdx])
      startCardRace(nextIdx)
    }, TELEPORT_MS + 80)
  }, [initStarsForCard, schedule, scrollYForCard, startCardRace])

  const clearFlags = useCallback(() => {
    reachedFlags.current.clear()
    document.querySelectorAll('.flag-reached').forEach((el) => el.classList.remove('flag-reached'))
    setFlagsReached(0)
  }, [])

  // Setup
  useEffect(() => {
    document.documentElement.classList.add('capoo-game')
    reachedFlags.current.clear()
    document.querySelectorAll('.flag-reached').forEach((el) => el.classList.remove('flag-reached'))

    const rail = document.getElementById('projects-rail')
    if (!rail) {
      queueMicrotask(() => setPhaseSync('dead-top'))
      return
    }
    railTop.current = rail.getBoundingClientRect().top + window.scrollY
    x.current = window.innerWidth * 0.35
    y.current = 40
    vy.current = 0
    cardIdx.current = 0
    reachedSlug.current = PROJECT_SLUGS[0]
    window.scrollTo(0, railTop.current)

    const placeId = window.setTimeout(() => placeOnFirstWord(PROJECT_SLUGS[0]), 50)
    return () => {
      clearTimeout(placeId)
      if (placeRafRef.current) {
        cancelAnimationFrame(placeRafRef.current)
        placeRafRef.current = 0
      }
      clearTimers()
      clearActiveRunTicket('platformer')
      document.documentElement.classList.remove('capoo-game')
    }
  }, [clearFlags, clearTimers, placeOnFirstWord, setPhaseSync])

  // Keep FX canvas matched to viewport
  useEffect(() => {
    const resizeFx = () => {
      const c = fxCanvasRef.current
      if (!c) return
      const dpr = window.devicePixelRatio || 1
      c.width = Math.floor(window.innerWidth * dpr)
      c.height = Math.floor(window.innerHeight * dpr)
      const ctx = c.getContext('2d')
      if (ctx) ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
    }
    resizeFx()
    window.addEventListener('resize', resizeFx)
    return () => window.removeEventListener('resize', resizeFx)
  }, [])

  const restart = useCallback(() => {
    clearTimers()
    if (placeRafRef.current) {
      cancelAnimationFrame(placeRafRef.current)
      placeRafRef.current = 0
    }
    clearActiveRunTicket('platformer')
    window.scrollTo(0, railTop.current)
    cardIdx.current = 0
    reachedSlug.current = PROJECT_SLUGS[0]
    vy.current = 0
    lastFrame.current = null
    facing.current = 1
    moveLeft.current = false
    moveRight.current = false
    wasGrounded.current = false
    lastGroundedAt.current = 0
    airJumpsLeft.current = 1
    jumpBufferedUntil.current = 0
    dropThroughUntil.current = 0
    jumpHeld.current = false
    squash.current = 0
    teleporting.current = false
    scrollAnim.current = null
    particles.current = []
    rings.current = []
    popups.current = []
    starsByCard.current = {}
    starsCountRef.current = 0
    setStarsCollected(0)
    setLiveMs(0)
    setElapsedMs(null)
    setLastSplit(null)
    clearFlags()

    y.current = -CAPOO_H * 4
    x.current = window.innerWidth * 0.35
    drawCapoo()

    const begin = () => {
      drawCapoo()
      setPhaseSync('starting')
      void startArcadeRun('platformer')
      schedule(() => {
        placeOnFirstWord(PROJECT_SLUGS[0])
        drawCapoo()
        runStartedAtRef.current = performance.now()
        safeUntilRef.current = performance.now() + 450
        resetGhostRun()
        initStarsForCard(PROJECT_SLUGS[0])
        setPhaseSync('playing')
        startCardRace(0)
      }, START_DELAY_MS)
    }

    const placeAndStart = (attempts = 0) => {
      placeRafRef.current = 0
      if (placeOnFirstWord(PROJECT_SLUGS[0])) {
        begin()
      } else if (attempts < 20) {
        placeRafRef.current = requestAnimationFrame(() => placeAndStart(attempts + 1))
      } else {
        y.current = 40
        begin()
      }
    }
    placeRafRef.current = requestAnimationFrame(() => placeAndStart())
  }, [clearFlags, clearTimers, drawCapoo, initStarsForCard, placeOnFirstWord, resetGhostRun, schedule, setPhaseSync, startCardRace])

  useEffect(() => { restartRef.current = restart }, [restart])
  useEffect(() => { advanceRef.current = advanceToNextCard }, [advanceToNextCard])

  // Live HUD clock
  useEffect(() => {
    if (phase !== 'playing') return
    const id = window.setInterval(() => {
      const raw = performance.now() - runStartedAtRef.current
      setLiveMs(Math.max(0, raw - starsCountRef.current * STAR_BONUS_MS))
    }, 100)
    return () => window.clearInterval(id)
  }, [phase])

  // Input
  useEffect(() => {
    const MOVE_KEYS: Record<string, 'left' | 'right'> = {
      ArrowLeft: 'left', a: 'left', A: 'left',
      ArrowRight: 'right', d: 'right', D: 'right',
    }
    const JUMP_KEYS = [' ', 'ArrowUp', 'w', 'W']
    const DROP_KEYS = ['ArrowDown', 's', 'S']

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') { clearActiveRunTicket('platformer'); onExit(); return }
      if (e.key === 'r' || e.key === 'R') {
        e.preventDefault()
        restartRef.current()
        return
      }
      if (phaseRef.current !== 'playing') return

      const move = MOVE_KEYS[e.key]
      if (move) {
        e.preventDefault()
        if (move === 'left') { moveLeft.current = true; facing.current = -1 }
        else { moveRight.current = true; facing.current = 1 }
        return
      }
      if (DROP_KEYS.includes(e.key)) {
        e.preventDefault()
        dropThroughUntil.current = performance.now() + 210
        if (vy.current < 120) vy.current = 120
        return
      }
      if (JUMP_KEYS.includes(e.key)) {
        e.preventDefault()
        if (e.repeat) return
        jumpBufferedUntil.current = performance.now() + JUMP_BUFFER_MS
        jumpHeld.current = true
      }
    }

    const onKeyUp = (e: KeyboardEvent) => {
      const move = MOVE_KEYS[e.key]
      if (move === 'left') moveLeft.current = false
      if (move === 'right') moveRight.current = false
      if (JUMP_KEYS.includes(e.key)) jumpHeld.current = false
    }

    const onPointerDown = (e: PointerEvent) => {
      if (e.target instanceof Element && e.target.closest('[data-game-ui]')) return
      if (phaseRef.current !== 'playing') return
      jumpBufferedUntil.current = performance.now() + JUMP_BUFFER_MS
      jumpHeld.current = true
    }
    const onPointerUp = () => { jumpHeld.current = false }

    window.addEventListener('keydown', onKeyDown)
    window.addEventListener('keyup', onKeyUp)
    window.addEventListener('pointerdown', onPointerDown)
    window.addEventListener('pointerup', onPointerUp)
    return () => {
      window.removeEventListener('keydown', onKeyDown)
      window.removeEventListener('keyup', onKeyUp)
      window.removeEventListener('pointerdown', onPointerDown)
      window.removeEventListener('pointerup', onPointerUp)
    }
  }, [onExit])

  useEffect(() => {
    const prevent = (e: Event) => {
      if (isOver(phaseRef.current)) return
      e.preventDefault()
    }
    window.addEventListener('wheel', prevent, { passive: false })
    return () => window.removeEventListener('wheel', prevent)
  }, [])

  useEffect(() => {
    if (phase !== 'intro') return
    const previous = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    return () => { document.body.style.overflow = previous }
  }, [phase])

  // Game loop + Canvas FX rendering
  useEffect(() => {
    let raf: number

    const runScrollAnimation = (t: number) => {
      const anim = scrollAnim.current
      if (!anim) return
      if (isOver(phaseRef.current)) {
        scrollAnim.current = null
        return
      }
      const progress = Math.min((t - anim.startedAt) / anim.duration, 1)
      window.scrollTo(0, anim.from + (anim.to - anim.from) * easeInOutSine(progress))
      if (progress >= 1) scrollAnim.current = null
    }

    const renderFx = (dt: number, t: number, slug: string, words: ReturnType<typeof wordRects>) => {
      const c = fxCanvasRef.current
      if (!c) return
      const ctx = c.getContext('2d')
      if (!ctx) return
      ctx.clearRect(0, 0, window.innerWidth, window.innerHeight)

      // Draw collectible stars on active card
      const cardStars = starsByCard.current[slug] ?? []
      for (const star of cardStars) {
        if (star.collected) continue
        const wRect = words[star.wordIndex]
        if (!wRect || isWordCovered(wRect)) continue
        const sx = (wRect.left + wRect.right) / 2
        const sy = wRect.top - 22 + Math.sin(t * 0.005 + star.wordIndex) * 4

        // Check pickup
        if (
          phaseRef.current === 'playing' &&
          !teleporting.current &&
          Math.abs(x.current - sx) < 28 &&
          Math.abs(y.current + CAPOO_H / 2 - sy) < 28
        ) {
          star.collected = true
          starsCountRef.current += 1
          setStarsCollected(starsCountRef.current)
          playStreak(starsCountRef.current)
          THEME_CONFETTI_COLORS.slice(0, 4).forEach((c) => spawnBurst(sx, sy, c, 3))
          spawnPopup(sx, sy - 14, '-0.5s', '#0671A4')
          continue
        }

        ctx.save()
        ctx.translate(sx, sy)
        // Soft outer halo instead of GPU-stalling shadowBlur
        ctx.fillStyle = 'rgba(234, 179, 8, 0.22)'
        ctx.beginPath()
        ctx.arc(0, 0, 12.5, 0, Math.PI * 2)
        ctx.fill()
        ctx.fillStyle = '#EAB308'
        ctx.beginPath()
        for (let k = 0; k < 5; k++) {
          const outer = (k * 2 * Math.PI) / 5 - Math.PI / 2
          const inner = outer + Math.PI / 5
          ctx.lineTo(Math.cos(outer) * 9, Math.sin(outer) * 9)
          ctx.lineTo(Math.cos(inner) * 4.2, Math.sin(inner) * 4.2)
        }
        ctx.closePath()
        ctx.fill()
        ctx.restore()
      }

      // Double-jump expanding air rings
      for (let i = rings.current.length - 1; i >= 0; i--) {
        const ring = rings.current[i]
        ring.r += 95 * dt
        ring.life -= dt
        if (ring.life <= 0) { rings.current.splice(i, 1); continue }
        ctx.save()
        ctx.globalAlpha = ring.life / ring.maxLife
        ctx.strokeStyle = '#38BDF8'
        ctx.lineWidth = 2.2
        ctx.beginPath()
        ctx.ellipse(ring.x, ring.y, ring.r, ring.r * 0.36, 0, 0, Math.PI * 2)
        ctx.stroke()
        ctx.restore()
      }

      // Particles (integrated via Rust/WASM when loaded, with instant JS fallback)
      const wasm = wasmSimRef.current
      const list = particles.current
      if (wasm && list.length > 0) {
        const buf = wasm.particles
        const n = Math.min(list.length, 256)
        const dt32 = Math.fround(dt)
        for (let i = 0; i < n; i++) {
          const p = list[i]
          const base = i * 6
          buf[base] = p.x
          buf[base + 1] = p.y
          buf[base + 2] = p.vx
          buf[base + 3] = p.vy
          buf[base + 4] = p.life
          buf[base + 5] = p.maxLife
        }
        const alive = wasm.stepParticles(n, dt32, 240)
        let write = 0
        for (let i = 0; i < n && write < alive; i++) {
          if (Math.fround(Math.fround(list[i].life) - dt32) > 0) {
            const dst = list[write]
            const base = write * 6
            dst.x = buf[base]
            dst.y = buf[base + 1]
            dst.vx = buf[base + 2]
            dst.vy = buf[base + 3]
            dst.life = buf[base + 4]
            dst.maxLife = buf[base + 5]
            dst.r = list[i].r
            dst.color = list[i].color
            ctx.globalAlpha = Math.max(0, dst.life / dst.maxLife)
            ctx.fillStyle = dst.color
            ctx.beginPath()
            ctx.arc(dst.x, dst.y, dst.r, 0, Math.PI * 2)
            ctx.fill()
            write++
          }
        }
        for (let i = n; i < list.length; i++) {
          const p = list[i]
          p.x += p.vx * dt
          p.y += p.vy * dt
          p.vy += 240 * dt
          p.life -= dt
          if (p.life <= 0) continue
          list[write] = p
          ctx.globalAlpha = Math.max(0, p.life / p.maxLife)
          ctx.fillStyle = p.color
          ctx.beginPath()
          ctx.arc(p.x, p.y, p.r, 0, Math.PI * 2)
          ctx.fill()
          write++
        }
        list.length = write
      } else {
        for (let i = list.length - 1; i >= 0; i--) {
          const p = list[i]
          p.x += p.vx * dt
          p.y += p.vy * dt
          p.vy += 240 * dt
          p.life -= dt
          if (p.life <= 0) { list.splice(i, 1); continue }
          ctx.globalAlpha = Math.max(0, p.life / p.maxLife)
          ctx.fillStyle = p.color
          ctx.beginPath()
          ctx.arc(p.x, p.y, p.r, 0, Math.PI * 2)
          ctx.fill()
        }
      }
      ctx.globalAlpha = 1

      // Floating popups
      ctx.font = '600 13px Poppins, sans-serif'
      ctx.textAlign = 'center'
      for (let i = popups.current.length - 1; i >= 0; i--) {
        const pop = popups.current[i]
        pop.y -= 44 * dt
        pop.life -= dt
        if (pop.life <= 0) { popups.current.splice(i, 1); continue }
        ctx.globalAlpha = Math.max(0, pop.life / pop.maxLife)
        ctx.fillStyle = pop.color
        ctx.fillText(pop.text, pop.x, pop.y)
      }
      ctx.globalAlpha = 1
    }

    const step = (t: number) => {
      const previous = lastFrame.current
      lastFrame.current = t
      const dt = (previous === null ? 16 : Math.min(48, t - previous)) / 1000

      runScrollAnimation(t)

      const slug = PROJECT_SLUGS[cardIdx.current]
      const words = wordRects(slug).sort((a, b) => a.top - b.top)

      if (phaseRef.current !== 'playing') {
        if (ghostCapooRef.current) ghostCapooRef.current.style.visibility = 'hidden'
        renderFx(dt, t, slug, words)
        raf = requestAnimationFrame(step)
        return
      }

      const rawElapsed = Math.max(0, t - runStartedAtRef.current)
      squash.current *= Math.pow(0.001, dt)

      if (teleporting.current) {
        if (placeOnFirstWord(slug)) vy.current = 0
        if (
          rawElapsed - lastGhostSampleAtRef.current >= GHOST_SAMPLE_MS &&
          runKeyframesRef.current.length < MAX_GHOST_FRAMES
        ) {
          runKeyframesRef.current.push({ t: rawElapsed, x: x.current, y: y.current, facing: facing.current })
          lastGhostSampleAtRef.current = rawElapsed
        }
        drawGhost(rawElapsed)
        drawCapoo()
        renderFx(dt, t, slug, words)
        raf = requestAnimationFrame(step)
        return
      }

      let dx = 0
      if (moveLeft.current) dx -= MOVE_SPEED * dt
      if (moveRight.current) dx += MOVE_SPEED * dt
      const activeCard = findCard(slug)
      const activeCardRect = activeCard?.getBoundingClientRect()
      const minX = activeCardRect ? activeCardRect.left + CAPOO_W / 2 + 4 : 20
      const maxX = activeCardRect ? activeCardRect.right - CAPOO_W / 2 - 4 : window.innerWidth - 20
      x.current = Math.max(minX, Math.min(maxX, x.current + dx))

      // Ground/coyote jump OR crisp mid-air Double Jump
      if (jumpBufferedUntil.current >= t) {
        if (t - lastGroundedAt.current <= COYOTE_MS) {
          vy.current = JUMP_VY
          jumpBufferedUntil.current = 0
          lastGroundedAt.current = 0
          airJumpsLeft.current = 1
          squash.current = 1
          spawnBurst(x.current, y.current + CAPOO_H, 'rgba(6, 113, 164, 0.5)', 5)
        } else if (airJumpsLeft.current > 0) {
          vy.current = JUMP_VY * 0.92
          jumpBufferedUntil.current = 0
          airJumpsLeft.current = 0
          squash.current = 1.15
          spawnRing(x.current, y.current + CAPOO_H)
          spawnBurst(x.current, y.current + CAPOO_H, '#38BDF8', 8)
        }
      }
      if (!jumpHeld.current && vy.current < JUMP_CUT_VY) vy.current = JUMP_CUT_VY

      const prevY = y.current
      vy.current += GRAVITY * dt
      let nextY = y.current + vy.current * dt

      const footHalf = CAPOO_W * 0.22
      let landed = false
      if (vy.current >= 0 && t > dropThroughUntil.current) {
        const wasm = wasmSimRef.current
        let hitWord: (typeof words)[number] | null = null
        let needJsFallback = !wasm || words.length > 64
        if (wasm && words.length > 0) {
          const rectBuf = wasm.platformRects
          const limit = Math.min(words.length, 64)
          for (let i = 0; i < limit; i++) {
            const b = i * 3
            rectBuf[b] = words[i].left
            rectBuf[b + 1] = words[i].right
            rectBuf[b + 2] = words[i].top
          }
          const idx = wasm.platformerFindLanding(
            limit,
            x.current,
            footHalf,
            prevY + CAPOO_H,
            nextY + CAPOO_H,
            LAND_TOLERANCE,
          )
          if (idx >= 0) {
            if (!isWordCovered(words[idx])) {
              hitWord = words[idx]
              needJsFallback = false
            } else {
              needJsFallback = true
            }
          }
        }
        if (!hitWord && needJsFallback) {
          for (const word of words) {
            if (x.current + footHalf < word.left || x.current - footHalf > word.right) continue
            if (prevY + CAPOO_H > word.top + LAND_TOLERANCE || nextY + CAPOO_H < word.top - 2) continue
            if (isWordCovered(word)) continue
            hitWord = word
            break
          }
        }
        if (hitWord) {
          nextY = hitWord.top - CAPOO_H
          if (!wasGrounded.current && vy.current > 180) {
            squash.current = -0.85
            spawnBurst(x.current, nextY + CAPOO_H, 'rgba(6, 113, 164, 0.38)', 4)
          }
          vy.current = 0
          landed = true
          airJumpsLeft.current = 1
          reachedSlug.current = hitWord.key
        }
      }
      wasGrounded.current = landed
      if (landed) lastGroundedAt.current = t
      y.current = nextY

      // Touching the card's flag advances to the next card, or wins.
      const capooBox = {
        left: x.current - CAPOO_W / 2,
        right: x.current + CAPOO_W / 2,
        top: y.current,
        bottom: y.current + CAPOO_H,
      }
      for (const flag of flagRects(slug)) {
        if (capooBox.right < flag.left || capooBox.left > flag.right) continue
        if (capooBox.bottom < flag.top || capooBox.top > flag.bottom) continue
        if (!reachedFlags.current.has(flag.key)) {
          reachedFlags.current.add(flag.key)
          flag.el.classList.add('flag-reached')
          setFlagsReached(reachedFlags.current.size)
          THEME_CONFETTI_COLORS.slice(0, 5).forEach((c) =>
            spawnBurst((flag.left + flag.right) / 2, (flag.top + flag.bottom) / 2, c, 4),
          )
          const rawMs = performance.now() - runStartedAtRef.current
          const splitMs =
            flag.key === FINAL_PROJECT_SLUG
              ? Math.max(3000, Math.round(rawMs - starsCountRef.current * STAR_BONUS_MS))
              : Math.max(0, Math.round(rawMs - starsCountRef.current * STAR_BONUS_MS))
          runFlagSplitsRef.current[flag.key] = splitMs
          const pbSplitMs = pbGhostRef.current?.flagSplits[flag.key]
          if (typeof pbSplitMs === 'number') {
            const deltaMs = splitMs - pbSplitMs
            const deltaText = formatSplitDelta(deltaMs)
            const ahead = deltaMs <= 0
            setLastSplit({ text: deltaText, ahead })
            spawnPopup(
              (flag.left + flag.right) / 2,
              flag.top - 28,
              deltaText,
              ahead ? '#047857' : '#C2410C',
            )
          }
          spawnPopup((flag.left + flag.right) / 2, flag.top - 10, 'CARD CLEAR!', '#0671A4')
          if (flag.key === FINAL_PROJECT_SLUG) {
            playWinChime()
            launchThemeConfetti({ x: (flag.left + flag.right) / 2, y: (flag.top + flag.bottom) / 2 })
            const totalMs = splitMs
            if (runKeyframesRef.current.length < MAX_GHOST_FRAMES) {
              runKeyframesRef.current.push({ t: rawMs, x: x.current, y: y.current, facing: facing.current })
            }
            if (!pbGhostRef.current || totalMs < pbGhostRef.current.totalMs) {
              const saved = savePbGhost(totalMs, window.innerWidth, runFlagSplitsRef.current, runKeyframesRef.current)
              if (saved) {
                pbGhostRef.current = saved
                setPbGhost(saved)
              }
            }
            setElapsedMs(totalMs)
            recordArcadeScore('platformer', totalMs)
            setPhaseSync('won')
          } else {
            playStreak(reachedFlags.current.size)
            advanceRef.current()
          }
        }
        break
      }

      if (y.current + CAPOO_H < 0) setPhaseSync('dead-top')
      if (activeCardRect) {
        if (y.current > activeCardRect.bottom - 4) setPhaseSync('dead-bottom')
      } else if (y.current > window.innerHeight + 40) {
        setPhaseSync('dead-bottom')
      }

      if (
        phaseRef.current === 'playing' &&
        t > safeUntilRef.current &&
        !reachedFlags.current.has(slug) &&
        isNextCardTouching(slug, x.current, y.current, y.current + CAPOO_H)
      ) {
        setPhaseSync('dead-squish')
      }

      if (
        rawElapsed - lastGhostSampleAtRef.current >= GHOST_SAMPLE_MS &&
        runKeyframesRef.current.length < MAX_GHOST_FRAMES
      ) {
        runKeyframesRef.current.push({ t: rawElapsed, x: x.current, y: y.current, facing: facing.current })
        lastGhostSampleAtRef.current = rawElapsed
      }

      drawGhost(rawElapsed)
      drawCapoo()
      renderFx(dt, t, slug, words)
      raf = requestAnimationFrame(step)
    }

    raf = requestAnimationFrame(step)
    return () => cancelAnimationFrame(raf)
  }, [drawCapoo, drawGhost, placeOnFirstWord, setPhaseSync, spawnBurst, spawnPopup, spawnRing])

  useEffect(() => {
    if (!import.meta.env.DEV) return
    const w = window as Window & { __capooTest?: { touchFlag: () => boolean } }
    w.__capooTest = {
      touchFlag: () => {
        const flag = flagRects().find((f) => f.key === PROJECT_SLUGS[cardIdx.current])
        if (!flag || teleporting.current) return false
        x.current = (flag.left + flag.right) / 2
        y.current = (flag.top + flag.bottom) / 2 - CAPOO_H / 2
        vy.current = 0
        return true
      },
    }
    return () => { delete w.__capooTest }
  }, [])

  const beginPlay = useCallback(() => {
    moveLeft.current = false
    moveRight.current = false
    placeOnFirstWord(PROJECT_SLUGS[0])
    vy.current = 0
    airJumpsLeft.current = 1
    squash.current = 0
    drawCapoo()
    starsByCard.current = {}
    starsCountRef.current = 0
    setStarsCollected(0)
    setLiveMs(0)
    runStartedAtRef.current = performance.now()
    safeUntilRef.current = performance.now() + 450
    clearActiveRunTicket('platformer')
    void startArcadeRun('platformer')
    resetGhostRun()
    initStarsForCard(PROJECT_SLUGS[0])
    setElapsedMs(null)
    setPhaseSync('playing')
    startCardRace(0)
  }, [drawCapoo, initStarsForCard, placeOnFirstWord, resetGhostRun, setPhaseSync, startCardRace])

  const showControls = isMobile && phase !== 'intro'

  return (
    <div className="pointer-events-none fixed inset-0 z-[100]">
      <canvas ref={fxCanvasRef} className="pointer-events-none fixed inset-0 h-full w-full" aria-hidden="true" />

      {phase !== 'intro' && (
        <>
          <div
            data-game-ui
            className="pointer-events-none absolute left-1/2 top-4 flex -translate-x-1/2 items-center gap-4 whitespace-nowrap rounded-full px-4 py-1.5 tabular-nums text-xs font-medium"
            style={{
              color: COLOR.heading,
              background: 'rgba(255,255,255,0.88)',
              border: `1px solid ${PRIMARY.a20}`,
              backdropFilter: 'blur(8px)',
            }}
          >
            <span>Card <strong style={{ color: COLOR.primary }}>{Math.min(flagsReached + 1, PROJECT_SLUGS.length)}/{PROJECT_SLUGS.length}</strong></span>
            <span>Time <strong style={{ color: COLOR.primary }}>{formatRunClock(liveMs)}</strong></span>
            {lastSplit ? (
              <span style={{ color: lastSplit.ahead ? '#047857' : '#C2410C', fontWeight: 600 }}>
                {lastSplit.text}
              </span>
            ) : pbGhost ? (
              <span style={{ color: '#0284C7' }}>PB <strong>{formatRunClock(pbGhost.totalMs)}</strong></span>
            ) : null}
            <span>★ <strong style={{ color: '#B45309' }}>{starsCollected}</strong></span>
          </div>

          <div data-game-ui className="pointer-events-auto absolute right-4 top-4 flex items-center gap-2">
            <button
              type="button"
              onClick={(e) => { e.stopPropagation(); restart() }}
              className="cursor-pointer rounded-full px-3 py-1.5 text-xs font-medium transition-colors hover:bg-white"
              style={{
                color: COLOR.primary,
                background: 'rgba(255,255,255,0.88)',
                border: `1px solid ${PRIMARY.a25}`,
                backdropFilter: 'blur(6px)',
              }}
            >
              Restart
            </button>
            <button
              type="button"
              onClick={(e) => { e.stopPropagation(); onExit() }}
              className="cursor-pointer rounded-full px-3 py-1.5 text-xs font-medium transition-colors hover:bg-white"
              style={{
                color: COLOR.primary,
                background: 'rgba(255,255,255,0.88)',
                border: `1px solid ${PRIMARY.a25}`,
                backdropFilter: 'blur(6px)',
              }}
            >
              Exit
            </button>
          </div>
        </>
      )}

      {phase === 'intro' && <PlatformerIntro isMobile={isMobile} onStart={beginPlay} onExit={onExit} />}

      {showControls && (
        <TouchControls
          onLeft={(down) => { moveLeft.current = down; if (down) facing.current = -1 }}
          onRight={(down) => { moveRight.current = down; if (down) facing.current = 1 }}
          onJump={(down) => {
            if (down) jumpBufferedUntil.current = performance.now() + JUMP_BUFFER_MS
            jumpHeld.current = down
          }}
          onDrop={() => {
            dropThroughUntil.current = performance.now() + 210
            if (vy.current < 120) vy.current = 120
          }}
        />
      )}

      <div
        ref={ghostCapooRef}
        className="pointer-events-none absolute"
        aria-hidden="true"
        style={{
          top: 0,
          left: 0,
          width: CAPOO_W,
          height: CAPOO_H,
          willChange: 'transform',
          visibility: 'hidden',
          opacity: 0.44,
        }}
      >
        <img
          src="/capoo-run.webp"
          alt=""
          draggable={false}
          style={{
            width: '100%',
            height: '100%',
            objectFit: 'contain',
            pointerEvents: 'none',
            filter: 'hue-rotate(10deg) saturate(1.3) brightness(1.12) drop-shadow(0 2px 5px rgba(14, 165, 233, 0.32))',
          }}
        />
      </div>

      <div
        ref={capooRef}
        className="absolute"
        style={{
          top: 0,
          left: 0,
          width: CAPOO_W,
          height: CAPOO_H,
          willChange: 'transform',
          visibility: phase === 'intro' ? 'hidden' : 'visible',
        }}
      >
        <img
          src="/capoo-run.webp"
          alt="Capoo"
          draggable={false}
          style={{
            width: '100%',
            height: '100%',
            objectFit: 'contain',
            pointerEvents: 'none',
            filter: 'drop-shadow(0 5px 7px rgba(6, 113, 164, 0.28))',
          }}
        />
      </div>

      {isOver(phase) && (
        // Read during render on purpose: the run is over, so this ref is frozen.
        // eslint-disable-next-line react-hooks/refs
        <PlatformerEnd phase={phase} reachedSlug={reachedSlug.current} elapsedMs={elapsedMs} onRestart={restart} onExit={onExit} />
      )}
    </div>
  )
}
