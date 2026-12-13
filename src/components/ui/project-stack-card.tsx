import { memo, useState, useRef, useEffect, useLayoutEffect, type CSSProperties, Fragment } from 'react'
import { liveLink, projectPath, repoLink, type Project } from '../../data/projects'
import { posthog } from '../../lib/analytics'
import { warmDocument } from '../../lib/prefetch'
import { ArrowIcon } from './icons'
import { ProjectLogo } from './project-logo'
import { TechPill } from './tech-pill'

// Split text into word spans tagged for the Capoo game. Only ~2 of every 3 words
// become actual platforms — the rest are rendered as invisible gaps so the level
// reads like a real platformer with jumps between platforms.
function renderWordSpans(text: string | undefined, gameKey: string) {
  if (!text) return null
  const parts = text.split(/(\s+)/)
  let wordIdx = 0
  return parts.map((part, i) => {
    if (part.length === 0) return null
    if (/^\s+$/.test(part)) return <Fragment key={i}>{part}</Fragment>
    const idx = wordIdx++
    // Gap pattern: every 3rd word is rendered as a non-platform gap
    const isGap = idx % 3 === 2
    if (isGap) {
      return (
        <span key={i} className="game-gap">
          {part}
        </span>
      )
    }
    return (
      <span key={i} data-game-word={gameKey} className="game-word">
        {part}
      </span>
    )
  })
}

const BUTTON_CLASS = 'relative inline-flex shrink-0 whitespace-nowrap cursor-pointer items-center justify-center overflow-hidden rounded-xl text-center font-medium px-2.5 py-1.5 text-[12px] sm:px-3 sm:text-[13px] lg:px-5 lg:py-2.5 lg:text-base'

interface ProjectStackCardProps {
  project: Project
  /** 1-based position in the homepage stack, for analytics. */
  position: number
  cardHeight?: string
  enableBackground?: boolean
  interactive?: boolean
}

