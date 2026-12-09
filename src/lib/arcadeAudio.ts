/**
 * Zero-asset procedural WebAudio foley engine (physical modeling DSP).
 * Lazily instantiates a single AudioContext on user gesture, defaults to
 * muted/opt-in, persists preference in localStorage, and never throws if
 * WebAudio is unavailable or blocked by autoplay policy.
 */

const STORAGE_KEY = 'adi-portfolio-arcade-sound-v1'
const PENTATONIC_SEMITONES = [0, 2, 4, 7, 9] as const
const BASE_FREQ_HZ = 523.25 // C5
const FLOOR_GAIN = 0.0001

type SoundListener = (enabled: boolean) => void

let ctx: AudioContext | null = null
let noiseBuffer: AudioBuffer | null = null
let enabledState: boolean | null = null
const listeners = new Set<SoundListener>()

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value))
}

function readStoredPreference(): boolean {
  if (typeof window === 'undefined') return false
  try {
    return window.localStorage.getItem(STORAGE_KEY) === '1'
  } catch {
    return false
  }
}

function writeStoredPreference(enabled: boolean): void {
  if (typeof window === 'undefined') return
  try {
    window.localStorage.setItem(STORAGE_KEY, enabled ? '1' : '0')
  } catch {
    // Ignore storage quota / private-mode errors.
  }
}

export function isSoundEnabled(): boolean {
  if (enabledState === null) {
    enabledState = readStoredPreference()
  }
  return enabledState
}

function notifyListeners(next: boolean): void {
  for (const listener of listeners) {
    try {
      listener(next)
    } catch {
      // Never let a subscriber break audio state updates.
    }
  }
}

