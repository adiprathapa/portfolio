import { createPortal } from 'react-dom'
import { motion } from 'framer-motion'
import type { RefObject } from 'react'
import type { Greeting } from '../../data/greetings'
import { renderSegments } from './useTypewriter'

const LENS_SIZE = 136
const LENS_RADIUS = LENS_SIZE / 2
const MAGNIFY = 1.45

interface MagnifierLensProps {
  headingRef: RefObject<HTMLElement | null>
  cursor: { x: number; y: number }
  text: string
  greeting: Greeting
}

/**
 * Circular loupe that follows the cursor over the hero heading. It renders a
 * scaled clone of the heading positioned so the point under the cursor stays
 * put, which reads as magnification.
 */
export function MagnifierLens({ headingRef, cursor, text, greeting }: MagnifierLensProps) {
  // Measured during render on purpose: the lens follows the cursor frame by
  // frame, so a layout-effect read would always be one frame behind.
  // eslint-disable-next-line react-hooks/refs
  const headingRect = headingRef.current?.getBoundingClientRect()
  if (!headingRect) return null

  const left = cursor.x - LENS_RADIUS
  const top = cursor.y - LENS_RADIUS

  return createPortal(
    <motion.div
      initial={{ opacity: 0, scale: 0.85 }}
      animate={{ opacity: 1, scale: 1 }}
      exit={{ opacity: 0, scale: 0.85 }}
      transition={{ duration: 0.14, ease: 'easeOut' }}
      style={{
        position: 'fixed',
        left,
        top,
        width: LENS_SIZE,
        height: LENS_SIZE,
        borderRadius: '50%',
        border: '1.5px solid rgba(6, 113, 164, 0.22)',
        boxShadow: '0 10px 30px rgba(6, 113, 164, 0.12), inset 0 1px 12px rgba(255, 255, 255, 0.75)',
        background: 'radial-gradient(circle at 32% 28%, #f8fcff 0%, #e7f4fc 60%, #dbedf9 100%)',
        overflow: 'hidden',
        pointerEvents: 'none',
        zIndex: 50,
      }}
    >
      <div
        aria-hidden
        className="absolute whitespace-nowrap font-heading font-bold tracking-tight text-heading"
        style={{
          left: headingRect.left - left,
          top: headingRect.top - top,
          transform: `scale(${MAGNIFY})`,
          transformOrigin: `${cursor.x - headingRect.left}px ${cursor.y - headingRect.top}px`,
          lineHeight: 1.3,
          fontSize: 'clamp(2rem, 5vw, 4.5rem)',
        }}
      >
        <span className="text-primary">
          {renderSegments(text, greeting.segments)}
          <span className="ml-0.5 text-primary/60">|</span>
        </span>
      </div>
    </motion.div>,
    document.body,
  )
}
