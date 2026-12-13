import { createHash, createHmac, randomBytes, timingSafeEqual } from 'node:crypto'

/**
 * Optional Vercel Serverless Function for the /arcade global leaderboard.
 * Activates automatically when Upstash Redis / Vercel KV env vars are set;
 * otherwise responds cleanly with `{ mode: 'local', entries: [] }`.
 *
 * Abuse & spam hardening:
 * - Strict same-origin + Sec-Fetch-Site enforcement on POST (no wildcard *.vercel.app)
 * - Stateless HMAC-SHA256 run tickets (`action: 'start'`) with one-time Redis nonce & physical duration floors
 * - Atomic Upstash Redis Lua `EVAL` for nonce consumption, exclusive tag ownership, personal-best upsert & top-25 trim
 * - Strict 1024-byte payload cap & tight per-game score bounds
 * - Privacy-preserving (SHA-256 hashed IP) per-minute & per-hour rate limits
 * - Max 3 distinct player tags per IP per hour (prevents board flooding)
 * - Strictly bounded storage (25 entries per game max; TTL on all RL & nonce keys)
 */

type GameId = 'snake' | 'memory' | 'stickers' | 'throw' | 'platformer' | 'notfound' | 'reflex'

interface RunTicket {
  runId: string
  seed: number
  issuedAt: number
  mac: string
}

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
const MAX_BODY_BYTES = 1024
const RL_PER_MIN = 12
const RL_PER_HOUR = 45
const START_RL_PER_MIN = 60
const MAX_TAGS_PER_IP_HOUR = 3
const TICKET_MAX_AGE_MS = 60 * 60 * 1000
const TICKET_CLOCK_SKEW_MS = 5_000
const NONCE_TTL_SECONDS = 3600
const OWNERS_KEY = 'arcade:v1:owners'
const BLOCKED_TAGS = new Set(['ASS', 'CUM', 'FAG', 'FUK', 'KYS', 'NIG', 'SEX', 'TIT', 'WTF'])

/**
 * Atomic leaderboard submit script:
 * 1. Verifies exclusive tag ownership (rejects without mutating if owned by another token)
 * 2. Consumes one-time run ticket nonce via `SET ... NX EX` when provided
 * 3. Claims tag ownership if unclaimed
 * 4. Monotonically upserts the player's personal best and trims to top `MAX_ENTRIES`
 */
const ATOMIC_SUBMIT_LUA = `
local boardKey = KEYS[1]
local ownersKey = KEYS[2]
local nonceKey = KEYS[3]

local initials = ARGV[1]
local tokenHash = ARGV[2]
local newScore = tonumber(ARGV[3])
local higher = (ARGV[4] == '1')
local maxEntries = tonumber(ARGV[5])
local entryJson = ARGV[6]
local nonceTtl = tonumber(ARGV[7]) or 0

local isSharedGuest = (initials == 'YOU')
local existingOwner = nil
if not isSharedGuest then
  existingOwner = redis.call('HGET', ownersKey, initials)
  if existingOwner and existingOwner ~= '' and existingOwner ~= tokenHash then
    return {'taken', ''}
  end
end

if nonceKey and nonceKey ~= '' and nonceTtl > 0 then
  local claimedNonce = redis.call('SET', nonceKey, '1', 'NX', 'EX', nonceTtl)
  if not claimedNonce then
    return {'replay', ''}
  end
end

if not isSharedGuest and (not existingOwner or existingOwner == '') then
  redis.call('HSETNX', ownersKey, initials, tokenHash)
end

local function isBetter(candidate, current)
  if higher then
    return candidate > current
  else
    return candidate < current
  end
end

local rawBoard = redis.call('GET', boardKey)
local entries = {}
if rawBoard and rawBoard ~= '' then
  local ok, decoded = pcall(cjson.decode, rawBoard)
  if ok and type(decoded) == 'table' then
    entries = decoded
  end
end

local byPlayer = {}
for i = 1, #entries do
  local item = entries[i]
  if type(item) == 'table' and type(item.initials) == 'string' and tonumber(item.score) then
    local curr = byPlayer[item.initials]
    if not curr or isBetter(tonumber(item.score), tonumber(curr.score)) then
      byPlayer[item.initials] = item
    end
  end
end

local prev = byPlayer[initials]
if prev and not isBetter(newScore, tonumber(prev.score)) then
  return {'unchanged', rawBoard or '[]'}
end

local newEntry = cjson.decode(entryJson)
byPlayer[initials] = newEntry

local list = {}
for _, item in pairs(byPlayer) do
  list[#list + 1] = item
end

table.sort(list, function(a, b)
  local sa = tonumber(a.score) or 0
  local sb = tonumber(b.score) or 0
  if sa ~= sb then
    if higher then
      return sa > sb
    else
      return sa < sb
    end
  end
  return tostring(a.initials or '') < tostring(b.initials or '')
end)

local trimmed = {}
local limit = math.min(#list, maxEntries)
for i = 1, limit do
  trimmed[i] = list[i]
end

local encoded = (#trimmed == 0) and '[]' or cjson.encode(trimmed)
redis.call('SET', boardKey, encoded)
return {'ok', encoded}
`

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

