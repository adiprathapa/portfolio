import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { motion, useReducedMotion } from 'framer-motion'
import { Section } from './ui/section'
import { PillButton } from './ui/pill-button'
import { ArrowIcon, RestartIcon } from './ui/icons'
import { useSnakeGame } from './github/useSnakeGame'
import {
  fetchHeatmap,
  trimFutureDays,
  buildMonthLabels,
  GITHUB_USER,
  HEATMAP_YEAR,
  ROWS,
  EMPTY_CELL,
} from './github/contributions'
import { COLOR, SURFACE, TEXT } from '../lib/theme'
import { lerp } from '../lib/math'
import { useIsDesktop } from '../hooks/useMediaQuery'

const LEVEL_COLORS = [SURFACE.panel, '#BAE0F5', '#7CCAF0', COLOR.accent, COLOR.primary]
const SNAKE_HEAD = COLOR.ink
const SNAKE_TAIL = '#38bdf8'

/** Blends two `#rrggbb` strings for the snake's head-to-tail gradient. */
function blendHex(from: string, to: string, t: number) {
  const channel = (hex: string, offset: number) => parseInt(hex.slice(offset, offset + 2), 16)
  const mix = (offset: number) => Math.round(lerp(channel(from, offset), channel(to, offset), t))
  return `rgb(${mix(1)},${mix(3)},${mix(5)})`
}

/** Cell and gap size, plus how many columns currently fit. */
function useGridMetrics(wrapRef: React.RefObject<HTMLDivElement | null>) {
  const isDesktop = useIsDesktop()
  const cell = isDesktop ? 18 : 14
  const gap = isDesktop ? 4 : 3
  const [visibleCols, setVisibleCols] = useState<number | undefined>()

  useEffect(() => {
    const el = wrapRef.current
    if (!el) return
    const measure = () => setVisibleCols(Math.max(1, Math.floor((el.clientWidth + gap) / (cell + gap))))
    measure()
    window.addEventListener('resize', measure)
    const ro = new ResizeObserver(measure)
    ro.observe(el)
    return () => {
      window.removeEventListener('resize', measure)
      ro.disconnect()
    }
  }, [wrapRef, cell, gap])

  return { cell, gap, visibleCols, stride: cell + gap }
}

