import { useEffect, useMemo, useState } from 'react'
import { motion, useReducedMotion } from 'framer-motion'
import { GradientText } from '../components/ui/gradient-text'
import { ArrowIcon } from '../components/ui/icons'
import {
  ARCADE_GAMES,
  GAME_BY_ID,
  HOUSE_SCORES,
  fetchGlobalLeaderboard,
  getPersonalBest,
  readArcadeState,
  saveArcadeInitials,
  sortLeaderboard,
  type ArcadeGameId,
  type LeaderboardEntry,
  type LocalArcadeState,
} from '../lib/arcadeScores'
import { COLOR, PRIMARY, SHADOW, TEXT } from '../lib/theme'

function GameIcon({ id }: { id: ArcadeGameId }) {
  if (id === 'snake') {
    return (
      <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <rect x="3" y="3" width="5" height="5" rx="1" />
        <rect x="10" y="3" width="5" height="5" rx="1" />
        <rect x="10" y="10" width="5" height="5" rx="1" />
        <rect x="17" y="10" width="4" height="4" rx="1" fill="currentColor" stroke="none" />
      </svg>
    )
  }
  if (id === 'memory') {
    return (
      <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <rect x="3" y="4" width="8" height="10" rx="2" />
        <rect x="13" y="10" width="8" height="10" rx="2" />
      </svg>
    )
  }
  return (
    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <rect x="3" y="5" width="18" height="12" rx="2" />
      <path d="M2 19h20" />
      <circle cx="12" cy="11" r="2" />
    </svg>
  )
}

