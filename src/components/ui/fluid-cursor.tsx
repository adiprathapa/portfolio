/*
 * WebGL2 / WebGL1 Navier-Stokes Fluid Solver
 * MacCormack (BFECC) 2nd-order advection with min/max flux limiting
 * and Red-Black Gauss-Seidel SOR pressure projection.
 */

export type GLContext = WebGL2RenderingContext | WebGLRenderingContext

const SIM_RESOLUTION = 128
const SPLAT_FORCE = 2600
const SPLAT_RADIUS = 0.28
const CURL_AMOUNT = 12
const PRESSURE_ITERATIONS = 8
const PRESSURE_OMEGA = 1.35
const PRESSURE_DECAY = 0.8
const VELOCITY_DISSIPATION = 2.2

export function buildShaderSource(
  body: string,
  isWebGL2: boolean,
  isVertex: boolean,
  defines?: string[],
): string {
  const lines: string[] = []
  if (isWebGL2) {
    lines.push('#version 300 es')
  }
  lines.push('precision highp float;')
  if (!isVertex) {
    lines.push('precision highp sampler2D;')
  }
  if (defines) {
    for (const def of defines) {
      lines.push(`#define ${def}`)
    }
  }
  if (isWebGL2) {
    if (isVertex) {
      lines.push('#define ATTR in')
      lines.push('#define VARY out')
    } else {
      lines.push('#define VARY in')
      lines.push('#define SAMPLE(t, uv) texture(t, uv)')
      lines.push('#define FRAG_OUT outColor')
      lines.push('out vec4 outColor;')
    }
  } else {
    if (isVertex) {
      lines.push('#define ATTR attribute')
      lines.push('#define VARY varying')
    } else {
      lines.push('#define VARY varying')
      lines.push('#define SAMPLE(t, uv) texture2D(t, uv)')
      lines.push('#define FRAG_OUT gl_FragColor')
    }
  }
  lines.push(body)
  return lines.join('\n')
}

export function compileShader(
  gl: GLContext,
  type: number,
  source: string,
): WebGLShader | null {
  const shader = gl.createShader(type)
  if (!shader) return null
  gl.shaderSource(shader, source)
  gl.compileShader(shader)
  if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
    gl.deleteShader(shader)
    return null
  }
  return shader
}

interface ProgramHandle {
  program: WebGLProgram
  uniforms: Record<string, WebGLUniformLocation | null>
  bind: () => void
}

function createProgram(
  gl: GLContext,
  vert: WebGLShader,
  frag: WebGLShader,
): ProgramHandle | null {
  const program = gl.createProgram()
  if (!program) return null
  gl.attachShader(program, vert)
  gl.attachShader(program, frag)
  gl.bindAttribLocation(program, 0, 'a_pos')
  gl.linkProgram(program)
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
    gl.deleteProgram(program)
    return null
  }
  const uniforms: Record<string, WebGLUniformLocation | null> = {}
  const count = gl.getProgramParameter(program, gl.ACTIVE_UNIFORMS) as number
  for (let i = 0; i < count; i++) {
    const info = gl.getActiveUniform(program, i)
    if (info) {
      const name = info.name.replace(/\[0\]$/, '')
      uniforms[name] = gl.getUniformLocation(program, name)
    }
  }
  return {
    program,
    uniforms,
    bind: () => gl.useProgram(program),
  }
}

// --- Shader Bodies ---

const BASE_VERT_BODY = `
ATTR vec2 a_pos;
VARY vec2 v_uv;
VARY vec2 v_l;
VARY vec2 v_r;
VARY vec2 v_t;
VARY vec2 v_b;
uniform vec2 u_texelSize;

void main() {
  v_uv = a_pos * 0.5 + 0.5;
  v_l = v_uv - vec2(u_texelSize.x, 0.0);
  v_r = v_uv + vec2(u_texelSize.x, 0.0);
  v_t = v_uv + vec2(0.0, u_texelSize.y);
  v_b = v_uv - vec2(0.0, u_texelSize.y);
  gl_Position = vec4(a_pos, 0.0, 1.0);
}
`

