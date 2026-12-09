import { getLoadedSimWasm, loadSimWasm, type SimWasm } from './simWasm'

/**
 * Zero-GC 3D aerodynamic paper-flutter confetti backed by Rust/WASM SIMD128 (`step_confetti`),
 * outputting 2D affine foreshortening matrices `[a, b, c, d, tx, ty]` + Lambertian shading
 * directly into `ctx.setTransform(...)`, with a ring/append cursor so overlapping bursts never overwrite.
 */
export const THEME_CONFETTI_COLORS = [
  '#0671A4',
  '#0D84B8',
  '#1A9FD4',
  '#38BDF8',
  '#7CCAF0',
  '#BAE0F5',
  '#FFFFFF',
] as const

const CONFETTI_RGB: ReadonlyArray<readonly [number, number, number]> = [
  [6, 113, 164],
  [13, 132, 184],
  [26, 159, 212],
  [56, 189, 248],
  [124, 202, 240],
  [186, 224, 245],
  [255, 255, 255],
]

const MAX_CONFETTI = 256
const OUT_STRIDE = 10 // [a, b, c, d, tx, ty, w, h, shade, alpha]

// Fallback SoA ring buffer used only when WASM has not finished loading yet.
const fbX = new Float32Array(MAX_CONFETTI)
const fbY = new Float32Array(MAX_CONFETTI)
const fbVx = new Float32Array(MAX_CONFETTI)
const fbVy = new Float32Array(MAX_CONFETTI)
const fbW = new Float32Array(MAX_CONFETTI)
const fbH = new Float32Array(MAX_CONFETTI)
const fbPitch = new Float32Array(MAX_CONFETTI)
const fbRoll = new Float32Array(MAX_CONFETTI)
const fbYaw = new Float32Array(MAX_CONFETTI)
const fbVPitch = new Float32Array(MAX_CONFETTI)
const fbVRoll = new Float32Array(MAX_CONFETTI)
const fbVYaw = new Float32Array(MAX_CONFETTI)
const fbLife = new Float32Array(MAX_CONFETTI)
const fbMaxLife = new Float32Array(MAX_CONFETTI)
const fbPhase = new Float32Array(MAX_CONFETTI)
const fbColor = new Uint8Array(MAX_CONFETTI)
const fbOut = new Float32Array(MAX_CONFETTI * OUT_STRIDE)
const fbOutColors = new Uint8Array(MAX_CONFETTI)
let fbCursor = 0

function spawnFallback(
  x: number,
  y: number,
  vx: number,
  vy: number,
  w: number,
  h: number,
  pitch: number,
  roll: number,
  yaw: number,
  vpitch: number,
  vroll: number,
  vyaw: number,
  maxLife: number,
  phase: number,
  color: number,
) {
  let slot = fbCursor
  for (let scanned = 0; scanned < MAX_CONFETTI; scanned++) {
    const idx = (fbCursor + scanned) & (MAX_CONFETTI - 1)
    if (fbLife[idx] <= 0) {
      slot = idx
      break
    }
  }
  fbCursor = (slot + 1) & (MAX_CONFETTI - 1)
  fbX[slot] = x
  fbY[slot] = y
  fbVx[slot] = vx
  fbVy[slot] = vy
  fbW[slot] = w
  fbH[slot] = h
  fbPitch[slot] = pitch
  fbRoll[slot] = roll
  fbYaw[slot] = yaw
  fbVPitch[slot] = vpitch
  fbVRoll[slot] = vroll
  fbVYaw[slot] = vyaw
  fbLife[slot] = maxLife
  fbMaxLife[slot] = Math.max(0.01, maxLife)
  fbPhase[slot] = phase
  fbColor[slot] = color
}

