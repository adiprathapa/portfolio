import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { motion, useReducedMotion } from 'framer-motion'
import { ArrowIcon } from '../components/ui/icons'
import { goToHomeSection } from '../lib/homeSectionNavigation'
import {
  ARCADE_GAMES,
  GAME_BY_ID,
  fetchGlobalLeaderboard,
  getPersonalBest,
  readArcadeState,
  recordArcadeScore,
  saveArcadeInitials,
  sortLeaderboard,
  type ArcadeGameId,
  type LeaderboardEntry,
  type LocalArcadeState,
} from '../lib/arcadeScores'
import { COLOR, PRIMARY, SHADOW, TEXT } from '../lib/theme'

const EASE = [0.22, 1, 0.36, 1] as const
const REFLEX_ROUNDS = 5

const PODIUM_SLOTS = [
  { rank: 2, index: 1, height: 'h-28', accent: '#475569', bg: 'rgba(228, 239, 245, 0.55)' },
  { rank: 1, index: 0, height: 'h-36', accent: '#9A6700', bg: 'rgba(255, 255, 255, 0.95)' },
  { rank: 3, index: 2, height: 'h-24', accent: '#8A4C24', bg: 'rgba(228, 239, 245, 0.45)' },
] as const

type ReflexPhase = 'idle' | 'waiting' | 'lit' | 'early' | 'done'

function initialGameFromQuery(): ArcadeGameId {
  if (typeof window === 'undefined') return 'snake'
  const param = new URLSearchParams(window.location.search).get('game')
  if (param && param in GAME_BY_ID) return param as ArcadeGameId
  return 'snake'
}

function GameMark({ id, active }: { id: ArcadeGameId; active: boolean }) {
  const color = active ? COLOR.primary : '#4A6B82'
  const bg = active ? 'rgba(6, 113, 164, 0.12)' : 'rgba(6, 113, 164, 0.06)'

  return (
    <span
      className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl transition-colors"
      style={{ background: bg, color }}
      aria-hidden="true"
    >
      {id === 'snake' && (
        <svg width="20" height="20" viewBox="0 0 20 20" fill="none">
          <rect x="3" y="4" width="4" height="4" rx="1" fill="currentColor" opacity="0.45" />
          <rect x="8" y="4" width="4" height="4" rx="1" fill="currentColor" opacity="0.7" />
          <rect x="8" y="9" width="4" height="4" rx="1" fill="currentColor" />
          <rect x="13" y="9" width="4" height="4" rx="1" fill="currentColor" />
          <circle cx="15" cy="5.5" r="1.5" fill="currentColor" opacity="0.55" />
        </svg>
      )}
      {id === 'memory' && (
        <svg width="20" height="20" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
          <rect x="3" y="3.5" width="8" height="10" rx="2" />
          <rect x="9" y="6.5" width="8" height="10" rx="2" fill="rgba(228, 239, 245, 0.9)" />
        </svg>
      )}
      {id === 'stickers' && (
        <svg width="20" height="20" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
          <rect x="3" y="4" width="14" height="10" rx="2" />
          <path d="M2 16.5h16" />
          <circle cx="10" cy="9" r="1.6" fill="currentColor" stroke="none" />
        </svg>
      )}
      {id === 'throw' && (
        <svg width="20" height="20" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
          <rect x="5" y="5" width="10" height="11" rx="2" transform="rotate(-8 10 10.5)" />
          <path d="M13 3.5c2 0.8 3.2 2.2 3.8 4" opacity="0.6" />
        </svg>
      )}
      {id === 'platformer' && (
        <svg width="20" height="20" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
          <path d="M3.5 14.5h5M11.5 11.5h5" />
          <circle cx="6.5" cy="9" r="2" fill="currentColor" stroke="none" />
          <path d="M14 5.5v6M14 5.5l3 1.5-3 1.5" />
        </svg>
      )}
      {id === 'notfound' && (
        <svg width="20" height="20" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
          <path d="M2.5 6h15M2.5 10h15M2.5 14h15" opacity="0.4" />
          <rect x="7" y="8.5" width="5" height="3" rx="1.5" fill="currentColor" stroke="none" />
          <circle cx="15" cy="6" r="1.4" fill="currentColor" stroke="none" />
        </svg>
      )}
      {id === 'reflex' && (
        <svg width="20" height="20" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
          <path d="M11 2.5L5.5 11H10l-1 6.5L14.5 9H10l1-6.5Z" />
        </svg>
      )}
    </span>
  )
}

