import { useState } from 'react'
import { motion, useReducedMotion } from 'framer-motion'
import { Section } from './ui/section'
import { GradientText } from './ui/gradient-text'
import { ArrowIcon } from './ui/icons'
import { contributions } from '../data/openSource'
import { COLOR, PRIMARY, SURFACE, TEXT } from '../lib/theme'

const BRANCH_META: Record<string, { sha: string; branch: string }> = {
  kiwix: { sha: '7f4a21c', branch: 'feat/dark-mode-i18n' },
  kubeflow: { sha: 'c91e08b', branch: 'fix/spark-mpi-env' },
  jenkins: { sha: '3d8b64a', branch: 'feat/custom-uc-url' },
  ccextractor: { sha: 'e52c90d', branch: 'test/ccsync-ui' },
}

export function OpenSource() {
  const reduceMotion = useReducedMotion()
  const [activeId, setActiveId] = useState<string | null>(null)
  const [mergedIds, setMergedIds] = useState<Record<string, boolean>>({})

  const toggleMerge = (id: string) => {
    setMergedIds((prev) => ({ ...prev, [id]: !prev[id] }))
  }

  return (
    <Section
      id="open-source"
      className="open-source-section relative"
      style={{
        background: SURFACE.page,
        paddingTop: 'clamp(2.5rem, 6vh, 5rem)',
        paddingBottom: 'clamp(7rem, 14vh, 11rem)',
      }}
    >
      <div className="mx-auto max-w-3xl text-center">
        <GradientText as="h2" className="font-normal" style={{ fontSize: TEXT.h2 }}>
          Open Source Contributions
        </GradientText>
      </div>

      {/* Interactive desktop git-branch merge rail aligned with the 4 repo columns */}
      <div className="relative mt-12 hidden lg:block" aria-hidden="true">
        <svg viewBox="0 0 1200 64" className="h-16 w-full overflow-visible" fill="none">
          {/* Main trunk line */}
          <line
            x1="40"
            y1="44"
            x2="1160"
            y2="44"
            stroke={PRIMARY.a20}
            strokeWidth="2"
            strokeLinecap="round"
          />

          {contributions.map((item, idx) => {
            const cx = 140 + idx * 306
            const isActive = activeId === item.id
            const isMerged = !!mergedIds[item.id]
            const lit = isActive || isMerged
            const branchPath = `M ${cx - 88} 44 C ${cx - 56} 44, ${cx - 54} 14, ${cx - 20} 14 L ${cx + 20} 14 C ${cx + 54} 14, ${cx + 56} 44, ${cx + 88} 44`

            return (
              <g key={item.id}>
                {/* Subtle resting feature branch */}
                <path
                  d={branchPath}
                  stroke={PRIMARY.a15}
                  strokeWidth="2"
                  strokeLinecap="round"
                />

                {/* Animated active/merged branch trace */}
                <motion.path
                  d={branchPath}
                  stroke={isMerged ? '#0d9488' : COLOR.primary}
                  strokeWidth="2.4"
                  strokeLinecap="round"
                  initial={false}
                  animate={{
                    pathLength: lit ? 1 : 0,
                    opacity: lit ? 1 : 0,
                  }}
                  transition={{
                    duration: reduceMotion ? 0 : 0.45,
                    ease: [0.22, 1, 0.36, 1],
                  }}
                />

                {/* Feature commit node */}
                <motion.circle
                  cx={cx}
                  cy={14}
                  r={lit ? 5.5 : 4}
                  fill={isMerged ? '#0d9488' : lit ? COLOR.primary : SURFACE.page}
                  stroke={isMerged ? '#0d9488' : COLOR.primary}
                  strokeWidth="2"
                  animate={{ scale: isActive && !reduceMotion ? 1.2 : 1 }}
                  transition={{ type: 'spring', stiffness: 400, damping: 22 }}
                />

                {/* Merge commit node on main */}
                <motion.circle
                  cx={cx + 88}
                  cy={44}
                  r={lit ? 5 : 3.5}
                  fill={isMerged ? '#0d9488' : lit ? COLOR.accent : SURFACE.page}
                  stroke={isMerged ? '#0d9488' : lit ? COLOR.primary : PRIMARY.a30}
                  strokeWidth="2"
                />
              </g>
            )
          })}
        </svg>
      </div>

      <div className="mt-10 grid grid-cols-1 gap-12 md:grid-cols-2 lg:mt-4 lg:grid-cols-4 lg:gap-12">
        {contributions.map((item) => {
          const isActive = activeId === item.id
          const isMerged = !!mergedIds[item.id]
          const meta = BRANCH_META[item.id] ?? { sha: 'main', branch: item.id }

          return (
            <div
              key={item.id}
              className="group/oss flex flex-col"
              onMouseEnter={() => setActiveId(item.id)}
              onMouseLeave={() => setActiveId((prev) => (prev === item.id ? null : prev))}
              onFocus={() => setActiveId(item.id)}
              onBlur={() => setActiveId((prev) => (prev === item.id ? null : prev))}
            >
              <div className="flex items-center justify-between gap-3">
                <motion.button
                  type="button"
                  onClick={() => toggleMerge(item.id)}
                  title={isMerged ? 'Reset branch preview' : `Merge ${meta.branch}`}
                  aria-label={`Toggle merge preview for ${item.name}`}
                  className="relative flex h-12 w-12 items-center justify-center rounded-xl transition-transform focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[#0671A4]"
                  whileHover={reduceMotion ? undefined : { y: -2, scale: 1.06 }}
                  whileTap={reduceMotion ? undefined : { scale: 0.94 }}
                >
                  <img
                    src={item.logoSrc}
                    alt={item.name}
                    width={48}
                    height={48}
                    loading="lazy"
                    decoding="async"
                    className="h-12 w-12 object-contain transition-[filter,opacity] duration-300"
                    style={{
                      filter: isActive || isMerged ? 'none' : item.logoFilter,
                      opacity: isActive || isMerged ? 1 : 0.85,
                      mixBlendMode: 'multiply',
                    }}
                  />
                </motion.button>

                <button
                  type="button"
                  onClick={() => toggleMerge(item.id)}
                  className="inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 font-mono text-[11px] transition-all duration-200"
                  style={{
                    color: isMerged ? '#0f766e' : isActive ? COLOR.primary : COLOR.muted,
                    backgroundColor: isMerged
                      ? 'rgba(13, 148, 136, 0.1)'
                      : isActive
                        ? PRIMARY.a08
                        : 'transparent',
                    opacity: isActive || isMerged ? 1 : 0.65,
                  }}
                >
                  <span
                    className="h-1.5 w-1.5 rounded-full transition-colors"
                    style={{ backgroundColor: isMerged ? '#0d9488' : COLOR.primary }}
                  />
                  <span>{isMerged ? `merged · ${meta.sha}` : meta.sha}</span>
                </button>
              </div>

              <h3
                className="mt-6 font-medium leading-tight transition-colors duration-200"
                style={{
                  color: isActive ? COLOR.primary : COLOR.heading,
                  fontSize: 'clamp(1.125rem, 0.6vw + 0.85rem, 1.375rem)',
                }}
              >
                {item.name}
              </h3>
              <p className="mt-3 leading-relaxed" style={{ color: COLOR.prose, fontSize: 'clamp(1rem, 0.4vw + 0.8rem, 1.125rem)' }}>
                {item.description}
              </p>
              {item.note && (
                <p className="mt-2 text-sm italic leading-relaxed" style={{ color: COLOR.muted }}>
                  {item.note}
                </p>
              )}
              <a
                href={item.prListUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="group mt-auto inline-flex items-center gap-2 self-start pt-6 font-medium transition-opacity hover:opacity-75"
                style={{ color: COLOR.primary, fontSize: 'clamp(1.0625rem, 0.4vw + 0.9rem, 1.1875rem)' }}
              >
                <span>View PRs</span>
                <ArrowIcon size={16} hovered={isActive} />
              </a>
            </div>
          )
        })}
      </div>
    </Section>
  )
}
