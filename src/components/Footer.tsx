import { useEffect, useRef, useState, type MouseEvent } from 'react'
import { scrollToSection } from '../lib/scrollToSection'
import { warmCalendarPage, warmDocument } from '../lib/prefetch'
import { announceHomeSectionNavigation, goToHomeSection } from '../lib/homeSectionNavigation'
import { footerExploreLinks, resourceLinks, SITE } from '../data/site'

const CLOCKS = [
  { city: 'Ithaca, NY', timeZone: 'America/New_York', lat: 42.44, lon: -76.5, id: 'ithaca' },
  { city: 'Omaha, NE', timeZone: 'America/Chicago', lat: 41.26, lon: -95.93, id: 'omaha' },
  { city: 'San Francisco, CA', timeZone: 'America/Los_Angeles', lat: 37.77, lon: -122.42, id: 'sf' },
] as const

const TICKS = Array.from({ length: 12 }, (_, i) => i)

const RIM_RADIUS = 46
const RIM_CIRCUMFERENCE = 2 * Math.PI * RIM_RADIUS
const DEG_TO_RAD = Math.PI / 180
const RAD_TO_DEG = 180 / Math.PI
const ESCAPEMENT_WN = 36
const ESCAPEMENT_ZETA = 0.38
const ESCAPEMENT_WD = ESCAPEMENT_WN * Math.sqrt(1 - ESCAPEMENT_ZETA * ESCAPEMENT_ZETA)
const ESCAPEMENT_ZETA_RATIO = ESCAPEMENT_ZETA / Math.sqrt(1 - ESCAPEMENT_ZETA * ESCAPEMENT_ZETA)

type SolarPhase = 'day' | 'twilight' | 'night'

interface SolarState {
  altitude: number
  phase: SolarPhase
  arcLength: number
  arcStroke: string
  rimStroke: string
  dialTop: string
  dialBottom: string
  digitalBg: string
  digitalBorder: string
  periodGlyph: string
  phaseLabel: string
}

function getSolarAltitudeDeg(date: Date, latDeg: number, lonDeg: number): number {
  const startOfYear = Date.UTC(date.getUTCFullYear(), 0, 1)
  const dayOfYear = Math.floor((date.getTime() - startOfYear) / 86400000) + 1
  const utcHours =
    date.getUTCHours() +
    date.getUTCMinutes() / 60 +
    date.getUTCSeconds() / 3600
  const gamma = ((2 * Math.PI) / 365) * (dayOfYear - 1 + (utcHours - 12) / 24)
  const eqTime =
    229.18 *
    (0.000075 +
      0.001868 * Math.cos(gamma) -
      0.032077 * Math.sin(gamma) -
      0.014615 * Math.cos(2 * gamma) -
      0.040849 * Math.sin(2 * gamma))
  const decl =
    0.006918 -
    0.399912 * Math.cos(gamma) +
    0.070257 * Math.sin(gamma) -
    0.006758 * Math.cos(2 * gamma) +
    0.000907 * Math.sin(2 * gamma) -
    0.002697 * Math.cos(3 * gamma) +
    0.00148 * Math.sin(3 * gamma)
  const trueSolarMin = (((utcHours * 60 + eqTime + 4 * lonDeg) % 1440) + 1440) % 1440
  const hourAngle = (trueSolarMin / 4 - 180) * DEG_TO_RAD
  const latRad = latDeg * DEG_TO_RAD
  const sinAlt =
    Math.sin(latRad) * Math.sin(decl) +
    Math.cos(latRad) * Math.cos(decl) * Math.cos(hourAngle)
  return Math.asin(Math.max(-1, Math.min(1, sinAlt))) * RAD_TO_DEG
}