export function ArcadePage() {
  const reduceMotion = useReducedMotion()
  const [selectedGame, setSelectedGame] = useState<ArcadeGameId>(initialGameFromQuery)
  const [localState, setLocalState] = useState<LocalArcadeState>(() => readArcadeState())
  const [initialsInput, setInitialsInput] = useState(() => readArcadeState().initials)
  const [editingTag, setEditingTag] = useState(false)
  const [remoteMode, setRemoteMode] = useState<'global' | 'local'>('local')
  const [remoteEntries, setRemoteEntries] = useState<Record<ArcadeGameId, LeaderboardEntry[]>>({
    snake: [],
    memory: [],
    stickers: [],
    throw: [],
    platformer: [],
    notfound: [],
    reflex: [],
  })

  // Meta Podium Reflex game state (played directly on the 3 podium blocks).
  const [reflexPhase, setReflexPhase] = useState<ReflexPhase>('idle')
  const [litRank, setLitRank] = useState<number | null>(null)
  const [reflexTimes, setReflexTimes] = useState<number[]>([])
  const [lastHitMs, setLastHitMs] = useState<number | null>(null)
  const litAtRef = useRef<number>(0)
  const timerRef = useRef<number | undefined>(undefined)

  const clearReflexTimer = useCallback(() => {
    if (timerRef.current !== undefined) {
      window.clearTimeout(timerRef.current)
      timerRef.current = undefined
    }
  }, [])

  const scheduleNextFlash = useCallback(() => {
    clearReflexTimer()
    setLitRank(null)
    setReflexPhase('waiting')
    const delay = 700 + Math.random() * 1400
    timerRef.current = window.setTimeout(() => {
      const ranks = [1, 2, 3]
      const pick = ranks[Math.floor(Math.random() * ranks.length)]
      setLitRank(pick)
      litAtRef.current = performance.now()
      setReflexPhase('lit')
    }, delay)
  }, [clearReflexTimer])

  const startReflex = useCallback(() => {
    setSelectedGame('reflex')
    setReflexTimes([])
    setLastHitMs(null)
    scheduleNextFlash()
  }, [scheduleNextFlash])

  const stopReflex = useCallback(() => {
    clearReflexTimer()
    setReflexPhase('idle')
    setLitRank(null)
    setReflexTimes([])
    setLastHitMs(null)
  }, [clearReflexTimer])

  useEffect(() => clearReflexTimer, [clearReflexTimer])

  const refreshRemote = useCallback((game: ArcadeGameId) => {
    fetchGlobalLeaderboard(game).then((res) => {
      setRemoteMode(res.mode)
      if (res.mode === 'global') {
        setRemoteEntries((prev) => ({ ...prev, [game]: res.entries }))
      }
    })
  }, [])

  const handlePedestalHit = useCallback((rank: number) => {
    if (reflexPhase === 'idle' || reflexPhase === 'done') {
      if (selectedGame === 'reflex') startReflex()
      return
    }
    if (reflexPhase === 'waiting') {
      clearReflexTimer()
      setReflexPhase('early')
      timerRef.current = window.setTimeout(() => scheduleNextFlash(), 650)
      return
    }
    if (reflexPhase === 'lit') {
      if (rank !== litRank) return
      const elapsed = Math.max(80, Math.round(performance.now() - litAtRef.current))
      const nextTimes = [...reflexTimes, elapsed]
      setLastHitMs(elapsed)
      setReflexTimes(nextTimes)
      setLitRank(null)

      if (nextTimes.length >= REFLEX_ROUNDS) {
        clearReflexTimer()
        const avg = Math.round(nextTimes.reduce((a, b) => a + b, 0) / nextTimes.length)
        setReflexPhase('done')
        recordArcadeScore('reflex', avg)
        setLocalState(readArcadeState())
        window.setTimeout(() => refreshRemote('reflex'), 450)
      } else {
        scheduleNextFlash()
      }
    }
  }, [clearReflexTimer, litRank, reflexPhase, reflexTimes, refreshRemote, scheduleNextFlash, selectedGame, startReflex])

  // Keyboard shortcuts (1, 2, 3) while playing Podium Reflex.
  useEffect(() => {
    if (reflexPhase !== 'waiting' && reflexPhase !== 'lit') return
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === '1' || e.key === '2' || e.key === '3') {
        e.preventDefault()
        handlePedestalHit(Number(e.key))
      } else if (e.key === 'Escape') {
        stopReflex()
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [handlePedestalHit, reflexPhase, stopReflex])

  useEffect(() => {
    const refresh = () => setLocalState(readArcadeState())
    window.addEventListener('focus', refresh)
    window.addEventListener('storage', refresh)
    return () => {
      window.removeEventListener('focus', refresh)
      window.removeEventListener('storage', refresh)
    }
  }, [])

  useEffect(() => {
    let cancelled = false
    fetchGlobalLeaderboard(selectedGame).then((res) => {
      if (cancelled) return
      setRemoteMode(res.mode)
      if (res.mode === 'global') {
        setRemoteEntries((prev) => ({ ...prev, [selectedGame]: res.entries }))
      }
    })
    return () => {
      cancelled = true
    }
  }, [selectedGame])

  const activeConfig = GAME_BY_ID[selectedGame]

  const boardEntries = useMemo(() => {
    const remote = remoteMode === 'global' ? (remoteEntries[selectedGame] ?? []) : []
    const mine = localState.entries.filter((e) => e.game === selectedGame)
    const higher = activeConfig.higherIsBetter
    const byPlayer = new Map<string, LeaderboardEntry>()
    for (const entry of [...remote, ...mine]) {
      const curr = byPlayer.get(entry.initials)
      if (!curr || (higher ? entry.score > curr.score : entry.score < curr.score)) {
        byPlayer.set(entry.initials, entry)
      }
    }
    return sortLeaderboard(selectedGame, [...byPlayer.values()])
  }, [activeConfig.higherIsBetter, localState.entries, remoteEntries, remoteMode, selectedGame])

  const commitInitials = () => {
    const updated = saveArcadeInitials(initialsInput)
    setLocalState(updated)
    setInitialsInput(updated.initials)
    setEditingTag(false)
  }

  const fourthEntry = boardEntries[3] ?? null
  const userRankIndex = boardEntries.findIndex((e) => e.initials === localState.initials)
  const userOutsideTop5 = userRankIndex >= 5
  const fifthSlot = userOutsideTop5
    ? { rank: userRankIndex + 1, entry: boardEntries[userRankIndex], isUserOverflow: true }
    : { rank: 5, entry: boardEntries[4] ?? null, isUserOverflow: false }

  const topScore = boardEntries[0]?.score ?? 1
  const reflexActive = selectedGame === 'reflex' && reflexPhase !== 'idle'
  const reflexAverage =
    reflexTimes.length > 0 ? Math.round(reflexTimes.reduce((a, b) => a + b, 0) / reflexTimes.length) : null

  return (
    <div className="mx-auto min-h-[calc(100svh-4rem)] max-w-7xl px-6">
      <motion.header
        className="mt-10 lg:mt-16"
        initial={reduceMotion ? false : { opacity: 0, y: 14 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.45, ease: EASE }}
      >
        <h1 className="gradient-text font-normal" style={{ fontSize: TEXT.h1, lineHeight: 1.1 }}>
          Arcade
        </h1>
        <p className="mt-3" style={{ color: COLOR.body, fontSize: TEXT.body }}>
          Hidden games around the site.
        </p>
      </motion.header>

      <div className="mt-10 grid grid-cols-1 gap-10 lg:mt-12 lg:grid-cols-12 lg:items-stretch lg:gap-12">
        {/* Left: 5 game rows */}
        <section className="lg:col-span-5" aria-label="Games">
          <div style={{ borderTop: `1px solid ${PRIMARY.a15}` }}>
            {ARCADE_GAMES.map((game) => {
              const best = getPersonalBest(localState, game.id)
              const active = selectedGame === game.id
              return (
                <button
                  key={game.id}
                  type="button"
                  aria-pressed={active}
                  onClick={() => {
                    if (game.id !== 'reflex') stopReflex()
                    setSelectedGame(game.id)
                  }}
                  className="flex w-full cursor-pointer items-center gap-4 px-3 py-4 text-left transition-colors focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-[#0671A4]"
                  style={{
                    borderBottom: `1px solid ${PRIMARY.a15}`,
                    background: active ? 'rgba(255, 255, 255, 0.52)' : 'transparent',
                  }}
                >
                  <GameMark id={game.id} active={active} />

                  <div className="min-w-0 flex-1">
                    <span
                      className="block truncate text-lg font-normal transition-colors"
                      style={{ color: active ? COLOR.primary : COLOR.heading }}
                    >
                      {game.title}
                    </span>
                    {best && (
                      <span className="mt-0.5 block tabular-nums text-xs" style={{ color: COLOR.primary }}>
                        {game.formatScore(best.score, best.meta)}
                      </span>
                    )}
                  </div>
                </button>
              )
            })}
          </div>
        </section>

        {/* Right: frosted stage card with interactive 3-step podium */}
        <section
          className="flex flex-col justify-between rounded-3xl p-6 sm:p-8 lg:col-span-7"
          style={{
            background: 'rgba(255, 255, 255, 0.58)',
            border: `1px solid ${PRIMARY.a15}`,
            boxShadow: SHADOW.control,
            backdropFilter: 'blur(12px)',
            WebkitBackdropFilter: 'blur(12px)',
          }}
          aria-label="Leaderboard"
        >
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div>
              <h2 className="gradient-text font-normal" style={{ fontSize: TEXT.h2, lineHeight: 1.15 }}>
                {activeConfig.title}
              </h2>
              <div className="mt-1.5 flex items-center gap-1.5 text-xs" style={{ color: COLOR.body }}>
                <span>Playing as</span>
                {editingTag ? (
                  <form
                    onSubmit={(e) => {
                      e.preventDefault()
                      commitInitials()
                    }}
                    className="inline-flex items-center"
                  >
                    <input
                      autoFocus
                      type="text"
                      maxLength={3}
                      aria-label="3-letter player tag"
                      value={initialsInput}
                      onChange={(e) => setInitialsInput(e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, ''))}
                      onBlur={commitInitials}
                      className="w-12 border-b bg-transparent text-center tabular-nums text-xs font-semibold uppercase tracking-widest focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0671A4]"
                      style={{ color: COLOR.primary, borderColor: COLOR.primary }}
                    />
                  </form>
                ) : (
                  <button
                    type="button"
                    onClick={() => setEditingTag(true)}
                    aria-label={`Edit 3-letter player tag, currently ${localState.initials}`}
                    className="cursor-pointer border-b border-dashed tabular-nums font-semibold tracking-widest transition-opacity hover:opacity-75 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0671A4]"
                    style={{ color: COLOR.heading, borderColor: PRIMARY.a30 }}
                    title="Click to edit your 3-letter tag"
                  >
                    {localState.initials}
                  </button>
                )}
              </div>
            </div>

            {selectedGame === 'reflex' ? (
              <button
                type="button"
                onClick={reflexPhase === 'waiting' || reflexPhase === 'lit' || reflexPhase === 'early' ? stopReflex : startReflex}
                className="inline-flex shrink-0 cursor-pointer items-center gap-1.5 rounded-xl px-4 py-2 text-sm font-medium text-white transition-opacity hover:opacity-90 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0671A4]"
                style={{ backgroundColor: COLOR.primary }}
              >
                <span>
                  {reflexPhase === 'waiting' || reflexPhase === 'lit' || reflexPhase === 'early'
                    ? 'Stop'
                    : reflexPhase === 'done'
                      ? 'Play Again'
                      : 'Play'}
                </span>
              </button>
            ) : (
              <a
                href={activeConfig.playHref}
                onClick={(e) => {
                  const hashIndex = activeConfig.playHref.indexOf('#')
                  if (hashIndex !== -1) {
                    e.preventDefault()
                    goToHomeSection(activeConfig.playHref.slice(hashIndex))
                  }
                }}
                className="group inline-flex shrink-0 items-center gap-1.5 rounded-xl px-4 py-2 text-sm font-medium text-white transition-opacity hover:opacity-90 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0671A4]"
                style={{ backgroundColor: COLOR.primary }}
              >
                <span>Play</span>
                <ArrowIcon size={14} />
              </a>
            )}
          </div>

          {/* Live status strip while playing Podium Reflex */}
          {reflexActive && (
            <div
              role="status"
              aria-live="polite"
              aria-atomic="true"
              className="mt-5 flex items-center justify-between rounded-xl px-4 py-2.5 text-xs"
              style={{ background: PRIMARY.a08, color: COLOR.primary }}
            >
              <span className="font-medium">
                {reflexPhase === 'waiting' && `Round ${reflexTimes.length + 1} / ${REFLEX_ROUNDS} — wait for a pedestal to light up`}
                {reflexPhase === 'lit' && `Hit #${litRank} now! (or press ${litRank})`}
                {reflexPhase === 'early' && 'Too early — wait for the flash'}
                {reflexPhase === 'done' && reflexAverage !== null && `Finished! Average reaction: ${reflexAverage} ms`}
              </span>
              {lastHitMs !== null && reflexPhase !== 'done' && (
                <span className="tabular-nums font-semibold tabular-nums">{lastHitMs} ms</span>
              )}
            </div>
          )}

          {/* 3-step arcade podium (doubles as the live Podium Reflex board) */}
          <div
            className="mt-7 grid grid-cols-3 items-end gap-3 sm:gap-4"
            style={{ borderBottom: `1px solid ${PRIMARY.a20}` }}
          >
            {PODIUM_SLOTS.map((slot) => {
              const entry = boardEntries[slot.index]
              const isLit = reflexActive && reflexPhase === 'lit' && litRank === slot.rank
              const interactive = selectedGame === 'reflex'
              const pedestalLabel = interactive
                ? isLit
                  ? `Pedestal ${slot.rank} is lit — activate or press ${slot.rank} now`
                  : `Pedestal ${slot.rank} — press ${slot.rank} when lit`
                : entry
                  ? `Rank ${slot.rank}: ${entry.initials}, ${activeConfig.formatScore(entry.score, entry.meta)}`
                  : `Rank ${slot.rank}: no score yet`
              return (
                <div key={slot.rank} className="flex flex-col items-center">
                  {entry && !reflexActive ? (
                    <div className="mb-2.5 text-center">
                      <span className="block tabular-nums text-sm font-semibold tracking-wider" style={{ color: COLOR.heading }}>
                        {entry.initials}
                      </span>
                      <span className="mt-0.5 block tabular-nums text-xs tabular-nums" style={{ color: COLOR.primary }}>
                        {activeConfig.formatScore(entry.score, entry.meta)}
                      </span>
                    </div>
                  ) : (
                    <span className="mb-2.5 tabular-nums text-xs" style={{ color: isLit ? COLOR.primary : COLOR.body }}>
                      {isLit ? 'TAP!' : '—'}
                    </span>
                  )}

                  <motion.button
                    type="button"
                    disabled={!interactive}
                    aria-label={pedestalLabel}
                    onClick={() => handlePedestalHit(slot.rank)}
                    whileTap={interactive && !reduceMotion ? { scale: 0.96 } : undefined}
                    animate={isLit && !reduceMotion ? { y: -4 } : { y: 0 }}
                    transition={{ duration: 0.12 }}
                    className={`${slot.height} flex w-full flex-col items-center justify-between rounded-t-2xl px-3 py-3 transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0671A4] ${
                      interactive ? 'cursor-pointer' : 'cursor-default'
                    }`}
                    style={{
                      background: isLit ? COLOR.primary : entry ? slot.bg : 'rgba(228, 239, 245, 0.35)',
                      borderTop: `2.5px solid ${isLit ? COLOR.primary : entry ? slot.accent : PRIMARY.a15}`,
                      borderLeft: `1px solid ${isLit ? COLOR.primary : PRIMARY.a10}`,
                      borderRight: `1px solid ${isLit ? COLOR.primary : PRIMARY.a10}`,
                      boxShadow: isLit ? '0 0 24px rgba(6, 113, 164, 0.35)' : 'none',
                    }}
                  >
                    <span
                      className="tabular-nums text-sm font-semibold"
                      style={{ color: isLit ? COLOR.white : entry ? slot.accent : COLOR.body }}
                    >
                      #{slot.rank}
                    </span>
                    {!reflexActive && entry && (
                      <span className="text-[11px]" style={{ color: COLOR.body }}>
                        {entry.date}
                      </span>
                    )}
                  </motion.button>
                </div>
              )
            })}
          </div>

          {/* #4 and #5 (or player's rank if outside top 5) */}
          <ul className="mt-5 space-y-2" aria-label="Additional rankings">
            {[
              { rank: 4, entry: fourthEntry, isUserOverflow: false },
              fifthSlot,
            ].map(({ rank, entry, isUserOverflow }) => {
              const ratio = entry
                ? activeConfig.higherIsBetter
                  ? Math.max(0.14, Math.min(1, entry.score / Math.max(1, topScore)))
                  : Math.max(0.14, Math.min(1, topScore / Math.max(1, entry.score)))
                : 0
              return (
                <li
                  key={`${rank}-${entry?.id ?? 'empty'}`}
                  className="relative overflow-hidden rounded-xl px-4 py-2.5"
                  style={{
                    background: isUserOverflow ? PRIMARY.a08 : 'rgba(228, 239, 245, 0.45)',
                    border: isUserOverflow ? `1px solid ${PRIMARY.a20}` : '1px solid transparent',
                  }}
                >
                  {entry && (
                    <div
                      className="pointer-events-none absolute inset-y-0 left-0"
                      style={{ width: `${Math.round(ratio * 100)}%`, background: PRIMARY.a08 }}
                    />
                  )}
                  <div className="relative flex items-center justify-between gap-4">
                    <div className="flex items-center gap-3">
                      <span className="w-7 tabular-nums text-xs" style={{ color: isUserOverflow ? COLOR.primary : COLOR.body }}>
                        #{rank}
                      </span>
                      <span
                        className="tabular-nums text-xs font-medium tracking-wider"
                        style={{ color: entry ? COLOR.heading : COLOR.body }}
                      >
                        {entry ? entry.initials : '—'}
                      </span>
                      {isUserOverflow && (
                        <span className="text-[11px] font-medium" style={{ color: COLOR.primary }}>
                          Your rank
                        </span>
                      )}
                    </div>
                    {entry ? (
                      <div className="flex items-center gap-4">
                        <span className="tabular-nums text-xs tabular-nums" style={{ color: COLOR.primary }}>
                          {activeConfig.formatScore(entry.score, entry.meta)}
                        </span>
                        <span className="w-12 text-right text-[11px]" style={{ color: COLOR.body }}>
                          {entry.date}
                        </span>
                      </div>
                    ) : (
                      <span className="tabular-nums text-xs" style={{ color: COLOR.body }}>
                        —
                      </span>
                    )}
                  </div>
                </li>
              )
            })}
          </ul>
        </section>
      </div>
    </div>
  )
}
