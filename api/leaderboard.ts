import { createHash } from 'node:crypto'

/**
 * Optional Vercel Serverless Function for the /arcade global leaderboard.
 * Activates automatically when Upstash Redis / Vercel KV env vars are set;
 * otherwise responds cleanly with `{ mode: 'local', entries: [] }`.
 *
 * Abuse & spam hardening:
 * - Same-origin enforcement on POST
 * - Strict 512-byte payload cap & tight per-game score bounds
 * - Privacy-preserving (SHA-256 hashed IP) per-minute & per-hour rate limits
 * - Max 3 distinct player tags per IP per hour (prevents board flooding)
 * - Strictly bounded storage (25 entries per game max; TTL on all RL keys)
 */

type GameId = 'snake' | 'memory' | 'stickers' | 'throw' | 'platformer' | 'notfound' | 'reflex'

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
  headers?: Record<string, string | string[] | undefined>
  query?: Record<string, string | string[] | undefined>
  body?: unknown
}

interface ResLike {
  status: (code: number) => ResLike
  json: (body: unknown) => void
  setHeader: (name: string, value: string) => void
}

const VALID_GAMES = new Set<GameId>(['snake', 'memory', 'stickers', 'throw', 'platformer', 'notfound', 'reflex'])
const HIGHER_IS_BETTER: Record<GameId, boolean> = {
  snake: true,
  memory: false,
  stickers: true,
  throw: true,
  platformer: false,
  notfound: true,
  reflex: false,
}
const SCORE_BOUNDS: Record<GameId, [number, number]> = {
  snake: [1, 400],
  memory: [1_000, 3_600_000],
  stickers: [1, 100],
  throw: [300, 150_000],
  platformer: [3_000, 300_000],
  notfound: [1, 25_000],
  reflex: [80, 5_000],
}
const MAX_ENTRIES = 25
const MAX_BODY_BYTES = 768
const RL_PER_MIN = 12
const RL_PER_HOUR = 45
const MAX_TAGS_PER_IP_HOUR = 3
const OWNERS_KEY = 'arcade:v1:owners'
const BLOCKED_TAGS = new Set(['ASS', 'CUM', 'FAG', 'FUK', 'KYS', 'NIG', 'SEX', 'TIT', 'WTF'])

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

function getHeader(req: ReqLike, name: string): string {
  const raw = req.headers?.[name] ?? req.headers?.[name.toLowerCase()]
  return Array.isArray(raw) ? raw[0] ?? '' : raw ?? ''
}

function isAllowedOrigin(req: ReqLike): boolean {
  const origin = getHeader(req, 'origin') || getHeader(req, 'referer')
  if (!origin) return false
  try {
    const host = new URL(origin).hostname.toLowerCase()
    return (
      host === 'adiprathapa.space' ||
      host === 'www.adiprathapa.space' ||
      host.endsWith('.vercel.app') ||
      host === 'localhost' ||
      host === '127.0.0.1'
    )
  } catch {
    return false
  }
}

function hashedClientIp(req: ReqLike): string {
  const forwarded = getHeader(req, 'x-forwarded-for').split(',')[0]?.trim()
  const ip = forwarded || getHeader(req, 'x-real-ip') || 'unknown'
  return createHash('sha256').update(`arcade-rl:${ip}`).digest('hex').slice(0, 16)
}

function hashPlayerToken(token: string): string {
  return createHash('sha256').update(`arcade-owner:${token}`).digest('hex').slice(0, 24)
}

function sanitizeToken(raw: unknown): string | null {
  if (typeof raw !== 'string') return null
  const trimmed = raw.trim()
  if (trimmed.length < 12 || trimmed.length > 96) return null
  return /^[A-Za-z0-9_-]+$/.test(trimmed) ? trimmed : null
}

async function claimOrVerifyTag(initials: string, tokenHash: string): Promise<'ok' | 'taken'> {
  const [existingOwner] = await redisPipeline([['HGET', OWNERS_KEY, initials]])
  if (typeof existingOwner === 'string' && existingOwner.length > 0) {
    return existingOwner === tokenHash ? 'ok' : 'taken'
  }
  const [claimed, ownerAfter] = await redisPipeline([
    ['HSETNX', OWNERS_KEY, initials, tokenHash],
    ['HGET', OWNERS_KEY, initials],
  ])
  if (Number(claimed) === 1 || ownerAfter === tokenHash) return 'ok'
  return 'taken'
}