function stepFallback(dt: number): number {
  const clampedDt = Math.max(0.0005, Math.min(0.05, dt))
  const angDamp = Math.exp(-1.8 * clampedDt)
  let alive = 0
  for (let i = 0; i < MAX_CONFETTI; i++) {
    if (fbLife[i] <= 0) continue
    const life = fbLife[i] - clampedDt
    fbLife[i] = life
    if (life <= 0) continue

    fbPhase[i] += 5.8 * clampedDt
    const flutter = Math.sin(fbPhase[i])
    fbVPitch[i] = fbVPitch[i] * angDamp + flutter * 3.4 * clampedDt
    fbVRoll[i] = fbVRoll[i] * angDamp + Math.cos(fbPhase[i]) * 3.4 * clampedDt
    fbVYaw[i] *= angDamp

    fbPitch[i] += fbVPitch[i] * clampedDt
    fbRoll[i] += fbVRoll[i] * clampedDt
    fbYaw[i] += fbVYaw[i] * clampedDt

    const cp = Math.cos(fbPitch[i])
    const sp = Math.sin(fbPitch[i])
    const cr = Math.cos(fbRoll[i])
    const sr = Math.sin(fbRoll[i])
    const cy = Math.cos(fbYaw[i])
    const sy = Math.sin(fbYaw[i])

    const a = cy * cr
    const b = sy * cr
    const c = cy * sr * sp - sy * cp
    const d = sy * sr * sp + cy * cp

    const nx = cy * sr * cp + sy * sp
    const ny = sy * sr * cp - cy * sp
    const nz = cr * cp

    const kx = 1.15 + 4.05 * (nx * nx)
    const ky = 1.15 + 4.05 * (ny * ny + 0.35 * nz * nz)
    fbVx[i] = fbVx[i] * Math.exp(-kx * clampedDt) + 0.55 * clampedDt * nx * ny * Math.abs(fbVy[i])
    fbVy[i] = fbVy[i] * Math.exp(-ky * clampedDt) + 520 * clampedDt
    fbX[i] += fbVx[i] * clampedDt
    fbY[i] += fbVy[i] * clampedDt

    const ndotl = Math.abs(nx * 0.32 - ny * 0.52 + nz * 0.79)
    const shade = Math.min(1, 0.56 + 0.44 * ndotl)
    const alpha = Math.min(1, life / (fbMaxLife[i] * 0.45))

    const dst = alive * OUT_STRIDE
    fbOut[dst] = a
    fbOut[dst + 1] = b
    fbOut[dst + 2] = c
    fbOut[dst + 3] = d
    fbOut[dst + 4] = fbX[i]
    fbOut[dst + 5] = fbY[i]
    fbOut[dst + 6] = fbW[i]
    fbOut[dst + 7] = fbH[i]
    fbOut[dst + 8] = shade
    fbOut[dst + 9] = alpha
    fbOutColors[alive] = fbColor[i]
    alive++
  }
  return alive
}

// Single shared overlay canvas & rAF loop so overlapping bursts coexist smoothly.
let sharedCanvas: HTMLCanvasElement | null = null
let sharedCtx: CanvasRenderingContext2D | null = null
let sharedDpr = 1
let activeRaf = 0
let lastTime = 0
let usingWasm = false

function resizeOverlay() {
  if (!sharedCanvas) return
  sharedDpr = Math.min(window.devicePixelRatio || 1, 2)
  sharedCanvas.width = Math.round(window.innerWidth * sharedDpr)
  sharedCanvas.height = Math.round(window.innerHeight * sharedDpr)
}

function ensureOverlay(): CanvasRenderingContext2D | null {
  if (sharedCanvas && sharedCtx) return sharedCtx
  const canvas = document.createElement('canvas')
  canvas.style.cssText = 'position:fixed;inset:0;width:100vw;height:100vh;pointer-events:none;z-index:9999;'
  document.body.appendChild(canvas)
  const ctx = canvas.getContext('2d')
  if (!ctx) {
    canvas.remove()
    return null
  }
  sharedCanvas = canvas
  sharedCtx = ctx
  resizeOverlay()
  window.addEventListener('resize', resizeOverlay, { passive: true })
  return ctx
}

function teardownOverlay() {
  if (activeRaf) {
    cancelAnimationFrame(activeRaf)
    activeRaf = 0
  }
  window.removeEventListener('resize', resizeOverlay)
  sharedCanvas?.remove()
  sharedCanvas = null
  sharedCtx = null
}

