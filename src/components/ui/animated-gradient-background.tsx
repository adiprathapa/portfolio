import { useEffect, useRef, useState } from 'react'
import { getLoadedSimWasm, loadSimWasm } from '../../lib/simWasm'
import {
  buildShaderSource,
  compileShader,
  createFluidSolver,
  type FluidSolver,
  type GLContext,
} from './fluid-cursor'

interface AnimatedGradientBackgroundProps {
  className?: string
  active?: boolean
}

const FLUID_IDLE_TIMEOUT_MS = 2800
const FLUID_FADE_START_MS = 1600
const AMBIENT_FRAME_INTERVAL_MS = 1000 / 30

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

function srgbToLinear(c: number): number {
  return c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4)
}

function srgbToOklab(r: number, g: number, b: number): [number, number, number] {
  const lr = srgbToLinear(r)
  const lg = srgbToLinear(g)
  const lb = srgbToLinear(b)
  const l = Math.cbrt(0.4122214708 * lr + 0.5363325363 * lg + 0.0514459929 * lb)
  const m = Math.cbrt(0.2119034982 * lr + 0.6806995451 * lg + 0.1073969566 * lb)
  const s = Math.cbrt(0.0883024619 * lr + 0.2817188376 * lg + 0.6299787005 * lb)
  return [
    0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s,
    1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s,
    0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s,
  ]
}

// Base 135deg editorial sky-blue stops (#eef6fb -> #e0f2fe -> #f0f9ff) in Oklab
const BASE_OKLAB = new Float32Array([
  ...srgbToOklab(0xee / 255, 0xf6 / 255, 0xfb / 255),
  ...srgbToOklab(0xe0 / 255, 0xf2 / 255, 0xfe / 255),
  ...srgbToOklab(0xf0 / 255, 0xf9 / 255, 0xff / 255),
])

const BLOB_COLORS_OKLAB = new Float32Array(
  BLOB_META.flatMap((b) => [...srgbToOklab(b.r, b.g, b.b), b.a]),
)
const BLOB_SIZES = new Float32Array(BLOB_META.map((b) => b.size))
const FALLBACK_XY = new Float32Array(BLOB_META.length * 2)

const GRADIENT_VERT_BODY = `
ATTR vec2 a_pos;
VARY vec2 v_uv;
void main() {
  v_uv = a_pos * 0.5 + 0.5;
  v_uv.y = 1.0 - v_uv.y;
  gl_Position = vec4(a_pos, 0.0, 1.0);
}
`

