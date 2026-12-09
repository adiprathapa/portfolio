import { useRef, useEffect } from 'react'
import { getLoadedSimWasm, loadSimWasm } from '../../lib/simWasm'

interface AnimatedGradientBackgroundProps {
  className?: string
  active?: boolean
}

const BLOB_META = [
  { r: 6 / 255, g: 113 / 255, b: 164 / 255, a: 0.45, size: 0.45, baseX: 15, baseY: 25, rx: 40, ry: 35, sp: 0.4, ph: 0 },
  { r: 56 / 255, g: 189 / 255, b: 248 / 255, a: 0.4, size: 0.5, baseX: 80, baseY: 20, rx: 45, ry: 35, sp: 0.35, ph: 1.4 },
  { r: 96 / 255, g: 205 / 255, b: 255 / 255, a: 0.38, size: 0.48, baseX: 25, baseY: 75, rx: 35, ry: 45, sp: 0.45, ph: 2.8 },
  { r: 6 / 255, g: 113 / 255, b: 164 / 255, a: 0.4, size: 0.45, baseX: 70, baseY: 65, rx: 45, ry: 30, sp: 0.3, ph: 4.0 },
  { r: 56 / 255, g: 189 / 255, b: 248 / 255, a: 0.35, size: 0.55, baseX: 50, baseY: 40, rx: 38, ry: 42, sp: 0.38, ph: 5.2 },
  { r: 96 / 255, g: 205 / 255, b: 255 / 255, a: 0.32, size: 0.5, baseX: 90, baseY: 50, rx: 35, ry: 40, sp: 0.42, ph: 0.6 },
  { r: 6 / 255, g: 113 / 255, b: 164 / 255, a: 0.3, size: 0.55, baseX: 10, baseY: 50, rx: 42, ry: 35, sp: 0.35, ph: 3.3 },
  { r: 56 / 255, g: 189 / 255, b: 248 / 255, a: 0.35, size: 0.5, baseX: 35, baseY: 30, rx: 42, ry: 38, sp: 0.42, ph: 1.8 },
  { r: 6 / 255, g: 113 / 255, b: 164 / 255, a: 0.32, size: 0.48, baseX: 65, baseY: 40, rx: 36, ry: 44, sp: 0.35, ph: 3.5 },
  { r: 96 / 255, g: 205 / 255, b: 255 / 255, a: 0.3, size: 0.52, baseX: 20, baseY: 60, rx: 40, ry: 34, sp: 0.38, ph: 5.0 },
  { r: 56 / 255, g: 189 / 255, b: 248 / 255, a: 0.3, size: 0.5, baseX: 80, baseY: 75, rx: 34, ry: 42, sp: 0.45, ph: 0.3 },
] as const

const BLOB_COLORS = new Float32Array(BLOB_META.flatMap((b) => [b.r, b.g, b.b, b.a]))
const BLOB_SIZES = new Float32Array(BLOB_META.map((b) => b.size))
const FALLBACK_XY = new Float32Array(BLOB_META.length * 2)

const VERT_SRC = `
attribute vec2 a_pos;
varying vec2 v_uv;
void main() {
  v_uv = a_pos * 0.5 + 0.5;
  v_uv.y = 1.0 - v_uv.y;
  gl_Position = vec4(a_pos, 0.0, 1.0);
}
`

const FRAG_SRC = `
precision highp float;
varying vec2 v_uv;
uniform vec2 u_blobs[11];
uniform vec4 u_colors[11];
uniform float u_sizes[11];

void main() {
  // Base 135deg gradient (#eef6fb -> #e0f2fe -> #f0f9ff)
  float g = clamp((v_uv.x + v_uv.y) * 0.5, 0.0, 1.0);
  vec3 c0 = vec3(0.9333, 0.9647, 0.9843);
  vec3 c1 = vec3(0.8784, 0.9490, 0.9961);
  vec3 c2 = vec3(0.9412, 0.9765, 1.0000);
  vec3 col = g < 0.5 ? mix(c0, c1, g * 2.0) : mix(c1, c2, (g - 0.5) * 2.0);

  // Analytically evaluate all 11 soft elliptical radial gradients per native pixel
  for (int i = 0; i < 11; i++) {
    vec2 center = u_blobs[i] * 0.01;
    float d = length((v_uv - center) / u_sizes[i]);
    float falloff = clamp(1.0 - d, 0.0, 1.0);
    // Smooth perceptual falloff matching CSS radial-gradient
    float alpha = u_colors[i].a * falloff * falloff * (3.0 - 2.0 * falloff);
    col = mix(col, u_colors[i].rgb, alpha);
  }

  // Subtle 1-LSB triangular dither to eliminate 8-bit gradient banding on Retina panels
  float noise = fract(sin(dot(gl_FragCoord.xy, vec2(12.9898, 78.233))) * 43758.5453);
  col += (noise - 0.5) / 255.0;

  gl_FragColor = vec4(col, 1.0);
}
`