function getSolarState(altitude: number): SolarState {
  if (altitude >= 6) {
    const dayFactor = Math.max(0, Math.min(1, (altitude - 6) / 65))
    const norm = Math.max(0.04, Math.min(1, (altitude + 6) / 81))
    return {
      altitude,
      phase: 'day',
      arcLength: norm * RIM_CIRCUMFERENCE,
      arcStroke: 'rgba(255, 255, 255, 0.86)',
      rimStroke: 'rgba(255, 255, 255, 0.36)',
      dialTop: `rgba(255, 255, 255, ${(0.15 + dayFactor * 0.09).toFixed(3)})`,
      dialBottom: `rgba(255, 255, 255, ${(0.05 + dayFactor * 0.05).toFixed(3)})`,
      digitalBg: 'linear-gradient(180deg, rgba(255, 255, 255, 0.20), rgba(255, 255, 255, 0.10))',
      digitalBorder: 'rgba(255, 255, 255, 0.58)',
      periodGlyph: '☀',
      phaseLabel: 'daylight',
    }
  }
  if (altitude > -6) {
    const horizon = 1 - Math.abs(altitude) / 6
    const norm = Math.max(0.04, Math.min(1, (altitude + 6) / 81))
    return {
      altitude,
      phase: 'twilight',
      arcLength: norm * RIM_CIRCUMFERENCE,
      arcStroke: 'rgba(186, 230, 253, 0.88)',
      rimStroke: 'rgba(186, 230, 253, 0.42)',
      dialTop: `rgba(186, 230, 253, ${(0.16 + horizon * 0.08).toFixed(3)})`,
      dialBottom: 'rgba(8, 42, 72, 0.24)',
      digitalBg: 'linear-gradient(180deg, rgba(186, 230, 253, 0.20), rgba(8, 42, 72, 0.26))',
      digitalBorder: 'rgba(186, 230, 253, 0.56)',
      periodGlyph: '◐',
      phaseLabel: 'twilight',
    }
  }
  const nightDepth = Math.max(0, Math.min(1, (-altitude - 6) / 45))
  const norm = Math.max(0.06, Math.min(0.32, ((-altitude - 6) / 72) * 0.26 + 0.06))
  return {
    altitude,
    phase: 'night',
    arcLength: norm * RIM_CIRCUMFERENCE,
    arcStroke: 'rgba(186, 230, 253, 0.44)',
    rimStroke: 'rgba(186, 224, 248, 0.28)',
    dialTop: `rgba(11, 37, 63, ${(0.3 + nightDepth * 0.12).toFixed(3)})`,
    dialBottom: `rgba(6, 22, 39, ${(0.38 + nightDepth * 0.14).toFixed(3)})`,
    digitalBg: 'linear-gradient(180deg, rgba(11, 37, 63, 0.34), rgba(6, 22, 39, 0.44))',
    digitalBorder: 'rgba(186, 224, 248, 0.44)',
    periodGlyph: '☾',
    phaseLabel: 'night',
  }
}

function getEscapementSecondAngle(date: Date): number {
  const s = date.getUTCSeconds()
  const t = date.getUTCMilliseconds() / 1000
  if (t >= 0.4) return s * 6
  const decay = Math.exp(-ESCAPEMENT_ZETA * ESCAPEMENT_WN * t)
  const step =
    1 - decay * (Math.cos(ESCAPEMENT_WD * t) + ESCAPEMENT_ZETA_RATIO * Math.sin(ESCAPEMENT_WD * t))
  return (s - 1) * 6 + step * 6
}

const CLOCK_FORMATTERS = new Map<string, Intl.DateTimeFormat>(
  CLOCKS.map((clock) => [
    clock.timeZone,
    new Intl.DateTimeFormat('en-US', {
      timeZone: clock.timeZone,
      hour: 'numeric',
      minute: 'numeric',
      second: 'numeric',
      hour12: false,
      timeZoneName: 'short',
    }),
  ]),
)

