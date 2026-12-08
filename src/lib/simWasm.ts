export interface SimWasm {
  frontYs: Float32Array
  backYs: Float32Array
  v: Float32Array
  particles: Float32Array
  liquidReset: () => void
  liquidImpulse: (centerCol: number, strength: number, radius: number) => void
  liquidScrollKick: (dy: number) => void
  liquidStep: (
    tick: number,
    baseY: number,
    tiltSlope: number,
    ptrActive: number,
    ptrX: number,
    ptrY: number,
    ptrVx: number,
  ) => void
  stepParticles: (count: number, dt: number, gravity: number) => number
  stickerAccuracy: (dx: number, dy: number, maxDist: number) => number
  tossSpeed: (vx: number, vy: number) => number
  marqueeStep: (offset: number, delta: number, halfWidth: number) => number
}

interface RawExports {
  memory: WebAssembly.Memory
  liquid_front_ys_ptr: () => number
  liquid_back_ys_ptr: () => number
  liquid_v_ptr: () => number
  liquid_reset: () => void
  liquid_impulse: (centerCol: number, strength: number, radius: number) => void
  liquid_scroll_kick: (dy: number) => void
  liquid_step: (
    tick: number,
    baseY: number,
    tiltSlope: number,
    ptrActive: number,
    ptrX: number,
    ptrY: number,
    ptrVx: number,
  ) => void
  particles_ptr: () => number
  step_particles: (count: number, dt: number, gravity: number) => number
  sticker_accuracy: (dx: number, dy: number, maxDist: number) => number
  toss_speed: (vx: number, vy: number) => number
  marquee_step: (offset: number, delta: number, halfWidth: number) => number
}

const COLS = 36
const MAX_PARTICLES = 256

let cachedPromise: Promise<SimWasm | null> | null = null

export function loadSimWasm(): Promise<SimWasm | null> {
  if (typeof window === 'undefined' || typeof WebAssembly === 'undefined') {
    return Promise.resolve(null)
  }
  if (cachedPromise) return cachedPromise

  cachedPromise = (async () => {
    try {
      const res = await fetch('/sim.wasm')
      if (!res.ok) return null
      const instance =
        typeof WebAssembly.instantiateStreaming === 'function'
          ? (await WebAssembly.instantiateStreaming(res)).instance
          : (await WebAssembly.instantiate(await res.arrayBuffer())).instance
      const ex = instance.exports as unknown as RawExports
      const buf = ex.memory.buffer
      return {
        frontYs: new Float32Array(buf, ex.liquid_front_ys_ptr(), COLS),
        backYs: new Float32Array(buf, ex.liquid_back_ys_ptr(), COLS),
        v: new Float32Array(buf, ex.liquid_v_ptr(), COLS),
        particles: new Float32Array(buf, ex.particles_ptr(), MAX_PARTICLES * 6),
        liquidReset: ex.liquid_reset,
        liquidImpulse: ex.liquid_impulse,
        liquidScrollKick: ex.liquid_scroll_kick,
        liquidStep: ex.liquid_step,
        stepParticles: ex.step_particles,
        stickerAccuracy: ex.sticker_accuracy,
        tossSpeed: ex.toss_speed,
        marqueeStep: ex.marquee_step,
      }
    } catch {
      return null
    }
  })()

  return cachedPromise
}
