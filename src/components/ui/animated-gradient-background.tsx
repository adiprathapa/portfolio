import { useRef, useEffect } from 'react'
import { getLoadedSimWasm, loadSimWasm } from '../../lib/simWasm'

interface AnimatedGradientBackgroundProps {
  className?: string
  active?: boolean
}

// Low-res canvas (192x108 = 20,736 px vs 1.3M px viewport = 62x fewer pixels)
// upscaled seamlessly by GPU bilinear filtering since soft radial gradients have no hard edges.
const CANVAS_W = 192
const CANVAS_H = 108

const BLOB_META = [
  { color: 'rgba(6, 113, 164, 0.45)', size: 0.45, baseX: 15, baseY: 25, rx: 40, ry: 35, sp: 0.4, ph: 0 },
  { color: 'rgba(56, 189, 248, 0.4)', size: 0.5, baseX: 80, baseY: 20, rx: 45, ry: 35, sp: 0.35, ph: 1.4 },
  { color: 'rgba(96, 205, 255, 0.38)', size: 0.48, baseX: 25, baseY: 75, rx: 35, ry: 45, sp: 0.45, ph: 2.8 },
  { color: 'rgba(6, 113, 164, 0.4)', size: 0.45, baseX: 70, baseY: 65, rx: 45, ry: 30, sp: 0.3, ph: 4.0 },
  { color: 'rgba(56, 189, 248, 0.35)', size: 0.55, baseX: 50, baseY: 40, rx: 38, ry: 42, sp: 0.38, ph: 5.2 },
  { color: 'rgba(96, 205, 255, 0.32)', size: 0.5, baseX: 90, baseY: 50, rx: 35, ry: 40, sp: 0.42, ph: 0.6 },
  { color: 'rgba(6, 113, 164, 0.3)', size: 0.55, baseX: 10, baseY: 50, rx: 42, ry: 35, sp: 0.35, ph: 3.3 },
  { color: 'rgba(56, 189, 248, 0.35)', size: 0.5, baseX: 35, baseY: 30, rx: 42, ry: 38, sp: 0.42, ph: 1.8 },
  { color: 'rgba(6, 113, 164, 0.32)', size: 0.48, baseX: 65, baseY: 40, rx: 36, ry: 44, sp: 0.35, ph: 3.5 },
  { color: 'rgba(96, 205, 255, 0.3)', size: 0.52, baseX: 20, baseY: 60, rx: 40, ry: 34, sp: 0.38, ph: 5.0 },
  { color: 'rgba(56, 189, 248, 0.3)', size: 0.5, baseX: 80, baseY: 75, rx: 34, ry: 42, sp: 0.45, ph: 0.3 },
] as const

const FALLBACK_XY = new Float32Array(BLOB_META.length * 2)

export function AnimatedGradientBackground({
  className = '',
  active = true,
}: AnimatedGradientBackgroundProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const rafId = useRef<number>(0)

  useEffect(() => {
    const canvas = canvasRef.current
    if (!canvas) return
    const ctx = canvas.getContext('2d', { alpha: false })
    if (!ctx) return

    let wasm = getLoadedSimWasm()
    if (!wasm) {
      void loadSimWasm().then((loaded) => {
        wasm = loaded
      })
    }

    const baseGrad = ctx.createLinearGradient(0, 0, CANVAS_W, CANVAS_H)
    baseGrad.addColorStop(0, '#eef6fb')
    baseGrad.addColorStop(0.5, '#e0f2fe')
    baseGrad.addColorStop(1, '#f0f9ff')

    const drawFrame = (t: number) => {
      ctx.fillStyle = baseGrad
      ctx.fillRect(0, 0, CANVAS_W, CANVAS_H)

      let xy: Float32Array
      if (wasm) {
        wasm.gradientBlobsStep(t)
        xy = wasm.blobXY
      } else {
        for (let i = 0; i < BLOB_META.length; i++) {
          const b = BLOB_META[i]
          FALLBACK_XY[i * 2] = b.baseX + Math.sin(t * b.sp + b.ph) * b.rx
          FALLBACK_XY[i * 2 + 1] = b.baseY + Math.cos(t * b.sp * 0.7 + b.ph + 0.5) * b.ry
        }
        xy = FALLBACK_XY
      }

      for (let i = 0; i < BLOB_META.length; i++) {
        const x = xy[i * 2] * (CANVAS_W / 100)
        const y = xy[i * 2 + 1] * (CANVAS_H / 100)
        const r = BLOB_META[i].size * CANVAS_W
        const g = ctx.createRadialGradient(x, y, 0, x, y, r)
        g.addColorStop(0, BLOB_META[i].color)
        g.addColorStop(1, 'rgba(224, 242, 254, 0)')
        ctx.fillStyle = g
        ctx.fillRect(0, 0, CANVAS_W, CANVAS_H)
      }
    }

    drawFrame(0)
    if (!active) return

    let lastPaint = 0
    const minFrameInterval = 1000 / 30

    const tick = () => {
      if (document.hidden) {
        rafId.current = 0
        return
      }
      const now = performance.now()
      if (now - lastPaint >= minFrameInterval) {
        lastPaint = now
        drawFrame(now / 1000)
      }
      rafId.current = requestAnimationFrame(tick)
    }

    const onVisibility = () => {
      if (document.hidden) {
        if (rafId.current) {
          cancelAnimationFrame(rafId.current)
          rafId.current = 0
        }
      } else if (!rafId.current) {
        rafId.current = requestAnimationFrame(tick)
      }
    }

    document.addEventListener('visibilitychange', onVisibility)
    if (!document.hidden) {
      rafId.current = requestAnimationFrame(tick)
    }

    return () => {
      document.removeEventListener('visibilitychange', onVisibility)
      if (rafId.current) cancelAnimationFrame(rafId.current)
    }
  }, [active])

  return (
    <div className={`pointer-events-none absolute inset-0 z-0 overflow-hidden ${className}`}>
      <canvas
        ref={canvasRef}
        width={CANVAS_W}
        height={CANVAS_H}
        aria-hidden="true"
        className="h-full w-full"
      />
    </div>
  )
}
