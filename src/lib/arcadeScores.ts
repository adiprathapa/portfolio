export type ArcadeGameId = 'snake' | 'memory' | 'stickers' | 'throw' | 'platformer' | 'notfound' | 'reflex'

export interface LeaderboardEntry {
  id: string
  game: ArcadeGameId
  initials: string
  /** Numeric comparison value: higher is better for snake/stickers/throw, lower (ms) is better for memory. */
  score: number
  /** Optional secondary detail (e.g. difficulty). */
  meta?: string
  date: string
  source: 'you' | 'global'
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
  playHref: string
  higherIsBetter: boolean
  formatScore: (score: number, meta?: string) => string
}

const STORAGE_KEY = 'adi-portfolio-arcade-v1'

export function formatMemoryDuration(ms: number): string {
  const secs = Math.max(0, ms) / 1000
  if (secs < 60) return `${secs.toFixed(1)}s`
  const m = Math.floor(secs / 60)
  const s = (secs % 60).toFixed(1).padStart(4, '0')
  return `${m}m ${s}s`
}

export const ARCADE_GAMES: GameConfig[] = [
  {
    id: 'snake',
    title: 'Contribution Snake',
    shortTitle: 'Snake',
    playHref: '/#github',
    higherIsBetter: true,
    formatScore: (s) => `${s} ${s === 1 ? 'commit' : 'commits'}`,
  },
  {
    id: 'memory',
    title: 'Tech Memory Match',
    shortTitle: 'Memory',
    playHref: '/#projects',
    higherIsBetter: false,
    formatScore: (ms, meta) => (meta ? `${formatMemoryDuration(ms)} (${meta})` : formatMemoryDuration(ms)),
  },
  {
    id: 'stickers',
    title: 'Sticker Placement',
    shortTitle: 'Stickers',
    playHref: '/#contact',
    higherIsBetter: true,
    formatScore: (pct) => `${pct}%`,
  },
  {
    id: 'throw',
    title: 'Photo Toss',
    shortTitle: 'Photo Toss',
    playHref: '/#about',
    higherIsBetter: true,
    formatScore: (speed) => `${speed.toLocaleString()} px/s`,
  },
  {
    id: 'platformer',
    title: 'Card Platformer',
    shortTitle: 'Platformer',
    playHref: '/#projects-platformer',
    higherIsBetter: false,
    formatScore: (ms) => `${(ms / 1000).toFixed(1)}s`,
  },
  {
    id: 'notfound',
    title: '404 Lane Runner',
    shortTitle: '404 Runner',
    playHref: '/404.html?play=1',
    higherIsBetter: true,
    formatScore: (pts, meta) => (meta ? `${pts} pts (${meta})` : `${pts} pts`),
  },
  {
    id: 'reflex',
    title: 'Podium Reflex',
    shortTitle: 'Reflex',
    playHref: '/arcade?game=reflex',
    higherIsBetter: false,
    formatScore: (ms) => `${ms} ms`,
  },
]

export const GAME_BY_ID: Record<ArcadeGameId, GameConfig> = Object.fromEntries(
  ARCADE_GAMES.map((g) => [g.id, g]),
) as Record<ArcadeGameId, GameConfig>

export function sanitizeInitials(raw: string): string {
  const cleaned = raw.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 3)
  return cleaned || 'YOU'
}

function emptyState(): LocalArcadeState {
  return {
    initials: 'YOU',
    entries: [],
    plays: { snake: 0, memory: 0, stickers: 0, throw: 0, platformer: 0, notfound: 0, reflex: 0 },
  }
}