export function ArcadePage() {
  const reduceMotion = useReducedMotion()
  const [selectedGame, setSelectedGame] = useState<ArcadeGameId>('snake')
  const [localState, setLocalState] = useState<LocalArcadeState>(() => readArcadeState())
  const [initialsInput, setInitialsInput] = useState(() => readArcadeState().initials)
  const [savedInitialsNotice, setSavedInitialsNotice] = useState(false)
  const [remoteMode, setRemoteMode] = useState<'global' | 'local'>('local')
  const [remoteEntries, setRemoteEntries] = useState<Record<ArcadeGameId, LeaderboardEntry[]>>({
    snake: [],
    memory: [],
    stickers: [],
  })

  // Refresh local scores whenever the tab regains focus after playing a game.
  useEffect(() => {
    const refresh = () => setLocalState(readArcadeState())
    window.addEventListener('focus', refresh)
    window.addEventListener('storage', refresh)
    return () => {
      window.removeEventListener('focus', refresh)
      window.removeEventListener('storage', refresh)
    }
  }, [])

  // Fetch optional global leaderboard for the active game tab.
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
    const mine = localState.entries.filter((e) => e.game === selectedGame)
    const remote = remoteEntries[selectedGame] ?? []
    const base = remoteMode === 'global' && remote.length > 0 ? remote : HOUSE_SCORES[selectedGame]
    // Merge user's best local runs alongside house/global entries, deduplicating identical runs.
    const seen = new Set<string>()
    const combined: LeaderboardEntry[] = []
    for (const entry of [...mine, ...base]) {
      const key = `${entry.initials}-${entry.score}-${entry.source}`
      if (seen.has(key)) continue
      seen.add(key)
      combined.push(entry)
    }
    return sortLeaderboard(selectedGame, combined).slice(0, 8)
  }, [localState.entries, remoteEntries, remoteMode, selectedGame])

  const handleInitialsSubmit = (e: React.FormEvent) => {
    e.preventDefault()
    const updated = saveArcadeInitials(initialsInput)
    setLocalState(updated)
    setInitialsInput(updated.initials)
    setSavedInitialsNotice(true)
    window.setTimeout(() => setSavedInitialsNotice(false), 1800)
  }

  return (
    <div className="mx-auto max-w-5xl px-6 pb-8 pt-6 lg:px-8 lg:pt-10">
      <motion.header
        initial={reduceMotion ? false : { opacity: 0, y: 12 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.45, ease: [0.22, 1, 0.36, 1] }}
        className="max-w-2xl"
      >
        <GradientText as="h1" className="font-normal tracking-tight" style={{ fontSize: TEXT.h1 }}>
          Arcade
        </GradientText>
        <p className="mt-3 leading-relaxed" style={{ color: COLOR.body, fontSize: TEXT.body }}>
          Every hidden game tucked into this site, plus your personal bests and the leaderboard.
        </p>
      </motion.header>

      {/* 3 game cards */}
      <section className="mt-10 grid grid-cols-1 gap-5 md:grid-cols-3" aria-label="Mini-games">
        {ARCADE_GAMES.map((game) => {
          const best = getPersonalBest(localState, game.id)
          const isSelected = selectedGame === game.id
          return (
            <div
              key={game.id}
              onClick={() => setSelectedGame(game.id)}
              className="group flex cursor-pointer flex-col rounded-2xl p-6 transition-all duration-200"
              style={{
                background: isSelected ? COLOR.white : 'rgba(255, 255, 255, 0.65)',
                border: `1.5px solid ${isSelected ? COLOR.primary : PRIMARY.a15}`,
                boxShadow: isSelected ? SHADOW.control : 'none',
              }}
            >
              <div className="flex items-center justify-between">
                <span
                  className="flex h-10 w-10 items-center justify-center rounded-xl transition-colors"
                  style={{
                    background: isSelected ? PRIMARY.a15 : PRIMARY.a08,
                    color: COLOR.primary,
                  }}
                >
                  <GameIcon id={game.id} />
                </span>
                <span className="font-mono text-xs font-medium" style={{ color: best ? COLOR.primary : COLOR.muted }}>
                  {best ? game.formatScore(best.score, best.meta) : 'No score yet'}
                </span>
              </div>

              <h2 className="mt-5 text-lg font-medium" style={{ color: COLOR.heading }}>
                {game.title}
              </h2>
              <p className="mt-2 text-sm leading-relaxed" style={{ color: COLOR.prose }}>
                {game.description}
              </p>

              <div className="mt-auto flex items-center justify-between pt-5">
                <span className="text-xs" style={{ color: COLOR.muted }}>
                  {localState.plays[game.id] > 0
                    ? `${localState.plays[game.id]} ${localState.plays[game.id] === 1 ? 'run' : 'runs'}`
                    : game.metricLabel}
                </span>
                <a
                  href={game.playHref}
                  onClick={(e) => e.stopPropagation()}
                  className="inline-flex items-center gap-1.5 text-sm font-medium transition-opacity hover:opacity-75"
                  style={{ color: COLOR.primary }}
                >
                  <span>Play</span>
                  <ArrowIcon size={14} />
                </a>
              </div>
            </div>
          )
        })}
      </section>

      {/* Leaderboard */}
      <section
        className="mt-12 rounded-2xl p-6 lg:p-8"
        style={{
          background: COLOR.white,
          border: `1.5px solid ${PRIMARY.a15}`,
          boxShadow: SHADOW.control,
        }}
        aria-label="Leaderboard"
      >
        <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h2 className="text-xl font-medium" style={{ color: COLOR.heading }}>
              {activeConfig.title} Leaderboard
            </h2>
            <p className="mt-1 text-xs" style={{ color: COLOR.muted }}>
              {remoteMode === 'global'
                ? 'Live global board. Finish any run on the homepage to post your score.'
                : 'House records plus your saved runs in this browser. Play any game on the homepage to climb.'}
            </p>
          </div>

          <form onSubmit={handleInitialsSubmit} className="flex items-center gap-2">
            <label htmlFor="arcade-initials" className="text-xs font-medium" style={{ color: COLOR.muted }}>
              Initials
            </label>
            <input
              id="arcade-initials"
              type="text"
              maxLength={3}
              value={initialsInput}
              onChange={(e) => setInitialsInput(e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, ''))}
              className="w-16 rounded-lg px-2.5 py-1.5 text-center font-mono text-sm font-semibold uppercase tracking-widest focus:outline-2 focus:outline-[#0671A4]"
              style={{
                background: PRIMARY.a08,
                color: COLOR.heading,
                border: `1px solid ${PRIMARY.a20}`,
              }}
            />
            <button
              type="submit"
              className="cursor-pointer rounded-lg px-3 py-1.5 text-xs font-medium text-white transition-opacity hover:opacity-90"
              style={{ background: COLOR.primary }}
            >
              {savedInitialsNotice ? 'Saved' : 'Save'}
            </button>
          </form>
        </div>

        {/* Game filter tabs */}
        <div className="mt-6 flex flex-wrap gap-2">
          {ARCADE_GAMES.map((game) => {
            const active = game.id === selectedGame
            return (
              <button
                key={game.id}
                type="button"
                onClick={() => setSelectedGame(game.id)}
                className="cursor-pointer rounded-full px-4 py-1.5 text-xs font-medium transition-colors"
                style={{
                  background: active ? COLOR.primary : PRIMARY.a08,
                  color: active ? COLOR.white : COLOR.primary,
                }}
              >
                {game.shortTitle}
              </button>
            )
          })}
        </div>

        {/* Score rows */}
        <div className="mt-6 overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead>
              <tr style={{ borderBottom: `1px solid ${PRIMARY.a15}`, color: COLOR.muted }}>
                <th className="pb-3 pr-4 font-medium">Rank</th>
                <th className="pb-3 pr-4 font-medium">Player</th>
                <th className="pb-3 pr-4 font-medium">{activeConfig.metricLabel}</th>
                <th className="pb-3 text-right font-medium">Recorded</th>
              </tr>
            </thead>
            <tbody>
              {boardEntries.map((entry, idx) => {
                const isYou = entry.source === 'you'
                return (
                  <tr
                    key={entry.id}
                    style={{
                      borderBottom: idx === boardEntries.length - 1 ? 'none' : `1px solid ${PRIMARY.a08}`,
                      background: isYou ? PRIMARY.a08 : 'transparent',
                    }}
                  >
                    <td className="py-3.5 pl-2 pr-4 font-mono text-xs font-semibold" style={{ color: idx === 0 ? COLOR.primary : COLOR.muted }}>
                      #{idx + 1}
                    </td>
                    <td className="py-3.5 pr-4">
                      <span className="font-mono font-semibold tracking-wider" style={{ color: COLOR.heading }}>
                        {entry.initials}
                      </span>
                      {isYou && (
                        <span
                          className="ml-2 rounded-full px-2 py-0.5 text-[10px] font-medium"
                          style={{ background: PRIMARY.a15, color: COLOR.primary }}
                        >
                          You
                        </span>
                      )}
                    </td>
                    <td className="py-3.5 pr-4 font-mono font-medium tabular-nums" style={{ color: COLOR.primary }}>
                      {activeConfig.formatScore(entry.score, entry.meta)}
                    </td>
                    <td className="py-3.5 pr-2 text-right text-xs" style={{ color: COLOR.muted }}>
                      {entry.date}
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  )
}