function parseEnvHost(raw: string | undefined): string | null {
  if (!raw) return null
  const trimmed = raw.trim()
  if (!trimmed) return null
  try {
    const parsed = trimmed.includes('://') ? new URL(trimmed) : new URL(`https://${trimmed}`)
    return parsed.hostname.toLowerCase()
  } catch {
    return null
  }
}

function isAllowedOrigin(req: ReqLike): boolean {
  const fetchSite = getHeader(req, 'sec-fetch-site').trim().toLowerCase()
  if (fetchSite && fetchSite !== 'same-origin' && fetchSite !== 'same-site') {
    return false
  }

  const origin = getHeader(req, 'origin') || getHeader(req, 'referer')
  if (!origin) return false
  try {
    const parsed = new URL(origin)
    const host = parsed.hostname.toLowerCase()
    const isLocal = host === 'localhost' || host === '127.0.0.1'
    if (isLocal) {
      if (process.env.VERCEL_ENV === 'production') return false
      return parsed.protocol === 'http:' || parsed.protocol === 'https:'
    }
    if (parsed.protocol !== 'https:') return false

    const allowedHosts = new Set<string>(['adiprathapa.space', 'www.adiprathapa.space'])
    const vercelHost = parseEnvHost(process.env.VERCEL_URL)
    if (vercelHost) allowedHosts.add(vercelHost)
    const vercelBranchHost = parseEnvHost(process.env.VERCEL_BRANCH_URL)
    if (vercelBranchHost) allowedHosts.add(vercelBranchHost)

    return allowedHosts.has(host)
  } catch {
    return false
  }
}

function getHmacSecret(redisToken: string): Buffer {
  const explicit = process.env.LEADERBOARD_HMAC_SECRET?.trim()
  if (explicit) return Buffer.from(explicit, 'utf8')
  return createHash('sha256').update(`arcade:hmac-secret:v1:${redisToken}`).digest()
}

function signRunTicket(
  secret: Buffer,
  params: { runId: string; game: GameId; tokenHash: string; seed: number; issuedAt: number },
): string {
  const payload = `v1|${params.runId}|${params.game}|${params.tokenHash}|${params.seed}|${params.issuedAt}`
  return createHmac('sha256', secret).update(payload).digest('base64url')
}

function createRunTicket(secret: Buffer, game: GameId, tokenHash: string): RunTicket {
  const runId = randomBytes(12).toString('base64url')
  const seed = randomBytes(4).readUInt32BE(0)
  const issuedAt = Date.now()
  const mac = signRunTicket(secret, { runId, game, tokenHash, seed, issuedAt })
  return { runId, seed, issuedAt, mac }
}