function ensureContext(): AudioContext | null {
  if (typeof window === 'undefined') return null
  try {
    if (!ctx) {
      const AudioCtor =
        window.AudioContext ??
        (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext
      if (!AudioCtor) return null
      ctx = new AudioCtor()
    }
    if (ctx.state === 'suspended') {
      void ctx.resume().catch(() => {})
    }
    return ctx
  } catch {
    return null
  }
}

function getReadyContext(): AudioContext | null {
  if (!isSoundEnabled()) return null
  return ensureContext()
}

function getNoiseBuffer(audioCtx: AudioContext): AudioBuffer {
  if (noiseBuffer && noiseBuffer.sampleRate === audioCtx.sampleRate) {
    return noiseBuffer
  }
  const length = audioCtx.sampleRate
  const buffer = audioCtx.createBuffer(1, length, audioCtx.sampleRate)
  const data = buffer.getChannelData(0)
  for (let i = 0; i < length; i++) {
    data[i] = Math.random() * 2 - 1
  }
  noiseBuffer = buffer
  return buffer
}

export function setSoundEnabled(enabled: boolean): void {
  const next = Boolean(enabled)
  const prev = isSoundEnabled()
  enabledState = next
  writeStoredPreference(next)
  if (next) {
    ensureContext()
  }
  if (prev !== next) {
    notifyListeners(next)
  }
}

export function subscribeSound(cb: SoundListener): () => void {
  listeners.add(cb)
  return () => {
    listeners.delete(cb)
  }
}

/**
 * Minnaert bubble resonance (f ∝ 1/r): upward pitch-chirped sine transient
 * modeling an air cavity oscillating in liquid.
 */
export function playBubble(radius = 12): void {
  try {
    const audioCtx = getReadyContext()
    if (!audioCtx) return

    const r = clamp(Number.isFinite(radius) ? radius : 12, 4, 60)
    const f0 = clamp(5200 / r, 160, 1400)
    const duration = clamp(0.055 + r * 0.0012, 0.06, 0.11)
    const now = audioCtx.currentTime

    const osc = audioCtx.createOscillator()
    const gain = audioCtx.createGain()
    osc.type = 'sine'
    osc.frequency.setValueAtTime(f0, now)
    osc.frequency.exponentialRampToValueAtTime(f0 * 1.48, now + duration)

    gain.gain.setValueAtTime(FLOOR_GAIN, now)
    gain.gain.linearRampToValueAtTime(0.15, now + 0.004)
    gain.gain.exponentialRampToValueAtTime(FLOOR_GAIN, now + duration)

    osc.connect(gain)
    gain.connect(audioCtx.destination)
    osc.start(now)
    osc.stop(now + duration + 0.01)
  } catch {
    // Zero-throw guarantee.
  }
}

/**
 * Velocity-modulated biquad bandpass noise burst for card throw whooshes.
 */
export function playWhoosh(speed = 600): void {
  try {
    const audioCtx = getReadyContext()
    if (!audioCtx) return

    const s = Number.isFinite(speed) ? Math.abs(speed) : 600
    const v = clamp((s - 80) / 1800, 0.05, 1)
    const duration = 0.11 + (1 - v) * 0.07
    const now = audioCtx.currentTime

    const src = audioCtx.createBufferSource()
    src.buffer = getNoiseBuffer(audioCtx)

    const filter = audioCtx.createBiquadFilter()
    filter.type = 'bandpass'
    filter.Q.setValueAtTime(1.6 + v * 1.8, now)
    const startHz = 260 + v * 460
    const peakHz = 720 + v * 1680
    filter.frequency.setValueAtTime(startHz, now)
    filter.frequency.exponentialRampToValueAtTime(peakHz, now + duration * 0.35)
    filter.frequency.exponentialRampToValueAtTime(240 + v * 280, now + duration)

    const gain = audioCtx.createGain()
    const peakGain = 0.06 + v * 0.12
    gain.gain.setValueAtTime(FLOOR_GAIN, now)
    gain.gain.linearRampToValueAtTime(peakGain, now + 0.018)
    gain.gain.exponentialRampToValueAtTime(FLOOR_GAIN, now + duration)

    src.connect(filter)
    filter.connect(gain)
    gain.connect(audioCtx.destination)
    src.start(now)
    src.stop(now + duration + 0.015)
  } catch {
    // Zero-throw guarantee.
  }
}

/**
 * Crisp bandpass noise snap + subtle cardstock body thump for card flips.
 */
export function playCardFlip(): void {
  try {
    const audioCtx = getReadyContext()
    if (!audioCtx) return

    const now = audioCtx.currentTime

    // Paper flick transient (high-Q bandpass noise burst)
    const src = audioCtx.createBufferSource()
    src.buffer = getNoiseBuffer(audioCtx)

    const filter = audioCtx.createBiquadFilter()
    filter.type = 'bandpass'
    filter.Q.setValueAtTime(2.4, now)
    filter.frequency.setValueAtTime(1600, now)
    filter.frequency.exponentialRampToValueAtTime(3200, now + 0.032)

    const noiseGain = audioCtx.createGain()
    noiseGain.gain.setValueAtTime(FLOOR_GAIN, now)
    noiseGain.gain.linearRampToValueAtTime(0.12, now + 0.004)
    noiseGain.gain.exponentialRampToValueAtTime(FLOOR_GAIN, now + 0.036)

    src.connect(filter)
    filter.connect(noiseGain)
    noiseGain.connect(audioCtx.destination)
    src.start(now)
    src.stop(now + 0.045)

    // Subtle low-mid cardstock tap
    const thump = audioCtx.createOscillator()
    const thumpGain = audioCtx.createGain()
    thump.type = 'triangle'
    thump.frequency.setValueAtTime(240, now)
    thump.frequency.exponentialRampToValueAtTime(110, now + 0.024)
    thumpGain.gain.setValueAtTime(FLOOR_GAIN, now)
    thumpGain.gain.linearRampToValueAtTime(0.055, now + 0.003)
    thumpGain.gain.exponentialRampToValueAtTime(FLOOR_GAIN, now + 0.026)

    thump.connect(thumpGain)
    thumpGain.connect(audioCtx.destination)
    thump.start(now)
    thump.stop(now + 0.032)
  } catch {
    // Zero-throw guarantee.
  }
}

function schedulePentatonicVoice(
  audioCtx: AudioContext,
  freq: number,
  startTime: number,
  peakGain = 0.13,
  releaseSec = 0.16,
): void {
  const carrier = audioCtx.createOscillator()
  const mod = audioCtx.createOscillator()
  const modGain = audioCtx.createGain()
  const amp = audioCtx.createGain()

  carrier.type = 'triangle'
  carrier.frequency.setValueAtTime(freq, startTime)

  // Subtle 2:1 harmonic FM overtone that decays quickly for warm bloom.
  mod.type = 'sine'
  mod.frequency.setValueAtTime(freq * 2, startTime)
  modGain.gain.setValueAtTime(freq * 0.32, startTime)
  modGain.gain.exponentialRampToValueAtTime(0.01, startTime + 0.085)

  // ADSR envelope
  const attackEnd = startTime + 0.006
  const decayEnd = attackEnd + 0.055
  const releaseEnd = decayEnd + releaseSec
  amp.gain.setValueAtTime(FLOOR_GAIN, startTime)
  amp.gain.linearRampToValueAtTime(peakGain, attackEnd)
  amp.gain.exponentialRampToValueAtTime(peakGain * 0.42, decayEnd)
  amp.gain.exponentialRampToValueAtTime(FLOOR_GAIN, releaseEnd)

  mod.connect(modGain)
  modGain.connect(carrier.frequency)
  carrier.connect(amp)
  amp.connect(audioCtx.destination)

  mod.start(startTime)
  carrier.start(startTime)
  mod.stop(releaseEnd + 0.015)
  carrier.stop(releaseEnd + 0.015)
}

/**
 * Harmonic pentatonic escalator (ADSR triangle + subtle FM overtone) for streaks.
 */
export function playStreak(step = 1): void {
  try {
    const audioCtx = getReadyContext()
    if (!audioCtx) return

    const idx = clamp(Math.floor(Number.isFinite(step) ? step : 1), 0, 14)
    const octave = Math.floor(idx / PENTATONIC_SEMITONES.length)
    const semitone = PENTATONIC_SEMITONES[idx % PENTATONIC_SEMITONES.length] + octave * 12
    const freq = BASE_FREQ_HZ * Math.pow(2, semitone / 12)

    schedulePentatonicVoice(audioCtx, freq, audioCtx.currentTime, 0.13, 0.16)
  } catch {
    // Zero-throw guarantee.
  }
}

/**
 * Sample-accurate AudioContext.currentTime cue for Podium Reflex.
 */
export function playReflexCue(delaySec = 0): void {
  try {
    const audioCtx = getReadyContext()
    if (!audioCtx) return

    const offset = Number.isFinite(delaySec) ? Math.max(0, delaySec) : 0
    const start = audioCtx.currentTime + offset

    const osc = audioCtx.createOscillator()
    const harmonic = audioCtx.createOscillator()
    const oscGain = audioCtx.createGain()
    const harmGain = audioCtx.createGain()

    osc.type = 'sine'
    osc.frequency.setValueAtTime(880, start)
    oscGain.gain.setValueAtTime(FLOOR_GAIN, start)
    oscGain.gain.linearRampToValueAtTime(0.14, start + 0.002)
    oscGain.gain.exponentialRampToValueAtTime(FLOOR_GAIN, start + 0.095)

    harmonic.type = 'sine'
    harmonic.frequency.setValueAtTime(1760, start)
    harmGain.gain.setValueAtTime(FLOOR_GAIN, start)
    harmGain.gain.linearRampToValueAtTime(0.04, start + 0.002)
    harmGain.gain.exponentialRampToValueAtTime(FLOOR_GAIN, start + 0.06)

    osc.connect(oscGain)
    oscGain.connect(audioCtx.destination)
    harmonic.connect(harmGain)
    harmGain.connect(audioCtx.destination)

    osc.start(start)
    harmonic.start(start)
    osc.stop(start + 0.11)
    harmonic.stop(start + 0.07)
  } catch {
    // Zero-throw guarantee.
  }
}

/**
 * Ascending pentatonic arpeggio chime on game completion.
 */
export function playWinChime(): void {
  try {
    const audioCtx = getReadyContext()
    if (!audioCtx) return

    const now = audioCtx.currentTime
    const notes = [0, 4, 7, 12] // C5, E5, G5, C6
    notes.forEach((semitone, i) => {
      const freq = BASE_FREQ_HZ * Math.pow(2, semitone / 12)
      const isLast = i === notes.length - 1
      schedulePentatonicVoice(audioCtx, freq, now + i * 0.072, isLast ? 0.14 : 0.11, isLast ? 0.34 : 0.18)
    })
  } catch {
    // Zero-throw guarantee.
  }
}