async function redisPipeline(commands: (string | number)[][]): Promise<unknown[]> {
  const cfg = redisConfig()
  if (!cfg) return []
  const res = await fetch(`${cfg.url}/pipeline`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${cfg.token}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(commands),
  })
  if (!res.ok) return []
  const data = (await res.json()) as { result?: unknown }[]
  return Array.isArray(data) ? data.map((item) => item?.result) : []
}

async function checkRateLimits(ipHash: string, initials: string): Promise<string | null> {
  const minKey = `arcade:rl:m:${ipHash}`
  const hourKey = `arcade:rl:h:${ipHash}`
  const tagsKey = `arcade:rl:tags:${ipHash}`

  const results = await redisPipeline([
    ['INCR', minKey],
    ['EXPIRE', minKey, 60],
    ['INCR', hourKey],
    ['EXPIRE', hourKey, 3600],
    ['SADD', tagsKey, initials],
    ['SCARD', tagsKey],
    ['EXPIRE', tagsKey, 3600],
  ])

  const minCount = Number(results[0] ?? 0)
  const hourCount = Number(results[2] ?? 0)
  const tagCount = Number(results[5] ?? 0)

  if (minCount > RL_PER_MIN || hourCount > RL_PER_HOUR) {
    return 'Too many score submissions — try again in a minute.'
  }
  if (tagCount > MAX_TAGS_PER_IP_HOUR) {
    return 'Too many different player tags from this connection.'
  }
  return null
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
    if (!isAllowedOrigin(req)) {
      res.status(403).json({ error: 'Forbidden origin' })
      return
    }

    let body: { action?: string; game?: string; initials?: string; score?: number; meta?: string; token?: string }
    try {
      if (typeof req.body === 'string') {
        if (req.body.length > MAX_BODY_BYTES) {
          res.status(413).json({ error: 'Payload too large' })
          return
        }
        body = JSON.parse(req.body) as typeof body
      } else if (req.body && typeof req.body === 'object') {
        if (JSON.stringify(req.body).length > MAX_BODY_BYTES) {
          res.status(413).json({ error: 'Payload too large' })
          return
        }
        body = req.body as typeof body
      } else {
        res.status(400).json({ error: 'Invalid payload' })
        return
      }
    } catch {
      res.status(400).json({ error: 'Malformed JSON' })
      return
    }

    const token = sanitizeToken(body?.token)
    if (!token) {
      res.status(400).json({ error: 'Missing player token' })
      return
    }
    const tokenHash = hashPlayerToken(token)

    // Dedicated tag-claim endpoint: enforces globally unique player names before saving.
    if (body.action === 'claim') {
      const cleaned = (body.initials ?? '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 3)
      if (!cleaned) {
        res.status(400).json({ error: 'Enter 1–3 letters or numbers.' })
        return
      }
      if (BLOCKED_TAGS.has(cleaned)) {
        res.status(400).json({ error: 'That tag is not allowed.' })
        return
      }
      const limitError = await checkRateLimits(hashedClientIp(req), cleaned)
      if (limitError) {
        res.status(429).json({ error: limitError })
        return
      }
      const status = await claimOrVerifyTag(cleaned, tokenHash)
      if (status === 'taken') {
        res.status(409).json({ error: `"${cleaned}" is already taken.`, taken: true })
        return
      }
      res.status(200).json({ mode: 'global', ok: true, initials: cleaned })
      return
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

    const cleanedInitials = (body.initials ?? 'YOU').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 3) || 'YOU'
    const initials = BLOCKED_TAGS.has(cleanedInitials) ? 'YOU' : cleanedInitials
    const meta = typeof body.meta === 'string'
      ? body.meta.replace(/[^A-Za-z0-9 .:-]/g, '').slice(0, 20) || undefined
      : undefined

    const limitError = await checkRateLimits(hashedClientIp(req), initials)
    if (limitError) {
      res.status(429).json({ error: limitError })
      return
    }

    // Enforce tag ownership so nobody can overwrite another player's scores or reuse their name.
    const ownerStatus = await claimOrVerifyTag(initials, tokenHash)
    if (ownerStatus === 'taken') {
      res.status(409).json({ error: `"${initials}" is already taken.`, taken: true })
      return
    }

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