const COPY_FRAG_BODY = `
VARY vec2 v_uv;
uniform sampler2D u_texture;
void main() {
  FRAG_OUT = SAMPLE(u_texture, v_uv);
}
`

const CLEAR_FRAG_BODY = `
VARY vec2 v_uv;
uniform sampler2D u_texture;
uniform float u_value;
void main() {
  FRAG_OUT = u_value * SAMPLE(u_texture, v_uv);
}
`

const SPLAT_FRAG_BODY = `
VARY vec2 v_uv;
uniform sampler2D u_target;
uniform float u_aspectRatio;
uniform vec2 u_point;
uniform vec2 u_force;
uniform float u_radius;
void main() {
  vec2 p = v_uv - u_point;
  p.x *= u_aspectRatio;
  vec2 splat = exp(-dot(p, p) / u_radius) * u_force;
  vec2 base = SAMPLE(u_target, v_uv).xy;
  FRAG_OUT = vec4(base + splat, 0.0, 1.0);
}
`

const CURL_FRAG_BODY = `
VARY vec2 v_l;
VARY vec2 v_r;
VARY vec2 v_t;
VARY vec2 v_b;
uniform sampler2D u_velocity;
void main() {
  float L = SAMPLE(u_velocity, v_l).y;
  float R = SAMPLE(u_velocity, v_r).y;
  float T = SAMPLE(u_velocity, v_t).x;
  float B = SAMPLE(u_velocity, v_b).x;
  FRAG_OUT = vec4(0.5 * (R - L - T + B), 0.0, 0.0, 1.0);
}
`

const VORTICITY_FRAG_BODY = `
VARY vec2 v_uv;
VARY vec2 v_l;
VARY vec2 v_r;
VARY vec2 v_t;
VARY vec2 v_b;
uniform sampler2D u_velocity;
uniform sampler2D u_curl;
uniform float u_curlAmount;
uniform float u_dt;
void main() {
  float L = SAMPLE(u_curl, v_l).x;
  float R = SAMPLE(u_curl, v_r).x;
  float T = SAMPLE(u_curl, v_t).x;
  float B = SAMPLE(u_curl, v_b).x;
  float C = SAMPLE(u_curl, v_uv).x;
  vec2 force = 0.5 * vec2(abs(T) - abs(B), abs(R) - abs(L));
  force /= length(force) + 0.0001;
  force *= u_curlAmount * C;
  force.y *= -1.0;
  vec2 vel = SAMPLE(u_velocity, v_uv).xy + force * u_dt;
  vel = clamp(vel, -1000.0, 1000.0);
  FRAG_OUT = vec4(vel, 0.0, 1.0);
}
`

const DIVERGENCE_FRAG_BODY = `
VARY vec2 v_uv;
VARY vec2 v_l;
VARY vec2 v_r;
VARY vec2 v_t;
VARY vec2 v_b;
uniform sampler2D u_velocity;
void main() {
  float L = SAMPLE(u_velocity, v_l).x;
  float R = SAMPLE(u_velocity, v_r).x;
  float T = SAMPLE(u_velocity, v_t).y;
  float B = SAMPLE(u_velocity, v_b).y;
  vec2 C = SAMPLE(u_velocity, v_uv).xy;
  if (v_l.x < 0.0) L = -C.x;
  if (v_r.x > 1.0) R = -C.x;
  if (v_t.y > 1.0) T = -C.y;
  if (v_b.y < 0.0) B = -C.y;
  float div = 0.5 * (R - L + T - B);
  FRAG_OUT = vec4(div, 0.0, 0.0, 1.0);
}
`