function compileShader(gl: WebGLRenderingContext, type: number, src: string) {
  const shader = gl.createShader(type)
  if (!shader) return null
  gl.shaderSource(shader, src)
  gl.compileShader(shader)
  if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
    gl.deleteShader(shader)
    return null
  }
  return shader
}

export function AnimatedGradientBackground({
  className = '',
  active = true,
}: AnimatedGradientBackgroundProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const rafId = useRef<number>(0)

  useEffect(() => {
    const canvas = canvasRef.current
    if (!canvas) return
    const gl = canvas.getContext('webgl', {
      alpha: false,
      antialias: false,
      depth: false,
      stencil: false,
      preserveDrawingBuffer: false,
      powerPreference: 'low-power',
    })
    if (!gl) return

    const vert = compileShader(gl, gl.VERTEX_SHADER, VERT_SRC)
    const frag = compileShader(gl, gl.FRAGMENT_SHADER, FRAG_SRC)
    if (!vert || !frag) return

    const program = gl.createProgram()
    if (!program) return
    gl.attachShader(program, vert)
    gl.attachShader(program, frag)
    gl.linkProgram(program)
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
      gl.deleteProgram(program)
      return
    }
    gl.useProgram(program)

    const buf = gl.createBuffer()
    gl.bindBuffer(gl.ARRAY_BUFFER, buf)
    // Full-screen single triangle (3 vertices, covers clip space [-1, 1] seamlessly)
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW)
    const posLoc = gl.getAttribLocation(program, 'a_pos')
    gl.enableVertexAttribArray(posLoc)
    gl.vertexAttribPointer(posLoc, 2, gl.FLOAT, false, 0, 0)

    const blobsLoc = gl.getUniformLocation(program, 'u_blobs')
    const colorsLoc = gl.getUniformLocation(program, 'u_colors')
    const sizesLoc = gl.getUniformLocation(program, 'u_sizes')
    gl.uniform4fv(colorsLoc, BLOB_COLORS)
    gl.uniform1fv(sizesLoc, BLOB_SIZES)

    const resize = () => {
      const dpr = Math.min(window.devicePixelRatio || 1, 2)
      const w = Math.max(1, Math.round(canvas.clientWidth * dpr))
      const h = Math.max(1, Math.round(canvas.clientHeight * dpr))
      if (canvas.width !== w || canvas.height !== h) {
        canvas.width = w
        canvas.height = h
      }
      gl.viewport(0, 0, w, h)
    }
    resize()
    const ro = new ResizeObserver(resize)
    ro.observe(canvas)

    let wasm = getLoadedSimWasm()
    if (!wasm) {
      void loadSimWasm().then((loaded) => {
        wasm = loaded
      })
    }

    const drawFrame = (t: number) => {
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
      gl.uniform2fv(blobsLoc, xy)
      gl.drawArrays(gl.TRIANGLES, 0, 3)
    }

    drawFrame(0)
    if (!active) {
      return () => {
        ro.disconnect()
        gl.deleteBuffer(buf)
        gl.deleteProgram(program)
        gl.deleteShader(vert)
        gl.deleteShader(frag)
      }
    }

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
      ro.disconnect()
      if (rafId.current) cancelAnimationFrame(rafId.current)
      gl.deleteBuffer(buf)
      gl.deleteProgram(program)
      gl.deleteShader(vert)
      gl.deleteShader(frag)
    }
  }, [active])

  return (
    <div
      className={`pointer-events-none absolute inset-0 z-0 overflow-hidden ${className}`}
      style={{ background: 'linear-gradient(135deg, #eef6fb 0%, #e0f2fe 50%, #f0f9ff 100%)' }}
    >
      <canvas ref={canvasRef} aria-hidden="true" className="block h-full w-full" />
    </div>
  )
}