function parseRunTicket(raw: unknown): RunTicket | null {
  if (!raw || typeof raw !== 'object') return null
  const candidate = raw as Partial<RunTicket>
  if (
    typeof candidate.runId !== 'string' ||
    !/^[A-Za-z0-9_-]{8,48}$/.test(candidate.runId) ||
    typeof candidate.seed !== 'number' ||
    !Number.isInteger(candidate.seed) ||
    candidate.seed < 0 ||
    candidate.seed > 0xffffffff ||
    typeof candidate.issuedAt !== 'number' ||
    !Number.isFinite(candidate.issuedAt) ||
    typeof candidate.mac !== 'string' ||
    !/^[A-Za-z0-9_-]{32,64}$/.test(candidate.mac)
  ) {
    return null
  }
  return {
    runId: candidate.runId,
    seed: candidate.seed,
    issuedAt: candidate.issuedAt,
    mac: candidate.mac,
  }
}

function verifyRunTicketMac(secret: Buffer, ticket: RunTicket, game: GameId, tokenHash: string): boolean {
  const expected = signRunTicket(secret, {
    runId: ticket.runId,
    game,
    tokenHash,
    seed: ticket.seed,
    issuedAt: ticket.issuedAt,
  })
  const actualBuf = Buffer.from(ticket.mac, 'utf8')
  const expectedBuf = Buffer.from(expected, 'utf8')
  if (actualBuf.length !== expectedBuf.length) return false
  return timingSafeEqual(actualBuf, expectedBuf)
}

/**
 * Conservative physical minimum run duration (ms) per game and score.
 * Rejects impossible instant submissions while leaving ample margin for legitimate human runs.
 */
function minRunDurationMs(game: GameId, score: number): number {
  switch (game) {
    case 'snake':
      return Math.max(400, score * 45)
    case 'memory':
      return Math.max(800, Math.floor(score * 0.75) - 400)
    case 'stickers':
      return Math.max(1_000, score * 15)
    case 'throw':
      return 150
    case 'platformer':
      return Math.max(2_500, Math.floor(score * 0.85))
    case 'notfound':
      return Math.max(500, Math.floor(score * 5))
    case 'reflex':
      return 3_000 + score * 4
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

async function claimOrVerifyTag(initials: string, tokenHash: string): Promise<'ok' | 'taken' | 'error'> {
  if (initials === 'YOU') return 'ok'
  const lookup = await redisPipeline([['HGET', OWNERS_KEY, initials]])
  if (!lookup.ok) return 'error'
  const [existingOwner] = lookup.results
  if (typeof existingOwner === 'string' && existingOwner.length > 0) {
    return existingOwner === tokenHash ? 'ok' : 'taken'
  }
  const claim = await redisPipeline([
    ['HSETNX', OWNERS_KEY, initials, tokenHash],
    ['HGET', OWNERS_KEY, initials],
  ])
  if (!claim.ok) return 'error'
  const [claimed, ownerAfter] = claim.results
  if (Number(claimed) === 1 || ownerAfter === tokenHash) return 'ok'
  return 'taken'
}

async function redisPipeline(commands: (string | number)[][]): Promise<{ ok: boolean; results: unknown[] }> {
  const cfg = redisConfig()
  if (!cfg) return { ok: false, results: [] }
  const res = await fetch(`${cfg.url}/pipeline`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${cfg.token}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(commands),
  })
  if (!res.ok) return { ok: false, results: [] }
  const data = (await res.json()) as { result?: unknown; error?: string }[]
  if (!Array.isArray(data) || data.some((item) => item?.error)) {
    return { ok: false, results: [] }
  }
  return { ok: true, results: data.map((item) => item?.result) }
}

async function redisCommand(command: (string | number)[]): Promise<{ ok: boolean; result?: unknown }> {
  const cfg = redisConfig()
  if (!cfg) return { ok: false }
  const res = await fetch(cfg.url, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${cfg.token}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(command),
  })
  if (!res.ok) return { ok: false }
  const data = (await res.json()) as { result?: unknown; error?: string }
  if (data.error) return { ok: false }
  return { ok: true, result: data.result }
}