function getClockData(date: Date, timeZone: string, lat: number, lon: number) {
  const formatter = CLOCK_FORMATTERS.get(timeZone)
  const parts = formatter
    ? formatter.formatToParts(date)
    : new Intl.DateTimeFormat('en-US', {
        timeZone,
        hour: 'numeric',
        minute: 'numeric',
        second: 'numeric',
        hour12: false,
        timeZoneName: 'short',
      }).formatToParts(date)
  let h24 = 0
  let m = 0
  let s = 0
  let tz = ''
  for (let i = 0; i < parts.length; i++) {
    const p = parts[i]
    if (p.type === 'hour') h24 = Number(p.value) % 24
    else if (p.type === 'minute') m = Number(p.value)
    else if (p.type === 'second') s = Number(p.value)
    else if (p.type === 'timeZoneName') tz = p.value
  }
  const h12 = h24 % 12 || 12
  const solar = getSolarState(getSolarAltitudeDeg(date, lat, lon))
  return {
    hour: (h24 % 12) * 30 + m * 0.5,
    minute: m * 6 + s * 0.1,
    second: s * 6,
    timeText: `${h12}:${String(m).padStart(2, '0')}`,
    ampm: h24 >= 12 ? 'PM' : 'AM',
    secText: String(s).padStart(2, '0'),
    tz,
    solar,
  }
}

