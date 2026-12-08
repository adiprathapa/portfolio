/**
 * Optional Vercel Serverless Function for the /arcade global leaderboard.
 * Activates automatically when Upstash Redis / Vercel KV env vars are set;
 * otherwise responds cleanly with `{ mode: 'local', entries: [] }`.
 */

type GameId = 'snake' | 'memory' | 'stickers' | 'throw' | 'reflex'

interface StoredEntry {
  id: string
  game: GameId
  initials: string
  score: number
  meta?: string
  date: string
  source: 'global'
}

interface ReqLike {
  method?: string
  query?: Record<string, string | string[] | undefined>
  body?: unknown
}

interface ResLike {
  status: (code: number) => ResLike
  json: (body: unknown) => void
  setHeader: (name: string, value: string) => void
}

const VALID_GAMES = new Set<GameId>(['snake', 'memory', 'stickers', 'throw', 'reflex'])
const HIGHER_IS_BETTER: Record<GameId, boolean> = {
  snake: true,
  memory: false,
  stickers: true,
  throw: true,
  reflex: false,
}
const SCORE_BOUNDS: Record<GameId, [number, number]> = {
  snake: [1, 400],
  memory: [1_000, 3_600_000],
  stickers: [1, 100],
  throw: [300, 150_000],
  reflex: [80, 5_000],
}
const MAX_ENTRIES = 15

function redisConfig() {
  const url =
    process.env.KV_REST_API_URL ||
    process.env.UPSTASH_REDIS_REST_URL ||
    process.env.STORAGE_KV_REST_API_URL ||
    process.env.STORAGE_REST_API_URL
  const token =
    process.env.KV_REST_API_TOKEN ||
    process.env.UPSTASH_REDIS_REST_TOKEN ||
    process.env.STORAGE_KV_REST_API_TOKEN ||
    process.env.STORAGE_REST_API_TOKEN
  return url && token ? { url: url.replace(/\/$/, ''), token } : null
}

async function redisGet(key: string): Promise<StoredEntry[]> {
  const cfg = redisConfig()
  if (!cfg) return []
  const res = await fetch(`${cfg.url}/get/${encodeURIComponent(key)}`, {
    headers: { Authorization: `Bearer ${cfg.token}` },
  })
  if (!res.ok) return []
  const data = (await res.json()) as { result?: string | null }
  if (!data.result) return []
  try {
    const parsed = JSON.parse(data.result) as StoredEntry[]
    return Array.isArray(parsed) ? parsed : []
  } catch {
    return []
  }
}

async function redisSet(key: string, entries: StoredEntry[]) {
  const cfg = redisConfig()
  if (!cfg) return
  await fetch(`${cfg.url}/set/${encodeURIComponent(key)}`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${cfg.token}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(entries),
  })
}

export default async function handler(req: ReqLike, res: ResLike) {
  res.setHeader('Cache-Control', 'no-store')
  const cfg = redisConfig()
  if (!cfg) {
    res.status(200).json({ mode: 'local', entries: [] })
    return
  }

  if (req.method === 'GET') {
    const rawGame = Array.isArray(req.query?.game) ? req.query?.game[0] : req.query?.game
    if (!rawGame || !VALID_GAMES.has(rawGame as GameId)) {
      res.status(400).json({ error: 'Invalid game' })
      return
    }
    const game = rawGame as GameId
    const entries = await redisGet(`arcade:v1:${game}`)
    res.status(200).json({ mode: 'global', entries })
    return
  }

  if (req.method === 'POST') {
    const body = (typeof req.body === 'string' ? JSON.parse(req.body) : req.body) as {
      game?: string
      initials?: string
      score?: number
      meta?: string
    }
    if (!body?.game || !VALID_GAMES.has(body.game as GameId) || typeof body.score !== 'number' || !Number.isFinite(body.score)) {
      res.status(400).json({ error: 'Invalid payload' })
      return
    }
    const game = body.game as GameId
    const score = Math.round(body.score)
    const [minScore, maxScore] = SCORE_BOUNDS[game]
    if (score < minScore || score > maxScore) {
      res.status(400).json({ error: 'Score out of range' })
      return
    }
    const initials = (body.initials ?? 'YOU').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 3) || 'YOU'
    const meta = typeof body.meta === 'string' ? body.meta.slice(0, 24) : undefined
    const date = new Date().toLocaleDateString('en-US', { month: 'short', day: 'numeric' })

    const key = `arcade:v1:${game}`
    const existing = await redisGet(key)
    const higher = HIGHER_IS_BETTER[game]
    const prev = existing.find((e) => e.initials === initials)
    const isBetter = !prev || (higher ? score > prev.score : score < prev.score)

    if (!isBetter) {
      res.status(200).json({ mode: 'global', entries: existing })
      return
    }

    const entry: StoredEntry = {
      id: `g-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      game,
      initials,
      score,
      meta,
      date,
      source: 'global',
    }
    // Keep only each player's single best score on the board.
    const byPlayer = new Map<string, StoredEntry>()
    for (const item of [...existing, entry]) {
      const curr = byPlayer.get(item.initials)
      if (!curr || (higher ? item.score > curr.score : item.score < curr.score)) {
        byPlayer.set(item.initials, item)
      }
    }
    const sorted = [...byPlayer.values()]
      .sort((a, b) => (higher ? b.score - a.score : a.score - b.score))
      .slice(0, MAX_ENTRIES)

    await redisSet(key, sorted)
    res.status(200).json({ mode: 'global', entries: sorted })
    return
  }

  res.status(405).json({ error: 'Method not allowed' })
}
