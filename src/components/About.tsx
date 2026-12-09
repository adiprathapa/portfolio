import { useCallback, useEffect, useMemo, useRef, useState, type MouseEvent, type ReactNode } from 'react'
import { motion } from 'framer-motion'
import { GradientText } from './ui/gradient-text'
import { ThrowableCard } from './about/ThrowableCard'
import { throwMessage } from './about/throwMessages'
import { photoCards } from '../data/aboutCards'
import { SITE } from '../data/site'
import { heroChild, heroStagger, staggerContainer } from '../lib/animations'
import { onIdle, warmImages } from '../lib/warmImages'
import { warmDocument } from '../lib/prefetch'
import { scrollToSection } from '../lib/scrollToSection'
import { announceHomeSectionNavigation } from '../lib/homeSectionNavigation'
import { openEducation } from '../lib/openEducation'
import { recordArcadeScore } from '../lib/arcadeScores'
import { PRIMARY, TEXT } from '../lib/theme'
import { useInView } from '../hooks/useInView'

const warmAnimePage = () => warmDocument(SITE.anime)
const warmSupportPage = () => warmDocument(SITE.support)

const HIDDEN_LINK =
  'inline-block cursor-pointer rounded-sm transition-colors duration-200 hover:animate-[shake_0.4s_ease-in-out] hover:text-primary focus-visible:text-primary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary motion-reduce:hover:animate-none'

function goToOpenSource(e: MouseEvent<HTMLAnchorElement>) {
  e.preventDefault()
  announceHomeSectionNavigation('#open-source')
  scrollToSection('#open-source')
}

function goToEducation(id: 'cornell' | 'highschool') {
  return (e: MouseEvent<HTMLAnchorElement>) => {
    e.preventDefault()
    openEducation(id)
    announceHomeSectionNavigation('#education')
    requestAnimationFrame(() => requestAnimationFrame(() => scrollToSection('#education')))
  }
}

function DragHintIcon() {
  return (
    <svg className="size-3 lg:size-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M18 11V6a2 2 0 0 0-2-2a2 2 0 0 0-2 2v0" />
      <path d="M14 10V4a2 2 0 0 0-2-2a2 2 0 0 0-2 2v2" />
      <path d="M10 10.5V6a2 2 0 0 0-2-2a2 2 0 0 0-2 2v8" />
      <path d="M18 8a2 2 0 1 1 4 0v6a8 8 0 0 1-8 8h-2c-2.8 0-4.5-.9-5.9-2.4L3.3 16.8a2 2 0 0 1 3-2.6L8 16" />
    </svg>
  )
}

