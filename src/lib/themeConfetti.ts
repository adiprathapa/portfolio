/**
 * Lightweight, zero-dependency theme-colored confetti burst.
 * Uses only the portfolio's blue/sky/white palette and cleans up automatically.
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

interface Piece {
  x: number
  y: number
  vx: number
  vy: number
  w: number
  h: number
  rot: number
  vrot: number
  color: string
  life: number
  maxLife: number
}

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
  ctx.scale(dpr, dpr)

  const originX = options?.x ?? w * 0.5
  const originY = options?.y ?? h * 0.42
  const count = options?.count ?? 48
  const pieces: Piece[] = []

  for (let i = 0; i < count; i++) {
    const angle = -Math.PI / 2 + (Math.random() - 0.5) * 1.9
    const speed = 220 + Math.random() * 340
    const maxLife = 1.1 + Math.random() * 0.7
    pieces.push({
      x: originX + (Math.random() - 0.5) * 32,
      y: originY + (Math.random() - 0.5) * 16,
      vx: Math.cos(angle) * speed,
      vy: Math.sin(angle) * speed - 60,
      w: 5 + Math.random() * 5,
      h: 3 + Math.random() * 3.5,
      rot: Math.random() * Math.PI * 2,
      vrot: (Math.random() - 0.5) * 11,
      color: THEME_CONFETTI_COLORS[i % THEME_CONFETTI_COLORS.length],
      life: maxLife,
      maxLife,
    })
  }

  let prev = performance.now()
  const step = (now: number) => {
    const dt = Math.min((now - prev) / 1000, 0.05)
    prev = now
    ctx.clearRect(0, 0, w, h)

    let alive = 0
    for (const p of pieces) {
      p.life -= dt
      if (p.life <= 0) continue
      alive++
      p.vy += 640 * dt
      p.vx *= 0.99
      p.x += p.vx * dt
      p.y += p.vy * dt
      p.rot += p.vrot * dt

      ctx.save()
      ctx.globalAlpha = Math.max(0, Math.min(1, p.life / (p.maxLife * 0.45)))
      ctx.translate(p.x, p.y)
      ctx.rotate(p.rot)
      ctx.fillStyle = p.color
      ctx.fillRect(-p.w / 2, -p.h / 2, p.w, p.h)
      ctx.restore()
    }

    if (alive > 0) {
      requestAnimationFrame(step)
    } else {
      canvas.remove()
    }
  }

  requestAnimationFrame(step)
}