const PRESSURE_RBGS_FRAG_BODY = `
VARY vec2 v_uv;
VARY vec2 v_l;
VARY vec2 v_r;
VARY vec2 v_t;
VARY vec2 v_b;
uniform sampler2D u_pressure;
uniform sampler2D u_divergence;
uniform float u_parity;
uniform float u_omega;
void main() {
  float C = SAMPLE(u_pressure, v_uv).x;
  float parity = mod(floor(gl_FragCoord.x) + floor(gl_FragCoord.y), 2.0);
  if (abs(parity - u_parity) > 0.5) {
    FRAG_OUT = vec4(C, 0.0, 0.0, 1.0);
    return;
  }
  float L = SAMPLE(u_pressure, v_l).x;
  float R = SAMPLE(u_pressure, v_r).x;
  float T = SAMPLE(u_pressure, v_t).x;
  float B = SAMPLE(u_pressure, v_b).x;
  float div = SAMPLE(u_divergence, v_uv).x;
  float p = (L + R + B + T - div) * 0.25;
  FRAG_OUT = vec4(mix(C, p, u_omega), 0.0, 0.0, 1.0);
}
`

const GRADIENT_SUBTRACT_FRAG_BODY = `
VARY vec2 v_uv;
VARY vec2 v_l;
VARY vec2 v_r;
VARY vec2 v_t;
VARY vec2 v_b;
uniform sampler2D u_pressure;
uniform sampler2D u_velocity;
void main() {
  float L = SAMPLE(u_pressure, v_l).x;
  float R = SAMPLE(u_pressure, v_r).x;
  float T = SAMPLE(u_pressure, v_t).x;
  float B = SAMPLE(u_pressure, v_b).x;
  vec2 vel = SAMPLE(u_velocity, v_uv).xy;
  vel -= 0.5 * vec2(R - L, T - B);
  FRAG_OUT = vec4(vel, 0.0, 1.0);
}
`

const SEMI_LAGRANGIAN_FRAG_BODY = `
VARY vec2 v_uv;
uniform sampler2D u_velocity;
uniform sampler2D u_source;
uniform vec2 u_texelSize;
uniform float u_dt;

vec4 bilerp(sampler2D sam, vec2 uv, vec2 tsize) {
  vec2 st = uv / tsize - 0.5;
  vec2 iuv = floor(st);
  vec2 fuv = fract(st);
  vec4 a = SAMPLE(sam, (iuv + vec2(0.5, 0.5)) * tsize);
  vec4 b = SAMPLE(sam, (iuv + vec2(1.5, 0.5)) * tsize);
  vec4 c = SAMPLE(sam, (iuv + vec2(0.5, 1.5)) * tsize);
  vec4 d = SAMPLE(sam, (iuv + vec2(1.5, 1.5)) * tsize);
  return mix(mix(a, b, fuv.x), mix(c, d, fuv.x), fuv.y);
}

void main() {
#ifdef MANUAL_FILTERING
  vec2 vel = bilerp(u_velocity, v_uv, u_texelSize).xy;
  vec2 coord = clamp(v_uv - u_dt * vel * u_texelSize, u_texelSize * 0.5, 1.0 - u_texelSize * 0.5);
  vec4 result = bilerp(u_source, coord, u_texelSize);
#else
  vec2 vel = SAMPLE(u_velocity, v_uv).xy;
  vec2 coord = clamp(v_uv - u_dt * vel * u_texelSize, u_texelSize * 0.5, 1.0 - u_texelSize * 0.5);
  vec4 result = SAMPLE(u_source, coord);
#endif
  FRAG_OUT = vec4(result.xy, 0.0, 1.0);
}
`