export function About() {
  // order[0] is the top of the stack; a thrown card moves to the end.
  const [order, setOrder] = useState(() => photoCards.map((_, i) => i))
  const orderRef = useRef(order)
  useEffect(() => { orderRef.current = order }, [order])

  const cardActions = useRef(new Map<string, { fling: () => Promise<void>; nudge: () => Promise<void> }>())
  const cycling = useRef(false)

  const [hasGrabbed, setHasGrabbed] = useState(false)
  const [lastThrow, setLastThrow] = useState<{ speed: number; message: string } | null>(null)
  const [idleReady, setIdleReady] = useState(false)
  const [loadedImages, setLoadedImages] = useState<Record<string, boolean>>({})
  const sectionRef = useRef<HTMLElement>(null)

  const marqueeActive = useInView(sectionRef, { threshold: 0.3 })
  const scrolledIntoView = useInView(sectionRef, { once: true, rootMargin: '320px 0px', threshold: 0.1 })
  const mediaActive = scrolledIntoView || idleReady

  // Load the top two visible cards directly (no requestIdleCallback gate, which
  // can starve while the hero WebGL gradient animates) so jumping to #about
  // never shows a blank blue stack.
  useEffect(() => {
    let cancelled = false
    for (const card of photoCards.slice(0, 2)) {
      const img = new Image()
      const settle = () => {
        if (!cancelled) setLoadedImages((prev) => ({ ...prev, [card.id]: true }))
      }
      img.onload = settle
      img.onerror = settle
      img.src = card.image
      if (img.complete) settle()
    }
    return () => { cancelled = true }
  }, [])

  useEffect(() => {
    if (scrolledIntoView) return
    return onIdle(() => setIdleReady(true), 700, { timeout: 1200 })
  }, [scrolledIntoView])

  useEffect(() => {
    if (!mediaActive) return
    return warmImages(
      photoCards.slice(2).map((c) => c.image),
      {
        gapMs: 80,
        onSettled: (src) => {
          const card = photoCards.find((c) => c.image === src)
          if (card) setLoadedImages((prev) => ({ ...prev, [card.id]: true }))
        },
      },
    )
  }, [mediaActive])

  const handleGrab = useCallback(() => setHasGrabbed(true), [])

  const handleGone = useCallback((id: string) => {
    setOrder((prev) => {
      const idx = photoCards.findIndex((c) => c.id === id)
      return [...prev.filter((i) => i !== idx), idx]
    })
  }, [])

  const handleThrowSpeed = useCallback((speed: number) => {
    setLastThrow({ speed, message: throwMessage(speed) })
    recordArcadeScore('throw', Math.round(speed))
  }, [])

  const registerActions = useCallback(
    (id: string, actions: { fling: () => Promise<void>; nudge: () => Promise<void> } | null) => {
      if (actions) cardActions.current.set(id, actions)
      else cardActions.current.delete(id)
    },
    [],
  )

  const bringCardToTop = useCallback(async (targetIds: readonly string[]) => {
    if (cycling.current) return
    const current = orderRef.current
    const topId = photoCards[current[0]]?.id
    const wantNext = targetIds.includes(topId) && targetIds.length > 1
    const targetIdx = current.findIndex((cardIndex, pos) => {
      const id = photoCards[cardIndex]?.id
      if (!targetIds.includes(id)) return false
      return wantNext ? pos > 0 : true
    })

    if (targetIdx === 0 && topId) {
      cycling.current = true
      try {
        await cardActions.current.get(topId)?.nudge()
      } finally {
        cycling.current = false
      }
      return
    }
    if (targetIdx < 0) return

    cycling.current = true
    setHasGrabbed(true)
    const idsToThrow = current.slice(0, targetIdx).map((cardIndex) => photoCards[cardIndex].id)
    try {
      for (let i = 0; i < idsToThrow.length; i++) {
        const fn = cardActions.current.get(idsToThrow[i])?.fling
        if (!fn) continue
        const p = fn()
        if (i < idsToThrow.length - 1) {
          await new Promise((r) => window.setTimeout(r, 110))
        } else {
          await p
        }
      }
    } finally {
      cycling.current = false
    }
  }, [])

  const paragraphs: ReactNode[] = useMemo(
    () => [
      <>
        I'm a Computer Science student at{' '}
        <a href="#education" onClick={goToEducation('cornell')} className={HIDDEN_LINK}>
          Cornell
        </a>{' '}
        minoring in AI, originally from{' '}
        <a href="#education" onClick={goToEducation('highschool')} className={HIDDEN_LINK}>
          Nebraska
        </a>
        . I am really interested in building and working with full stack web apps and experimenting with ML models.
      </>,
      <>
        Lately I've been spending most of my time on AI agents, evals, and ML research. I still enjoy web3, stablecoins, and IPFS, and the idea of programmable money is something I keep coming back to. I'm always looking for ways to connect what I'm learning in AI with applications outside the classroom, in{' '}
        <button type="button" onClick={() => bringCardToTop(['card-1'])} className={HIDDEN_LINK}>
          clubs
        </button>
        ,{' '}
        <button type="button" onClick={() => bringCardToTop(['card-2'])} className={HIDDEN_LINK}>
          hackathons
        </button>
        , and through{' '}
        <a href="#open-source" onClick={goToOpenSource} className={HIDDEN_LINK}>
          open source work
        </a>
        .
      </>,
      <>
        Outside of code, I'm an{' '}
        <button type="button" onClick={() => bringCardToTop(['card-4', 'card-5'])} className={HIDDEN_LINK}>
          Eagle Scout
        </button>{' '}
        who still loves getting outdoors, camping,{' '}
        <button type="button" onClick={() => bringCardToTop(['card-6'])} className={HIDDEN_LINK}>
          hiking
        </button>
        , that kind of thing. When I'm not on a trail, you'll probably find me gaming, tinkering with some new tech, grabbing a{' '}
        <a href={SITE.support} onMouseEnter={warmSupportPage} onFocus={warmSupportPage} onTouchStart={warmSupportPage} className={HIDDEN_LINK}>
          sweet treat or drink
        </a>
        , or catching up on{' '}
        <a
          href={SITE.anime}
          onMouseEnter={warmAnimePage}
          onFocus={warmAnimePage}
          onTouchStart={warmAnimePage}
          className={HIDDEN_LINK}
        >
          anime
        </a>{' '}
        and other shows.
      </>,
    ],
    [bringCardToTop],
  )

  return (
    <section
      ref={sectionRef}
      id="about"
      className="relative flex min-h-full scroll-mt-20 flex-col items-center overflow-visible px-6 pb-[clamp(6rem,14dvh,9rem)] pt-[clamp(1.5rem,4dvh,2.5rem)] lg:h-full lg:flex-row lg:py-0"
      style={{ background: 'var(--color-surface, #EFF3F8)' }}
    >
      <motion.div
        className="mx-auto grid w-full max-w-7xl items-center gap-8 lg:grid-cols-2 lg:gap-12"
        variants={heroStagger}
        initial="hidden"
        animate={marqueeActive ? 'visible' : 'hidden'}
      >
        <motion.div variants={heroChild}>
          <motion.div className="lg:-mt-[16px]" variants={staggerContainer}>
            <motion.div variants={heroChild}>
              <GradientText as="h2" className="mb-1 font-normal" style={{ fontSize: TEXT.h2 }}>
                About me
              </GradientText>
            </motion.div>
            {paragraphs.map((paragraph, i) => (
              <motion.p
                key={i}
                variants={heroChild}
                className={`leading-relaxed text-black ${i < paragraphs.length - 1 ? 'mb-4' : ''}`}
                style={{ fontSize: TEXT.body }}
              >
                {paragraph}
              </motion.p>
            ))}
          </motion.div>
        </motion.div>

        <motion.div
          variants={heroChild}
          className="mb-[clamp(4rem,10dvh,6rem)] mt-[clamp(2.5rem,8dvh,5rem)] flex flex-col items-center justify-center lg:-mt-[2vh] lg:mb-0 lg:ml-[6vw] lg:mt-0"
        >
          <div className="relative aspect-[20/21] w-[min(calc(100vw-var(--mobile-card-inset)),400px)] lg:w-[400px]">
            {photoCards.map((card, i) => (
              <ThrowableCard
                key={card.id}
                card={card}
                zIndex={photoCards.length - order.indexOf(i)}
                imageLoaded={!!loadedImages[card.id]}
                onGone={handleGone}
                onGrab={handleGrab}
                onThrowSpeed={handleThrowSpeed}
                registerActions={registerActions}
              />
            ))}
          </div>
          <motion.p
            className="mt-4 flex select-none items-center gap-2 text-[10px] lg:mt-6 lg:text-sm"
            style={{ color: PRIMARY.a75 }}
            animate={lastThrow ? { opacity: 1, x: 0 } : hasGrabbed ? { opacity: 0 } : { x: [0, 6, -6, 0] }}
            transition={
              lastThrow || hasGrabbed
                ? { duration: 0.2 }
                : { duration: 2, repeat: Infinity, repeatDelay: 3, ease: 'easeInOut' }
            }
          >
            <DragHintIcon />
            {lastThrow ? (
              <>
                <span>{`${lastThrow.message}, ${lastThrow.speed.toLocaleString()} px/s`}</span>
                <a
                  href={`${SITE.arcade}?game=throw`}
                  className="underline decoration-[#0671A4]/40 underline-offset-2 transition-opacity hover:opacity-75"
                >
                  Arcade
                </a>
              </>
            ) : (
              'Drag to throw'
            )}
          </motion.p>
        </motion.div>
      </motion.div>
    </section>
  )
}
