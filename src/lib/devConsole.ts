import buildMeta, { type BuildMeta, type LeanTheoremMeta } from 'virtual:build-meta'
import { getLoadedSimWasm, loadSimWasm, type SimWasm } from './simWasm'

export interface WasmMemoryRegion {
  name: string
  byteOffset: number
  byteLength: number
  elements: number
  type: string
}

export interface WasmBenchmarkResult {
  ticks: number
  wasmMs: number
  jsMs: number
  speedup: number
}

export interface WasmDiagnostics {
  available: boolean
  simd128: boolean
  probeBytes: number
  binary: BuildMeta['wasm']
  memory: {
    byteLength: number
    pages: number
    regions: WasmMemoryRegion[]
  } | null
  benchmark: WasmBenchmarkResult | null
}

export interface ProofsDiagnostics {
  file: string
  toolchain: string
  sorryCount: number
  count: number
  theorems: LeanTheoremMeta[]
}

export interface VitalsDiagnostics {
  lcpMs: number | null
  inpMs: number | null
  cls: number
  fcpMs: number | null
  ttfbMs: number | null
  ratings: {
    lcp: 'good' | 'needs-improvement' | 'poor' | 'pending'
    inp: 'good' | 'needs-improvement' | 'poor' | 'pending'
    cls: 'good' | 'needs-improvement' | 'poor'
  }
}

export interface AdiDevApi {
  readonly meta: BuildMeta
  wasm: () => Promise<WasmDiagnostics>
  proofs: () => ProofsDiagnostics
  vitals: () => VitalsDiagnostics
}

declare global {
  interface Window {
    __adi?: AdiDevApi
  }
}

/**
 * Minimal WebAssembly binary testing v128 (0x7b) type-section validation:
 * magic + version (8 B) + type section defining `() -> v128` (7 B) = 15 B.
 * Returns true iff the host engine validates SIMD128 value types.
 */
const SIMD128_PROBE = new Uint8Array([
  0x00, 0x61, 0x73, 0x6d,
  0x01, 0x00, 0x00, 0x00,
  0x01, 0x05, 0x01, 0x60, 0x00, 0x01, 0x7b,
])

function probeSimd128(): boolean {
  if (typeof WebAssembly === 'undefined' || typeof WebAssembly.validate !== 'function') {
    return false
  }
  try {
    return WebAssembly.validate(SIMD128_PROBE)
  } catch {
    return false
  }
}

function inspectMemory(sim: SimWasm): WasmDiagnostics['memory'] {
  const buf = sim.frontYs.buffer
  const views: Array<[string, ArrayBufferView & { length: number }, string]> = [
    ['frontYs', sim.frontYs, 'Float32Array'],
    ['backYs', sim.backYs, 'Float32Array'],
    ['foamThick', sim.foamThick, 'Float32Array'],
    ['v', sim.v, 'Float32Array'],
    ['particles', sim.particles, 'Float32Array'],
    ['confettiOut', sim.confettiOut, 'Float32Array'],
    ['confettiOutColors', sim.confettiOutColors, 'Uint8Array'],
    ['blobXY', sim.blobXY, 'Float32Array'],
    ['platformRects', sim.platformRects, 'Float32Array'],
    ['snakeGrid', sim.snakeGrid, 'Int8Array'],
    ['snakeOcc', sim.snakeOcc, 'Uint8Array'],
    ['snakeBody', sim.snakeBody, 'Uint16Array'],
    ['snakePath', sim.snakePath, 'Uint16Array'],
  ]
  return {
    byteLength: buf.byteLength,
    pages: buf.byteLength / 65536,
    regions: views.map(([name, view, type]) => ({
      name,
      byteOffset: view.byteOffset,
      byteLength: view.byteLength,
      elements: view.length,
      type,
    })),
  }
}

