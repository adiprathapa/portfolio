import { type MouseEvent, useEffect, useState } from 'react'
import { scrollToSection } from '../lib/scrollToSection'
import { warmCalendarPage, warmDocument } from '../lib/prefetch'
import { announceHomeSectionNavigation, goToHomeSection } from '../lib/homeSectionNavigation'
import { resourceLinks, sectionLinks, SITE } from '../data/site'

const ZONES = [
  { city: 'Ithaca, NY', note: 'Cornell', timeZone: 'America/New_York' },
  { city: 'Omaha, NE', note: 'Nebraska', timeZone: 'America/Chicago' },
] as const

function getClockParts(now: Date, timeZone: string) {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone,
    hour: 'numeric',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
    timeZoneName: 'short',
  }).formatToParts(now)

  const read = (type: Intl.DateTimeFormatPartTypes) =>
    parts.find((p) => p.type === type)?.value ?? ''

  const hours24 = Number(read('hour')) % 24
  const minutes = Number(read('minute'))
  const seconds = Number(read('second'))
  const tz = read('timeZoneName')

  const time = new Intl.DateTimeFormat('en-US', {
    timeZone,
    hour: 'numeric',
    minute: '2-digit',
    hour12: true,
  }).format(now)

  return {
    hourAngle: ((hours24 % 12) + minutes / 60) * 30,
    minuteAngle: (minutes + seconds / 60) * 6,
    secondAngle: seconds * 6,
    time,
    tz,
  }
}

function FooterClocks() {
  const [now, setNow] = useState(() => new Date())

  useEffect(() => {
    const id = window.setInterval(() => setNow(new Date()), 1000)
    return () => window.clearInterval(id)
  }, [])

  return (
    <div className="video-footer__clocks" aria-label="Adi's time zones">
      {ZONES.map(({ city, note, timeZone }) => {
        const { hourAngle, minuteAngle, secondAngle, time, tz } = getClockParts(now, timeZone)
        return (
          <div key={timeZone} className="video-footer__clock">
            <svg
              className="video-footer__clock-face"
              width="52"
              height="52"
              viewBox="0 0 56 56"
              fill="none"
              aria-hidden="true"
            >
              <circle cx="28" cy="28" r="25.5" stroke="rgba(255, 255, 255, 0.28)" strokeWidth="1.5" />
              <line x1="28" y1="6" x2="28" y2="9.5" stroke="rgba(255, 255, 255, 0.5)" strokeWidth="1.5" strokeLinecap="round" />
              <line x1="50" y1="28" x2="46.5" y2="28" stroke="rgba(255, 255, 255, 0.5)" strokeWidth="1.5" strokeLinecap="round" />
              <line x1="28" y1="50" x2="28" y2="46.5" stroke="rgba(255, 255, 255, 0.5)" strokeWidth="1.5" strokeLinecap="round" />
              <line x1="6" y1="28" x2="9.5" y2="28" stroke="rgba(255, 255, 255, 0.5)" strokeWidth="1.5" strokeLinecap="round" />
              <line
                x1="28"
                y1="28"
                x2="28"
                y2="16"
                stroke="#ffffff"
                strokeWidth="2"
                strokeLinecap="round"
                transform={`rotate(${hourAngle} 28 28)`}
              />
              <line
                x1="28"
                y1="28"
                x2="28"
                y2="11.5"
                stroke="rgba(255, 255, 255, 0.9)"
                strokeWidth="1.5"
                strokeLinecap="round"
                transform={`rotate(${minuteAngle} 28 28)`}
              />
              <line
                x1="28"
                y1="31"
                x2="28"
                y2="10.5"
                stroke="#38BDF8"
                strokeWidth="1.1"
                strokeLinecap="round"
                transform={`rotate(${secondAngle} 28 28)`}
              />
              <circle cx="28" cy="28" r="2.2" fill="#ffffff" />
            </svg>

            <div className="video-footer__clock-meta">
              <div className="video-footer__clock-time">
                <span>{time}</span>
                <span className="video-footer__clock-tz">{tz}</span>
              </div>
              <div className="video-footer__clock-place">
                {city} &middot; {note}
              </div>
            </div>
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
          <FooterClocks />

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
