import { useState } from 'react'
import { AnimatePresence, motion } from 'framer-motion'
import type { Greeting, GreetingIcon } from '../../data/greetings'
import { duolingoLabel, useDuolingoStats } from '../../hooks/useDuolingoStats'
import { COLOR, SHADOW } from '../../lib/theme'

const MONO = { fontFamily: "'Fira Code', monospace" }

function InfoIcon() {
  return (
    <svg width="16" height="16" viewBox="0 0 16 16" fill="none" className="shrink-0 text-primary" aria-hidden="true">
      <circle cx="8" cy="8" r="7" stroke="currentColor" strokeWidth="1.5" />
      <path d="M8 7v4" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
      <circle cx="8" cy="5" r="0.75" fill="currentColor" />
    </svg>
  )
}

function IconImage({ icon }: { icon: GreetingIcon }) {
  const link = icon.link
  return (
    <img
      src={icon.src}
      alt=""
      onClick={link ? () => window.open(link, '_blank') : undefined}
      className={`relative -top-0.5 ml-0.5 shrink-0 hover:animate-[shake_0.4s_ease-in-out] ${link ? 'cursor-pointer' : ''}`}
      style={{
        height: icon.height ?? 32,
        width: 'auto',
        pointerEvents: 'auto',
        ...(icon.ml ? { marginLeft: icon.ml } : {}),
      }}
    />
  )
}

function DuolingoIcon({ icon }: { icon: GreetingIcon }) {
  const [hovered, setHovered] = useState(false)
  const stats = useDuolingoStats()
  const label = stats ? duolingoLabel(stats) : null

  return (
    <span className="relative inline-flex" onMouseEnter={() => setHovered(true)} onMouseLeave={() => setHovered(false)}>
      <IconImage icon={icon} />
      <AnimatePresence>
        {hovered && label && (
          <motion.span
            initial={{ opacity: 0, y: 4, x: '-50%' }}
            animate={{ opacity: 1, y: 0, x: '-50%' }}
            exit={{ opacity: 0, y: 4, x: '-50%' }}
            transition={{ duration: 0.18, ease: 'easeOut' }}
            className="pointer-events-none absolute bottom-full left-1/2 z-10 mb-1.5 whitespace-nowrap rounded-lg px-2.5 py-1 text-xs font-medium"
            style={{ background: COLOR.white, color: COLOR.heading, boxShadow: SHADOW.control }}
          >
            {label}
          </motion.span>
        )}
      </AnimatePresence>
    </span>
  )
}

/** Dictionary-style popover breaking the current greeting into words. */
export function LanguageTooltip({ greeting, hoveredWordIndex }: { greeting: Greeting; hoveredWordIndex: number | null }) {
  return (
    <motion.div
      initial={{ opacity: 0, y: -6 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0, y: -6 }}
      transition={{ duration: 0.22, ease: 'easeOut' }}
      className="absolute left-0 top-full z-20 -mt-10"
      style={{
        background: 'rgba(255, 255, 255, 0.78)',
        backdropFilter: 'blur(12px)',
        WebkitBackdropFilter: 'blur(12px)',
        borderRadius: 12,
        border: '1px solid rgba(6, 113, 164, 0.12)',
        boxShadow: '0 8px 24px rgba(6, 113, 164, 0.06)',
      }}
    >
      <div className="whitespace-nowrap px-5 pb-4 pt-2.5">
        <div className="mb-3 flex items-center gap-2">
          <InfoIcon />
          <span className="inline-flex items-center gap-2 text-sm font-medium text-heading" style={MONO}>
            {greeting.subtitle}
            {greeting.icons?.map((icon) =>
              icon.duolingoCourse ? <DuolingoIcon key={icon.src} icon={icon} /> : <IconImage key={icon.src} icon={icon} />,
            )}
          </span>
        </div>

        <div className="flex items-center justify-center text-sm" style={MONO}>
          {greeting.breakdown.map((word, i) => {
            const highlighted = hoveredWordIndex === i
            return (
              <span key={word.phonetic} className="flex items-center transition-colors duration-150">
                {i > 0 && <span className="mx-2.5 select-none text-muted">|</span>}
                <span className={`font-semibold ${highlighted ? 'text-primary' : 'text-heading'}`}>{word.phonetic}</span>
                <span className={`ml-1.5 ${highlighted ? 'text-primary/70' : 'text-muted'}`}>({word.meaning})</span>
              </span>
            )
          })}
        </div>
      </div>
    </motion.div>
  )
}