const GRADIENT_FRAG_BODY = `
VARY vec2 v_uv;
uniform vec2 u_blobs[11];
uniform vec4 u_colors[11];
uniform float u_sizes[11];
uniform vec3 u_baseColors[3];
uniform sampler2D u_velocity;
uniform vec2 u_velTexelSize;
uniform float u_fluidStrength;

vec3 oklabToLinearSrgb(vec3 c) {
  float l_ = c.x + 0.3963377774 * c.y + 0.2158037573 * c.z;
  float m_ = c.x - 0.1055613458 * c.y - 0.0638541728 * c.z;
  float s_ = c.x - 0.0894841775 * c.y - 1.2914855480 * c.z;
  float l = l_ * l_ * l_;
  float m = m_ * m_ * m_;
  float s = s_ * s_ * s_;
  return vec3(
    +4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s,
    -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s,
    -0.0041960863 * l - 0.7034186147 * m + 1.7076147010 * s
  );
}

vec3 linearToSrgb(vec3 c) {
  c = clamp(c, 0.0, 1.0);
  vec3 lo = c * 12.92;
  vec3 hi = 1.055 * pow(c, vec3(1.0 / 2.4)) - 0.055;
  return mix(lo, hi, step(vec3(0.0031308), c));
}

float ign(vec2 p) {
  return fract(52.9829189 * fract(dot(p, vec2(0.06711056, 0.00583715))));
}

void main() {
  vec2 sampleUv = v_uv;
  float causticHighlight = 0.0;
  float causticShade = 0.0;

  if (u_fluidStrength > 0.001) {
    vec2 fUv = vec2(v_uv.x, 1.0 - v_uv.y);
    vec2 vC = SAMPLE(u_velocity, fUv).xy;
    float speed = length(vC);

    // Subtle velocity-driven UV refraction with soft saturation
    float refractGain = 0.00028 / (1.0 + speed * 0.02);
    vec2 offset = vec2(vC.x, -vC.y) * refractGain * u_fluidStrength;
    sampleUv = clamp(v_uv + offset, vec2(0.0), vec2(1.0));

    // Gentle normal-mapped caustics derived from grad(|v|)
    float sL = length(SAMPLE(u_velocity, fUv - vec2(u_velTexelSize.x, 0.0)).xy);
    float sR = length(SAMPLE(u_velocity, fUv + vec2(u_velTexelSize.x, 0.0)).xy);
    float sT = length(SAMPLE(u_velocity, fUv + vec2(0.0, u_velTexelSize.y)).xy);
    float sB = length(SAMPLE(u_velocity, fUv - vec2(0.0, u_velTexelSize.y)).xy);

    float hL = log(1.0 + sL * 0.05);
    float hR = log(1.0 + sR * 0.05);
    float hT = log(1.0 + sT * 0.05);
    float hB = log(1.0 + sB * 0.05);

    vec2 grad = vec2(hR - hL, hT - hB) * 0.5;
    vec3 normal = normalize(vec3(-grad.x * 0.85, -grad.y * 0.85, 1.0));
    vec3 lightDir = normalize(vec3(-0.42, 0.52, 1.0));
    vec3 halfVec = normalize(lightDir + vec3(0.0, 0.0, 1.0));

    float spec = pow(max(dot(normal, halfVec), 0.0), 18.0);
    float baseSpec = pow(max(dot(vec3(0.0, 0.0, 1.0), halfVec), 0.0), 18.0);
    float energyMask = smoothstep(0.0, 0.4, log(1.0 + speed * 0.05)) * u_fluidStrength;

    causticHighlight = max(spec - baseSpec, 0.0) * 0.075 * energyMask;
    causticShade = (dot(normal, lightDir) - lightDir.z) * 0.022 * energyMask;
  }

  // Base 135deg gradient blended in Oklab
  float g = clamp((sampleUv.x + sampleUv.y) * 0.5, 0.0, 1.0);
  vec3 colLab = g < 0.5
    ? mix(u_baseColors[0], u_baseColors[1], g * 2.0)
    : mix(u_baseColors[1], u_baseColors[2], (g - 0.5) * 2.0);

  // Analytically evaluate all 11 soft elliptical radial blobs in Oklab
  for (int i = 0; i < 11; i++) {
    vec2 center = u_blobs[i] * 0.01;
    float d = length((sampleUv - center) / u_sizes[i]);
    float falloff = clamp(1.0 - d, 0.0, 1.0);
    float alpha = u_colors[i].a * falloff * falloff * (3.0 - 2.0 * falloff);
    colLab = mix(colLab, u_colors[i].rgb, alpha);
  }

  // Convert back to linear sRGB for physically additive water caustics, then encode sRGB
  vec3 colLin = oklabToLinearSrgb(colLab);
  colLin += vec3(0.92, 0.98, 1.0) * causticHighlight + vec3(0.75, 0.90, 1.0) * causticShade;
  vec3 col = linearToSrgb(colLin);

  // Interleaved Gradient Noise (IGN) triangular-PDF 1-LSB dithering
  float n1 = ign(gl_FragCoord.xy);
  float n2 = ign(gl_FragCoord.xy + vec2(17.0, 59.0));
  col = clamp(col + (n1 + n2 - 1.0) / 255.0, 0.0, 1.0);

  FRAG_OUT = vec4(col, 1.0);
}
`

function createDummyTexture(gl: GLContext): WebGLTexture | null {
  const tex = gl.createTexture()
  if (!tex) return null
  gl.activeTexture(gl.TEXTURE0)
  gl.bindTexture(gl.TEXTURE_2D, tex)
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST)
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST)
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE)
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE)
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array([0, 0, 0, 255]))
  return tex
}

