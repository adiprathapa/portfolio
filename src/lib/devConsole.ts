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

/** Pure JS reference matching 1D finite-volume Rusanov SWE `liquid_step` in `rust/sim/src/lib.rs`. */
function runLiquidJsTicks(ticks: number): number {
  const COLS = 36
  const LEFT_X = 68.0
  const RIGHT_X = 224.0
  const SWE_DX = (RIGHT_X - LEFT_X) / (COLS - 1)
  const SWE_GRAVITY = 140.0
  const SWE_BASE_DEPTH = 72.0
  const SWE_MIN_DEPTH = 14.0
  const SWE_MAX_DEPTH = 130.0
  const LIQUID_DRAG_RATE = 1.65

  const dt = 1 / 60
  const baseY = 120.0
  const clampedDt = Math.min(0.05, Math.max(0.001, dt))
  const clampedTan = Math.min(0.75, Math.max(-0.75, 0.15))
  const substeps = Math.min(14, Math.floor(clampedDt * 250.0) + 1)
  const subDt = clampedDt / substeps
  const dtOverDx = subDt / SWE_DX
  const dampFactor = Math.exp(-LIQUID_DRAG_RATE * subDt)
  const srcCoeff = -subDt * SWE_GRAVITY * clampedTan
  const backAlpha = 1.0 - Math.exp(-8.5 * clampedDt)
  const foamAlpha = 1.0 - Math.exp(-6.5 * clampedDt)

  const h = new Float32Array(COLS).fill(SWE_BASE_DEPTH)
  const q = new Float32Array(COLS)
  const hNext = new Float32Array(COLS)
  const qNext = new Float32Array(COLS)
  const fluxH = new Float32Array(COLS + 1)
  const fluxQ = new Float32Array(COLS + 1)
  const backH = new Float32Array(COLS)
  const frontYs = new Float32Array(COLS)
  const backYs = new Float32Array(COLS)
  const foamThick = new Float32Array(COLS).fill(7.2)

  for (let step = 0; step < ticks; step++) {
    const tick = step * dt
    const ambient = Math.sin(tick * 1.15) * 42.0 * clampedDt
    q[2] += ambient
    q[COLS - 3] += ambient * 0.7

    for (let s = 0; s < substeps; s++) {
      const h0 = h[0]
      fluxH[0] = 0.0
      fluxQ[0] = 0.5 * SWE_GRAVITY * h0 * h0

      for (let i = 0; i < COLS - 1; i++) {
        const hl = h[i]
        const ql = q[i]
        const hr = h[i + 1]
        const qr = q[i + 1]

        const ul = ql / hl
        const ur = qr / hr
        const cl = Math.sqrt(SWE_GRAVITY * hl)
        const cr = Math.sqrt(SWE_GRAVITY * hr)

        const sl = (ul < 0 ? -ul : ul) + cl
        const sr = (ur < 0 ? -ur : ur) + cr
        const smax = sl > sr ? sl : sr

        const fql = ql * ul + 0.5 * SWE_GRAVITY * hl * hl
        const fqr = qr * ur + 0.5 * SWE_GRAVITY * hr * hr

        fluxH[i + 1] = 0.5 * (ql + qr) - 0.5 * smax * (hr - hl)
        fluxQ[i + 1] = 0.5 * (fql + fqr) - 0.5 * smax * (qr - ql)
      }

      const hn = h[COLS - 1]
      fluxH[COLS] = 0.0
      fluxQ[COLS] = 0.5 * SWE_GRAVITY * hn * hn

      for (let c = 0; c < COLS; c++) {
        const hCur = h[c]
        const qCur = q[c]
        const rawH = hCur - dtOverDx * (fluxH[c + 1] - fluxH[c])
        hNext[c] = rawH < SWE_MIN_DEPTH ? SWE_MIN_DEPTH : rawH > SWE_MAX_DEPTH ? SWE_MAX_DEPTH : rawH
        qNext[c] = (qCur - dtOverDx * (fluxQ[c + 1] - fluxQ[c]) + srcCoeff * hCur) * dampFactor
      }

      qNext[0] = 0.0
      qNext[COLS - 1] = 0.0

      for (let k = 0; k < COLS; k++) {
        h[k] = hNext[k]
        q[k] = qNext[k]
      }
    }

    for (let m = 0; m < COLS; m++) {
      const eta = SWE_BASE_DEPTH - h[m]
      const etaMirror = SWE_BASE_DEPTH - h[COLS - 1 - m]
      const targetBack = etaMirror * 0.45 + eta * 0.25 + Math.sin(tick * 1.4 + m * 0.35) * 2.0
      backH[m] += (targetBack - backH[m]) * backAlpha

      frontYs[m] = baseY + eta
      backYs[m] = baseY + 4.0 + backH[m]

      const curv = m > 0 && m < COLS - 1 ? h[m - 1] - 2.0 * h[m] + h[m + 1] : 0.0
      const absCurv = curv < 0 ? -curv : curv
      const rawFoam = 7.2 + absCurv * 0.55 - curv * 0.18
      const targetFoam = rawFoam < 5.4 ? 5.4 : rawFoam > 10.6 ? 10.6 : rawFoam
      foamThick[m] += (targetFoam - foamThick[m]) * foamAlpha
    }
  }
  return frontYs[0] + backYs[0] + foamThick[0]
}

interface BenchExports {
  liquid_reset: () => void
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
      if (!res.ok) {
        benchExportsPromise = null
        return null
      }
      const { instance } =
        typeof WebAssembly.instantiateStreaming === 'function'
          ? await WebAssembly.instantiateStreaming(res)
          : await WebAssembly.instantiate(await res.arrayBuffer())
      return instance.exports as unknown as BenchExports
    } catch {
      benchExportsPromise = null
      return null
    }
  })()
  return benchExportsPromise
}

async function runWasmBenchmark(ticks = 10_000): Promise<WasmBenchmarkResult | null> {
  const bench = await loadIsolatedBenchWasm()
  if (!bench) return null

  const dt = 1 / 60

  // Short warmup for both engines before timing.
  bench.liquid_reset()
  for (let i = 0; i < 200; i++) bench.liquid_step(i * dt, dt, 120, 0.15, 0, 0, 0, 0)
  runLiquidJsTicks(200)

  bench.liquid_reset()
  const t0 = performance.now()
  for (let i = 0; i < ticks; i++) {
    bench.liquid_step(i * dt, dt, 120, 0.15, 0, 0, 0, 0)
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
