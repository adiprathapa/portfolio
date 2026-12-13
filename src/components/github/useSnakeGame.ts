import { useCallback, useEffect, useRef, useState } from 'react'
import { EMPTY_CELL, ROWS } from './contributions'
import { playStreak, playWinChime } from '../../lib/arcadeAudio'
import { clearActiveRunTicket, recordArcadeScore, startArcadeRun } from '../../lib/arcadeScores'
import { getLoadedSimWasm, loadSimWasm } from '../../lib/simWasm'

const DIR_CODE: Record<Direction, number> = { UP: 0, DOWN: 1, LEFT: 2, RIGHT: 3 }
const CODE_DIR: readonly Direction[] = ['UP', 'DOWN', 'LEFT', 'RIGHT']

export type SnakePhase = 'idle' | 'playing' | 'over'
type Direction = 'UP' | 'DOWN' | 'LEFT' | 'RIGHT'
export interface Cell { r: number; c: number }

const BASE_MS = 135
const MIN_MS = 72
const AI_BASE_MS = 95
const AI_MIN_MS = 55
/** Milliseconds shaved off the tick for each contribution eaten. */
const ACCEL_MS = 2
const SWIPE_THRESHOLD = 22
const MAX_QUEUED_TURNS = 2

const OPPOSITE: Record<Direction, Direction> = { UP: 'DOWN', DOWN: 'UP', LEFT: 'RIGHT', RIGHT: 'LEFT' }

function prefersReducedMotion(): boolean {
  return typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches
}

/** Graceful JS fallback when WASM hasn't finished loading yet: pick a safe non-reversing direction. */
function fallbackAiDirection(
  g: number[][],
  body: Cell[],
  cols: number,
  curDir: Direction,
  bonus: Cell | null,
): Direction {
  const head = body[0]
  const opp = OPPOSITE[curDir]
  const candidates: Direction[] = ['UP', 'DOWN', 'LEFT', 'RIGHT'].filter((d) => d !== opp) as Direction[]
  let bestDir: Direction = curDir
  let bestScore = -Infinity

  for (const d of candidates) {
    let r = head.r
    let c = head.c
    const advance = () => {
      if (d === 'UP') r--
      else if (d === 'DOWN') r++
      else if (d === 'LEFT') c--
      else c++
      if (r < 0) r = ROWS - 1
      if (r >= ROWS) r = 0
      if (c < 0) c = cols - 1
      if (c >= cols) c = 0
    }
    advance()
    let skipped = 0
    while (g[c]?.[r] === EMPTY_CELL && skipped < ROWS * cols) {
      advance()
      skipped++
    }
    const val = g[c]?.[r]
    if (val === undefined || val === EMPTY_CELL) continue
    const hitBonus = bonus !== null && bonus.c === c && bonus.r === r
    const willEat = val > 0 || hitBonus
    const hitSelf = body.some((s, i) => s.r === r && s.c === c && (willEat || i < body.length - 1))
    if (hitSelf) continue

    const score = hitBonus ? 100 : val > 0 ? 50 : 1
    if (score > bestScore) {
      bestScore = score
      bestDir = d
    }
  }
  return bestDir
}

interface SnakeOptions {
  /** Pristine contribution grid, indexed `[week][day]`. */
  source: number[][]
  /** Visible columns available to the game, measured at start. */
  columns: () => number
}

/**
 * Snake played on the contribution graph. The grid doubles as the board: every
 * square with contributions is food, and eating it clears the square.
 */