export function GithubHeatmap() {
  const wrapRef = useRef<HTMLDivElement>(null)
  const { cell, gap, visibleCols, stride } = useGridMetrics(wrapRef)
  const reducedMotion = useReducedMotion()

  const [grid, setGrid] = useState<number[][]>([])
  const [total, setTotal] = useState(0)
  const [loading, setLoading] = useState(true)
  const [unavailable, setUnavailable] = useState(false)
  const [linkHovered, setLinkHovered] = useState(false)

  useEffect(() => {
    let cancelled = false
    fetchHeatmap()
      .then(({ weeks, total: nextTotal }) => {
        if (cancelled) return
        setGrid(trimFutureDays(weeks))
        setTotal(nextTotal)
        setLoading(false)
      })
      .catch(() => {
        if (cancelled) return
        // Hide the graph rather than showing made-up activity.
        setUnavailable(true)
        setLoading(false)
      })
    return () => { cancelled = true }
  }, [])

  const gameColumns = useCallback(
    () => Math.floor(((wrapRef.current?.clientWidth ?? 800) + gap) / stride),
    [gap, stride],
  )
  const game = useSnakeGame({ source: grid, columns: gameColumns })
  const monthLabels = useMemo(() => buildMonthLabels(grid), [grid])

  const isGame = game.phase !== 'idle'
  const idleStartCol = Math.max(0, grid.length - (visibleCols ?? grid.length))
  const displayGrid = isGame ? game.liveGrid : grid.slice(idleStartCol)
  const colOffset = isGame ? game.startCol : idleStartCol

  // Precompute the snake's cells and their gradient each tick so the render is a lookup.
  const snakeColors = new Map<string, string>()
  if (isGame) {
    const length = game.snake.length
    game.snake.forEach((cell, i) => {
      snakeColors.set(`${cell.c},${cell.r}`, i === 0 ? SNAKE_HEAD : blendHex(SNAKE_HEAD, SNAKE_TAIL, i / Math.max(1, length - 1)))
    })
  }

  // Precompute the AI solver's live lookahead trail (step index -> normalized progress).
  const aiTrail = new Map<string, { t: number; isGoal: boolean }>()
  if (isGame && game.aiMode && game.aiPath.length > 0) {
    const pathLen = game.aiPath.length
    game.aiPath.forEach((pt, i) => {
      const key = `${pt.c},${pt.r}`
      if (!snakeColors.has(key) && !aiTrail.has(key)) {
        aiTrail.set(key, {
          t: pathLen > 1 ? i / (pathLen - 1) : 1,
          isGoal: i === pathLen - 1,
        })
      }
    })
  }

  const cellColor = (c: number, r: number, level: number) => {
    if (level === EMPTY_CELL) return 'transparent'
    if (isGame && game.bonusCell && game.bonusCell.c === c && game.bonusCell.r === r) return '#EAB308'
    const snakeCol = isGame ? snakeColors.get(`${c},${r}`) : undefined
    if (snakeCol) return snakeCol
    const trail = isGame && game.aiMode ? aiTrail.get(`${c},${r}`) : undefined
    if (trail && level === 0) {
      const alpha = (0.24 - trail.t * 0.11).toFixed(2)
      return `rgba(6, 113, 164, ${alpha})`
    }
    return LEVEL_COLORS[level] || LEVEL_COLORS[0]
  }

  const boardWidth = isGame && game.columnCount > 0
    ? game.columnCount * stride - gap
    : grid.length > idleStartCol
      ? (grid.length - idleStartCol) * stride - gap
      : 'fit-content'

  const fadeOldestEdge = idleStartCol > 0 ? 'linear-gradient(to left, black 88%, transparent 100%)' : 'none'

  return (
    <Section id="github" className="!pb-[2vh] !pt-[8vh]">
      <div className="flex flex-col gap-8 lg:flex-row lg:items-center lg:justify-between lg:gap-12">
        <div
          ref={wrapRef}
          className="order-2 flex w-full min-w-0 flex-col items-center lg:order-1 lg:block lg:flex-1"
          style={{ colorScheme: 'light' }}
        >
          {unavailable ? null : loading ? (
            <div style={{ height: ROWS * cell + (ROWS - 1) * gap + 24 }} />
          ) : (
            <>
              <div className="overflow-visible" style={{ width: boardWidth, maxWidth: '100%', marginBottom: 4 }}>
                <div style={{ display: 'grid', gridTemplateRows: '1fr', gridAutoFlow: 'column', gridAutoColumns: `${cell}px`, gap: `0 ${gap}px` }}>
                  {displayGrid.map((_, c) => (
                    <div key={c} style={{ fontSize: cell < 16 ? 10 : 12, color: COLOR.body, whiteSpace: 'nowrap', lineHeight: 1.4 }}>
                      {monthLabels.find((m) => m.col === c + colOffset)?.label ?? ' '}
                    </div>
                  ))}
                </div>
              </div>

              <div
                className={`relative overflow-hidden ${game.phase === 'idle' ? 'github-heatmap-fade group cursor-pointer' : ''}`}
                role={game.phase === 'idle' ? 'button' : undefined}
                tabIndex={game.phase === 'idle' ? 0 : -1}
                aria-label={game.phase === 'idle' ? 'Play the contribution graph game' : undefined}
                onKeyDown={(e) => {
                  if (game.phase === 'idle' && (e.key === 'Enter' || e.key === ' ')) {
                    e.preventDefault()
                    game.play()
                  }
                }}
                style={{
                  width: boardWidth,
                  maxWidth: '100%',
                  minHeight: game.phase === 'over' ? 160 : undefined,
                  display: game.phase === 'over' ? 'flex' : undefined,
                  alignItems: game.phase === 'over' ? 'center' : undefined,
                  // The newest week sits on the right, so fade the oldest edge,
                  // and only when earlier weeks are actually cut off.
                  ...(game.phase === 'idle' ? { maskImage: fadeOldestEdge, WebkitMaskImage: fadeOldestEdge } : {}),
                  touchAction: game.phase === 'playing' ? 'none' : 'pan-y',
                  WebkitUserSelect: 'none',
                  userSelect: 'none',
                }}
                onClick={() => { if (game.phase === 'idle') game.play() }}
                {...game.touchHandlers}
              >
                <div
                  className={game.phase === 'idle' ? 'transition-opacity duration-200 group-hover:opacity-15' : ''}
                  style={{
                    display: 'grid',
                    gridTemplateRows: `repeat(${ROWS}, ${cell}px)`,
                    gridAutoFlow: 'column',
                    gridAutoColumns: `${cell}px`,
                    gap: `${gap}px`,
                    opacity: game.phase === 'over' ? 0.15 : undefined,
                  }}
                >
                  {displayGrid.map((week, c) =>
                    week.map((level, r) => {
                      const liveLevel = isGame ? (game.liveGrid[c]?.[r] ?? level) : level
                      const isBonus = isGame && game.bonusCell?.c === c && game.bonusCell?.r === r
                      const trail = isGame && game.aiMode && liveLevel !== EMPTY_CELL && !isBonus
                        ? aiTrail.get(`${c},${r}`)
                        : undefined
                      const trailShadow = trail
                        ? trail.isGoal
                          ? 'inset 0 0 0 1.5px rgba(6, 113, 164, 0.55)'
                          : 'inset 0 0 0 1px rgba(6, 113, 164, 0.24)'
                        : undefined
                      return (
                        <div
                          key={`${c}-${r}`}
                          style={{
                            width: cell,
                            height: cell,
                            borderRadius: isBonus ? 4 : 2,
                            backgroundColor: cellColor(c, r, liveLevel),
                            boxShadow: isBonus ? '0 0 10px rgba(234, 179, 8, 0.7)' : trailShadow,
                            transition: isGame && !reducedMotion ? 'background-color 60ms' : 'none',
                          }}
                        />
                      )
                    }),
                  )}
                </div>

                {game.phase === 'idle' && (
                  <div className="pointer-events-none absolute inset-0 flex items-center justify-center opacity-0 transition-opacity duration-200 group-hover:opacity-100">
                    <span style={{ color: COLOR.primary, fontWeight: 400, fontSize: 15 }}>Click to play Snake</span>
                  </div>
                )}

                {game.phase === 'playing' && (
                  <div className="pointer-events-none absolute right-2 top-1 flex select-none items-center gap-2 tabular-nums">
                    {game.aiMode && (
                      <span className="rounded-full px-1.5 py-0.5 text-[11px] font-medium" style={{ background: 'rgba(6, 113, 164, 0.12)', color: COLOR.primary }}>
                        AI
                      </span>
                    )}
                    {game.bonusFlash && (
                      <span className="rounded-full px-1.5 py-0.5 text-[11px] font-semibold" style={{ background: 'rgba(234, 179, 8, 0.2)', color: '#A16207' }}>
                        {game.bonusFlash}
                      </span>
                    )}
                    {game.streak >= 3 && (
                      <span className="rounded-full px-1.5 py-0.5 text-[11px] font-medium" style={{ background: 'rgba(6, 113, 164, 0.12)', color: COLOR.primary }}>
                        {game.streak}x streak
                      </span>
                    )}
                    <span style={{ color: COLOR.primary, fontWeight: 600, fontSize: 13 }}>
                      {game.score}
                    </span>
                  </div>
                )}

                {game.phase === 'over' && (
                  <div className="absolute inset-0 flex flex-col items-center justify-center rounded-xl px-3 py-2 text-center">
                    <span style={{ color: COLOR.ink, fontWeight: 500, fontSize: 17 }}>
                      {game.usedAi
                        ? (game.cleared ? 'AI Cleared the Board' : 'AI Run Complete')
                        : (game.cleared ? 'You Win!' : 'Game Over')}
                    </span>
                    <span style={{ color: COLOR.primary, fontWeight: 400, fontSize: 13, marginTop: 2 }}>
                      {game.usedAi
                        ? `Score: ${game.score} · Human leaderboard unaffected`
                        : (game.score > 0 && game.score >= game.best ? `New Best Score: ${game.score}` : `Score: ${game.score}`)}
                    </span>
                    <div className="mt-2.5 flex flex-wrap items-center justify-center gap-2">
                      <PillButton
                        className="group px-3.5 py-1.5 text-[13px]"
                        onClick={(e) => { e.stopPropagation(); game.play() }}
                      >
                        <span className="inline-flex items-center gap-1.5">
                          <RestartIcon />
                          <span>Play Again</span>
                        </span>
                      </PillButton>
                      <PillButton
                        variant="soft"
                        className="px-3.5 py-1.5 text-[13px]"
                        onClick={(e) => { e.stopPropagation(); game.playAi() }}
                      >
                        Watch AI
                      </PillButton>
                      <PillButton
                        variant="soft"
                        className="px-3.5 py-1.5 text-[13px]"
                        onClick={(e) => { e.stopPropagation(); game.exit() }}
                      >
                        Exit
                      </PillButton>
                    </div>
                    <a
                      href="/arcade?game=snake"
                      onClick={(e) => e.stopPropagation()}
                      className="mt-2 text-xs underline decoration-[#0671A4]/40 underline-offset-2 transition-opacity hover:opacity-70"
                      style={{ color: COLOR.primary }}
                    >
                      View Arcade leaderboard
                    </a>
                  </div>
                )}
              </div>

              <div
                className="flex items-center justify-between gap-3"
                style={{ width: boardWidth, maxWidth: '100%', marginTop: 6, fontSize: cell < 16 ? 11 : 13, color: COLOR.body }}
              >
                {game.phase === 'idle' && (
                  <>
                    <span>{total.toLocaleString()} contributions in {HEATMAP_YEAR}</span>
                    <div className="flex items-center gap-3">
                      <button
                        type="button"
                        className="flex min-h-[32px] cursor-pointer select-none items-center gap-1.5 border-0 bg-transparent px-2 py-1.5 text-[11px] lg:hidden"
                        style={{ color: 'rgba(6, 113, 164, 0.8)' }}
                        onClick={game.play}
                      >
                        <motion.svg
                          className="size-2.5"
                          viewBox="0 0 24 24"
                          fill="currentColor"
                          aria-hidden="true"
                          animate={reducedMotion ? undefined : { scale: [1, 1.15, 1] }}
                          transition={{ duration: 1.4, repeat: Infinity, ease: 'easeInOut' }}
                        >
                          <path d="M5 3l14 9-14 9V3z" />
                        </motion.svg>
                        Snake
                      </button>
                      <button
                        type="button"
                        aria-pressed={false}
                        className="inline-flex min-h-[32px] cursor-pointer select-none items-center rounded-full border px-3 py-1 text-[11px] font-medium transition-colors hover:bg-[#0671A4]/10 lg:min-h-0 lg:px-2.5 lg:py-0.5 lg:text-[12px]"
                        style={{
                          color: COLOR.primary,
                          borderColor: 'rgba(6, 113, 164, 0.25)',
                          background: 'rgba(6, 113, 164, 0.05)',
                        }}
                        onClick={game.playAi}
                      >
                        Watch AI
                      </button>
                    </div>
                  </>
                )}
                {game.phase === 'playing' && (
                  <>
                    <span>
                      {game.aiMode ? (
                        <>
                          <span className="lg:hidden">WASM solver active</span>
                          <span className="hidden lg:inline">WASM solver active · Esc to quit</span>
                        </>
                      ) : (
                        <>
                          <span className="lg:hidden">Swipe to steer</span>
                          <span className="hidden lg:inline">Arrow keys to steer, Esc to quit</span>
                        </>
                      )}
                    </span>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        aria-pressed={game.aiMode}
                        className="cursor-pointer select-none rounded-full border px-2.5 py-0.5 text-[11px] font-medium transition-colors hover:bg-[#0671A4]/15 lg:text-[12px]"
                        style={{
                          color: game.aiMode ? '#FFFFFF' : COLOR.primary,
                          borderColor: game.aiMode ? COLOR.primary : 'rgba(6, 113, 164, 0.25)',
                          background: game.aiMode ? COLOR.primary : 'rgba(6, 113, 164, 0.05)',
                        }}
                        onClick={game.toggleAi}
                      >
                        {game.aiMode ? 'AI: On' : 'Watch AI'}
                      </button>
                      <button
                        type="button"
                        className="cursor-pointer select-none border-0 bg-transparent p-0 text-[11px] transition-opacity hover:opacity-70 lg:text-[12px]"
                        style={{ color: COLOR.body }}
                        onClick={game.exit}
                      >
                        Exit
                      </button>
                    </div>
                  </>
                )}
              </div>
            </>
          )}
        </div>

        <HeatmapCopy hovered={linkHovered} setHovered={setLinkHovered} />
      </div>
    </Section>
  )
}

function HeatmapCopy({ hovered, setHovered }: { hovered: boolean; setHovered: (v: boolean) => void }) {
  return (
    <div className="order-1 w-full lg:order-2 lg:w-auto lg:max-w-md lg:shrink-0 lg:text-right">
      <h2 className="gradient-text font-normal" style={{ fontSize: TEXT.h2 }}>View my projects on GitHub</h2>
      <p className="mt-3 leading-relaxed" style={{ color: COLOR.body, fontSize: TEXT.body }}>
        Every square is another commit toward open source work, research
        prototypes, and side projects. Browse the full set on GitHub.
      </p>
      <a
        href={`https://github.com/${GITHUB_USER}`}
        target="_blank"
        rel="noopener noreferrer"
        className="mt-4 inline-flex items-center gap-1.5 font-medium transition-opacity hover:opacity-70"
        style={{ color: COLOR.primary, fontSize: TEXT.body }}
        onMouseEnter={() => setHovered(true)}
        onMouseLeave={() => setHovered(false)}
      >
        <span>github.com/{GITHUB_USER}</span>
        <ArrowIcon hovered={hovered} size={13} />
      </a>
    </div>
  )
}