export function AnimatedGradientBackground({
  className = '',
  active = true,
}: AnimatedGradientBackgroundProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const activeRef = useRef(active)
  const syncActiveRef = useRef<(() => void) | null>(null)
  const [contextEpoch, setContextEpoch] = useState(0)

  useEffect(() => {
    activeRef.current = active
    syncActiveRef.current?.()
  }, [active])

  useEffect(() => {
    const canvas = canvasRef.current
    if (!canvas) return

    const contextAttrs: WebGLContextAttributes = {
      alpha: false,
      antialias: false,
      depth: false,
      stencil: false,
      preserveDrawingBuffer: false,
      powerPreference: 'low-power',
    }

    let gl: GLContext | null = canvas.getContext('webgl2', contextAttrs)
    const isWebGL2 = Boolean(gl)
    if (!gl) {
      gl = canvas.getContext('webgl', contextAttrs)
    }
    if (!gl) return

    const vertSrc = buildShaderSource(GRADIENT_VERT_BODY, isWebGL2, true)
    const fragSrc = buildShaderSource(GRADIENT_FRAG_BODY, isWebGL2, false)
    const vert = compileShader(gl, gl.VERTEX_SHADER, vertSrc)
    const frag = compileShader(gl, gl.FRAGMENT_SHADER, fragSrc)
    if (!vert || !frag) {
      if (vert) gl.deleteShader(vert)
      if (frag) gl.deleteShader(frag)
      return
    }

    const program = gl.createProgram()
    if (!program) {
      gl.deleteShader(vert)
      gl.deleteShader(frag)
      return
    }
    gl.attachShader(program, vert)
    gl.attachShader(program, frag)
    gl.bindAttribLocation(program, 0, 'a_pos')
    gl.linkProgram(program)
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
      gl.deleteProgram(program)
      gl.deleteShader(vert)
      gl.deleteShader(frag)
      return
    }

    const vao = isWebGL2 ? (gl as WebGL2RenderingContext).createVertexArray() : null
    if (vao) {
      (gl as WebGL2RenderingContext).bindVertexArray(vao)
    }

    const buf = gl.createBuffer()
    gl.bindBuffer(gl.ARRAY_BUFFER, buf)
    // Single fullscreen triangle covering clip space [-1, 1] seamlessly
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW)
    gl.enableVertexAttribArray(0)
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0)

    const drawFullscreen = () => {
      gl.drawArrays(gl.TRIANGLES, 0, 3)
    }

    const dummyTex = createDummyTexture(gl)

    gl.useProgram(program)
    const blobsLoc = gl.getUniformLocation(program, 'u_blobs')
    const colorsLoc = gl.getUniformLocation(program, 'u_colors')
    const sizesLoc = gl.getUniformLocation(program, 'u_sizes')
    const baseColorsLoc = gl.getUniformLocation(program, 'u_baseColors')
    const velocityLoc = gl.getUniformLocation(program, 'u_velocity')
    const velTexelSizeLoc = gl.getUniformLocation(program, 'u_velTexelSize')
    const fluidStrengthLoc = gl.getUniformLocation(program, 'u_fluidStrength')

    gl.uniform4fv(colorsLoc, BLOB_COLORS_OKLAB)
    gl.uniform1fv(sizesLoc, BLOB_SIZES)
    gl.uniform3fv(baseColorsLoc, BASE_OKLAB)

    let fluidSolver: FluidSolver | null = null
    let fluidInitAttempted = false

    const resize = () => {
      const dpr = Math.min(window.devicePixelRatio || 1, 2)
      const w = Math.max(1, Math.round(canvas.clientWidth * dpr))
      const h = Math.max(1, Math.round(canvas.clientHeight * dpr))
      if (canvas.width !== w || canvas.height !== h) {
        canvas.width = w
        canvas.height = h
      }
      fluidSolver?.resize(w, h)
    }
    resize()

    const ensureFluidSolver = () => {
      if (fluidInitAttempted) return fluidSolver
      fluidInitAttempted = true
      fluidSolver = createFluidSolver(gl, isWebGL2, canvas.width, canvas.height, drawFullscreen)
      return fluidSolver
    }

    let wasm = getLoadedSimWasm()
    if (!wasm) {
      void loadSimWasm().then((loaded) => {
        wasm = loaded
      })
    }

    const drawGradient = (t: number, fluidStrength: number) => {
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

      gl.bindFramebuffer(gl.FRAMEBUFFER, null)
      gl.viewport(0, 0, canvas.width, canvas.height)
      gl.disable(gl.BLEND)
      gl.useProgram(program)
      gl.uniform2fv(blobsLoc, xy)

      if (fluidSolver && fluidStrength > 0.001) {
        const unit = fluidSolver.bindVelocityTexture(0)
        const [tx, ty] = fluidSolver.getTexelSize()
        gl.uniform1i(velocityLoc, unit)
        gl.uniform2f(velTexelSizeLoc, tx, ty)
        gl.uniform1f(fluidStrengthLoc, fluidStrength)
      } else {
        gl.activeTexture(gl.TEXTURE0)
        gl.bindTexture(gl.TEXTURE_2D, dummyTex)
        gl.uniform1i(velocityLoc, 0)
        gl.uniform2f(velTexelSizeLoc, 1, 1)
        gl.uniform1f(fluidStrengthLoc, 0)
      }

      drawFullscreen()
    }

    // Render initial static frame immediately (also serves prefers-reduced-motion: reduce)
    drawGradient(0, 0)

    let contextLost = false

    const ro = new ResizeObserver(() => {
      if (contextLost) return
      resize()
      if (!activeRef.current) {
        drawGradient(performance.now() / 1000, 0)
      }
    })
    ro.observe(canvas)

    const pointer = {
      texcoordX: 0,
      texcoordY: 0,
      prevTexcoordX: 0,
      prevTexcoordY: 0,
      deltaX: 0,
      deltaY: 0,
      down: false,
      moved: false,
    }

    let rafId = 0
    let lastAmbientPaint = 0
    let lastFluidTime = performance.now()
    let lastInteractionTime = -FLUID_IDLE_TIMEOUT_MS
    let lastScrollTime = -1000
    let fluidDirty = false

    const onContextLost = (e: Event) => {
      e.preventDefault()
      contextLost = true
      if (rafId) {
        cancelAnimationFrame(rafId)
        rafId = 0
      }
      fluidSolver?.dispose()
      fluidSolver = null
      fluidInitAttempted = false
    }
    const onContextRestored = () => {
      setContextEpoch((n) => n + 1)
    }
    canvas.addEventListener('webglcontextlost', onContextLost)
    canvas.addEventListener('webglcontextrestored', onContextRestored)

    const resetPointer = () => {
      pointer.down = false
      pointer.deltaX = 0
      pointer.deltaY = 0
      pointer.moved = false
    }

    const updatePointer = (clientX: number, clientY: number) => {
      if (!activeRef.current || contextLost) return
      const rect = canvas.getBoundingClientRect()
      if (rect.width <= 0 || rect.height <= 0) return
      const x = clientX - rect.left
      const y = clientY - rect.top
      if (x < 0 || x > rect.width || y < 0 || y > rect.height) {
        pointer.down = false
        return
      }

      const tx = x / rect.width
      const ty = 1 - y / rect.height
      const aspect = rect.width / rect.height

      if (!pointer.down) {
        pointer.down = true
        pointer.texcoordX = tx
        pointer.texcoordY = ty
        pointer.prevTexcoordX = tx
        pointer.prevTexcoordY = ty
        pointer.deltaX = 0
        pointer.deltaY = 0
        return
      }

      pointer.prevTexcoordX = pointer.texcoordX
      pointer.prevTexcoordY = pointer.texcoordY
      pointer.texcoordX = tx
      pointer.texcoordY = ty

      let dx = tx - pointer.prevTexcoordX
      let dy = ty - pointer.prevTexcoordY
      if (aspect < 1) dx *= aspect
      if (aspect > 1) dy /= aspect

      if (Math.abs(dx) > 0 || Math.abs(dy) > 0) {
        pointer.deltaX = Math.max(-0.08, Math.min(0.08, pointer.deltaX + dx))
        pointer.deltaY = Math.max(-0.08, Math.min(0.08, pointer.deltaY + dy))
        pointer.moved = true
        const now = performance.now()
        if (now - lastInteractionTime >= FLUID_IDLE_TIMEOUT_MS) {
          lastFluidTime = now
        }
        lastInteractionTime = now
      }
    }

    const handleMouseMove = (e: MouseEvent) => {
      updatePointer(e.clientX, e.clientY)
    }

    const handleTouchMove = (e: TouchEvent) => {
      const touch = e.touches[0]
      if (touch) updatePointer(touch.clientX, touch.clientY)
    }

    const handleTouchEnd = () => {
      pointer.down = false
    }

    const handleScroll = () => {
      lastScrollTime = performance.now()
    }

    const tick = () => {
      if (contextLost || document.hidden || !activeRef.current) {
        rafId = 0
        return
      }

      const now = performance.now()
      const elapsedSinceInteraction = now - lastInteractionTime
      const isScrolling = now - lastScrollTime < 120
      const fluidActive = pointer.moved || elapsedSinceInteraction < FLUID_IDLE_TIMEOUT_MS

      if (fluidActive) {
        const solver = ensureFluidSolver()
        if (solver && !isScrolling) {
          const dt = Math.min(Math.max((now - lastFluidTime) / 1000, 0.001), 0.016666)
          lastFluidTime = now

          if (pointer.moved) {
            const dx = pointer.deltaX
            const dy = pointer.deltaY
            pointer.deltaX = 0
            pointer.deltaY = 0
            pointer.moved = false
            const aspect = canvas.width / Math.max(1, canvas.height)
            solver.splat(pointer.texcoordX, pointer.texcoordY, dx, dy, aspect)
          }

          solver.step(dt)
          fluidDirty = true

          // Smooth cubic fade-out over the final second so water settles seamlessly to rest
          let strength = 1
          if (elapsedSinceInteraction > FLUID_FADE_START_MS) {
            const u = Math.min(
              1,
              (elapsedSinceInteraction - FLUID_FADE_START_MS) /
                (FLUID_IDLE_TIMEOUT_MS - FLUID_FADE_START_MS),
            )
            strength = 1 - u * u * (3 - 2 * u)
          }

          lastAmbientPaint = now
          drawGradient(now / 1000, strength)
        } else {
          lastFluidTime = now
          if (now - lastAmbientPaint >= AMBIENT_FRAME_INTERVAL_MS) {
            lastAmbientPaint = now
            drawGradient(now / 1000, 0)
          }
        }
      } else {
        if (fluidDirty) {
          fluidSolver?.clear()
          fluidDirty = false
          lastAmbientPaint = now
          drawGradient(now / 1000, 0)
        } else if (now - lastAmbientPaint >= AMBIENT_FRAME_INTERVAL_MS) {
          lastAmbientPaint = now
          drawGradient(now / 1000, 0)
        }
      }

      rafId = requestAnimationFrame(tick)
    }

    const syncActive = () => {
      if (contextLost) return
      if (!activeRef.current || document.hidden) {
        resetPointer()
        if (rafId) {
          cancelAnimationFrame(rafId)
          rafId = 0
        }
      } else if (!rafId) {
        lastFluidTime = performance.now()
        rafId = requestAnimationFrame(tick)
      }
    }
    syncActiveRef.current = syncActive

    const onVisibility = () => {
      syncActive()
    }

    document.addEventListener('visibilitychange', onVisibility)
    document.addEventListener('mouseleave', resetPointer)
    window.addEventListener('blur', resetPointer)
    window.addEventListener('mousemove', handleMouseMove, { passive: true })
    window.addEventListener('touchmove', handleTouchMove, { passive: true })
    window.addEventListener('touchend', handleTouchEnd)
    window.addEventListener('scroll', handleScroll, { passive: true })

    syncActive()

    return () => {
      syncActiveRef.current = null
      if (rafId) cancelAnimationFrame(rafId)
      document.removeEventListener('visibilitychange', onVisibility)
      document.removeEventListener('mouseleave', resetPointer)
      window.removeEventListener('blur', resetPointer)
      window.removeEventListener('mousemove', handleMouseMove)
      window.removeEventListener('touchmove', handleTouchMove)
      window.removeEventListener('touchend', handleTouchEnd)
      window.removeEventListener('scroll', handleScroll)
      canvas.removeEventListener('webglcontextlost', onContextLost)
      canvas.removeEventListener('webglcontextrestored', onContextRestored)
      ro.disconnect()
      fluidSolver?.dispose()
      if (dummyTex) gl.deleteTexture(dummyTex)
      if (buf) gl.deleteBuffer(buf)
      if (vao) (gl as WebGL2RenderingContext).deleteVertexArray(vao)
      gl.deleteProgram(program)
      gl.deleteShader(vert)
      gl.deleteShader(frag)
    }
  }, [contextEpoch])

  return (
    <div
      className={`pointer-events-none absolute inset-0 z-0 overflow-hidden ${className}`}
      style={{ background: 'linear-gradient(135deg, #eef6fb 0%, #e0f2fe 50%, #f0f9ff 100%)' }}
    >
      <canvas ref={canvasRef} aria-hidden="true" className="block h-full w-full" />
    </div>
  )
}