const MACCORMACK_FRAG_BODY = `
VARY vec2 v_uv;
uniform sampler2D u_velocity;
uniform sampler2D u_phiHat;
uniform sampler2D u_phiHatPrev;
uniform vec2 u_texelSize;
uniform float u_dt;
uniform float u_dissipation;

void main() {
  vec2 phiN = SAMPLE(u_velocity, v_uv).xy;
  vec2 phiHat = SAMPLE(u_phiHat, v_uv).xy;
  vec2 phiHatPrev = SAMPLE(u_phiHatPrev, v_uv).xy;

  // 2nd-order MacCormack (BFECC) estimate
  vec2 mc = phiHat + 0.5 * (phiN - phiHatPrev);

  // Min/max flux limiter around the departure stencil to prevent overshoot
  vec2 coord = clamp(v_uv - u_dt * phiN * u_texelSize, u_texelSize * 0.5, 1.0 - u_texelSize * 0.5);
  vec2 st = coord / u_texelSize - 0.5;
  vec2 iuv = floor(st);
  vec2 s00 = SAMPLE(u_velocity, (iuv + vec2(0.5, 0.5)) * u_texelSize).xy;
  vec2 s10 = SAMPLE(u_velocity, (iuv + vec2(1.5, 0.5)) * u_texelSize).xy;
  vec2 s01 = SAMPLE(u_velocity, (iuv + vec2(0.5, 1.5)) * u_texelSize).xy;
  vec2 s11 = SAMPLE(u_velocity, (iuv + vec2(1.5, 1.5)) * u_texelSize).xy;
  vec2 minVal = min(min(s00, s10), min(s01, s11));
  vec2 maxVal = max(max(s00, s10), max(s01, s11));

  vec2 clamped = clamp(mc, minVal, maxVal);
  float decay = 1.0 + u_dissipation * u_dt;
  FRAG_OUT = vec4(clamped / decay, 0.0, 1.0);
}
`

// --- FBO Helpers ---

interface FormatSpec {
  internalFormat: number
  format: number
}

interface FBO {
  texture: WebGLTexture
  fbo: WebGLFramebuffer
  width: number
  height: number
  texelSizeX: number
  texelSizeY: number
  attach: (unit: number) => number
}

interface DoubleFBO {
  width: number
  height: number
  texelSizeX: number
  texelSizeY: number
  read: FBO
  write: FBO
  swap: () => void
}

function supportRenderTextureFormat(
  gl: GLContext,
  internalFormat: number,
  format: number,
  type: number,
): boolean {
  const texture = gl.createTexture()
  const fbo = gl.createFramebuffer()
  if (!texture || !fbo) {
    if (texture) gl.deleteTexture(texture)
    if (fbo) gl.deleteFramebuffer(fbo)
    return false
  }
  gl.bindTexture(gl.TEXTURE_2D, texture)
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST)
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST)
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE)
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE)
  gl.texImage2D(gl.TEXTURE_2D, 0, internalFormat, 4, 4, 0, format, type, null)
  gl.bindFramebuffer(gl.FRAMEBUFFER, fbo)
  gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, texture, 0)
  const status = gl.checkFramebufferStatus(gl.FRAMEBUFFER)
  gl.bindFramebuffer(gl.FRAMEBUFFER, null)
  gl.bindTexture(gl.TEXTURE_2D, null)
  gl.deleteFramebuffer(fbo)
  gl.deleteTexture(texture)
  return status === gl.FRAMEBUFFER_COMPLETE
}

function getSupportedFormat(
  gl: WebGL2RenderingContext,
  internalFormat: number,
  format: number,
  type: number,
): FormatSpec | null {
  if (!supportRenderTextureFormat(gl, internalFormat, format, type)) {
    if (internalFormat === gl.R16F) {
      return getSupportedFormat(gl, gl.RG16F, gl.RG, type)
    }
    if (internalFormat === gl.RG16F) {
      return getSupportedFormat(gl, gl.RGBA16F, gl.RGBA, type)
    }
    return null
  }
  return { internalFormat, format }
}

export interface FluidSolver {
  splat: (x: number, y: number, deltaX: number, deltaY: number, aspectRatio: number) => void
  step: (dt: number) => void
  clear: () => void
  resize: (viewportWidth: number, viewportHeight: number) => void
  bindVelocityTexture: (unit: number) => number
  getTexelSize: () => [number, number]
  dispose: () => void
}