export function useSnakeGame({ source, columns }: SnakeOptions) {
  const [phase, setPhase] = useState<SnakePhase>('idle')
  const [score, setScore] = useState(0)
  const [best, setBest] = useState(0)
  const [streak, setStreak] = useState(0)
  const [bonusCell, setBonusCell] = useState<Cell | null>(null)
  const [bonusFlash, setBonusFlash] = useState<string | null>(null)
  const [startCol, setStartCol] = useState(0)
  const [tick, setTick] = useState(0)
  const [aiMode, setAiMode] = useState(false)
  const [usedAi, setUsedAi] = useState(false)

  const grid = useRef<number[][]>([])
  const snake = useRef<Cell[]>([])
  const aiPath = useRef<Cell[]>([])
  const aiModeRef = useRef(false)
  const usedAiRef = useRef(false)
  const direction = useRef<Direction>('RIGHT')
  const directionQueue = useRef<Direction[]>([])
  const phaseRef = useRef<SnakePhase>('idle')
  const scoreRef = useRef(0)
  const streakRef = useRef(0)
  const lastEatAt = useRef(0)
  const bonusRef = useRef<{ cell: Cell; expiresAt: number } | null>(null)
  const nextBonusAt = useRef(0)
  const speed = useRef(BASE_MS)
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  const gameCols = useRef(0)
  const foodLeft = useRef(0)
  const touchStart = useRef<{ x: number; y: number } | undefined>(undefined)

  const stopTimer = useCallback(() => {
    if (timer.current !== undefined) clearTimeout(timer.current)
    timer.current = undefined
  }, [])

  const syncGridAndRunAi = useCallback((cols: number): Direction | null => {
    const g = grid.current
    const body = snake.current
    const wasm = getLoadedSimWasm()
    if (!wasm) {
      void loadSimWasm()
      aiPath.current = []
      return fallbackAiDirection(g, body, cols, direction.current, bonusRef.current?.cell ?? null)
    }
    if (cols * ROWS > 512 || body.length === 0) {
      aiPath.current = []
      return null
    }
    const gridBuf = wasm.snakeGrid
    for (let cc = 0; cc < cols; cc++) {
      const col = g[cc]
      const base = cc * ROWS
      for (let rr = 0; rr < ROWS; rr++) {
        gridBuf[base + rr] = col?.[rr] ?? EMPTY_CELL
      }
    }
    const bodyBuf = wasm.snakeBody
    const blen = Math.min(body.length, 512)
    for (let i = 0; i < blen; i++) {
      bodyBuf[i] = body[i].c * ROWS + body[i].r
    }
    const bonus = bonusRef.current?.cell
    const bonusIdx = bonus ? bonus.c * ROWS + bonus.r : -1
    const dirCode = wasm.snakeAiStep(cols, ROWS, blen, DIR_CODE[direction.current], bonusIdx)
    const pathLen = wasm.snakeAiPathLen()
    const pathBuf = wasm.snakePath
    const nextPath: Cell[] = []
    for (let i = 0; i < pathLen; i++) {
      const idx = pathBuf[i]
      nextPath.push({ c: Math.floor(idx / ROWS), r: idx % ROWS })
    }
    aiPath.current = nextPath
    return dirCode >= 0 && dirCode < 4 ? CODE_DIR[dirCode] : null
  }, [])

  const end = useCallback(() => {
    phaseRef.current = 'over'
    setPhase('over')
    aiPath.current = []
    stopTimer()
    // Keep the global Arcade leaderboard strictly human — never submit AI-assisted runs.
    if (!usedAiRef.current) {
      setBest((b) => Math.max(b, scoreRef.current))
      if (scoreRef.current > 0) recordArcadeScore('snake', scoreRef.current)
    }
  }, [stopTimer])

  // Kept in a ref so the scheduled timeout always calls the latest closure.
  const step = useRef<() => void>(() => {})

  const scheduleNext = useCallback(() => {
    stopTimer()
    if (phaseRef.current !== 'playing') return
    timer.current = setTimeout(() => step.current(), speed.current)
  }, [stopTimer])

  // eslint-disable-next-line react-hooks/refs
  step.current = () => {
    if (phaseRef.current !== 'playing') return
    const g = grid.current
    const body = snake.current
    const cols = gameCols.current
    if (cols <= 0 || body.length === 0) {
      end()
      return
    }

    const wasm = getLoadedSimWasm()
    if (!wasm) void loadSimWasm()

    const now = performance.now()
    if (bonusRef.current && now >= bonusRef.current.expiresAt) {
      bonusRef.current = null
      setBonusCell(null)
    }
    if (!bonusRef.current && now >= nextBonusAt.current && scoreRef.current >= 3) {
      let picked: Cell | null = null
      if (wasm && cols * ROWS <= 512) {
        const gridBuf = wasm.snakeGrid
        for (let cc = 0; cc < cols; cc++) {
          const col = g[cc]
          const base = cc * ROWS
          for (let rr = 0; rr < ROWS; rr++) {
            gridBuf[base + rr] = col?.[rr] ?? EMPTY_CELL
          }
        }
        const occBuf = wasm.snakeOcc
        occBuf.fill(0, 0, cols * ROWS)
        for (let i = 0; i < body.length; i++) {
          const idx = body[i].c * ROWS + body[i].r
          if (idx >= 0 && idx < 512) occBuf[idx] = 1
        }
        const seed = ((now * 1000) | 0) ^ (scoreRef.current * 2654435761)
        const packed = wasm.snakePickBonus(cols, ROWS, seed >>> 0)
        if (packed >= 0) picked = { c: packed >> 8, r: packed & 0xff }
      } else {
        const open: Cell[] = []
        for (let cc = 0; cc < cols; cc++) {
          for (let rr = 0; rr < ROWS; rr++) {
            if (g[cc]?.[rr] === 0 && !body.some((s) => s.c === cc && s.r === rr)) {
              open.push({ c: cc, r: rr })
            }
          }
        }
        if (open.length > 0) picked = open[Math.floor(Math.random() * open.length)]
      }
      if (picked) {
        bonusRef.current = { cell: picked, expiresAt: now + 7000 }
        setBonusCell(picked)
        nextBonusAt.current = now + 13000
      }
    }

    if (aiModeRef.current) {
      const aiDir = syncGridAndRunAi(cols)
      if (aiDir) direction.current = aiDir
    } else {
      const queued = directionQueue.current.shift()
      if (queued) direction.current = queued
    }

    let { r, c } = body[0]

    if (wasm && cols * ROWS <= 512) {
      if (!aiModeRef.current) {
        const gridBuf = wasm.snakeGrid
        for (let cc = 0; cc < cols; cc++) {
          const col = g[cc]
          const base = cc * ROWS
          for (let rr = 0; rr < ROWS; rr++) {
            gridBuf[base + rr] = col?.[rr] ?? EMPTY_CELL
          }
        }
      }
      const packed = wasm.snakeStepHead(cols, ROWS, c, r, DIR_CODE[direction.current])
      if (packed >= 0) {
        c = packed >> 8
        r = packed & 0xff
      }
    } else {
      const advance = () => {
        if (direction.current === 'UP') r--
        else if (direction.current === 'DOWN') r++
        else if (direction.current === 'LEFT') c--
        else c++

        if (r < 0) r = ROWS - 1
        if (r >= ROWS) r = 0
        if (c < 0) c = cols - 1
        if (c >= cols) c = 0
      }

      advance()
      // Calendar pad cells are visual blanks, so skip over them in the current
      // direction and let them behave like part of the wrapped edge.
      let skipped = 0
      while (g[c]?.[r] === EMPTY_CELL && skipped < ROWS * cols) {
        advance()
        skipped++
      }
    }

    const value = g[c]?.[r]
    const hitBonus = bonusRef.current !== null && bonusRef.current.cell.c === c && bonusRef.current.cell.r === r
    const willEat = (value !== undefined && value > 0) || hitBonus
    const hitSelf = body.some((s, i) => s.r === r && s.c === c && (willEat || i < body.length - 1))
    if (value === undefined || hitSelf) {
      end()
      return
    }

    body.unshift({ r, c })

    if (!willEat) {
      body.pop()
      if (streakRef.current > 0 && now - lastEatAt.current > 2600) {
        streakRef.current = 0
        setStreak(0)
      }
      if (aiModeRef.current && aiPath.current.length > 0) {
        aiPath.current = aiPath.current.slice(1)
      }
      setTick((t) => t + 1)
      scheduleNext()
      return
    }

    if (now - lastEatAt.current <= 2600) {
      streakRef.current += 1
    } else {
      streakRef.current = 1
    }
    lastEatAt.current = now
    setStreak(streakRef.current)
    if (!aiModeRef.current) playStreak(streakRef.current)

    if (hitBonus) {
      scoreRef.current += 3
      bonusRef.current = null
      setBonusCell(null)
      setBonusFlash('+3')
      setTimeout(() => setBonusFlash(null), 900)
    } else {
      scoreRef.current += 1
      g[c][r] = 0
      foodLeft.current--
    }
    setScore(scoreRef.current)

    if (foodLeft.current <= 0) {
      if (!aiModeRef.current) playWinChime()
      setTick((t) => t + 1)
      end()
      return
    }

    if (aiModeRef.current) syncGridAndRunAi(cols)
    setTick((t) => t + 1)

    const minSpeed = aiModeRef.current && !prefersReducedMotion() ? AI_MIN_MS : MIN_MS
    if (speed.current > minSpeed) {
      speed.current = Math.max(minSpeed, speed.current - ACCEL_MS)
    }
    scheduleNext()
  }

  const startGame = useCallback((asAi: boolean) => {
    if (source.length === 0) return
    void loadSimWasm()
    const cols = Math.min(source.length, Math.max(4, columns()))
    const from = source.length - cols
    setStartCol(from)
    grid.current = source.slice(from).map((week) => [...week])
    gameCols.current = cols

    let food = 0
    for (let c = 0; c < cols; c++) {
      for (let r = 0; r < ROWS; r++) {
        if (grid.current[c]?.[r] > 0) food++
      }
    }
    foodLeft.current = food

    const col = Math.max(2, Math.floor(cols / 4))
    const row = 3
    snake.current = [{ r: row, c: col }, { r: row, c: col - 1 }, { r: row, c: col - 2 }]
    for (const cell of snake.current) {
      if (grid.current[cell.c]?.[cell.r] === EMPTY_CELL) grid.current[cell.c][cell.r] = 0
    }

    aiModeRef.current = asAi
    usedAiRef.current = asAi
    setAiMode(asAi)
    setUsedAi(asAi)
    aiPath.current = []

    direction.current = 'RIGHT'
    directionQueue.current = []
    scoreRef.current = 0
    streakRef.current = 0
    lastEatAt.current = 0
    bonusRef.current = null
    nextBonusAt.current = performance.now() + 5000
    setScore(0)
    setStreak(0)
    setBonusCell(null)
    setBonusFlash(null)
    speed.current = asAi && !prefersReducedMotion() ? AI_BASE_MS : BASE_MS
    phaseRef.current = 'playing'
    setPhase('playing')
    if (asAi) {
      clearActiveRunTicket('snake')
      syncGridAndRunAi(cols)
    } else {
      void startArcadeRun('snake')
    }
    setTick((t) => t + 1)
    scheduleNext()
  }, [source, columns, scheduleNext, syncGridAndRunAi])

  const play = useCallback(() => startGame(false), [startGame])
  const playAi = useCallback(() => startGame(true), [startGame])

  const toggleAi = useCallback(() => {
    if (phaseRef.current === 'idle' || phaseRef.current === 'over') {
      startGame(true)
      return
    }
    const nextAi = !aiModeRef.current
    aiModeRef.current = nextAi
    setAiMode(nextAi)
    directionQueue.current = []
    if (nextAi) {
      usedAiRef.current = true
      setUsedAi(true)
      clearActiveRunTicket('snake')
      if (!prefersReducedMotion()) {
        speed.current = Math.min(speed.current, AI_BASE_MS)
      }
      syncGridAndRunAi(gameCols.current)
    } else {
      aiPath.current = []
      speed.current = Math.max(speed.current, MIN_MS)
    }
    setTick((t) => t + 1)
  }, [startGame, syncGridAndRunAi])

  const exit = useCallback(() => {
    stopTimer()
    phaseRef.current = 'idle'
    aiModeRef.current = false
    usedAiRef.current = false
    setAiMode(false)
    setUsedAi(false)
    aiPath.current = []
    directionQueue.current = []
    setPhase('idle')
    grid.current = source.map((week) => [...week])
  }, [source, stopTimer])

  const steer = useCallback((next: Direction) => {
    if (aiModeRef.current) return
    const queue = directionQueue.current
    if (queue.length < MAX_QUEUED_TURNS) {
      const reference = queue.length > 0 ? queue[queue.length - 1] : direction.current
      if (next === reference || OPPOSITE[next] === reference) return
      queue.push(next)
    } else {
      const prev = queue.length >= 2 ? queue[queue.length - 2] : direction.current
      if (next === prev || OPPOSITE[next] === prev || next === queue[queue.length - 1]) return
      queue[queue.length - 1] = next
    }
  }, [])

  const steerFromSwipe = useCallback((dx: number, dy: number) => {
    if (aiModeRef.current) return false
    if (Math.abs(dx) < SWIPE_THRESHOLD && Math.abs(dy) < SWIPE_THRESHOLD) return false
    if (Math.abs(dx) > Math.abs(dy)) steer(dx > 0 ? 'RIGHT' : 'LEFT')
    else steer(dy > 0 ? 'DOWN' : 'UP')
    return true
  }, [steer])

  useEffect(() => {
    const keyToDirection: Record<string, Direction> = {
      arrowup: 'UP', w: 'UP',
      arrowdown: 'DOWN', s: 'DOWN',
      arrowleft: 'LEFT', a: 'LEFT',
      arrowright: 'RIGHT', d: 'RIGHT',
    }
    const onKey = (e: KeyboardEvent) => {
      const normalized = e.key.toLowerCase()
      if (phaseRef.current === 'playing' && !aiModeRef.current && keyToDirection[normalized]) {
        e.preventDefault()
        steer(keyToDirection[normalized])
      } else if (phaseRef.current === 'over' && (e.key === 'Enter' || e.key === ' ')) {
        e.preventDefault()
        startGame(aiModeRef.current)
      } else if (e.key === 'Escape' && phaseRef.current !== 'idle') {
        e.preventDefault()
        exit()
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [exit, startGame, steer])

  useEffect(() => stopTimer, [stopTimer])

  const touchHandlers = {
    onTouchStart: useCallback((e: React.TouchEvent) => {
      if (phaseRef.current !== 'playing' || aiModeRef.current || e.touches.length !== 1) return
      touchStart.current = { x: e.touches[0].clientX, y: e.touches[0].clientY }
    }, []),
    onTouchMove: useCallback((e: React.TouchEvent) => {
      if (!touchStart.current || phaseRef.current !== 'playing' || aiModeRef.current || e.touches.length !== 1) return
      const touch = e.touches[0]
      if (steerFromSwipe(touch.clientX - touchStart.current.x, touch.clientY - touchStart.current.y)) {
        touchStart.current = { x: touch.clientX, y: touch.clientY }
      }
    }, [steerFromSwipe]),
    onTouchEnd: useCallback((e: React.TouchEvent) => {
      if (!touchStart.current || phaseRef.current !== 'playing' || aiModeRef.current) return
      const { x, y } = touchStart.current
      touchStart.current = undefined
      steerFromSwipe(e.changedTouches[0].clientX - x, e.changedTouches[0].clientY - y)
    }, [steerFromSwipe]),
    onTouchCancel: useCallback(() => { touchStart.current = undefined }, []),
  }

  // The board lives in refs because the tick runs at up to ~18 fps and must not
  // copy the entire grid per frame. Every tick bumps `tick`, so consumers that
  // depend on `tick` always see the latest `snake`, `aiPath`, and `liveGrid`.
  /* eslint-disable react-hooks/refs */
  return {
    phase,
    score,
    best,
    streak,
    bonusCell,
    bonusFlash,
    tick,
    aiMode,
    usedAi,
    /** First grid column shown while playing. */
    startCol,
    columnCount: gameCols.current,
    /** True when the board was cleared rather than lost. */
    cleared: foodLeft.current <= 0,
    liveGrid: grid.current,
    snake: snake.current,
    aiPath: aiPath.current,
    play,
    playAi,
    toggleAi,
    exit,
    touchHandlers,
  }
  /* eslint-enable react-hooks/refs */
}