export const ProjectStackCard = memo(function ProjectStackCard({
  project,
  position,
  cardHeight = 'var(--project-card-h)',
  enableBackground = true,
  interactive = true,
}: ProjectStackCardProps) {
  const [cardHovered, setCardHovered] = useState(false)
  const [viewHovered, setViewHovered] = useState(false)
  const innerRef = useRef<HTMLDivElement>(null)
  const rectRef = useRef<DOMRect | null>(null)
  const pointerRef = useRef<{ x: number; y: number } | null>(null)
  const tiltRafRef = useRef<number | null>(null)
  const leftColRef = useRef<HTMLDivElement>(null)
  const contentRef = useRef<HTMLDivElement>(null)
  const [contentScale, setContentScale] = useState(1)

  const description = project.cardDescription ?? project.summary
  const repo = repoLink(project)
  const live = liveLink(project)
  const showLive = Boolean(live && live.href !== repo?.href)
  const detailHref = projectPath(project.slug)

  const isAutoHeight = cardHeight === 'auto'

  useLayoutEffect(() => {
    if (isAutoHeight) {
      setContentScale(1)
      return
    }
    const lc = leftColRef.current
    const ct = contentRef.current
    if (!lc || !ct) return
    const update = () => {
      const cs = getComputedStyle(lc)
      const padTop = parseFloat(cs.paddingTop) || 0
      const padBottom = parseFloat(cs.paddingBottom) || 0
      const availH = lc.clientHeight - padTop - padBottom
      const naturalH = ct.scrollHeight
      if (availH <= 0 || naturalH <= 0) { setContentScale(1); return }
      // Clamp to a 0.78 floor so narrow phones (320px) still fit the action
      // row inside the fixed-height card without shrinking desktop cards.
      setContentScale(Math.max(0.78, Math.min(1, availH / naturalH)))
    }
    update()
    const ro = new ResizeObserver(update)
    ro.observe(lc)
    window.addEventListener('resize', update)
    return () => {
      ro.disconnect()
      window.removeEventListener('resize', update)
    }
  }, [description, isAutoHeight, project.tagline, project.tech])

  const handleMouseMove = (e: React.MouseEvent) => {
    if (!interactive || !innerRef.current) return
    if (!rectRef.current) {
      rectRef.current = innerRef.current.getBoundingClientRect()
    }
    pointerRef.current = { x: e.clientX, y: e.clientY }

    if (tiltRafRef.current !== null) return
    tiltRafRef.current = requestAnimationFrame(() => {
      tiltRafRef.current = null
      if (!innerRef.current || !rectRef.current || !pointerRef.current) return
      const rect = rectRef.current
      const x = (pointerRef.current.x - rect.left) / rect.width - 0.5
      const y = (pointerRef.current.y - rect.top) / rect.height - 0.5
      innerRef.current.style.transform = `rotateX(${y * -3}deg) rotateY(${x * 3}deg) translateY(-4px)`
    })
  }

  const handleMouseLeave = () => {
    setCardHovered(false)
    rectRef.current = null
    if (tiltRafRef.current !== null) {
      cancelAnimationFrame(tiltRafRef.current)
      tiltRafRef.current = null
    }
    if (innerRef.current) {
      innerRef.current.style.transition = 'transform 0.4s ease'
      innerRef.current.style.transform = 'rotateX(0deg) rotateY(0deg) translateY(0px)'
    }
  }

  useEffect(() => {
    return () => {
      if (tiltRafRef.current !== null) {
        cancelAnimationFrame(tiltRafRef.current)
      }
    }
  }, [])

  return (
    <div
      className={isAutoHeight ? 'h-auto' : 'h-[var(--flip-safari-card-h)]'}
      style={{
        perspective: interactive ? '1200px' : undefined,
        position: 'relative',
        width: '100%',
        contain: 'layout style',
        ...(isAutoHeight ? {} : { '--flip-safari-card-h': cardHeight }),
      } as CSSProperties}
      onMouseEnter={interactive ? () => {
        if (innerRef.current) {
          setCardHovered(true)
          rectRef.current = innerRef.current.getBoundingClientRect()
          innerRef.current.style.transition = 'transform 0.1s ease-out'
        }
      } : undefined}
      onMouseLeave={interactive ? handleMouseLeave : undefined}
      onMouseMove={interactive ? handleMouseMove : undefined}
    >
      <div
        ref={innerRef}
        className={isAutoHeight ? 'relative w-full' : 'relative w-full h-full'}
        style={interactive ? {
          transform: 'rotateX(0deg) rotateY(0deg) translateY(0px)',
          willChange: cardHovered ? 'transform' : 'auto',
        } : undefined}
      >
        <div
          style={{
            borderRadius: '12px',
            border: '1.5px solid rgba(6, 113, 164, 0.3)',
            backgroundColor: '#F4F4F4',
            boxShadow: cardHovered
              ? '0 16px 48px rgba(6, 113, 164, 0.1), 0 4px 12px rgba(0, 0, 0, 0.04)'
              : '0 4px 12px rgba(0, 0, 0, 0.04)',
            transition: interactive ? 'box-shadow 0.3s ease' : undefined,
            position: isAutoHeight ? 'relative' : 'absolute',
            ...(isAutoHeight ? {} : { inset: 0 }),
            display: 'flex',
            overflow: 'hidden',
          }}
        >
          {/* Hover glare (desktop only) */}
          {interactive && (
            <div
              className="pointer-events-none absolute inset-0 z-10"
              style={{
                opacity: cardHovered ? 0.06 : 0,
                background: 'linear-gradient(105deg, transparent 40%, rgba(255,255,255,0.8) 50%, transparent 60%)',
                transition: 'opacity 0.3s ease',
              }}
            />
          )}
          {/* Left column — text content */}
          <div ref={leftColRef} data-card-leftcol className="flex flex-col justify-center gap-4 lg:gap-0 px-4 py-6 lg:px-10 lg:py-8" style={{ flex: 1, minWidth: 0, overflow: 'hidden' }}>
            <div
              ref={contentRef}
              className="card-content-wrapper contents lg:flex lg:flex-col"
              style={contentScale < 1 ? {
                transform: `scale(${contentScale})`,
                transformOrigin: 'top center',
              } : undefined}
            >
            <div>
            <h3
              className="font-normal font-heading text-left text-[16px] lg:text-[clamp(1.5rem,1vw+1rem,1.875rem)] text-[#0671A4] lg:gradient-text"
              style={{ lineHeight: 1.16 }}
            >
              {project.tagline || project.title}
            </h3>
            <p
              className="mt-2 text-[13px] leading-[1.3] lg:leading-relaxed text-left text-heading lg:text-[clamp(1rem,0.5vw+0.75rem,1.25rem)]"
            >
              {renderWordSpans(description, project.slug)}
              {/* Flag landing pad + checkpoint flag — only shown during game mode.
                  The landing pad is a wider platform that lives right under the
                  flag so Capoo always has something to stand on to reach it. */}
              {' '}
              <span className="flag-cluster" style={{ display: 'none', whiteSpace: 'nowrap', position: 'relative' }}>
                <span
                  data-game-word={project.slug}
                  className="game-word flag-landing-pad"
                  aria-hidden="true"
                >
                  GOAL
                </span>
                <span
                  data-card-flag={project.slug}
                  className="card-flag"
                  aria-hidden="true"
                >
                  ⚑
                </span>
              </span>
            </p>
            </div>

            <div className="flex flex-col gap-3 sm:gap-4 lg:justify-start lg:flex-none lg:gap-0">
            {project.tech.length > 0 && (
              <div className="flex flex-wrap gap-1 lg:gap-2 lg:mt-2">
                {project.tech.map((tech) => (
                  <TechPill key={tech}>{tech}</TechPill>
                ))}
              </div>
            )}

            <div className="flex flex-nowrap justify-start gap-1.5 sm:gap-2.5 lg:mt-[18px] items-center">
              {repo && (
                <a
                  href={repo.href}
                  target="_blank"
                  rel="noopener noreferrer"
                  className={BUTTON_CLASS}
                  style={{
                    backgroundColor: 'transparent',
                    color: '#0671A4',
                    border: '2px solid rgba(6, 113, 164, 0.3)',
                    transition: 'background-color 0.3s, border-color 0.3s',
                  }}
                  onMouseEnter={(e) => {
                    e.currentTarget.style.backgroundColor = 'rgba(6, 113, 164, 0.06)'
                    e.currentTarget.style.borderColor = '#0671A4'
                  }}
                  onMouseLeave={(e) => {
                    e.currentTarget.style.backgroundColor = 'transparent'
                    e.currentTarget.style.borderColor = 'rgba(6, 113, 164, 0.3)'
                  }}
                  onClick={() => posthog?.capture('project_repo_opened', { project_name: project.title, slug: project.slug, url: repo.href })}
                >
                  <span className="inline-flex items-center gap-1.5">
                    {repo.kind === 'repo' && (
                      <svg width="13" height="13" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
                        <path d="M12 0C5.37 0 0 5.37 0 12c0 5.31 3.435 9.795 8.205 11.385.6.105.825-.255.825-.57 0-.285-.015-1.23-.015-2.235-3.015.555-3.795-.735-4.035-1.41-.135-.345-.72-1.41-1.23-1.695-.42-.225-1.02-.78-.015-.795.945-.015 1.62.87 1.845 1.23 1.08 1.815 2.805 1.305 3.495.99.105-.78.42-1.305.765-1.605-2.67-.3-5.46-1.335-5.46-5.925 0-1.305.465-2.385 1.23-3.225-.12-.3-.54-1.53.12-3.18 0 0 1.005-.315 3.3 1.23.96-.27 1.98-.405 3-.405s2.04.135 3 .405c2.295-1.56 3.3-1.23 3.3-1.23.66 1.65.24 2.88.12 3.18.765.84 1.23 1.905 1.23 3.225 0 4.605-2.805 5.625-5.475 5.925.435.375.81 1.095.81 2.22 0 1.605-.015 2.895-.015 3.3 0 .315.225.69.825.57A12.02 12.02 0 0024 12c0-6.63-5.37-12-12-12z"/>
                      </svg>
                    )}
                    <span>
                      {repo.kind === 'repo' ? (
                        <>
                          <span className="sm:hidden">Repo</span>
                          <span className="hidden sm:inline">Repository</span>
                        </>
                      ) : (
                        <>
                          <span className="sm:hidden">Site</span>
                          <span className="hidden sm:inline">Visit site</span>
                        </>
                      )}
                    </span>
                  </span>
                </a>
              )}
              {showLive && live && (
                <a
                  href={live.href}
                  target="_blank"
                  rel="noopener noreferrer"
                  className={`group ${BUTTON_CLASS}`}
                  style={{
                    backgroundColor: 'transparent',
                    color: '#0671A4',
                    border: '2px solid rgba(6, 113, 164, 0.3)',
                    transition: 'background-color 0.3s, border-color 0.3s',
                  }}
                  onMouseEnter={(e) => {
                    e.currentTarget.style.backgroundColor = 'rgba(6, 113, 164, 0.06)'
                    e.currentTarget.style.borderColor = '#0671A4'
                  }}
                  onMouseLeave={(e) => {
                    e.currentTarget.style.backgroundColor = 'transparent'
                    e.currentTarget.style.borderColor = 'rgba(6, 113, 164, 0.3)'
                  }}
                  onClick={() => posthog?.capture('project_live_opened', { project_name: project.title, slug: project.slug, url: live.href })}
                >
                  <span className="inline-flex items-center gap-1.5">
                    <span>
                      <span className="sm:hidden">Live</span>
                      <span className="hidden sm:inline">Live demo</span>
                    </span>
                    <ArrowIcon size={13} />
                  </span>
                </a>
              )}
              <a
                href={detailHref}
                className={BUTTON_CLASS}
                style={{
                  backgroundColor: '#0671A4',
                  color: '#FFFFFF',
                  border: '2px solid transparent',
                  boxShadow: '0 2px 8px rgba(6, 113, 164, 0.12)',
                  transition: 'background-color 0.3s, color 0.3s, border-color 0.3s',
                }}
                onMouseEnter={(e) => {
                  warmDocument(detailHref)
                  setViewHovered(true)
                  e.currentTarget.style.backgroundColor = '#055a84'
                }}
                onFocus={() => warmDocument(detailHref)}
                onTouchStart={() => warmDocument(detailHref)}
                onMouseLeave={(e) => {
                  setViewHovered(false)
                  e.currentTarget.style.backgroundColor = '#0671A4'
                }}
                onClick={() => posthog?.capture('project_card_opened', { slug: project.slug, source: 'home_stack', position })}
              >
                <span className="inline-flex items-center gap-1.5">
                  <span>
                    <span className="sm:hidden">Details</span>
                    <span className="hidden sm:inline">View project</span>
                  </span>
                  <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                    {viewHovered ? (
                      <>
                        <path d="M5 12h14" />
                        <path d="M12 5l7 7-7 7" />
                      </>
                    ) : (
                      <path d="M8 5l7 7-7 7" />
                    )}
                  </svg>
                </span>
              </a>
            </div>
            </div>
            </div>
          </div>

          {/* Right column — branded color block with logo (hidden on mobile) */}
          <div
            className="relative hidden lg:flex items-center justify-center overflow-hidden"
            style={{
              width: '42%',
              maxWidth: 530,
              flexShrink: 0,
              borderRadius: '0 12px 12px 0',
              backgroundColor: project.brand.color,
            }}
          >
            {enableBackground && project.brand.bgImage && (
              <>
                <img
                  src={project.brand.bgImage}
                  alt=""
                  className="absolute inset-0 w-full h-full object-cover"
                  style={{ objectPosition: project.brand.bgPosition }}
                  loading="lazy"
                  decoding="async"
                />
                <div
                  className="absolute inset-0"
                  style={{
                    background: `linear-gradient(180deg, ${project.brand.color}73 0%, ${project.brand.color}D9 55%, ${project.brand.color}FF 100%)`,
                  }}
                />
              </>
            )}
            <div
              className="relative"
              style={{
                transform: cardHovered ? 'scale(1.08)' : 'scale(1)',
                transition: 'transform 0.4s ease',
                isolation: 'auto',
                mixBlendMode: project.logo?.blend ?? 'screen',
              }}
            >
              <ProjectLogo project={project} variant="card" />
            </div>
          </div>
        </div>
      </div>
    </div>
  )
})