async function checkStartRateLimit(ipHash: string): Promise<{ status: number; error: string } | null> {
  const startKey = `arcade:rl:start:${ipHash}`
  const pipe = await redisPipeline([
    ['INCR', startKey],
    ['EXPIRE', startKey, 60, 'NX'],
  ])
  if (!pipe.ok) {
    return { status: 503, error: 'Leaderboard temporarily unavailable.' }
  }
  const count = Number(pipe.results[0] ?? 0)
  if (count > START_RL_PER_MIN) {
    return { status: 429, error: 'Too many run requests — try again in a minute.' }
  }
  return null
}

async function checkRateLimits(ipHash: string, initials: string): Promise<{ status: number; error: string } | null> {
  const minKey = `arcade:rl:m:${ipHash}`
  const hourKey = `arcade:rl:h:${ipHash}`
  const tagsKey = `arcade:rl:tags:${ipHash}`

  const pipe = await redisPipeline([
    ['INCR', minKey],
    ['EXPIRE', minKey, 60, 'NX'],
    ['INCR', hourKey],
    ['EXPIRE', hourKey, 3600, 'NX'],
    ['SISMEMBER', tagsKey, initials],
    ['SCARD', tagsKey],
  ])
  if (!pipe.ok) {
    return { status: 503, error: 'Leaderboard temporarily unavailable.' }
  }

  const minCount = Number(pipe.results[0] ?? 0)
  const hourCount = Number(pipe.results[2] ?? 0)
  const alreadyUsedTag = Number(pipe.results[4] ?? 0) === 1
  const tagCount = Number(pipe.results[5] ?? 0)

  if (minCount > RL_PER_MIN || hourCount > RL_PER_HOUR) {
    return { status: 429, error: 'Too many score submissions — try again in a minute.' }
  }
  if (initials !== 'YOU' && !alreadyUsedTag && tagCount >= MAX_TAGS_PER_IP_HOUR) {
    return { status: 429, error: 'Too many different player tags from this connection.' }
  }
  return null
}

