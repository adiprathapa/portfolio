import { getLoadedSimWasm, loadSimWasm } from './simWasm'

/**
 * Zero-GC theme-colored confetti burst backed by Rust/WASM (`step_confetti`)
 * and direct `ctx.setTransform` matrix writes (no save/restore churn).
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

const MAX_CONFETTI = 128

export function launchThemeConfetti(options?: { x?: number; y?: number; count?: number }) {
  if (typeof window === 'undefined') return
  if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return

  const dpr = Math.min(window.devicePixelRatio || 1, 2)
  const w = window.innerWidth
  const h = window.innerHeight
  const canvas = document.createElement('canvas')
  canvas.width = Math.round(w * dpr)
  canvas.height = Math.round(h * dpr)
  canvas.style.cssText = 'position:fixed;inset:0;width:100vw;height:100vh;pointer-events:none;z-index:9999;'
  document.body.appendChild(canvas)

  const ctx = canvas.getContext('2d')
  if (!ctx) {
    canvas.remove()
    return
  }

  const originX = options?.x ?? w * 0.5
  const originY = options?.y ?? h * 0.42
  const count = Math.min(options?.count ?? 48, MAX_CONFETTI)

  const wasm = getLoadedSimWasm()
  if (!wasm) {
    void loadSimWasm()
  }

  // Use WASM linear memory directly when ready; otherwise flat typed arrays (still zero JS objects).
  const buf = wasm ? wasm.confetti : new Float32Array(count * 12)
  const colorIdx = wasm ? wasm.confettiColors : new Uint8Array(count)

  for (let i = 0; i < count; i++) {
    const angle = -Math.PI / 2 + (Math.random() - 0.5) * 1.9
    const speed = 220 + Math.random() * 340
    const maxLife = 1.1 + Math.random() * 0.7
    const rot = Math.random() * Math.PI * 2
    const b = i * 12
    buf[b] = originX + (Math.random() - 0.5) * 32
    buf[b + 1] = originY + (Math.random() - 0.5) * 16
    buf[b + 2] = Math.cos(angle) * speed
    buf[b + 3] = Math.sin(angle) * speed - 60
    buf[b + 4] = 5 + Math.random() * 5
    buf[b + 5] = 3 + Math.random() * 3.5
    buf[b + 6] = rot
    buf[b + 7] = (Math.random() - 0.5) * 11
    buf[b + 8] = maxLife
    buf[b + 9] = maxLife
    buf[b + 10] = Math.cos(rot)
    buf[b + 11] = Math.sin(rot)
    colorIdx[i] = i % THEME_CONFETTI_COLORS.length
  }

  let aliveCount = count
  let prev = performance.now()
  const canvasW = canvas.width
  const canvasH = canvas.height

  const step = (now: number) => {
    const dt = Math.min((now - prev) / 1000, 0.05)
    prev = now

    if (wasm) {
      aliveCount = wasm.stepConfetti(aliveCount, dt)
    } else {
      let alive = 0
      for (let i = 0; i < aliveCount; i++) {
        const b = i * 12
        const life = buf[b + 8] - dt
        if (life <= 0) continue
        const vx = buf[b + 2] * 0.99
        const vy = buf[b + 3] + 640 * dt
        const rot = buf[b + 6] + buf[b + 7] * dt
        const d = alive * 12
        buf[d] = buf[b] + vx * dt
        buf[d + 1] = buf[b + 1] + vy * dt
        buf[d + 2] = vx
        buf[d + 3] = vy
        buf[d + 4] = buf[b + 4]
        buf[d + 5] = buf[b + 5]
        buf[d + 6] = rot
        buf[d + 7] = buf[b + 7]
        buf[d + 8] = life
        buf[d + 9] = buf[b + 9]
        buf[d + 10] = Math.cos(rot)
        buf[d + 11] = Math.sin(rot)
        colorIdx[alive] = colorIdx[i]
        alive++
      }
      aliveCount = alive
    }

    ctx.setTransform(1, 0, 0, 1, 0, 0)
    ctx.clearRect(0, 0, canvasW, canvasH)

    for (let i = 0; i < aliveCount; i++) {
      const b = i * 12
      const life = buf[b + 8]
      const maxLife = buf[b + 9]
      const c = buf[b + 10] * dpr
      const s = buf[b + 11] * dpr
      ctx.globalAlpha = Math.min(1, life / (maxLife * 0.45))
      ctx.setTransform(c, s, -s, c, buf[b] * dpr, buf[b + 1] * dpr)
      ctx.fillStyle = THEME_CONFETTI_COLORS[colorIdx[i]]
      ctx.fillRect(-buf[b + 4] * 0.5, -buf[b + 5] * 0.5, buf[b + 4], buf[b + 5])
    }

    if (aliveCount > 0) {
      requestAnimationFrame(step)
    } else {
      canvas.remove()
    }
  }

  requestAnimationFrame(step)
}