function FooterClocks() {
  const containerRef = useRef<HTMLDivElement>(null)
  const secondHandRefs = useRef<Record<string, SVGLineElement | null>>({})
  const [now, setNow] = useState(() => new Date())
  const [digital, setDigital] = useState<Record<string, boolean>>({})
  const [reducedMotion, setReducedMotion] = useState(() =>
    typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches,
  )

  useEffect(() => {
    const el = containerRef.current
    if (!el || typeof window === 'undefined') return
    const mqDesktop = window.matchMedia('(min-width: 1024px)')
    const mqReduced = window.matchMedia('(prefers-reduced-motion: reduce)')
    let inView = false
    let intervalId = 0
    let rafId = 0
    let lastAngle = Number.NaN

    const stopRaf = () => {
      if (rafId) {
        window.cancelAnimationFrame(rafId)
        rafId = 0
      }
      lastAngle = Number.NaN
    }

    const tickEscapement = () => {
      rafId = 0
      if (!inView || !mqDesktop.matches || document.hidden || mqReduced.matches) return
      const angle = getEscapementSecondAngle(new Date())
      if (Number.isNaN(lastAngle) || Math.abs(angle - lastAngle) > 0.005) {
        lastAngle = angle
        const transform = `rotate(${angle.toFixed(2)} 50 50)`
        for (let i = 0; i < CLOCKS.length; i++) {
          const line = secondHandRefs.current[CLOCKS[i].timeZone]
          if (line) line.setAttribute('transform', transform)
        }
      }
      rafId = window.requestAnimationFrame(tickEscapement)
    }

    const syncTimer = () => {
      setReducedMotion(mqReduced.matches)
      const shouldRun = inView && mqDesktop.matches && !document.hidden
      if (shouldRun && !intervalId) {
        setNow(new Date())
        intervalId = window.setInterval(() => setNow(new Date()), 1000)
      } else if (!shouldRun && intervalId) {
        window.clearInterval(intervalId)
        intervalId = 0
      }

      if (shouldRun && !mqReduced.matches) {
        if (!rafId) rafId = window.requestAnimationFrame(tickEscapement)
      } else {
        stopRaf()
      }
    }

    const observer = new IntersectionObserver(
      (entries) => {
        inView = Boolean(entries[0]?.isIntersecting)
        syncTimer()
      },
      { threshold: 0 },
    )
    observer.observe(el)
    mqDesktop.addEventListener('change', syncTimer)
    mqReduced.addEventListener('change', syncTimer)
    document.addEventListener('visibilitychange', syncTimer)

    return () => {
      observer.disconnect()
      mqDesktop.removeEventListener('change', syncTimer)
      mqReduced.removeEventListener('change', syncTimer)
      document.removeEventListener('visibilitychange', syncTimer)
      if (intervalId) window.clearInterval(intervalId)
      stopRaf()
    }
  }, [])

  const toggleClock = (tz: string) => {
    setDigital((prev) => ({ ...prev, [tz]: !prev[tz] }))
  }

  return (
    <div ref={containerRef} className="video-footer__clocks" aria-label="Local times">
      {CLOCKS.map((clock) => {
        const data = getClockData(now, clock.timeZone, clock.lat, clock.lon)
        const isDigital = Boolean(digital[clock.timeZone])
        const gradId = `footer-clock-dial-${clock.id}`
        const altRounded = Math.round(data.solar.altitude)
        return (
          <button
            key={clock.timeZone}
            type="button"
            onClick={() => toggleClock(clock.timeZone)}
            className={`video-footer__clock${isDigital ? ' video-footer__clock--digital' : ''}`}
            data-solar-phase={data.solar.phase}
            aria-pressed={isDigital}
            title={`${clock.city}: ${data.timeText} ${data.ampm} ${data.tz} (${data.solar.phaseLabel}, ${altRounded}° sun) — click to toggle digital`}
          >
            <span className="video-footer__clock-face">
              {isDigital ? (
                <span
                  className="video-footer__clock-digital"
                  aria-live="off"
                  style={{
                    background: data.solar.digitalBg,
                    borderColor: data.solar.digitalBorder,
                  }}
                >
                  <span className="video-footer__clock-period" aria-hidden="true">
                    {data.solar.periodGlyph} {data.tz}
                  </span>
                  <span className="video-footer__clock-time">{data.timeText}</span>
                  <span className="video-footer__clock-sub">
                    :{data.secText} {data.ampm}
                  </span>
                </span>
              ) : (
                <svg viewBox="0 0 100 100" className="video-footer__clock-dial" aria-hidden="true">
                  <defs>
                    <linearGradient id={gradId} x1="0%" y1="0%" x2="0%" y2="100%">
                      <stop offset="0%" stopColor={data.solar.dialTop} />
                      <stop offset="100%" stopColor={data.solar.dialBottom} />
                    </linearGradient>
                  </defs>
                  <circle
                    cx="50"
                    cy="50"
                    r={RIM_RADIUS}
                    fill={`url(#${gradId})`}
                    stroke={data.solar.rimStroke}
                    strokeWidth="1.4"
                  />
                  <circle
                    cx="50"
                    cy="50"
                    r={RIM_RADIUS}
                    fill="none"
                    stroke={data.solar.arcStroke}
                    strokeWidth="2"
                    strokeLinecap="round"
                    strokeDasharray={`${data.solar.arcLength.toFixed(2)} ${RIM_CIRCUMFERENCE.toFixed(2)}`}
                    transform="rotate(-90 50 50)"
                  />
                  {TICKS.map((i) => {
                    const isQuarter = i % 3 === 0
                    return (
                      <line
                        key={i}
                        x1="50"
                        y1={isQuarter ? 9 : 11}
                        x2="50"
                        y2="16"
                        stroke={isQuarter ? 'rgba(255, 255, 255, 0.85)' : 'rgba(255, 255, 255, 0.36)'}
                        strokeWidth={isQuarter ? '1.8' : '1.1'}
                        strokeLinecap="round"
                        transform={`rotate(${i * 30} 50 50)`}
                      />
                    )
                  })}
                  <line
                    x1="50"
                    y1="50"
                    x2="50"
                    y2="27"
                    stroke="#ffffff"
                    strokeWidth="2.8"
                    strokeLinecap="round"
                    transform={`rotate(${data.hour} 50 50)`}
                  />
                  <line
                    x1="50"
                    y1="50"
                    x2="50"
                    y2="19"
                    stroke="rgba(255, 255, 255, 0.92)"
                    strokeWidth="2"
                    strokeLinecap="round"
                    transform={`rotate(${data.minute} 50 50)`}
                  />
                  <line
                    ref={(node) => {
                      secondHandRefs.current[clock.timeZone] = node
                    }}
                    x1="50"
                    y1="56"
                    x2="50"
                    y2="16"
                    stroke="rgba(255, 255, 255, 0.55)"
                    strokeWidth="1.1"
                    strokeLinecap="round"
                    transform={`rotate(${(reducedMotion ? data.second : getEscapementSecondAngle(now)).toFixed(2)} 50 50)`}
                  />
                  <circle cx="50" cy="50" r="2.6" fill="#ffffff" />
                </svg>
              )}
            </span>
            <span className="video-footer__clock-city">{clock.city}</span>
          </button>
        )
      })}
    </div>
  )
}