async function recordAcceptedTag(ipHash: string, initials: string): Promise<void> {
  if (initials === 'YOU') return
  const tagsKey = `arcade:rl:tags:${ipHash}`
  await redisPipeline([
    ['SADD', tagsKey, initials],
    ['EXPIRE', tagsKey, 3600, 'NX'],
  ])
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

type AtomicSubmitResult =
  | { status: 'ok' | 'unchanged'; entries: StoredEntry[] }
  | { status: 'taken' }
  | { status: 'replay' }
  | { status: 'error' }

async function atomicSubmitScore(params: {
  game: GameId
  initials: string
  tokenHash: string
  score: number
  entry: StoredEntry
  nonceRunId?: string
}): Promise<AtomicSubmitResult> {
  const boardKey = `arcade:v1:${params.game}`
  const keys = params.nonceRunId
    ? [boardKey, OWNERS_KEY, `arcade:v1:nonce:${params.nonceRunId}`]
    : [boardKey, OWNERS_KEY]
  const args: (string | number)[] = [
    params.initials,
    params.tokenHash,
    params.score,
    HIGHER_IS_BETTER[params.game] ? '1' : '0',
    MAX_ENTRIES,
    JSON.stringify(params.entry),
    params.nonceRunId ? NONCE_TTL_SECONDS : 0,
  ]

  const res = await redisCommand(['EVAL', ATOMIC_SUBMIT_LUA, keys.length, ...keys, ...args])
  if (!res.ok || !Array.isArray(res.result)) {
    return { status: 'error' }
  }

  const [status, rawEntries] = res.result as [unknown, unknown]
  if (status === 'taken') return { status: 'taken' }
  if (status === 'replay') return { status: 'replay' }
  if (status === 'ok' || status === 'unchanged') {
    let entries: StoredEntry[] = []
    if (typeof rawEntries === 'string' && rawEntries.length > 0) {
      try {
        const parsed = JSON.parse(rawEntries) as StoredEntry[]
        if (Array.isArray(parsed)) entries = parsed
      } catch {
        entries = []
      }
    }
    return { status, entries }
  }
  return { status: 'error' }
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

    let body: {
      action?: string
      game?: string
      initials?: string
      score?: number
      meta?: string
      token?: string
      ticket?: unknown
    }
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

    // Stateless HMAC-SHA256 run-ticket issuance for replay & duration verification.
    if (body.action === 'start') {
      if (!body.game || !VALID_GAMES.has(body.game as GameId)) {
        res.status(400).json({ error: 'Invalid game' })
        return
      }
      const startLimitError = await checkStartRateLimit(hashedClientIp(req))
      if (startLimitError) {
        res.status(startLimitError.status).json({ error: startLimitError.error })
        return
      }
      const secret = getHmacSecret(cfg.token)
      const ticket = createRunTicket(secret, body.game as GameId, tokenHash)
      res.status(200).json({ mode: 'global', ...ticket })
      return
    }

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
      const ipHash = hashedClientIp(req)
      const limitError = await checkRateLimits(ipHash, cleaned)
      if (limitError) {
        res.status(limitError.status).json({ error: limitError.error })
        return
      }
      const status = await claimOrVerifyTag(cleaned, tokenHash)
      if (status === 'error') {
        res.status(503).json({ error: 'Leaderboard temporarily unavailable.' })
        return
      }
      if (status === 'taken') {
        res.status(409).json({ error: `"${cleaned}" is already taken.`, taken: true })
        return
      }
      await recordAcceptedTag(ipHash, cleaned)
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

    // Verify stateless HMAC run ticket & physical duration floor (enforced by default).
    let verifiedRunId: string | undefined
    const requireTicket = process.env.LEADERBOARD_REQUIRE_TICKET !== 'false'
    if (body.ticket !== undefined && body.ticket !== null) {
      const ticket = parseRunTicket(body.ticket)
      const secret = getHmacSecret(cfg.token)
      if (!ticket || !verifyRunTicketMac(secret, ticket, game, tokenHash)) {
        res.status(403).json({ error: 'Invalid run ticket' })
        return
      }
      const now = Date.now()
      const elapsed = now - ticket.issuedAt
      if (elapsed < -TICKET_CLOCK_SKEW_MS || elapsed > TICKET_MAX_AGE_MS) {
        res.status(400).json({ error: 'Run ticket expired' })
        return
      }
      if (elapsed < minRunDurationMs(game, score)) {
        res.status(400).json({ error: 'Run completed too quickly' })
        return
      }
      verifiedRunId = ticket.runId
    } else if (requireTicket) {
      res.status(400).json({ error: 'Missing run ticket' })
      return
    }

    const cleanedInitials = (body.initials ?? 'YOU').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 3) || 'YOU'
    if (BLOCKED_TAGS.has(cleanedInitials)) {
      res.status(400).json({ error: 'That tag is not allowed.' })
      return
    }
    const initials = cleanedInitials
    const meta = typeof body.meta === 'string'
      ? body.meta.replace(/[^A-Za-z0-9 .:-]/g, '').slice(0, 20) || undefined
      : undefined

    const ipHash = hashedClientIp(req)
    const limitError = await checkRateLimits(ipHash, initials)
    if (limitError) {
      res.status(limitError.status).json({ error: limitError.error })
      return
    }

    const date = new Date().toLocaleDateString('en-US', { month: 'short', day: 'numeric' })
    const entry: StoredEntry = {
      id: `g-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      game,
      initials,
      score,
      meta,
      date,
      source: 'global',
    }

    // Single atomic Redis Lua EVAL: tag ownership + one-time nonce SETNX + personal-best upsert + top-25 trim.
    const outcome = await atomicSubmitScore({
      game,
      initials,
      tokenHash,
      score,
      entry,
      nonceRunId: verifiedRunId,
    })

    if (outcome.status === 'taken') {
      res.status(409).json({ error: `"${initials}" is already taken.`, taken: true })
      return
    }
    if (outcome.status === 'replay') {
      res.status(409).json({ error: 'Run ticket already used' })
      return
    }
    if (outcome.status === 'error') {
      res.status(503).json({ error: 'Leaderboard temporarily unavailable' })
      return
    }

    await recordAcceptedTag(ipHash, initials)
    res.status(200).json({ mode: 'global', entries: outcome.entries })
    return
  }

  res.status(405).json({ error: 'Method not allowed' })
}
