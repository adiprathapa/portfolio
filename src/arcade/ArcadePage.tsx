import { useEffect, useMemo, useState } from 'react'
import { motion, useReducedMotion } from 'framer-motion'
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
import { COLOR, PRIMARY, TEXT } from '../lib/theme'

const EASE = [0.22, 1, 0.36, 1] as const

export function ArcadePage() {
  const reduceMotion = useReducedMotion()
  const [selectedGame, setSelectedGame] = useState<ArcadeGameId>('snake')
  const [localState, setLocalState] = useState<LocalArcadeState>(() => readArcadeState())
  const [initialsInput, setInitialsInput] = useState(() => readArcadeState().initials)
  const [savedNotice, setSavedNotice] = useState(false)
  const [remoteMode, setRemoteMode] = useState<'global' | 'local'>('local')
  const [remoteEntries, setRemoteEntries] = useState<Record<ArcadeGameId, LeaderboardEntry[]>>({
    snake: [],
    memory: [],
    stickers: [],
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
    const mine = localState.entries.filter((e) => e.game === selectedGame)
    const remote = remoteEntries[selectedGame] ?? []
    const base = remoteMode === 'global' && remote.length > 0 ? remote : HOUSE_SCORES[selectedGame]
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
    setSavedNotice(true)
    window.setTimeout(() => setSavedNotice(false), 1600)
  }

  return (
    <div className="mx-auto max-w-7xl px-6">
      <motion.header
        className="mt-10 flex flex-col gap-5 md:flex-row md:items-end md:justify-between lg:mt-16"
        initial={reduceMotion ? false : { opacity: 0, y: 14 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.45, ease: EASE }}
      >
        <div>
          <h1 className="gradient-text font-normal" style={{ fontSize: TEXT.h1, lineHeight: 1.1 }}>
            Arcade
          </h1>
          <p className="mt-4 max-w-xl leading-relaxed" style={{ color: COLOR.body, fontSize: TEXT.body }}>
            Every hidden game tucked into this site, plus your personal bests and high scores.
          </p>
        </div>

        <form onSubmit={handleInitialsSubmit} className="flex shrink-0 items-center gap-2.5">
          <label htmlFor="arcade-initials" className="text-xs font-medium" style={{ color: COLOR.muted }}>
            Initials
          </label>
          <input
            id="arcade-initials"
            type="text"
            maxLength={3}
            value={initialsInput}
            onChange={(e) => setInitialsInput(e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, ''))}
            className="w-16 rounded-lg px-2.5 py-1.5 text-center font-mono text-sm font-medium uppercase tracking-widest focus:outline-2 focus:outline-[#0671A4]"
            style={{
              background: 'rgba(255, 255, 255, 0.55)',
              color: COLOR.heading,
              border: `1.5px solid ${PRIMARY.a20}`,
            }}
          />
          <button
            type="submit"
            className="cursor-pointer rounded-lg px-3.5 py-1.5 text-sm font-medium transition-colors duration-200 hover:bg-[rgba(6,113,164,0.08)]"
            style={{ color: COLOR.primary, border: `1.5px solid ${PRIMARY.a30}` }}
          >
            {savedNotice ? 'Saved' : 'Save'}
          </button>
        </form>
      </motion.header>

      <div className="mt-12 grid grid-cols-1 gap-12 lg:mt-16 lg:grid-cols-12 lg:gap-16">
        {/* Left: open-canvas game list */}
        <section className="lg:col-span-5" aria-label="Games">
          <div style={{ borderTop: `1px solid ${PRIMARY.a15}` }}>
            {ARCADE_GAMES.map((game, index) => {
              const best = getPersonalBest(localState, game.id)
              const active = selectedGame === game.id
              return (
                <div
                  key={game.id}
                  onClick={() => setSelectedGame(game.id)}
                  className="group cursor-pointer py-6 transition-colors"
                  style={{ borderBottom: `1px solid ${PRIMARY.a15}` }}
                >
                  <div className="flex items-baseline justify-between gap-4">
                    <div className="flex items-baseline gap-3">
                      <span
                        className="font-mono text-xs"
                        style={{ color: active ? COLOR.primary : COLOR.muted }}
                      >
                        0{index + 1}
                      </span>
                      <h2
                        className="text-xl font-normal transition-colors"
                        style={{ color: active ? COLOR.primary : COLOR.heading }}
                      >
                        {game.title}
                      </h2>
                    </div>

                    <a
                      href={game.playHref}
                      onClick={(e) => e.stopPropagation()}
                      className="inline-flex shrink-0 items-center gap-1 text-sm font-medium transition-opacity hover:opacity-70"
                      style={{ color: COLOR.primary }}
                    >
                      <span>Play</span>
                      <ArrowIcon size={14} />
                    </a>
                  </div>

                  <p className="mt-2 pl-7 text-sm leading-relaxed" style={{ color: COLOR.prose }}>
                    {game.description}
                  </p>

                  <div className="mt-3 flex items-center gap-4 pl-7 font-mono text-xs" style={{ color: COLOR.muted }}>
                    <span style={{ color: best ? COLOR.primary : COLOR.muted }}>
                      {best ? `Best: ${game.formatScore(best.score, best.meta)}` : 'No score yet'}
                    </span>
                    {localState.plays[game.id] > 0 && (
                      <span>
                        {localState.plays[game.id]} {localState.plays[game.id] === 1 ? 'run' : 'runs'}
                      </span>
                    )}
                  </div>
                </div>
              )
            })}
          </div>
        </section>

        {/* Right: open-canvas leaderboard */}
        <section className="lg:col-span-7" aria-label="Leaderboard">
          <div className="flex flex-wrap items-baseline justify-between gap-3 pb-4" style={{ borderBottom: `1px solid ${PRIMARY.a15}` }}>
            <h2 className="gradient-text font-normal" style={{ fontSize: TEXT.h2, lineHeight: 1.15 }}>
              {activeConfig.title}
            </h2>
            <span className="font-mono text-xs" style={{ color: COLOR.muted }}>
              {remoteMode === 'global' ? 'Global board' : 'House records + local runs'}
            </span>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead>
                <tr style={{ borderBottom: `1px solid ${PRIMARY.a15}`, color: COLOR.muted }}>
                  <th className="py-3.5 pr-4 font-normal">Rank</th>
                  <th className="py-3.5 pr-4 font-normal">Player</th>
                  <th className="py-3.5 pr-4 font-normal">{activeConfig.metricLabel}</th>
                  <th className="py-3.5 text-right font-normal">Recorded</th>
                </tr>
              </thead>
              <tbody>
                {boardEntries.map((entry, idx) => {
                  const isYou = entry.source === 'you'
                  return (
                    <tr
                      key={entry.id}
                      style={{
                        borderBottom: `1px solid ${PRIMARY.a10}`,
                        background: isYou ? PRIMARY.a08 : 'transparent',
                      }}
                    >
                      <td className="py-4 pl-2 pr-4 font-mono text-xs" style={{ color: idx === 0 ? COLOR.primary : COLOR.muted }}>
                        #{idx + 1}
                      </td>
                      <td className="py-4 pr-4">
                        <span className="font-mono font-medium tracking-wider" style={{ color: COLOR.heading }}>
                          {entry.initials}
                        </span>
                        {isYou && (
                          <span className="ml-2 font-mono text-[11px]" style={{ color: COLOR.primary }}>
                            you
                          </span>
                        )}
                      </td>
                      <td className="py-4 pr-4 font-mono tabular-nums" style={{ color: COLOR.primary }}>
                        {activeConfig.formatScore(entry.score, entry.meta)}
                      </td>
                      <td className="py-4 pr-2 text-right text-xs" style={{ color: COLOR.muted }}>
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
    </div>
  )
}