export function Footer({ page = 'home' }: { page?: 'home' | 'projects' | 'anime' | 'support' | 'arcade' } = {}) {
  const isHome = page === 'home'
  const footerRef = useRef<HTMLElement>(null)

  // Tint html/body background to the footer blue while the footer is in view so
  // iOS Safari's bottom toolbar and home-indicator area continue the blue seamlessly.
  useEffect(() => {
    const el = footerRef.current
    if (!el || typeof IntersectionObserver === 'undefined') return
    const setCanvas = (blue: boolean) => {
      const color = blue ? '#1a7ba9' : ''
      document.documentElement.style.backgroundColor = color
      document.body.style.backgroundColor = color
    }
    const io = new IntersectionObserver(
      (entries) => setCanvas(Boolean(entries[0]?.isIntersecting)),
      { threshold: 0.02 },
    )
    io.observe(el)
    return () => {
      io.disconnect()
      setCanvas(false)
    }
  }, [])

  const handleSectionClick = (href: string) => (e: MouseEvent<HTMLAnchorElement>) => {
    if (!href.startsWith('#')) return
    e.preventDefault()
    if (!isHome) {
      goToHomeSection(href)
      return
    }
    announceHomeSectionNavigation(href)
    scrollToSection(href)
  }

  return (
    <footer ref={footerRef} className="video-footer">
      <div className="video-footer__inner">
        <div className="video-footer__content">
          <FooterClocks />

          <div className="video-footer__columns">
            <nav aria-label="Footer navigation">
              <h3>Explore</h3>
              {footerExploreLinks.map((link) => (
                <a key={link.href} href={isHome ? link.href : `/${link.href}`} onClick={handleSectionClick(link.href)}>
                  {link.label}
                </a>
              ))}
            </nav>

            <nav aria-label="Resources">
              <h3>Resources</h3>
              {resourceLinks.map((link) => {
                const warm = () => warmDocument(link.href)
                return (
                  <a key={link.href} href={link.href} onMouseEnter={warm} onFocus={warm} onTouchStart={warm}>
                    {link.label}
                  </a>
                )
              })}
            </nav>

            <div>
              <h3>Contact</h3>
              <a href={`mailto:${SITE.email}`}>Email</a>
              <a href={SITE.calendar} onMouseEnter={warmCalendarPage} onFocus={warmCalendarPage} onTouchStart={warmCalendarPage}>Calendar</a>
              <a href={SITE.linkedin} target="_blank" rel="noopener noreferrer">LinkedIn</a>
              <a href={SITE.github} target="_blank" rel="me noopener noreferrer">GitHub</a>
              <a href={SITE.devpost} target="_blank" rel="noopener noreferrer">Devpost</a>
            </div>
          </div>
        </div>

        <div className="video-footer__bottom">
          <a href="/#top" className="video-footer__bottom-logo">{SITE.name}</a>
          <span>&copy; {new Date().getFullYear()} {SITE.name}. All rights reserved.</span>
          <button type="button" onClick={() => window.scrollTo({ top: 0, behavior: 'smooth' })}>
            Back to top
          </button>
        </div>
      </div>
    </footer>
  )
}