function drawPacked(
  ctx: CanvasRenderingContext2D,
  out: Float32Array,
  colors: Uint8Array,
  count: number,
  dpr: number,
) {
  for (let i = 0; i < count; i++) {
    const b = i * OUT_STRIDE
    const a = out[b] * dpr
    const bMat = out[b + 1] * dpr
    const c = out[b + 2] * dpr
    const d = out[b + 3] * dpr
    const tx = out[b + 4] * dpr
    const ty = out[b + 5] * dpr
    const w = out[b + 6]
    const h = out[b + 7]
    const shade = out[b + 8]
    const alpha = out[b + 9]

    const rgb = CONFETTI_RGB[colors[i] % CONFETTI_RGB.length]
    const r = Math.round(rgb[0] * shade)
    const g = Math.round(rgb[1] * shade)
    const bl = Math.round(rgb[2] * shade)

    ctx.globalAlpha = alpha
    ctx.setTransform(a, bMat, c, d, tx, ty)
    ctx.fillStyle = `rgb(${r},${g},${bl})`
    ctx.fillRect(-w * 0.5, -h * 0.5, w, h)
  }
}

function startLoop(wasm: SimWasm | null) {
  if (activeRaf) return
  lastTime = performance.now()

  const tick = (now: number) => {
    const ctx = sharedCtx
    const canvas = sharedCanvas
    if (!ctx || !canvas) {
      activeRaf = 0
      return
    }
    const dt = Math.min((now - lastTime) / 1000, 0.05)
    lastTime = now

    ctx.setTransform(1, 0, 0, 1, 0, 0)
    ctx.clearRect(0, 0, canvas.width, canvas.height)

    let totalAlive = 0
    const activeWasm = wasm ?? (usingWasm ? getLoadedSimWasm() : null)
    if (activeWasm) {
      const nWasm = activeWasm.stepConfetti(dt)
      if (nWasm > 0) {
        drawPacked(ctx, activeWasm.confettiOut, activeWasm.confettiOutColors, nWasm, sharedDpr)
        totalAlive += nWasm
      }
    }
    const nFb = stepFallback(dt)
    if (nFb > 0) {
      drawPacked(ctx, fbOut, fbOutColors, nFb, sharedDpr)
      totalAlive += nFb
    }

    if (totalAlive > 0) {
      activeRaf = requestAnimationFrame(tick)
    } else {
      teardownOverlay()
    }
  }

  activeRaf = requestAnimationFrame(tick)
}

export function launchThemeConfetti(options?: { x?: number; y?: number; count?: number }) {
  if (typeof window === 'undefined') return
  if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return

  const ctx = ensureOverlay()
  if (!ctx) return

  const w = window.innerWidth
  const h = window.innerHeight
  const originX = options?.x ?? w * 0.5
  const originY = options?.y ?? h * 0.42
  const count = Math.min(options?.count ?? 48, MAX_CONFETTI)

  const wasm = getLoadedSimWasm()
  if (!wasm) {
    void loadSimWasm()
  } else {
    usingWasm = true
  }

  for (let i = 0; i < count; i++) {
    const angle = -Math.PI / 2 + (Math.random() - 0.5) * 1.9
    const speed = 220 + Math.random() * 340
    const maxLife = 1.25 + Math.random() * 0.85
    const x = originX + (Math.random() - 0.5) * 32
    const y = originY + (Math.random() - 0.5) * 16
    const vx = Math.cos(angle) * speed
    const vy = Math.sin(angle) * speed - 60
    const pw = 6 + Math.random() * 5
    const ph = 3.5 + Math.random() * 3.5
    const pitch = Math.random() * Math.PI * 2
    const roll = Math.random() * Math.PI * 2
    const yaw = Math.random() * Math.PI * 2
    const vpitch = (Math.random() - 0.5) * 12
    const vroll = (Math.random() - 0.5) * 10
    const vyaw = (Math.random() - 0.5) * 8
    const phase = Math.random() * Math.PI * 2
    const color = i % THEME_CONFETTI_COLORS.length

    if (wasm) {
      wasm.confettiSpawn(x, y, vx, vy, pw, ph, pitch, roll, yaw, vpitch, vroll, vyaw, maxLife, phase, color)
    } else {
      spawnFallback(x, y, vx, vy, pw, ph, pitch, roll, yaw, vpitch, vroll, vyaw, maxLife, phase, color)
    }
  }

  startLoop(wasm)
}