/** Pure JS reference matching `liquid_step` in `rust/sim/src/lib.rs` (36 cols, 4-pass spread). */
function runLiquidJsTicks(ticks: number): number {
  const COLS = 36
  const INV_N = 1 / (COLS - 1)
  const STIFFNESS = 0.028
  const DAMPING = 0.945
  const SPREAD = 0.24
  const h = new Float32Array(COLS)
  const v = new Float32Array(COLS)
  const leftD = new Float32Array(COLS)
  const rightD = new Float32Array(COLS)

  for (let step = 0; step < ticks; step++) {
    const tick = step * 0.016
    const ambient = Math.sin(tick * 1.15) * 0.08
    v[0] += ambient
    v[COLS - 1] -= ambient * 0.8

    for (let i = 0; i < COLS; i++) {
      const restH = -(i * INV_N - 0.5) * 0.15
      const force = -STIFFNESS * (h[i] - restH)
      v[i] = (v[i] + force) * DAMPING
      h[i] += v[i]
      if (h[i] > 58) {
        h[i] = 58
        v[i] *= -0.3
      } else if (h[i] < -54) {
        h[i] = -54
        v[i] *= -0.3
      }
    }

    for (let pass = 0; pass < 4; pass++) {
      for (let j = 0; j < COLS; j++) {
        if (j > 0) {
          const d = SPREAD * (h[j] - h[j - 1])
          leftD[j] = d
          v[j - 1] += d
        }
        if (j < COLS - 1) {
          const d = SPREAD * (h[j] - h[j + 1])
          rightD[j] = d
          v[j + 1] += d
        }
      }
      for (let k = 0; k < COLS; k++) {
        if (k > 0) h[k - 1] += leftD[k] * 0.5
        if (k < COLS - 1) h[k + 1] += rightD[k] * 0.5
      }
    }
  }
  return h[0]
}

interface BenchExports {
  liquid_reset: () => void
  liquid_step: (
    tick: number,
    baseY: number,
    tiltSlope: number,
    ptrActive: number,
    ptrX: number,
    ptrY: number,
    ptrVx: number,
  ) => void
}

let benchExportsPromise: Promise<BenchExports | null> | null = null

function loadIsolatedBenchWasm(): Promise<BenchExports | null> {
  if (typeof window === 'undefined' || typeof WebAssembly === 'undefined') {
    return Promise.resolve(null)
  }
  if (benchExportsPromise) return benchExportsPromise
  benchExportsPromise = (async () => {
    try {
      const res = await fetch('/sim.wasm')
      if (!res.ok) return null
      const { instance } =
        typeof WebAssembly.instantiateStreaming === 'function'
          ? await WebAssembly.instantiateStreaming(res)
          : await WebAssembly.instantiate(await res.arrayBuffer())
      return instance.exports as unknown as BenchExports
    } catch {
      return null
    }
  })()
  return benchExportsPromise
}

async function runWasmBenchmark(ticks = 10_000): Promise<WasmBenchmarkResult | null> {
  const bench = await loadIsolatedBenchWasm()
  if (!bench) return null

  // Short warmup for both engines before timing.
  bench.liquid_reset()
  for (let i = 0; i < 200; i++) bench.liquid_step(i * 0.016, 120, 0.15, 0, 0, 0, 0)
  runLiquidJsTicks(200)

  bench.liquid_reset()
  const t0 = performance.now()
  for (let i = 0; i < ticks; i++) {
    bench.liquid_step(i * 0.016, 120, 0.15, 0, 0, 0, 0)
  }
  const wasmMs = Math.max(0.01, performance.now() - t0)

  const t1 = performance.now()
  runLiquidJsTicks(ticks)
  const jsMs = Math.max(0.01, performance.now() - t1)

  return {
    ticks,
    wasmMs: Number(wasmMs.toFixed(2)),
    jsMs: Number(jsMs.toFixed(2)),
    speedup: Number((jsMs / wasmMs).toFixed(2)),
  }
}

interface LayoutShiftEntry extends PerformanceEntry {
  value: number
  hadRecentInput: boolean
}

interface EventTimingEntry extends PerformanceEntry {
  interactionId?: number
}

const vitalsState = {
  lcpMs: null as number | null,
  inpMs: null as number | null,
  cls: 0,
  fcpMs: null as number | null,
  observersAttached: false,
}

