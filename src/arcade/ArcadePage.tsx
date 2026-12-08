import { useEffect, useMemo, useState } from 'react'
import { motion, useReducedMotion } from 'framer-motion'
import { ArrowIcon } from '../components/ui/icons'
import {
  ARCADE_GAMES,
  GAME_BY_ID,
  fetchGlobalLeaderboard,
  getPersonalBest,
  readArcadeState,
  saveArcadeInitials,
  sortLeaderboard,
  type ArcadeGameId,
  type LeaderboardEntry,
  type LocalArcadeState,
} from '../lib/arcadeScores'
import { COLOR, PRIMARY, TEXT } from '../lib/theme'

const EASE = [0.22, 1, 0.36, 1] as const

const PODIUM_SLOTS = [
  { rank: 2, index: 1, height: 'h-24', accent: '#64748B', bg: 'rgba(255, 255, 255, 0.55)' },
  { rank: 1, index: 0, height: 'h-32', accent: '#C98A1A', bg: 'rgba(255, 255, 255, 0.85)' },
  { rank: 3, index: 2, height: 'h-20', accent: '#A46237', bg: 'rgba(255, 255, 255, 0.45)' },
] as const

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
  })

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
    // Keep only each player's single best entry across global + local scores.
    const byPlayer = new Map<string, LeaderboardEntry>()
    for (const entry of [...remote, ...mine]) {
      const curr = byPlayer.get(entry.initials)
      if (!curr || (higher ? entry.score > curr.score : entry.score < curr.score)) {
        byPlayer.set(entry.initials, entry)
      }
    }
    return sortLeaderboard(selectedGame, [...byPlayer.values()]).slice(0, 10)
  }, [activeConfig.higherIsBetter, localState.entries, remoteEntries, remoteMode, selectedGame])

  const commitInitials = () => {
    const updated = saveArcadeInitials(initialsInput)
    setLocalState(updated)
    setInitialsInput(updated.initials)
    setEditingTag(false)
  }

  const restEntries = boardEntries.slice(3)
  const topScore = boardEntries[0]?.score ?? 1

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

      <div className="mt-12 grid grid-cols-1 gap-12 lg:mt-14 lg:grid-cols-12 lg:items-stretch lg:gap-16">
        {/* Left: 4 game rows with unified minimal marks */}
        <section className="lg:col-span-5" aria-label="Games">
          <div style={{ borderTop: `1px solid ${PRIMARY.a15}` }}>
            {ARCADE_GAMES.map((game) => {
              const best = getPersonalBest(localState, game.id)
              const active = selectedGame === game.id
              return (
                <button
                  key={game.id}
                  type="button"
                  onClick={() => setSelectedGame(game.id)}
                  className="flex w-full cursor-pointer items-center gap-4 px-3 py-4 text-left transition-colors"
                  style={{
                    borderBottom: `1px solid ${PRIMARY.a15}`,
                    background: active ? 'rgba(255, 255, 255, 0.5)' : 'transparent',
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
                      <span className="mt-0.5 block font-mono text-xs" style={{ color: COLOR.primary }}>
                        {game.formatScore(best.score, best.meta)}
                      </span>
                    )}
                  </div>
                </button>
              )
            })}
          </div>
        </section>

        {/* Right: 3-step visual podium + runner-up bars */}
        <section className="flex flex-col justify-between lg:col-span-7" aria-label="Leaderboard">
          <div className="flex flex-wrap items-center justify-between gap-4 pt-1">
            <div>
              <h2 className="gradient-text font-normal" style={{ fontSize: TEXT.h2, lineHeight: 1.15 }}>
                {activeConfig.title}
              </h2>
              <div className="mt-1.5 flex items-center gap-1.5 text-xs" style={{ color: COLOR.muted }}>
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
                      value={initialsInput}
                      onChange={(e) => setInitialsInput(e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, ''))}
                      onBlur={commitInitials}
                      className="w-12 border-b bg-transparent text-center font-mono text-xs font-semibold uppercase tracking-widest focus:outline-none"
                      style={{ color: COLOR.primary, borderColor: COLOR.primary }}
                    />
                  </form>
                ) : (
                  <button
                    type="button"
                    onClick={() => setEditingTag(true)}
                    className="cursor-pointer border-b border-dashed font-mono font-semibold tracking-widest transition-opacity hover:opacity-75"
                    style={{ color: COLOR.heading, borderColor: PRIMARY.a30 }}
                    title="Click to edit your 3-letter tag"
                  >
                    {localState.initials}
                  </button>
                )}
              </div>
            </div>

            <a
              href={activeConfig.playHref}
              className="group inline-flex shrink-0 items-center gap-1.5 rounded-xl px-4 py-2 text-sm font-medium text-white transition-opacity hover:opacity-90"
              style={{ backgroundColor: COLOR.primary }}
            >
              <span>Play</span>
              <ArrowIcon size={14} />
            </a>
          </div>

          {/* 3-step arcade podium grounded on a shared baseline */}
          <div
            className="mt-8 grid grid-cols-3 items-end gap-3 sm:gap-4"
            style={{ borderBottom: `1px solid ${PRIMARY.a20}` }}
          >
            {PODIUM_SLOTS.map((slot) => {
              const entry = boardEntries[slot.index]
              return (
                <div key={slot.rank} className="flex flex-col items-center">
                  {entry ? (
                    <div className="mb-2.5 text-center">
                      <span className="block font-mono text-sm font-semibold tracking-wider" style={{ color: COLOR.heading }}>
                        {entry.initials}
                      </span>
                      <span className="mt-0.5 block font-mono text-xs tabular-nums" style={{ color: COLOR.primary }}>
                        {activeConfig.formatScore(entry.score, entry.meta)}
                      </span>
                    </div>
                  ) : (
                    <span className="mb-2.5 font-mono text-xs" style={{ color: COLOR.muted }}>
                      —
                    </span>
                  )}

                  <div
                    className={`${slot.height} flex w-full flex-col items-center justify-between rounded-t-2xl px-3 py-3 transition-colors`}
                    style={{
                      background: entry ? slot.bg : 'rgba(255, 255, 255, 0.25)',
                      borderTop: `2px solid ${entry ? slot.accent : PRIMARY.a15}`,
                      borderLeft: `1px solid ${PRIMARY.a10}`,
                      borderRight: `1px solid ${PRIMARY.a10}`,
                    }}
                  >
                    <span
                      className="font-mono text-sm font-semibold"
                      style={{ color: entry ? slot.accent : COLOR.muted }}
                    >
                      #{slot.rank}
                    </span>
                    {entry && (
                      <span className="text-[11px]" style={{ color: COLOR.muted }}>
                        {entry.date}
                      </span>
                    )}
                  </div>
                </div>
              )
            })}
          </div>

          {/* Runner-up proportional bars (#4–#10) */}
          {restEntries.length > 0 && (
            <ul className="mt-6 space-y-2">
              {restEntries.map((entry, idx) => {
                const rank = idx + 4
                const ratio = activeConfig.higherIsBetter
                  ? Math.max(0.14, Math.min(1, entry.score / Math.max(1, topScore)))
                  : Math.max(0.14, Math.min(1, topScore / Math.max(1, entry.score)))
                return (
                  <li
                    key={entry.id}
                    className="relative overflow-hidden rounded-xl px-4 py-2.5"
                    style={{ background: 'rgba(255, 255, 255, 0.38)' }}
                  >
                    <div
                      className="pointer-events-none absolute inset-y-0 left-0"
                      style={{ width: `${Math.round(ratio * 100)}%`, background: PRIMARY.a08 }}
                    />
                    <div className="relative flex items-center justify-between gap-4">
                      <div className="flex items-center gap-3">
                        <span className="w-5 font-mono text-xs" style={{ color: COLOR.muted }}>
                          {rank}
                        </span>
                        <span className="font-mono text-xs font-medium tracking-wider" style={{ color: COLOR.heading }}>
                          {entry.initials}
                        </span>
                      </div>
                      <div className="flex items-center gap-4">
                        <span className="font-mono text-xs tabular-nums" style={{ color: COLOR.primary }}>
                          {activeConfig.formatScore(entry.score, entry.meta)}
                        </span>
                        <span className="w-12 text-right text-[11px]" style={{ color: COLOR.muted }}>
                          {entry.date}
                        </span>
                      </div>
                    </div>
                  </li>
                )
              })}
            </ul>
          )}
        </section>
      </div>
    </div>
  )
}
