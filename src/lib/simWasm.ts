export interface SimWasm {
  frontYs: Float32Array
  backYs: Float32Array
  foamThick: Float32Array
  v: Float32Array
  particles: Float32Array
  confettiOut: Float32Array
  confettiOutColors: Uint8Array
  blobXY: Float32Array
  platformRects: Float32Array
  snakeGrid: Int8Array
  snakeOcc: Uint8Array
  snakeBody: Uint16Array
  snakePath: Uint16Array
  liquidReset: () => void
  liquidImpulse: (centerCol: number, strength: number, radius: number) => void
  liquidScrollKick: (dy: number) => void
  liquidTotalMass: () => number
  liquidStep: (
    tick: number,
    dt: number,
    baseY: number,
    tiltTan: number,
    ptrActive: number,
    ptrX: number,
    ptrY: number,
    ptrVx: number,
  ) => void
  stepParticles: (count: number, dt: number, gravity: number) => number
  confettiReset: () => void
  confettiSpawn: (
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
  ) => void
  stepConfetti: (dt: number) => number
  gradientBlobsStep: (t: number) => void
  platformerFindLanding: (
    count: number,
    x: number,
    footHalf: number,
    prevBottom: number,
    nextBottom: number,
    landTol: number,
  ) => number
  snakeStepHead: (cols: number, rows: number, c: number, r: number, dir: number) => number
  snakePickBonus: (cols: number, rows: number, rng: number) => number
  snakeAiStep: (cols: number, rows: number, bodyLen: number, curDir: number, bonusIdx: number) => number
  snakeAiPathLen: () => number
  stickerAccuracy: (dx: number, dy: number, maxDist: number) => number
  tossSpeed: (vx: number, vy: number) => number
  marqueeStep: (offset: number, delta: number, halfWidth: number) => number
}

interface RawExports {
  memory: WebAssembly.Memory
  liquid_front_ys_ptr: () => number
  liquid_back_ys_ptr: () => number
  liquid_foam_ptr: () => number
  liquid_v_ptr: () => number
  liquid_reset: () => void
  liquid_impulse: (centerCol: number, strength: number, radius: number) => void
  liquid_scroll_kick: (dy: number) => void
  liquid_total_mass: () => number
  liquid_step: (
    tick: number,
    dt: number,
    baseY: number,
    tiltTan: number,
    ptrActive: number,
    ptrX: number,
    ptrY: number,
    ptrVx: number,
  ) => void
  particles_ptr: () => number
  step_particles: (count: number, dt: number, gravity: number) => number
  confetti_out_ptr: () => number
  confetti_out_colors_ptr: () => number
  confetti_reset: () => void
  confetti_spawn: (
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
  ) => void
  step_confetti: (dt: number) => number
  blob_xy_ptr: () => number
  gradient_blobs_step: (t: number) => void
  platform_rects_ptr: () => number
  platformer_find_landing: (
    count: number,
    x: number,
    footHalf: number,
    prevBottom: number,
    nextBottom: number,
    landTol: number,
  ) => number
  snake_grid_ptr: () => number
  snake_occ_ptr: () => number
  snake_body_ptr: () => number
  snake_path_ptr: () => number
  snake_step_head: (cols: number, rows: number, c: number, r: number, dir: number) => number
  snake_pick_bonus: (cols: number, rows: number, rng: number) => number
  snake_ai_step: (cols: number, rows: number, bodyLen: number, curDir: number, bonusIdx: number) => number
  snake_ai_path_len: () => number
  sticker_accuracy: (dx: number, dy: number, maxDist: number) => number
  toss_speed: (vx: number, vy: number) => number
  marquee_step: (offset: number, delta: number, halfWidth: number) => number
}

const COLS = 36
const MAX_PARTICLES = 256
const MAX_CONFETTI = 256
const CONFETTI_OUT_STRIDE = 10
const BLOB_FLOATS = 22
const MAX_PLATFORMS = 64
const MAX_SNAKE_CELLS = 512

let cachedPromise: Promise<SimWasm | null> | null = null
let cachedInstance: SimWasm | null = null

export function getLoadedSimWasm(): SimWasm | null {
  return cachedInstance
}

export function loadSimWasm(): Promise<SimWasm | null> {
  if (typeof window === 'undefined' || typeof WebAssembly === 'undefined') {
    return Promise.resolve(null)
  }
  if (cachedPromise) return cachedPromise

  cachedPromise = (async () => {
    try {
      const res = await fetch('/sim.wasm')
      if (!res.ok) {
        cachedPromise = null
        return null
      }
      const instance =
        typeof WebAssembly.instantiateStreaming === 'function'
          ? (await WebAssembly.instantiateStreaming(res)).instance
          : (await WebAssembly.instantiate(await res.arrayBuffer())).instance
      const ex = instance.exports as unknown as RawExports
      const buf = ex.memory.buffer
      const sim: SimWasm = {
        frontYs: new Float32Array(buf, ex.liquid_front_ys_ptr(), COLS),
        backYs: new Float32Array(buf, ex.liquid_back_ys_ptr(), COLS),
        foamThick: new Float32Array(buf, ex.liquid_foam_ptr(), COLS),
        v: new Float32Array(buf, ex.liquid_v_ptr(), COLS),
        particles: new Float32Array(buf, ex.particles_ptr(), MAX_PARTICLES * 6),
        confettiOut: new Float32Array(buf, ex.confetti_out_ptr(), MAX_CONFETTI * CONFETTI_OUT_STRIDE),
        confettiOutColors: new Uint8Array(buf, ex.confetti_out_colors_ptr(), MAX_CONFETTI),
        blobXY: new Float32Array(buf, ex.blob_xy_ptr(), BLOB_FLOATS),
        platformRects: new Float32Array(buf, ex.platform_rects_ptr(), MAX_PLATFORMS * 3),
        snakeGrid: new Int8Array(buf, ex.snake_grid_ptr(), MAX_SNAKE_CELLS),
        snakeOcc: new Uint8Array(buf, ex.snake_occ_ptr(), MAX_SNAKE_CELLS),
        snakeBody: new Uint16Array(buf, ex.snake_body_ptr(), MAX_SNAKE_CELLS),
        snakePath: new Uint16Array(buf, ex.snake_path_ptr(), MAX_SNAKE_CELLS),
        liquidReset: ex.liquid_reset,
        liquidImpulse: ex.liquid_impulse,
        liquidScrollKick: ex.liquid_scroll_kick,
        liquidTotalMass: ex.liquid_total_mass,
        liquidStep: ex.liquid_step,
        stepParticles: ex.step_particles,
        confettiReset: ex.confetti_reset,
        confettiSpawn: ex.confetti_spawn,
        stepConfetti: ex.step_confetti,
        gradientBlobsStep: ex.gradient_blobs_step,
        platformerFindLanding: ex.platformer_find_landing,
        snakeStepHead: ex.snake_step_head,
        snakePickBonus: ex.snake_pick_bonus,
        snakeAiStep: ex.snake_ai_step,
        snakeAiPathLen: ex.snake_ai_path_len,
        stickerAccuracy: ex.sticker_accuracy,
        tossSpeed: ex.toss_speed,
        marqueeStep: ex.marquee_step,
      }
      cachedInstance = sim
      return sim
    } catch {
      cachedPromise = null
      return null
    }
  })()

  return cachedPromise
}