function attachVitalsObservers() {
  if (vitalsState.observersAttached || typeof window === 'undefined' || typeof PerformanceObserver === 'undefined') {
    return
  }
  vitalsState.observersAttached = true

  try {
    const lcpObs = new PerformanceObserver((list) => {
      const entries = list.getEntries()
      const last = entries[entries.length - 1]
      if (last) vitalsState.lcpMs = Math.round(last.startTime)
    })
    lcpObs.observe({ type: 'largest-contentful-paint', buffered: true })
  } catch {
    // Unsupported in this browser.
  }

  try {
    const clsObs = new PerformanceObserver((list) => {
      for (const entry of list.getEntries() as LayoutShiftEntry[]) {
        if (!entry.hadRecentInput) {
          vitalsState.cls = Number((vitalsState.cls + entry.value).toFixed(4))
        }
      }
    })
    clsObs.observe({ type: 'layout-shift', buffered: true })
  } catch {
    // Unsupported in this browser.
  }

  try {
    const inpObs = new PerformanceObserver((list) => {
      for (const entry of list.getEntries() as EventTimingEntry[]) {
        if (entry.interactionId && entry.interactionId > 0) {
          const dur = Math.round(entry.duration)
          if (vitalsState.inpMs === null || dur > vitalsState.inpMs) {
            vitalsState.inpMs = dur
          }
        }
      }
    })
    inpObs.observe({ type: 'event', buffered: true, durationThreshold: 16 } as PerformanceObserverInit)
  } catch {
    // Unsupported in this browser.
  }

  try {
    const paintObs = new PerformanceObserver((list) => {
      for (const entry of list.getEntries()) {
        if (entry.name === 'first-contentful-paint') {
          vitalsState.fcpMs = Math.round(entry.startTime)
        }
      }
    })
    paintObs.observe({ type: 'paint', buffered: true })
  } catch {
    // Unsupported in this browser.
  }
}

function rateLcp(ms: number | null): VitalsDiagnostics['ratings']['lcp'] {
  if (ms === null) return 'pending'
  if (ms <= 2500) return 'good'
  if (ms <= 4000) return 'needs-improvement'
  return 'poor'
}

function rateInp(ms: number | null): VitalsDiagnostics['ratings']['inp'] {
  if (ms === null) return 'pending'
  if (ms <= 200) return 'good'
  if (ms <= 500) return 'needs-improvement'
  return 'poor'
}

function rateCls(cls: number): VitalsDiagnostics['ratings']['cls'] {
  if (cls <= 0.1) return 'good'
  if (cls <= 0.25) return 'needs-improvement'
  return 'poor'
}

export async function runWasmDiagnostics(logToConsole = true): Promise<WasmDiagnostics> {
  const simd128 = probeSimd128()
  const sim = getLoadedSimWasm() ?? (await loadSimWasm())
  const memory = sim ? inspectMemory(sim) : null
  const benchmark = sim ? await runWasmBenchmark(10_000) : null

  const report: WasmDiagnostics = {
    available: Boolean(sim),
    simd128,
    probeBytes: SIMD128_PROBE.byteLength,
    binary: buildMeta.wasm,
    memory,
    benchmark,
  }

  if (logToConsole) {
    console.groupCollapsed(
      `%c__adi.wasm()%c · ${(buildMeta.wasm.bytes / 1024).toFixed(2)} KB · SIMD128 ${simd128 ? 'supported' : 'unavailable'}`,
      'color:#0671A4;font-weight:600',
      'color:#64748B',
    )
    console.log('binary:', {
      path: buildMeta.wasm.path,
      bytes: buildMeta.wasm.bytes,
      sha256: buildMeta.wasm.sha256.slice(0, 16) + '…',
    })
    if (memory) {
      console.log(`linear memory: ${memory.byteLength.toLocaleString()} bytes (${memory.pages} page${memory.pages === 1 ? '' : 's'})`)
      console.table(memory.regions)
    }
    if (benchmark) {
      console.log(
        `10k liquid ticks — WASM: ${benchmark.wasmMs}ms · JS: ${benchmark.jsMs}ms (${benchmark.speedup}×)`,
      )
    }
    console.groupEnd()
  }

  return report
}

