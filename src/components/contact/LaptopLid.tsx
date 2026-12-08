import { useState, type RefObject } from 'react'
import { AnimatePresence, motion, useTransform, type MotionValue } from 'framer-motion'
import { Sticker } from './Sticker'
import { stickers } from '../../data/stickers'
import type { useStickerGame } from './useStickerGame'

type Game = ReturnType<typeof useStickerGame>

interface LaptopLidProps {
  lidRef: RefObject<HTMLDivElement | null>
  rotateX: MotionValue<number>
  scale: MotionValue<number>
  isLg: boolean
  /** Lid is upright enough for the stickers to be interactive. */
  open: boolean
  /** Defers the per-sticker alpha scan until the section is near the viewport. */
  visualsReady: boolean
  nextStickerZ: () => number
  game: Game
}

export function LaptopLid({ lidRef, rotateX, scale, isLg, open, visualsReady, nextStickerZ, game }: LaptopLidProps) {
  const [hoverPos, setHoverPos] = useState<{ x: number; y: number } | null>(null)
  // Real-time metallic light sweep, aluminum rim glint, and hinge shadow driven by lid angle.
  const sheenY = useTransform(rotateX, [74, 0], ['-65%', '75%'])
  const sheenOpacity = useTransform(rotateX, [74, 42, 14, 0], [0.18, 0.85, 0.42, 0])
  const rimOpacity = useTransform(rotateX, [74, 24, 0], [0.75, 0.35, 0])
  const shadowScaleX = useTransform(rotateX, [74, 0], [0.84, 1.02])
  const shadowOpacity = useTransform(rotateX, [74, 0], [0.55, 0.22])

  return (
    <div className="relative w-full" style={{ maxWidth: '78rem', transformStyle: 'preserve-3d' }}>
      {/* Dynamic cast shadow anchored beneath the hinge */}
      <motion.div
        aria-hidden="true"
        className="pointer-events-none absolute left-1/2 -bottom-3 h-7 w-[88%] -translate-x-1/2 rounded-full"
        style={{
          background: 'radial-gradient(ellipse at center, rgba(6, 20, 38, 0.65) 0%, rgba(6, 20, 38, 0) 72%)',
          filter: 'blur(10px)',
          scaleX: shadowScaleX,
          opacity: shadowOpacity,
        }}
      />

      <motion.div
        ref={lidRef}
        className="relative w-full"
        style={{ rotateX, scale, transformOrigin: 'center bottom', transformStyle: 'preserve-3d' }}
      >
        <img src="/macbook-lid.svg" alt="MacBook Air Midnight" className="h-auto w-full" />

        {/* Anodized aluminum specular reflection sweep as the lid swings upright */}
        <motion.div
          aria-hidden="true"
          className="pointer-events-none absolute overflow-hidden"
          style={{
            inset: '4.5% 3.5% 5% 3.5%',
            borderRadius: '18px',
            opacity: sheenOpacity,
            zIndex: 45,
          }}
        >
          <motion.div
            className="absolute -inset-x-10 h-[140%]"
            style={{
              y: sheenY,
              background:
                'linear-gradient(120deg, transparent 22%, rgba(255,255,255,0.16) 44%, rgba(186,230,253,0.22) 50%, rgba(255,255,255,0.08) 58%, transparent 76%)',
            }}
          />
        </motion.div>

        {/* Subtle metallic edge highlight along the top lip while tilted */}
        <motion.div
          aria-hidden="true"
          className="pointer-events-none absolute left-[6%] right-[6%] top-[4.4%] h-[2px] rounded-full"
          style={{
            opacity: rimOpacity,
            zIndex: 46,
            background: 'linear-gradient(90deg, transparent 0%, rgba(255,255,255,0.55) 35%, rgba(186,230,253,0.75) 50%, rgba(255,255,255,0.55) 65%, transparent 100%)',
          }}
        />

      {/* Rendered before the stickers so they always stack above it. */}
      <img
        src="/appl.png"
        alt=""
        className="pointer-events-none absolute select-none"
        style={{
          top: '50%',
          left: '50%',
          transform: 'translate(-50%, -50%)',
          height: 71,
          width: 'auto',
          opacity: 0.35,
          filter: 'brightness(0)',
        }}
      />

      {visualsReady && (
        <div
          style={{
            opacity: game.active ? 0 : 1,
            transition: 'opacity 0.5s ease',
            pointerEvents: game.active ? 'none' : 'auto',
          }}
        >
          {stickers.map((sticker) => (
            <Sticker
              key={sticker.src}
              sticker={sticker}
              style={sticker.position(isLg)}
              lidRef={lidRef}
              disabled={!open}
              onDropped={nextStickerZ}
            />
          ))}
        </div>
      )}

      {game.active && (
        <>
          {/* Invisible copies at the true positions, measured for scoring. */}
          {game.rounds.map((sticker, i) => (
            <div
              key={`target-${sticker.src}`}
              ref={(el) => { game.targetRefs.current[i] = el }}
              className="pointer-events-none absolute"
              style={{ ...sticker.style, opacity: 0 }}
            >
              <img src={sticker.src} className="h-auto w-full" alt="" />
            </div>
          ))}

          {!game.finished && (
            <div
              className="absolute z-50"
              style={{ inset: '3%', cursor: game.roundAccuracy === null ? 'crosshair' : 'pointer', borderRadius: 8 }}
              onClick={(e) => {
                if (game.roundAccuracy !== null) {
                  game.nextRound()
                } else {
                  game.placeAt(e)
                }
              }}
              onMouseMove={(e) => {
                const lid = lidRef.current
                if (!lid) return
                const rect = lid.getBoundingClientRect()
                setHoverPos({
                  x: ((e.clientX - rect.left) / rect.width) * 100,
                  y: ((e.clientY - rect.top) / rect.height) * 100,
                })
              }}
              onMouseLeave={() => setHoverPos(null)}
            />
          )}

          {/* Subtle cursor-following ghost of the current sticker before placing */}
          {!game.finished && game.roundAccuracy === null && hoverPos && game.rounds[game.round] && (
            <div
              className="pointer-events-none absolute z-40"
              style={{
                left: `${hoverPos.x}%`,
                top: `${hoverPos.y}%`,
                width: game.rounds[game.round].style.width as string,
                transform: `translate(-50%, -50%)${game.rounds[game.round].rotation ? ` rotate(${game.rounds[game.round].rotation}deg)` : ''}`,
                opacity: 0.42,
                filter: 'drop-shadow(0 4px 10px rgba(6, 113, 164, 0.25))',
              }}
            >
              <img src={game.rounds[game.round].src} className="h-auto w-full" alt="" />
            </div>
          )}

          {/* Scored rounds sit where the player put them, until the reveal. */}
          {game.scores.map((_, i) => {
            if (i === game.round && game.roundAccuracy !== null && !game.finished) return null
            const sticker = game.rounds[i]
            const placement = game.placements[i]
            const spin = sticker.rotation ? ` rotate(${sticker.rotation}deg)` : ''

            if (!game.finished && placement) {
              return (
                <div
                  key={`placed-${sticker.src}`}
                  className="pointer-events-none absolute"
                  style={{
                    left: `${placement.x}%`,
                    top: `${placement.y}%`,
                    width: sticker.style.width as string,
                    transform: `translate(-50%, -50%)${spin}`,
                  }}
                >
                  <img src={sticker.src} className="h-auto w-full" alt="" />
                </div>
              )
            }
            return (
              <div
                key={`placed-${sticker.src}`}
                className="pointer-events-none absolute"
                style={{ ...sticker.style, ...(spin ? { transform: spin.trim() } : {}) }}
              >
                <img src={sticker.src} className="h-auto w-full" alt="" />
              </div>
            )
          })}

          <AnimatePresence>
            {game.roundAccuracy !== null && !game.finished && game.lastClick && (
              <>
                {/* True target ghost outline so you see how close you landed */}
                <motion.div
                  key={`reveal-target-${game.round}`}
                  className="pointer-events-none absolute z-30 rounded-lg"
                  style={{
                    ...game.rounds[game.round].style,
                    transform: game.rounds[game.round].rotation
                      ? `rotate(${game.rounds[game.round].rotation}deg)`
                      : undefined,
                    outline: '2px dashed rgba(56, 189, 248, 0.85)',
                    outlineOffset: 4,
                  }}
                  initial={{ opacity: 0 }}
                  animate={{ opacity: 0.45 }}
                  exit={{ opacity: 0 }}
                  transition={{ duration: 0.2 }}
                >
                  <img src={game.rounds[game.round].src} className="h-auto w-full" alt="" />
                </motion.div>

                <motion.div
                  key={`reveal-guess-${game.round}`}
                  className="pointer-events-none absolute z-40"
                  style={{
                    left: `${game.lastClick.x}%`,
                    top: `${game.lastClick.y}%`,
                    width: game.rounds[game.round].style.width as string,
                    translateX: '-50%',
                    translateY: '-50%',
                  }}
                  initial={{ opacity: 0, scale: 0.5, rotate: game.rounds[game.round].rotation ?? 0 }}
                  animate={{ opacity: 1, scale: 1, rotate: game.rounds[game.round].rotation ?? 0 }}
                  transition={{ duration: 0.25, ease: 'easeOut' }}
                >
                  <img src={game.rounds[game.round].src} className="h-auto w-full" alt="" />
                </motion.div>

                <motion.div
                  key={`reveal-badge-${game.round}`}
                  className="pointer-events-none absolute z-50 rounded-full px-2.5 py-0.5 text-xs font-semibold tabular-nums text-white shadow-md"
                  style={{
                    left: `${game.lastClick.x}%`,
                    top: `${Math.max(8, game.lastClick.y - 9)}%`,
                    translateX: '-50%',
                    translateY: '-50%',
                    background:
                      game.roundAccuracy >= 80
                        ? '#10B981'
                        : game.roundAccuracy >= 50
                          ? '#0671A4'
                          : '#F97316',
                  }}
                  initial={{ opacity: 0, y: 6, scale: 0.85 }}
                  animate={{ opacity: 1, y: 0, scale: 1 }}
                  exit={{ opacity: 0, y: -6 }}
                  transition={{ duration: 0.2 }}
                >
                  {game.roundAccuracy}%
                </motion.div>
              </>
            )}
          </AnimatePresence>
        </>
      )}
      </motion.div>
    </div>
  )
}
