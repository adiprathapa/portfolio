export type ArcadeGameId = 'snake' | 'memory' | 'stickers'

export interface LeaderboardEntry {
  id: string
  game: ArcadeGameId
  initials: string
  /** Numeric comparison value: higher is better for snake/stickers, lower (ms) is better for memory. */
  score: number
  /** Optional secondary detail (e.g. moves count or difficulty). */
  meta?: string
  date: string
  source: 'house' | 'you' | 'global'
}

export interface LocalArcadeState {
  initials: string
  entries: LeaderboardEntry[]
  plays: Record<ArcadeGameId, number>
}

export interface GameConfig {
  id: ArcadeGameId
  title: string
  shortTitle: string
  description: string
  playHref: string
  metricLabel: string
  higherIsBetter: boolean
  formatScore: (score: number, meta?: string) => string
}

const STORAGE_KEY = 'adi-portfolio-arcade-v1'
const MAX_LOCAL_ENTRIES_PER_GAME = 12

export function formatMemoryDuration(ms: number) {
  const totalSec = Math.max(0, Math.round(ms / 100) / 10)
  if (totalSec < 60) return `${totalSec.toFixed(1)}s`
  const m = Math.floor(totalSec / 60)
  const s = (totalSec % 60).toFixed(0).padStart(2, '0')
  return `${m}:${s}`
}

export const ARCADE_GAMES: GameConfig[] = [
  {
    id: 'snake',
    title: 'Contribution Snake',
    shortTitle: 'Snake',
    description: 'Eat commits across the live GitHub contribution graph without running into yourself.',
    playHref: '/#github',
    metricLabel: 'Commits',
    higherIsBetter: true,
    formatScore: (score) => `${score} ${score === 1 ? 'commit' : 'commits'}`,
  },
  {
    id: 'memory',
    title: 'Tech Memory Match',
    shortTitle: 'Memory',
    description: 'Flip and pair icons from the project stack as fast as you can.',
    playHref: '/#projects',
    metricLabel: 'Best Time',
    higherIsBetter: false,
    formatScore: (score, meta) => (meta ? `${formatMemoryDuration(score)} (${meta})` : formatMemoryDuration(score)),
  },
  {
    id: 'stickers',
    title: 'Sticker Placement',
    shortTitle: 'Stickers',
    description: 'Guess where each sticker belongs on the MacBook lid from memory.',
    playHref: '/#contact',
    metricLabel: 'Accuracy',
    higherIsBetter: true,
    formatScore: (score) => `${score}%`,
  },
]

export const GAME_BY_ID: Record<ArcadeGameId, GameConfig> = {
  snake: ARCADE_GAMES[0],
  memory: ARCADE_GAMES[1],
  stickers: ARCADE_GAMES[2],
}

/** House benchmark scores set by Adi so the board feels alive before global scores roll in. */
export const HOUSE_SCORES: Record<ArcadeGameId, LeaderboardEntry[]> = {
  snake: [
    { id: 'house-snake-1', game: 'snake', initials: 'ADI', score: 44, date: 'House record', source: 'house' },
    { id: 'house-snake-2', game: 'snake', initials: 'COR', score: 28, date: 'House record', source: 'house' },
    { id: 'house-snake-3', game: 'snake', initials: 'DEV', score: 17, date: 'House record', source: 'house' },
  ],
  memory: [
    { id: 'house-memory-1', game: 'memory', initials: 'ADI', score: 19400, meta: 'Medium', date: 'House record', source: 'house' },
    { id: 'house-memory-2', game: 'memory', initials: 'COR', score: 27800, meta: 'Medium', date: 'House record', source: 'house' },
    { id: 'house-memory-3', game: 'memory', initials: 'DEV', score: 38200, meta: 'Easy', date: 'House record', source: 'house' },
  ],
  stickers: [
    { id: 'house-stickers-1', game: 'stickers', initials: 'ADI', score: 94, date: 'House record', source: 'house' },
    { id: 'house-stickers-2', game: 'stickers', initials: 'COR', score: 78, date: 'House record', source: 'house' },
    { id: 'house-stickers-3', game: 'stickers', initials: 'DEV', score: 63, date: 'House record', source: 'house' },
  ],
}