export function createFluidSolver(
  gl: GLContext,
  isWebGL2: boolean,
  viewportWidth: number,
  viewportHeight: number,
  drawFullscreen: () => void,
): FluidSolver | null {
  let halfFloatTexType: number
  let supportLinearFiltering: boolean
  let formatRG: FormatSpec | null
  let formatR: FormatSpec | null

  if (isWebGL2) {
    const gl2 = gl as WebGL2RenderingContext
    gl2.getExtension('EXT_color_buffer_float')
    gl2.getExtension('EXT_color_buffer_half_float')
    halfFloatTexType = gl2.HALF_FLOAT
    // Half-float linear filtering is core in WebGL2
    supportLinearFiltering = true
    formatRG = getSupportedFormat(gl2, gl2.RG16F, gl2.RG, halfFloatTexType)
    formatR = getSupportedFormat(gl2, gl2.R16F, gl2.RED, halfFloatTexType)
  } else {
    const halfFloat = gl.getExtension('OES_texture_half_float')
    if (!halfFloat) return null
    halfFloatTexType = halfFloat.HALF_FLOAT_OES
    supportLinearFiltering = Boolean(gl.getExtension('OES_texture_half_float_linear'))
    const ok = supportRenderTextureFormat(gl, gl.RGBA, gl.RGBA, halfFloatTexType)
    if (!ok) return null
    formatRG = { internalFormat: gl.RGBA, format: gl.RGBA }
    formatR = { internalFormat: gl.RGBA, format: gl.RGBA }
  }

  if (!formatRG || !formatR) return null

  const shaders: WebGLShader[] = []
  const programs: WebGLProgram[] = []

  const makeShader = (type: number, body: string, defines?: string[]) => {
    const src = buildShaderSource(body, isWebGL2, type === gl.VERTEX_SHADER, defines)
    const s = compileShader(gl, type, src)
    if (s) shaders.push(s)
    return s
  }

  const makeProg = (vert: WebGLShader, frag: WebGLShader | null) => {
    if (!frag) return null
    const p = createProgram(gl, vert, frag)
    if (p) programs.push(p.program)
    return p
  }

  const cleanupBuild = () => {
    for (const p of programs) gl.deleteProgram(p)
    for (const s of shaders) gl.deleteShader(s)
  }

  const baseVert = makeShader(gl.VERTEX_SHADER, BASE_VERT_BODY)
  if (!baseVert) {
    cleanupBuild()
    return null
  }

  const copyProg = makeProg(baseVert, makeShader(gl.FRAGMENT_SHADER, COPY_FRAG_BODY))
  const clearProg = makeProg(baseVert, makeShader(gl.FRAGMENT_SHADER, CLEAR_FRAG_BODY))
  const splatProg = makeProg(baseVert, makeShader(gl.FRAGMENT_SHADER, SPLAT_FRAG_BODY))
  const curlProg = makeProg(baseVert, makeShader(gl.FRAGMENT_SHADER, CURL_FRAG_BODY))
  const vorticityProg = makeProg(baseVert, makeShader(gl.FRAGMENT_SHADER, VORTICITY_FRAG_BODY))
  const divergenceProg = makeProg(baseVert, makeShader(gl.FRAGMENT_SHADER, DIVERGENCE_FRAG_BODY))
  const pressureProg = makeProg(baseVert, makeShader(gl.FRAGMENT_SHADER, PRESSURE_RBGS_FRAG_BODY))
  const gradSubProg = makeProg(baseVert, makeShader(gl.FRAGMENT_SHADER, GRADIENT_SUBTRACT_FRAG_BODY))
  const semiLagProg = makeProg(
    baseVert,
    makeShader(
      gl.FRAGMENT_SHADER,
      SEMI_LAGRANGIAN_FRAG_BODY,
      supportLinearFiltering ? undefined : ['MANUAL_FILTERING'],
    ),
  )
  const macCormackProg = makeProg(baseVert, makeShader(gl.FRAGMENT_SHADER, MACCORMACK_FRAG_BODY))

  if (
    !copyProg ||
    !clearProg ||
    !splatProg ||
    !curlProg ||
    !vorticityProg ||
    !divergenceProg ||
    !pressureProg ||
    !gradSubProg ||
    !semiLagProg ||
    !macCormackProg
  ) {
    cleanupBuild()
    return null
  }

  const blit = (target: FBO) => {
    gl.viewport(0, 0, target.width, target.height)
    gl.bindFramebuffer(gl.FRAMEBUFFER, target.fbo)
    drawFullscreen()
  }

  const deleteFBO = (fbo: FBO | null) => {
    if (!fbo) return
    gl.deleteFramebuffer(fbo.fbo)
    gl.deleteTexture(fbo.texture)
  }

  const deleteDoubleFBO = (dfbo: DoubleFBO | null) => {
    if (!dfbo) return
    deleteFBO(dfbo.read)
    deleteFBO(dfbo.write)
  }

  const createFBO = (
    w: number,
    h: number,
    spec: FormatSpec,
    filter: number,
  ): FBO => {
    gl.activeTexture(gl.TEXTURE0)
    const texture = gl.createTexture()!
    gl.bindTexture(gl.TEXTURE_2D, texture)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, filter)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, filter)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE)
    gl.texImage2D(
      gl.TEXTURE_2D,
      0,
      spec.internalFormat,
      w,
      h,
      0,
      spec.format,
      halfFloatTexType,
      null,
    )
    const fbo = gl.createFramebuffer()!
    gl.bindFramebuffer(gl.FRAMEBUFFER, fbo)
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, texture, 0)
    gl.viewport(0, 0, w, h)
    gl.clearColor(0, 0, 0, 0)
    gl.clear(gl.COLOR_BUFFER_BIT)
    gl.bindFramebuffer(gl.FRAMEBUFFER, null)
    return {
      texture,
      fbo,
      width: w,
      height: h,
      texelSizeX: 1 / w,
      texelSizeY: 1 / h,
      attach(unit: number) {
        gl.activeTexture(gl.TEXTURE0 + unit)
        gl.bindTexture(gl.TEXTURE_2D, texture)
        return unit
      },
    }
  }

  const createDoubleFBO = (
    w: number,
    h: number,
    spec: FormatSpec,
    filter: number,
  ): DoubleFBO => {
    let fbo1 = createFBO(w, h, spec, filter)
    let fbo2 = createFBO(w, h, spec, filter)
    return {
      width: w,
      height: h,
      texelSizeX: fbo1.texelSizeX,
      texelSizeY: fbo1.texelSizeY,
      get read() {
        return fbo1
      },
      set read(v) {
        fbo1 = v
      },
      get write() {
        return fbo2
      },
      set write(v) {
        fbo2 = v
      },
      swap() {
        const tmp = fbo1
        fbo1 = fbo2
        fbo2 = tmp
      },
    }
  }

  const getSimSize = (vw: number, vh: number) => {
    const safeW = Math.max(1, vw)
    const safeH = Math.max(1, vh)
    let aspect = safeW / safeH
    if (aspect < 1) aspect = 1 / aspect
    const min = SIM_RESOLUTION
    const max = Math.round(SIM_RESOLUTION * aspect)
    return safeW >= safeH ? { width: max, height: min } : { width: min, height: max }
  }

  const velFilter = supportLinearFiltering ? gl.LINEAR : gl.NEAREST

  let velocity: DoubleFBO | null = null
  let phiHat: FBO | null = null
  let phiHatPrev: FBO | null = null
  let divergence: FBO | null = null
  let curl: FBO | null = null
  let pressure: DoubleFBO | null = null

  const initFramebuffers = (vw: number, vh: number) => {
    const { width: w, height: h } = getSimSize(vw, vh)
    if (velocity && velocity.width === w && velocity.height === h) return

    gl.disable(gl.BLEND)

    if (!velocity) {
      velocity = createDoubleFBO(w, h, formatRG, velFilter)
    } else {
      const nextRead = createFBO(w, h, formatRG, velFilter)
      copyProg.bind()
      gl.uniform2f(copyProg.uniforms.u_texelSize, velocity.texelSizeX, velocity.texelSizeY)
      gl.uniform1i(copyProg.uniforms.u_texture, velocity.read.attach(0))
      blit(nextRead)
      deleteFBO(velocity.read)
      deleteFBO(velocity.write)
      velocity.read = nextRead
      velocity.write = createFBO(w, h, formatRG, velFilter)
      velocity.width = w
      velocity.height = h
      velocity.texelSizeX = 1 / w
      velocity.texelSizeY = 1 / h
    }

    deleteFBO(phiHat)
    deleteFBO(phiHatPrev)
    deleteFBO(divergence)
    deleteFBO(curl)
    deleteDoubleFBO(pressure)

    phiHat = createFBO(w, h, formatRG, velFilter)
    phiHatPrev = createFBO(w, h, formatRG, velFilter)
    divergence = createFBO(w, h, formatR, gl.NEAREST)
    curl = createFBO(w, h, formatR, gl.NEAREST)
    pressure = createDoubleFBO(w, h, formatR, gl.NEAREST)
    gl.bindFramebuffer(gl.FRAMEBUFFER, null)
  }

  initFramebuffers(viewportWidth, viewportHeight)

  const clearTarget = (fbo: FBO) => {
    gl.bindFramebuffer(gl.FRAMEBUFFER, fbo.fbo)
    gl.viewport(0, 0, fbo.width, fbo.height)
    gl.clearColor(0, 0, 0, 0)
    gl.clear(gl.COLOR_BUFFER_BIT)
  }

  return {
    splat(x: number, y: number, deltaX: number, deltaY: number, aspectRatio: number) {
      if (!velocity) return
      gl.disable(gl.BLEND)
      const radius = (SPLAT_RADIUS / 100) * (aspectRatio > 1 ? aspectRatio : 1)
      splatProg.bind()
      gl.uniform2f(splatProg.uniforms.u_texelSize, velocity.texelSizeX, velocity.texelSizeY)
      gl.uniform1i(splatProg.uniforms.u_target, velocity.read.attach(0))
      gl.uniform1f(splatProg.uniforms.u_aspectRatio, aspectRatio)
      gl.uniform2f(splatProg.uniforms.u_point, x, y)
      gl.uniform2f(splatProg.uniforms.u_force, deltaX * SPLAT_FORCE, deltaY * SPLAT_FORCE)
      gl.uniform1f(splatProg.uniforms.u_radius, radius)
      blit(velocity.write)
      velocity.swap()
    },

    step(dt: number) {
      if (!velocity || !phiHat || !phiHatPrev || !divergence || !curl || !pressure) return
      gl.disable(gl.BLEND)

      const tx = velocity.texelSizeX
      const ty = velocity.texelSizeY

      // 1. Curl & vorticity confinement
      curlProg.bind()
      gl.uniform2f(curlProg.uniforms.u_texelSize, tx, ty)
      gl.uniform1i(curlProg.uniforms.u_velocity, velocity.read.attach(0))
      blit(curl)

      vorticityProg.bind()
      gl.uniform2f(vorticityProg.uniforms.u_texelSize, tx, ty)
      gl.uniform1i(vorticityProg.uniforms.u_velocity, velocity.read.attach(0))
      gl.uniform1i(vorticityProg.uniforms.u_curl, curl.attach(1))
      gl.uniform1f(vorticityProg.uniforms.u_curlAmount, CURL_AMOUNT)
      gl.uniform1f(vorticityProg.uniforms.u_dt, dt)
      blit(velocity.write)
      velocity.swap()

      // 2. Divergence
      divergenceProg.bind()
      gl.uniform2f(divergenceProg.uniforms.u_texelSize, tx, ty)
      gl.uniform1i(divergenceProg.uniforms.u_velocity, velocity.read.attach(0))
      blit(divergence)

      // 3. Warm-start pressure with decay
      clearProg.bind()
      gl.uniform2f(clearProg.uniforms.u_texelSize, tx, ty)
      gl.uniform1i(clearProg.uniforms.u_texture, pressure.read.attach(0))
      gl.uniform1f(clearProg.uniforms.u_value, PRESSURE_DECAY)
      blit(pressure.write)
      pressure.swap()

      // 4. Red-Black Gauss-Seidel SOR pressure solve
      pressureProg.bind()
      gl.uniform2f(pressureProg.uniforms.u_texelSize, tx, ty)
      gl.uniform1i(pressureProg.uniforms.u_divergence, divergence.attach(0))
      gl.uniform1f(pressureProg.uniforms.u_omega, PRESSURE_OMEGA)
      for (let i = 0; i < PRESSURE_ITERATIONS; i++) {
        gl.uniform1f(pressureProg.uniforms.u_parity, 0.0)
        gl.uniform1i(pressureProg.uniforms.u_pressure, pressure.read.attach(1))
        blit(pressure.write)
        pressure.swap()

        gl.uniform1f(pressureProg.uniforms.u_parity, 1.0)
        gl.uniform1i(pressureProg.uniforms.u_pressure, pressure.read.attach(1))
        blit(pressure.write)
        pressure.swap()
      }

      // 5. Subtract pressure gradient
      gradSubProg.bind()
      gl.uniform2f(gradSubProg.uniforms.u_texelSize, tx, ty)
      gl.uniform1i(gradSubProg.uniforms.u_pressure, pressure.read.attach(0))
      gl.uniform1i(gradSubProg.uniforms.u_velocity, velocity.read.attach(1))
      blit(velocity.write)
      velocity.swap()

      // 6. MacCormack (BFECC) 2nd-order velocity advection with min/max flux limiting
      semiLagProg.bind()
      gl.uniform2f(semiLagProg.uniforms.u_texelSize, tx, ty)
      const velUnit = velocity.read.attach(0)
      gl.uniform1i(semiLagProg.uniforms.u_velocity, velUnit)
      gl.uniform1i(semiLagProg.uniforms.u_source, velUnit)
      gl.uniform1f(semiLagProg.uniforms.u_dt, dt)
      blit(phiHat)

      // Backward step: advect phiHat by -dt using velocity.read
      gl.uniform1i(semiLagProg.uniforms.u_velocity, velocity.read.attach(0))
      gl.uniform1i(semiLagProg.uniforms.u_source, phiHat.attach(1))
      gl.uniform1f(semiLagProg.uniforms.u_dt, -dt)
      blit(phiHatPrev)

      // Combine + flux limit + dissipate
      macCormackProg.bind()
      gl.uniform2f(macCormackProg.uniforms.u_texelSize, tx, ty)
      gl.uniform1i(macCormackProg.uniforms.u_velocity, velocity.read.attach(0))
      gl.uniform1i(macCormackProg.uniforms.u_phiHat, phiHat.attach(1))
      gl.uniform1i(macCormackProg.uniforms.u_phiHatPrev, phiHatPrev.attach(2))
      gl.uniform1f(macCormackProg.uniforms.u_dt, dt)
      gl.uniform1f(macCormackProg.uniforms.u_dissipation, VELOCITY_DISSIPATION)
      blit(velocity.write)
      velocity.swap()

      gl.bindFramebuffer(gl.FRAMEBUFFER, null)
    },

    clear() {
      if (velocity) {
        clearTarget(velocity.read)
        clearTarget(velocity.write)
      }
      if (pressure) {
        clearTarget(pressure.read)
        clearTarget(pressure.write)
      }
      if (phiHat) clearTarget(phiHat)
      if (phiHatPrev) clearTarget(phiHatPrev)
      gl.bindFramebuffer(gl.FRAMEBUFFER, null)
    },

    resize(vw: number, vh: number) {
      initFramebuffers(vw, vh)
    },

    bindVelocityTexture(unit: number) {
      return velocity ? velocity.read.attach(unit) : unit
    },

    getTexelSize(): [number, number] {
      return velocity ? [velocity.texelSizeX, velocity.texelSizeY] : [1 / SIM_RESOLUTION, 1 / SIM_RESOLUTION]
    },

    dispose() {
      deleteDoubleFBO(velocity)
      deleteFBO(phiHat)
      deleteFBO(phiHatPrev)
      deleteFBO(divergence)
      deleteFBO(curl)
      deleteDoubleFBO(pressure)
      velocity = null
      phiHat = null
      phiHatPrev = null
      divergence = null
      curl = null
      pressure = null
      for (const p of programs) gl.deleteProgram(p)
      for (const s of shaders) gl.deleteShader(s)
    },
  }
}
