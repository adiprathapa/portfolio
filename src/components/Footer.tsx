import { type MouseEvent, useEffect, useState } from 'react'
import { scrollToSection } from '../lib/scrollToSection'
import { warmCalendarPage, warmDocument } from '../lib/prefetch'
import { announceHomeSectionNavigation, goToHomeSection } from '../lib/homeSectionNavigation'
import { resourceLinks, sectionLinks, SITE } from '../data/site'

const ZONES = [
  { city: 'Ithaca, NY', timeZone: 'America/New_York' },
  { city: 'Omaha, NE', timeZone: 'America/Chicago' },
] as const

const TICKS = Array.from({ length: 12 }, (_, i) => i)

function getClockAngles(now: Date, timeZone: string) {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone,
    hour: 'numeric',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
  }).formatToParts(now)

  const read = (type: Intl.DateTimeFormatPartTypes) =>
    Number(parts.find((p) => p.type === type)?.value ?? 0)

  const hours24 = read('hour') % 24
  const minutes = read('minute')
  const seconds = read('second')

  return {
    hourAngle: ((hours24 % 12) + minutes / 60) * 30,
    minuteAngle: (minutes + seconds / 60) * 6,
    secondAngle: seconds * 6,
  }
}

function FooterClocks() {
  const [now, setNow] = useState(() => new Date())

  useEffect(() => {
    const id = window.setInterval(() => setNow(new Date()), 1000)
    return () => window.clearInterval(id)
  }, [])

  return (
    <div className="video-footer__clocks" aria-label="Local clocks for Ithaca, NY and Omaha, NE">
      {ZONES.map(({ city, timeZone }) => {
        const { hourAngle, minuteAngle, secondAngle } = getClockAngles(now, timeZone)
        return (
          <div key={timeZone} className="video-footer__clock">
            <svg
              className="video-footer__clock-face"
              viewBox="0 0 100 100"
              fill="none"
              aria-hidden="true"
            >
              <circle
                cx="50"
                cy="50"
                r="47"
                fill="rgba(255, 255, 255, 0.06)"
                stroke="rgba(255, 255, 255, 0.34)"
                strokeWidth="1.5"
              />
              {TICKS.map((i) => {
                const major = i % 3 === 0
                return (
                  <line
                    key={i}
                    x1="50"
                    y1={major ? '8' : '9.5'}
                    x2="50"
                    y2={major ? '14.5' : '12.5'}
                    stroke={major ? 'rgba(255, 255, 255, 0.72)' : 'rgba(255, 255, 255, 0.32)'}
                    strokeWidth={major ? '1.8' : '1.2'}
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
                transform={`rotate(${hourAngle} 50 50)`}
              />
              <line
                x1="50"
                y1="50"
                x2="50"
                y2="18"
                stroke="rgba(255, 255, 255, 0.92)"
                strokeWidth="2"
                strokeLinecap="round"
                transform={`rotate(${minuteAngle} 50 50)`}
              />
              <line
                x1="50"
                y1="56"
                x2="50"
                y2="16"
                stroke="#38BDF8"
                strokeWidth="1.3"
                strokeLinecap="round"
                transform={`rotate(${secondAngle} 50 50)`}
              />
              <circle cx="50" cy="50" r="2.8" fill="#ffffff" />
            </svg>

            <span className="video-footer__clock-city">{city}</span>
          </div>
        )
      })}
    </div>
  )
}

export function Footer({ page = 'home' }: { page?: 'home' | 'projects' | 'anime' | 'support' } = {}) {
  const isHome = page === 'home'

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
    <footer className="video-footer">
      <div className="video-footer__inner">
        <div className="video-footer__content">
          <div className="video-footer__brand-col">
            <a href="/#top" className="video-footer__logo">{SITE.name}</a>
            <FooterClocks />
          </div>

          <div className="video-footer__columns">
            <nav aria-label="Footer navigation">
              <h3>Explore</h3>
              {sectionLinks.map((link) => (
                <a key={link.href} href={isHome ? link.href : `/${link.href}`} onClick={handleSectionClick(link.href)}>
                  {link.label}
                </a>
              ))}
            </nav>

            <nav aria-label="Resources">
              <h3>Resources</h3>
              {resourceLinks.map((link) => {
                const warm = link.href === SITE.calendar ? warmCalendarPage : () => warmDocument(link.href)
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
              <a href={SITE.linkedin} target="_blank" rel="noopener noreferrer">LinkedIn</a>
              <a href={SITE.github} target="_blank" rel="me noopener noreferrer">GitHub</a>
            </div>
          </div>
        </div>

        <div className="video-footer__bottom">
          <span>&copy; {new Date().getFullYear()} {SITE.name}. All rights reserved.</span>
          <button type="button" onClick={() => window.scrollTo({ top: 0, behavior: 'smooth' })}>
            Back to top &uarr;
          </button>
        </div>
      </div>
    </footer>
  )
}