const DEFAULT_STATE: LocalArcadeState = {
  initials: 'YOU',
  entries: [],
  plays: { snake: 0, memory: 0, stickers: 0 },
}

export function sanitizeInitials(raw: string): string {
  const cleaned = raw.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 3)
  return cleaned || 'YOU'
}

export function readArcadeState(): LocalArcadeState {
  if (typeof window === 'undefined') return DEFAULT_STATE
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY)
    if (!raw) return DEFAULT_STATE
    const parsed = JSON.parse(raw) as Partial<LocalArcadeState>
    return {
      initials: sanitizeInitials(parsed.initials ?? 'YOU'),
      entries: Array.isArray(parsed.entries) ? parsed.entries : [],
      plays: {
        snake: parsed.plays?.snake ?? 0,
        memory: parsed.plays?.memory ?? 0,
        stickers: parsed.plays?.stickers ?? 0,
      },
    }
  } catch {
    return DEFAULT_STATE
  }
}

function writeArcadeState(state: LocalArcadeState) {
  if (typeof window === 'undefined') return
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(state))
  } catch {
    // Ignore storage quota or private-mode errors.
  }
}

export function saveArcadeInitials(raw: string): LocalArcadeState {
  const initials = sanitizeInitials(raw)
  const current = readArcadeState()
  const next: LocalArcadeState = {
    ...current,
    initials,
    entries: current.entries.map((entry) => (entry.source === 'you' ? { ...entry, initials } : entry)),
  }
  writeArcadeState(next)
  return next
}

export function sortLeaderboard(game: ArcadeGameId, entries: LeaderboardEntry[]): LeaderboardEntry[] {
  const { higherIsBetter } = GAME_BY_ID[game]
  return [...entries].sort((a, b) => (higherIsBetter ? b.score - a.score : a.score - b.score))
}

export function getPersonalBest(state: LocalArcadeState, game: ArcadeGameId): LeaderboardEntry | null {
  const mine = state.entries.filter((e) => e.game === game && e.source === 'you')
  if (mine.length === 0) return null
  return sortLeaderboard(game, mine)[0]
}

export function recordArcadeScore(game: ArcadeGameId, score: number, meta?: string): LeaderboardEntry | null {
  if (!Number.isFinite(score) || score <= 0) return null
  const state = readArcadeState()
  const now = new Date()
  const date = now.toLocaleDateString('en-US', { month: 'short', day: 'numeric' })
  const entry: LeaderboardEntry = {
    id: `you-${game}-${now.getTime()}`,
    game,
    initials: state.initials,
    score: Math.round(score),
    meta,
    date,
    source: 'you',
  }

  const sameGame = sortLeaderboard(game, [...state.entries.filter((e) => e.game === game), entry]).slice(
    0,
    MAX_LOCAL_ENTRIES_PER_GAME,
  )
  const otherGames = state.entries.filter((e) => e.game !== game)

  const next: LocalArcadeState = {
    ...state,
    entries: [...otherGames, ...sameGame],
    plays: {
      ...state.plays,
      [game]: (state.plays[game] ?? 0) + 1,
    },
  }
  writeArcadeState(next)

  // Best-effort post to the optional global leaderboard API; silently ignored when running locally.
  if (typeof window !== 'undefined' && typeof fetch === 'function') {
    fetch('/api/leaderboard', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ game, initials: entry.initials, score: entry.score, meta }),
    }).catch(() => {})
  }

  return entry
}

export interface RemoteLeaderboardResult {
  mode: 'global' | 'local'
  entries: LeaderboardEntry[]
}

export async function fetchGlobalLeaderboard(game: ArcadeGameId): Promise<RemoteLeaderboardResult> {
  try {
    const res = await fetch(`/api/leaderboard?game=${game}`, { headers: { Accept: 'application/json' } })
    if (!res.ok) return { mode: 'local', entries: [] }
    const data = (await res.json()) as { mode?: 'global' | 'local'; entries?: LeaderboardEntry[] }
    if (data.mode === 'global' && Array.isArray(data.entries)) {
      return { mode: 'global', entries: data.entries }
    }
    return { mode: 'local', entries: [] }
  } catch {
    return { mode: 'local', entries: [] }
  }
}
