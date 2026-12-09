import { useEffect, useRef, useState, type MouseEvent } from 'react'
import { scrollToSection } from '../lib/scrollToSection'
import { warmCalendarPage, warmDocument } from '../lib/prefetch'
import { announceHomeSectionNavigation, goToHomeSection } from '../lib/homeSectionNavigation'
import { footerExploreLinks, resourceLinks, SITE } from '../data/site'

const CLOCKS = [
  { city: 'Ithaca, NY', timeZone: 'America/New_York' },
  { city: 'Omaha, NE', timeZone: 'America/Chicago' },
  { city: 'San Francisco, CA', timeZone: 'America/Los_Angeles' },
] as const

const TICKS = Array.from({ length: 12 }, (_, i) => i)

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

function getClockData(date: Date, timeZone: string) {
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
  const isDay = h24 >= 6 && h24 < 19
  return {
    hour: (h24 % 12) * 30 + m * 0.5,
    minute: m * 6 + s * 0.1,
    second: s * 6,
    timeText: `${h12}:${String(m).padStart(2, '0')}`,
    ampm: h24 >= 12 ? 'PM' : 'AM',
    secText: String(s).padStart(2, '0'),
    tz,
    isDay,
  }
}

function FooterClocks() {
  const containerRef = useRef<HTMLDivElement>(null)
  const [now, setNow] = useState(() => new Date())
  const [digital, setDigital] = useState<Record<string, boolean>>({})

  useEffect(() => {
    const el = containerRef.current
    if (!el || typeof window === 'undefined') return
    const mq = window.matchMedia('(min-width: 1024px)')
    let inView = false
    let id = 0

    const syncTimer = () => {
      const shouldRun = inView && mq.matches && !document.hidden
      if (shouldRun && !id) {
        setNow(new Date())
        id = window.setInterval(() => setNow(new Date()), 1000)
      } else if (!shouldRun && id) {
        window.clearInterval(id)
        id = 0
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
    mq.addEventListener('change', syncTimer)
    document.addEventListener('visibilitychange', syncTimer)

    return () => {
      observer.disconnect()
      mq.removeEventListener('change', syncTimer)
      document.removeEventListener('visibilitychange', syncTimer)
      if (id) window.clearInterval(id)
    }
  }, [])

  const toggleClock = (tz: string) => {
    setDigital((prev) => ({ ...prev, [tz]: !prev[tz] }))
  }

  return (
    <div ref={containerRef} className="video-footer__clocks" aria-label="Local times">
      {CLOCKS.map((clock) => {
        const data = getClockData(now, clock.timeZone)
        const isDigital = Boolean(digital[clock.timeZone])
        return (
          <button
            key={clock.timeZone}
            type="button"
            onClick={() => toggleClock(clock.timeZone)}
            className={`video-footer__clock${isDigital ? ' video-footer__clock--digital' : ''}`}
            aria-pressed={isDigital}
            title={`${clock.city}: ${data.timeText} ${data.ampm} ${data.tz} — click to toggle digital`}
          >
            <span className="video-footer__clock-face">
              {isDigital ? (
                <span className="video-footer__clock-digital" aria-live="off">
                  <span className="video-footer__clock-period" aria-hidden="true">
                    {data.isDay ? '☀' : '☾'} {data.tz}
                  </span>
                  <span className="video-footer__clock-time">{data.timeText}</span>
                  <span className="video-footer__clock-sub">
                    :{data.secText} {data.ampm}
                  </span>
                </span>
              ) : (
                <svg viewBox="0 0 100 100" className="video-footer__clock-dial" aria-hidden="true">
                  <circle cx="50" cy="50" r="46" fill="rgba(255, 255, 255, 0.08)" stroke="rgba(255, 255, 255, 0.42)" strokeWidth="1.4" />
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
                    x1="50"
                    y1="56"
                    x2="50"
                    y2="16"
                    stroke="rgba(255, 255, 255, 0.55)"
                    strokeWidth="1.1"
                    strokeLinecap="round"
                    transform={`rotate(${data.second} 50 50)`}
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