export function runProofsDiagnostics(logToConsole = true): ProofsDiagnostics {
  const report: ProofsDiagnostics = {
    file: buildMeta.lean.file,
    toolchain: buildMeta.lean.toolchain,
    sorryCount: buildMeta.lean.sorryCount,
    count: buildMeta.lean.theorems.length,
    theorems: buildMeta.lean.theorems,
  }

  if (logToConsole) {
    console.groupCollapsed(
      `%c__adi.proofs()%c · ${report.count} Lean 4 theorems (${report.sorryCount} sorry) · ${report.toolchain}`,
      'color:#0671A4;font-weight:600',
      'color:#64748B',
    )
    console.table(
      report.theorems.map((t) => ({
        theorem: t.name,
        line: t.line,
        invariant: t.doc,
      })),
    )
    console.groupEnd()
  }

  return report
}

export function runVitalsDiagnostics(logToConsole = true): VitalsDiagnostics {
  attachVitalsObservers()

  let ttfbMs: number | null = null
  try {
    const nav = performance.getEntriesByType('navigation')[0] as PerformanceNavigationTiming | undefined
    if (nav && Number.isFinite(nav.responseStart)) {
      ttfbMs = Math.round(nav.responseStart)
    }
  } catch {
    // Ignore if Navigation Timing is unavailable.
  }

  const report: VitalsDiagnostics = {
    lcpMs: vitalsState.lcpMs,
    inpMs: vitalsState.inpMs,
    cls: vitalsState.cls,
    fcpMs: vitalsState.fcpMs,
    ttfbMs,
    ratings: {
      lcp: rateLcp(vitalsState.lcpMs),
      inp: rateInp(vitalsState.inpMs),
      cls: rateCls(vitalsState.cls),
    },
  }

  if (logToConsole) {
    console.groupCollapsed(
      '%c__adi.vitals()%c · Web Vitals snapshot',
      'color:#0671A4;font-weight:600',
      'color:#64748B',
    )
    console.table([
      { metric: 'LCP', value: report.lcpMs !== null ? `${report.lcpMs} ms` : 'pending', rating: report.ratings.lcp },
      { metric: 'INP', value: report.inpMs !== null ? `${report.inpMs} ms` : 'pending (interact first)', rating: report.ratings.inp },
      { metric: 'CLS', value: String(report.cls), rating: report.ratings.cls },
      { metric: 'FCP', value: report.fcpMs !== null ? `${report.fcpMs} ms` : 'pending', rating: '—' },
      { metric: 'TTFB', value: report.ttfbMs !== null ? `${report.ttfbMs} ms` : '—', rating: '—' },
    ])
    console.groupEnd()
  }

  return report
}

let installed = false

export function initDevConsole(): AdiDevApi | null {
  if (typeof window === 'undefined') return null
  if (installed && window.__adi) return window.__adi
  installed = true

  attachVitalsObservers()

  const api: AdiDevApi = {
    meta: buildMeta,
    wasm: () => runWasmDiagnostics(true),
    proofs: () => runProofsDiagnostics(true),
    vitals: () => runVitalsDiagnostics(true),
  }

  window.__adi = api

  const wasmKb = (buildMeta.wasm.bytes / 1024).toFixed(1)
  const proofCount = buildMeta.lean.theorems.length

  console.log(
    `%cadiprathapa.space%c · ${buildMeta.commitShort} · sim.wasm ${wasmKb} KB · ${proofCount} Lean 4 proofs\n%cInspect runtime: __adi.wasm() · __adi.proofs() · __adi.vitals() · ⌘K`,
    'color:#0671A4;font-weight:600;font-family:ui-monospace,SFMono-Regular,Menlo,monospace',
    'color:#64748B;font-family:ui-monospace,SFMono-Regular,Menlo,monospace',
    'color:#475569;font-family:ui-monospace,SFMono-Regular,Menlo,monospace',
  )

  return api
}