export function readArcadeState(): LocalArcadeState {
  if (typeof window === 'undefined') return emptyState()
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY)
    if (!raw) return emptyState()
    const parsed = JSON.parse(raw) as Partial<LocalArcadeState>
    return {
      initials: sanitizeInitials(parsed.initials ?? 'YOU'),
      entries: Array.isArray(parsed.entries) ? parsed.entries : [],
      plays: {
        snake: parsed.plays?.snake ?? 0,
        memory: parsed.plays?.memory ?? 0,
        stickers: parsed.plays?.stickers ?? 0,
        throw: parsed.plays?.throw ?? 0,
        platformer: parsed.plays?.platformer ?? 0,
        notfound: parsed.plays?.notfound ?? 0,
        reflex: parsed.plays?.reflex ?? 0,
      },
    }
  } catch {
    return emptyState()
  }
}

function writeArcadeState(state: LocalArcadeState): void {
  if (typeof window === 'undefined') return
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(state))
  } catch {
    // Ignore private-mode / quota errors.
  }
}

export function saveArcadeInitials(initials: string): LocalArcadeState {
  const state = readArcadeState()
  const clean = sanitizeInitials(initials)
  const next: LocalArcadeState = {
    ...state,
    initials: clean,
    entries: state.entries.map((e) => (e.source === 'you' ? { ...e, initials: clean } : e)),
  }
  writeArcadeState(next)
  return next
}

export function sortLeaderboard(game: ArcadeGameId, entries: LeaderboardEntry[]): LeaderboardEntry[] {
  const higher = GAME_BY_ID[game].higherIsBetter
  return [...entries].sort((a, b) => (higher ? b.score - a.score : a.score - b.score))
}

export function getPersonalBest(state: LocalArcadeState, game: ArcadeGameId): LeaderboardEntry | null {
  const mine = sortLeaderboard(
    game,
    state.entries.filter((e) => e.game === game),
  )
  return mine[0] ?? null
}

/**
 * Records a completed game run if it beats the player's current personal best for
 * that game (locally and best-effort to `/api/leaderboard`). Safe to call from any game hook.
 */
export function recordArcadeScore(game: ArcadeGameId, score: number, meta?: string): LeaderboardEntry | null {
  if (!Number.isFinite(score) || score <= 0) return null
  const rounded = Math.round(score)
  const state = readArcadeState()
  const higher = GAME_BY_ID[game].higherIsBetter
  const currentBest = getPersonalBest(state, game)
  const isNewBest = !currentBest || (higher ? rounded > currentBest.score : rounded < currentBest.score)

  const nextPlays = { ...state.plays, [game]: (state.plays[game] ?? 0) + 1 }
  if (!isNewBest) {
    writeArcadeState({ ...state, plays: nextPlays })
    return currentBest
  }

  const entry: LeaderboardEntry = {
    id: `local-${game}-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    game,
    initials: state.initials,
    score: rounded,
    meta,
    date: new Date().toLocaleDateString('en-US', { month: 'short', day: 'numeric' }),
    source: 'you',
  }

  const others = state.entries.filter((e) => e.game !== game)
  writeArcadeState({
    ...state,
    entries: [...others, entry],
    plays: nextPlays,
  })

  if (typeof window !== 'undefined' && typeof fetch === 'function') {
    void fetch('/api/leaderboard', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ game, initials: entry.initials, score: entry.score, meta }),
      keepalive: true,
    }).catch(() => {
      // Global leaderboard is optional; local persistence already succeeded.
    })
  }

  return entry
}

export interface RemoteLeaderboardResponse {
  mode: 'global' | 'local'
  entries: LeaderboardEntry[]
}

export async function fetchGlobalLeaderboard(game: ArcadeGameId): Promise<RemoteLeaderboardResponse> {
  try {
    const res = await fetch(`/api/leaderboard?game=${encodeURIComponent(game)}`, {
      headers: { Accept: 'application/json' },
    })
    if (!res.ok) return { mode: 'local', entries: [] }
    const data = (await res.json()) as Partial<RemoteLeaderboardResponse>
    if (data.mode === 'global' && Array.isArray(data.entries)) {
      return { mode: 'global', entries: data.entries }
    }
    return { mode: 'local', entries: [] }
  } catch {
    return { mode: 'local', entries: [] }
  }
}
