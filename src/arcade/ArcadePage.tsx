import { useEffect, useMemo, useState } from 'react'
import { motion, useReducedMotion } from 'framer-motion'
import { ArrowIcon } from '../components/ui/icons'
import { DECK_POOL } from '../components/games/deck'
import { photoCards } from '../data/aboutCards'
import { stickersByRound } from '../data/stickers'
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
const RANK_COLORS = ['#C98A1A', '#64748B', '#A46237']

const SNAKE_CELLS = [
  0, 1, 0, 2, 0, 1,
  0, 3, 4, 4, 2, 0,
  1, 0, 0, 4, 4, 3,
  0, 2, 0, 0, 1, 0,
]
const SNAKE_PALETTE = ['#DCE8E0', '#9BE9A8', '#40C463', '#30A14E', '#216E39']

function initialGameFromQuery(): ArcadeGameId {
  if (typeof window === 'undefined') return 'snake'
  const param = new URLSearchParams(window.location.search).get('game')
  if (param && param in GAME_BY_ID) return param as ArcadeGameId
  return 'snake'
}

function GamePreview({ id }: { id: ArcadeGameId }) {
  if (id === 'snake') {
    return (
      <div
        className="grid h-11 w-14 shrink-0 grid-cols-6 gap-[3px] rounded-lg p-1.5"
        style={{ background: '#F3FAF5', border: '1px solid rgba(33, 110, 57, 0.18)' }}
        aria-hidden="true"
      >
        {SNAKE_CELLS.map((level, i) => (
          <span
            key={i}
            className="rounded-[2px]"
            style={{ backgroundColor: SNAKE_PALETTE[level] }}
          />
        ))}
      </div>
    )
  }

  if (id === 'memory') {
    const first = DECK_POOL[0]
    const second = DECK_POOL[2] ?? DECK_POOL[1]
    return (
      <div className="relative flex h-11 w-14 shrink-0 items-center justify-center" aria-hidden="true">
        {first && (
          <div
            className="flex h-9 w-8 -rotate-6 items-center justify-center rounded-md bg-white shadow-sm"
            style={{ border: `1px solid ${PRIMARY.a15}` }}
          >
            <img src={first.colorIcon} alt="" className="h-5 w-5 object-contain" />
          </div>
        )}
        {second && (
          <div
            className="-ml-2.5 flex h-9 w-8 rotate-6 items-center justify-center rounded-md bg-white shadow-sm"
            style={{ border: `1px solid ${PRIMARY.a15}` }}
          >
            <img src={second.colorIcon} alt="" className="h-5 w-5 object-contain" />
          </div>
        )}
      </div>
    )
  }

  if (id === 'stickers') {
    const sample = stickersByRound.slice(0, 3)
    return (
      <div
        className="relative flex h-11 w-14 shrink-0 items-center justify-around rounded-lg px-1.5"
        style={{
          background: 'linear-gradient(145deg, #242C3D 0%, #151B27 100%)',
          border: '1px solid rgba(255, 255, 255, 0.14)',
        }}
        aria-hidden="true"
      >
        {sample.map((sticker, i) => (
          <img
            key={sticker.src}
            src={sticker.src}
            alt=""
            className="h-4 w-4 object-contain"
            style={{ transform: `rotate(${i === 0 ? -10 : i === 2 ? 12 : 4}deg)` }}
          />
        ))}
      </div>
    )
  }

  const topPhoto = photoCards[0]
  const backPhoto = photoCards[1]
  return (
    <div className="relative flex h-11 w-14 shrink-0 items-center justify-center" aria-hidden="true">
      {backPhoto && (
        <img
          src={backPhoto.image}
          alt=""
          className="h-9 w-9 -rotate-12 rounded-md object-cover shadow-sm"
          style={{ border: '1.5px solid #fff' }}
        />
      )}
      {topPhoto && (
        <img
          src={topPhoto.image}
          alt=""
          className="-ml-4 h-9 w-9 rotate-6 rounded-md object-cover shadow-sm"
          style={{ border: '1.5px solid #fff' }}
        />
      )}
    </div>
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
    const mine = localState.entries.filter((e) => e.game === selectedGame)
    const remote = remoteMode === 'global' ? (remoteEntries[selectedGame] ?? []) : []
    const seen = new Set<string>()
    const combined: LeaderboardEntry[] = []
    for (const entry of [...mine, ...remote]) {
      const key = `${entry.initials}-${entry.score}-${entry.source}`
      if (seen.has(key)) continue
      seen.add(key)
      combined.push(entry)
    }
    return sortLeaderboard(selectedGame, combined).slice(0, 10)
  }, [localState.entries, remoteEntries, remoteMode, selectedGame])

  const commitInitials = () => {
    const updated = saveArcadeInitials(initialsInput)
    setLocalState(updated)
    setInitialsInput(updated.initials)
    setEditingTag(false)
  }

  return (
    <div className="mx-auto flex min-h-[calc(100svh-10rem)] max-w-7xl flex-col justify-center px-6">
      <motion.header
        className="pt-2 lg:pt-4"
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

      <div className="mt-12 grid grid-cols-1 gap-12 lg:mt-14 lg:grid-cols-12 lg:gap-16">
        {/* Left: 4 visual game rows */}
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
                  className="group flex w-full cursor-pointer items-center gap-4 px-2 py-4 text-left transition-colors"
                  style={{
                    borderBottom: `1px solid ${PRIMARY.a15}`,
                    background: active ? 'rgba(255, 255, 255, 0.5)' : 'transparent',
                  }}
                >
                  <GamePreview id={game.id} />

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

                  <span
                    className="h-1.5 w-1.5 shrink-0 rounded-full transition-opacity"
                    style={{ background: COLOR.primary, opacity: active ? 1 : 0 }}
                  />
                </button>
              )
            })}
          </div>
        </section>

        {/* Right: leaderboard */}
        <section className="lg:col-span-7" aria-label="Leaderboard">
          <div
            className="flex flex-wrap items-center justify-between gap-4 pb-5"
            style={{ borderBottom: `1px solid ${PRIMARY.a15}` }}
          >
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
                    className="inline-flex items-center gap-1.5"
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

          {boardEntries.length === 0 ? (
            <div className="py-12">
              <p className="text-sm" style={{ color: COLOR.muted }}>
                No scores yet. Finish a run to get on the board.
              </p>
            </div>
          ) : (
            <ul>
              {boardEntries.map((entry, idx) => {
                const rankColor = RANK_COLORS[idx] ?? COLOR.muted
                return (
                  <li
                    key={entry.id}
                    className="flex items-center justify-between gap-4 py-4"
                    style={{ borderBottom: `1px solid ${PRIMARY.a10}` }}
                  >
                    <div className="flex items-center gap-4">
                      <span
                        className="w-6 font-mono text-sm font-semibold tabular-nums"
                        style={{ color: rankColor }}
                      >
                        {idx + 1}
                      </span>
                      <span className="font-mono text-sm font-medium tracking-wider" style={{ color: COLOR.heading }}>
                        {entry.initials}
                      </span>
                    </div>

                    <div className="flex items-center gap-6">
                      <span className="font-mono text-sm font-medium tabular-nums" style={{ color: COLOR.primary }}>
                        {activeConfig.formatScore(entry.score, entry.meta)}
                      </span>
                      <span className="w-14 text-right text-xs" style={{ color: COLOR.muted }}>
                        {entry.date}
                      </span>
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
