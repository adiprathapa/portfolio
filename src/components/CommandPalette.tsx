import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { projects, projectPath } from '../data/projects'
import { SITE, sectionLinks } from '../data/site'
import { ARCADE_GAMES } from '../lib/arcadeScores'
import { announceHomeSectionNavigation, goToHomeSection } from '../lib/homeSectionNavigation'
import { scrollToSection } from '../lib/scrollToSection'
import { COLOR, PRIMARY } from '../lib/theme'
import type {
  ProofsDiagnostics,
  VitalsDiagnostics,
  WasmDiagnostics,
} from '../lib/devConsole'

type ItemGroup = 'Diagnostics' | 'Sections' | 'Projects' | 'Arcade'

type PaletteAction =
  | { type: 'diag'; kind: 'wasm' | 'proofs' | 'vitals' }
  | { type: 'hash'; hash: string }
  | { type: 'href'; href: string }

interface PaletteItem {
  id: string
  group: ItemGroup
  label: string
  subtitle: string
  keywords: string
  shortcut?: string
  action: PaletteAction
}

type DiagnosticView =
  | { kind: 'wasm'; loading: boolean; data: WasmDiagnostics | null }
  | { kind: 'proofs'; data: ProofsDiagnostics }
  | { kind: 'vitals'; data: VitalsDiagnostics }

const GROUP_ORDER: ItemGroup[] = ['Diagnostics', 'Sections', 'Projects', 'Arcade']

const PALETTE_ITEMS: PaletteItem[] = [
  {
    id: 'diag-wasm',
    group: 'Diagnostics',
    label: 'WASM & SIMD128 Inspector',
    subtitle: '__adi.wasm() · linear memory, v128 probe, 10k tick benchmark',
    keywords: 'wasm rust simd128 memory benchmark diagnostics __adi',
    shortcut: '__adi.wasm()',
    action: { type: 'diag', kind: 'wasm' },
  },
  {
    id: 'diag-proofs',
    group: 'Diagnostics',
    label: 'Lean 4 Verified Invariants',
    subtitle: '__adi.proofs() · formal theorems from PortfolioProofs.lean',
    keywords: 'lean 4 proofs theorems formal verification invariants __adi',
    shortcut: '__adi.proofs()',
    action: { type: 'diag', kind: 'proofs' },
  },
  {
    id: 'diag-vitals',
    group: 'Diagnostics',
    label: 'Web Vitals Snapshot',
    subtitle: '__adi.vitals() · LCP, INP, CLS, FCP, TTFB',
    keywords: 'vitals performance lcp inp cls fcp ttfb diagnostics __adi',
    shortcut: '__adi.vitals()',
    action: { type: 'diag', kind: 'vitals' },
  },
  ...sectionLinks.map((s): PaletteItem => ({
    id: `sec-${s.href}`,
    group: 'Sections',
    label: s.label,
    subtitle: `Homepage · ${s.href}`,
    keywords: `${s.label} ${s.href} section`,
    action: { type: 'hash', hash: s.href },
  })),
  {
    id: 'page-all-projects',
    group: 'Sections',
    label: 'All Projects',
    subtitle: SITE.allProjects,
    keywords: 'all projects archive index',
    action: { type: 'href', href: SITE.allProjects },
  },
  {
    id: 'page-arcade',
    group: 'Sections',
    label: 'Arcade Leaderboard',
    subtitle: SITE.arcade,
    keywords: 'arcade leaderboard scores games',
    action: { type: 'href', href: SITE.arcade },
  },
  {
    id: 'page-anime',
    group: 'Sections',
    label: 'Anime',
    subtitle: SITE.anime,
    keywords: 'anime list favorites',
    action: { type: 'href', href: SITE.anime },
  },
  {
    id: 'page-support',
    group: 'Sections',
    label: 'Support',
    subtitle: SITE.support,
    keywords: 'support coffee liquid cup',
    action: { type: 'href', href: SITE.support },
  },
  ...projects.map((p): PaletteItem => ({
    id: `proj-${p.slug}`,
    group: 'Projects',
    label: p.title,
    subtitle: p.tagline,
    keywords: `${p.title} ${p.slug} ${p.tagline} ${p.tech.join(' ')} ${p.domains.join(' ')}`,
    action: { type: 'href', href: projectPath(p.slug) },
  })),
  ...ARCADE_GAMES.map((g): PaletteItem => ({
    id: `game-${g.id}`,
    group: 'Arcade',
    label: g.title,
    subtitle: g.playHref,
    keywords: `${g.title} ${g.shortTitle} ${g.id} arcade game`,
    action: { type: 'href', href: g.playHref },
  })),
]

function isHomepage(): boolean {
  const p = window.location.pathname
  return p === '/' || p === '/index.html'
}

function navigateToHash(hash: string) {
  if (isHomepage()) {
    announceHomeSectionNavigation(hash)
    window.history.replaceState(null, '', hash)
    scrollToSection(hash)
  } else {
    goToHomeSection(hash)
  }
}

function navigateToHref(href: string) {
  if (href.startsWith('/#')) {
    navigateToHash(href.slice(1))
    return
  }
  if (href.startsWith('#')) {
    navigateToHash(href)
    return
  }
  window.location.href = href
}

export function CommandPalette({ initialOpen = false }: { initialOpen?: boolean } = {}) {
  const [open, setOpen] = useState(initialOpen)
  const [query, setQuery] = useState('')
  const [activeIndex, setActiveIndex] = useState(0)
  const [diagnostic, setDiagnostic] = useState<DiagnosticView | null>(null)
  const inputRef = useRef<HTMLInputElement>(null)
  const listRef = useRef<HTMLDivElement>(null)
  const dialogRef = useRef<HTMLDivElement>(null)
  const previousFocusRef = useRef<HTMLElement | null>(
    initialOpen && typeof document !== 'undefined' ? (document.activeElement as HTMLElement | null) : null,
  )

  const close = useCallback(() => {
    setOpen(false)
    setQuery('')
    setActiveIndex(0)
    setDiagnostic(null)
    const prev = previousFocusRef.current
    previousFocusRef.current = null
    if (prev && typeof prev.focus === 'function') {
      requestAnimationFrame(() => prev.focus())
    }
  }, [])

  const executeItem = useCallback(
    async (item: PaletteItem) => {
      const { action } = item
      if (action.type === 'hash') {
        close()
        navigateToHash(action.hash)
        return
      }
      if (action.type === 'href') {
        close()
        navigateToHref(action.href)
        return
      }
      if (action.kind === 'wasm') {
        setDiagnostic({ kind: 'wasm', loading: true, data: null })
        const mod = await import('../lib/devConsole')
        mod.initDevConsole()
        const data = await mod.runWasmDiagnostics(true)
        setDiagnostic({ kind: 'wasm', loading: false, data })
        return
      }
      if (action.kind === 'proofs') {
        const mod = await import('../lib/devConsole')
        mod.initDevConsole()
        const data = mod.runProofsDiagnostics(true)
        setDiagnostic({ kind: 'proofs', data })
        return
      }
      const mod = await import('../lib/devConsole')
      mod.initDevConsole()
      const data = mod.runVitalsDiagnostics(true)
      setDiagnostic({ kind: 'vitals', data })
    },
    [close],
  )

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault()
        setOpen((prev) => {
          if (prev) {
            setQuery('')
            setActiveIndex(0)
            setDiagnostic(null)
            return false
          }
          previousFocusRef.current = document.activeElement as HTMLElement | null
          return true
        })
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [])

  useEffect(() => {
    if (!open) return
    const frame = requestAnimationFrame(() => inputRef.current?.focus())
    return () => cancelAnimationFrame(frame)
  }, [open, diagnostic])

  useEffect(() => {
    if (!open) return
    const prevHtmlOverflow = document.documentElement.style.overflow
    const prevBodyOverflow = document.body.style.overflow
    const prevBodyPaddingRight = document.body.style.paddingRight
    const scrollbarWidth = window.innerWidth - document.documentElement.clientWidth
    document.documentElement.style.overflow = 'hidden'
    document.body.style.overflow = 'hidden'
    if (scrollbarWidth > 0) {
      document.body.style.paddingRight = `${scrollbarWidth}px`
    }

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault()
        close()
        return
      }
      if (e.key === 'Tab') {
        const nodes = dialogRef.current?.querySelectorAll<HTMLElement>(
          'input:not([disabled]), button:not([disabled]), a[href], [tabindex]:not([tabindex="-1"])',
        )
        const focusables = nodes ? Array.from(nodes) : []
        if (focusables.length > 0) {
          const first = focusables[0]
          const last = focusables[focusables.length - 1]
          const active = document.activeElement as HTMLElement | null
          if (e.shiftKey) {
            if (active === first || !active || !focusables.includes(active)) {
              e.preventDefault()
              last.focus()
            }
          } else if (active === last || !active || !focusables.includes(active)) {
            e.preventDefault()
            first.focus()
          }
        }
        return
      }
      const target = e.target as HTMLElement | null
      const inInput = target === inputRef.current
      if (
        !inInput &&
        (e.key === 'ArrowUp' ||
          e.key === 'ArrowDown' ||
          e.key === 'PageUp' ||
          e.key === 'PageDown' ||
          e.key === 'Home' ||
          e.key === 'End' ||
          e.key === ' ')
      ) {
        e.preventDefault()
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => {
      window.removeEventListener('keydown', onKeyDown)
      document.documentElement.style.overflow = prevHtmlOverflow
      document.body.style.overflow = prevBodyOverflow
      document.body.style.paddingRight = prevBodyPaddingRight
    }
  }, [open, close])

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase()
    if (!q) return PALETTE_ITEMS
    const terms = q.split(/\s+/)
    return PALETTE_ITEMS.filter((item) => {
      const hay = `${item.label} ${item.subtitle} ${item.keywords} ${item.group}`.toLowerCase()
      return terms.every((t) => hay.includes(t))
    })
  }, [query])

  const clampedIndex = filtered.length === 0 ? 0 : Math.min(activeIndex, filtered.length - 1)

  useEffect(() => {
    if (!open || diagnostic) return
    const activeEl = listRef.current?.querySelector<HTMLElement>(`[data-idx="${clampedIndex}"]`)
    activeEl?.scrollIntoView({ block: 'nearest' })
  }, [clampedIndex, open, diagnostic])

  const handleInputKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (diagnostic) {
      if (e.key === 'Backspace' && query === '') {
        e.preventDefault()
        setDiagnostic(null)
      }
      return
    }
    if (e.key === 'ArrowDown') {
      e.preventDefault()
      if (filtered.length > 0) setActiveIndex((clampedIndex + 1) % filtered.length)
    } else if (e.key === 'ArrowUp') {
      e.preventDefault()
      if (filtered.length > 0) setActiveIndex((clampedIndex - 1 + filtered.length) % filtered.length)
    } else if (e.key === 'Enter') {
      e.preventDefault()
      const target = filtered[clampedIndex]
      if (target) void executeItem(target)
    }
  }

  if (!open) return null

  const grouped = GROUP_ORDER.map((group) => ({
    group,
    entries: filtered.filter((item) => item.group === group),
  })).filter((g) => g.entries.length > 0)

  let runningIndex = 0

  return (
    <div
      ref={dialogRef}
      role="dialog"
      aria-modal="true"
      aria-label="Command palette"
      onClick={(e) => {
        if (e.target === e.currentTarget) close()
      }}
      onWheel={(e) => {
        if (e.target === e.currentTarget) e.preventDefault()
      }}
      style={{
        position: 'fixed',
        inset: 0,
        zIndex: 9999,
        display: 'flex',
        alignItems: 'flex-start',
        justifyContent: 'center',
        padding: 'min(12vh, 96px) 16px 24px',
        background: 'rgba(15, 23, 42, 0.36)',
        backdropFilter: 'blur(4px)',
        WebkitBackdropFilter: 'blur(4px)',
        overscrollBehavior: 'contain',
        touchAction: 'none',
      }}
    >
      <div
        style={{
          width: '100%',
          maxWidth: 600,
          background: COLOR.white,
          color: COLOR.ink,
          border: '1px solid #CBD5E1',
          borderRadius: 12,
          boxShadow: '0 24px 64px rgba(15, 23, 42, 0.22), 0 2px 8px rgba(15, 23, 42, 0.08)',
          overflow: 'hidden',
          fontFamily: "'Poppins', -apple-system, BlinkMacSystemFont, sans-serif",
        }}
      >
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: 10,
            padding: '12px 16px',
            borderBottom: '1px solid #E2E8F0',
            background: '#FAFCFE',
          }}
        >
          {diagnostic ? (
            <button
              type="button"
              onClick={() => setDiagnostic(null)}
              style={{
                border: '1px solid #CBD5E1',
                background: COLOR.white,
                color: COLOR.ink,
                borderRadius: 6,
                padding: '3px 8px',
                fontSize: 12,
                fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace',
                cursor: 'pointer',
              }}
            >
              ← Back
            </button>
          ) : (
            <span
              aria-hidden
              style={{
                fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace',
                fontSize: 12,
                color: COLOR.primary,
                fontWeight: 600,
              }}
            >
              &gt;_
            </span>
          )}
          <input
            ref={inputRef}
            type="text"
            value={query}
            onChange={(e) => {
              setQuery(e.target.value)
              setActiveIndex(0)
              if (diagnostic) setDiagnostic(null)
            }}
            onKeyDown={handleInputKeyDown}
            placeholder={
              diagnostic
                ? 'Type to filter commands, or press Esc to close…'
                : 'Jump to section, project, arcade game, or run diagnostics…'
            }
            aria-label="Search commands"
            style={{
              flex: 1,
              border: 'none',
              outline: 'none',
              background: 'transparent',
              color: COLOR.ink,
              fontSize: 14,
              lineHeight: '22px',
            }}
          />
          <kbd
            style={{
              fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace',
              fontSize: 11,
              color: '#64748B',
              border: '1px solid #E2E8F0',
              borderRadius: 5,
              padding: '2px 6px',
              background: COLOR.white,
            }}
          >
            ESC
          </kbd>
        </div>

        <div
          ref={listRef}
          style={{
            maxHeight: 'min(60vh, 420px)',
            overflowY: 'auto',
            padding: diagnostic ? '14px 16px' : '8px 8px 10px',
          }}
        >
          {diagnostic ? (
            <DiagnosticPanel view={diagnostic} />
          ) : grouped.length === 0 ? (
            <div
              style={{
                padding: '28px 16px',
                textAlign: 'center',
                color: '#64748B',
                fontSize: 13,
              }}
            >
              No matches for “{query}”
            </div>
          ) : (
            grouped.map(({ group, entries }) => (
              <div key={group} style={{ marginBottom: 6 }}>
                <div
                  style={{
                    padding: '6px 10px 4px',
                    fontSize: 11,
                    fontWeight: 600,
                    letterSpacing: '0.06em',
                    textTransform: 'uppercase',
                    color: '#64748B',
                    fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace',
                  }}
                >
                  {group}
                </div>
                {entries.map((item) => {
                  const idx = runningIndex++
                  const active = idx === clampedIndex
                  return (
                    <button
                      key={item.id}
                      type="button"
                      data-idx={idx}
                      onMouseEnter={() => setActiveIndex(idx)}
                      onClick={() => void executeItem(item)}
                      style={{
                        width: '100%',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        gap: 12,
                        textAlign: 'left',
                        padding: '8px 10px',
                        borderRadius: 8,
                        border: 'none',
                        cursor: 'pointer',
                        background: active ? PRIMARY.a10 : 'transparent',
                        color: active ? COLOR.ink : '#334155',
                      }}
                    >
                      <span style={{ minWidth: 0, flex: 1 }}>
                        <span
                          style={{
                            display: 'block',
                            fontSize: 13.5,
                            fontWeight: active ? 600 : 500,
                            color: active ? COLOR.primary : COLOR.ink,
                            whiteSpace: 'nowrap',
                            overflow: 'hidden',
                            textOverflow: 'ellipsis',
                          }}
                        >
                          {item.label}
                        </span>
                        <span
                          style={{
                            display: 'block',
                            fontSize: 12,
                            color: '#64748B',
                            whiteSpace: 'nowrap',
                            overflow: 'hidden',
                            textOverflow: 'ellipsis',
                          }}
                        >
                          {item.subtitle}
                        </span>
                      </span>
                      {item.shortcut && (
                        <span
                          style={{
                            flexShrink: 0,
                            fontSize: 11,
                            fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace',
                            color: active ? COLOR.primary : '#64748B',
                          }}
                        >
                          {item.shortcut}
                        </span>
                      )}
                    </button>
                  )
                })}
              </div>
            ))
          )}
        </div>

        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            padding: '8px 16px',
            borderTop: '1px solid #E2E8F0',
            background: '#FAFCFE',
            fontSize: 11,
            color: '#64748B',
            fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace',
          }}
        >
          <span>↑↓ navigate · ↵ select · esc close</span>
          <span>window.__adi</span>
        </div>
      </div>
    </div>
  )
}

function DiagnosticPanel({ view }: { view: DiagnosticView }) {
  const mono: React.CSSProperties = {
    fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace',
  }

  if (view.kind === 'wasm') {
    if (view.loading || !view.data) {
      return (
        <div style={{ ...mono, fontSize: 12.5, color: '#475569', padding: '12px 0' }}>
          Running SIMD128 probe and 10,000-tick WASM vs JS benchmark…
        </div>
      )
    }
    const { data } = view
    return (
      <div style={{ display: 'flex', flexDirection: 'column', gap: 12, fontSize: 12.5 }}>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, minmax(0, 1fr))', gap: 8 }}>
          <StatCard
            label="SIMD128"
            value={data.simd128 ? 'Supported' : 'Unavailable'}
            sub={`${data.probeBytes}B validate()`}
          />
          <StatCard
            label="sim.wasm"
            value={`${(data.binary.bytes / 1024).toFixed(2)} KB`}
            sub={data.binary.sha256 ? data.binary.sha256.slice(0, 12) : '—'}
          />
          <StatCard
            label="Linear Memory"
            value={data.memory ? `${data.memory.pages} page${data.memory.pages === 1 ? '' : 's'}` : 'Unloaded'}
            sub={data.memory ? `${data.memory.byteLength.toLocaleString()} B` : '—'}
          />
        </div>
        {data.benchmark && (
          <div
            style={{
              padding: '10px 12px',
              border: '1px solid #E2E8F0',
              borderRadius: 8,
              background: '#F8FAFC',
              ...mono,
              fontSize: 12,
              color: COLOR.ink,
            }}
          >
            10,000 shallow-water ticks · WASM{' '}
            <strong style={{ color: COLOR.primary }}>{data.benchmark.wasmMs} ms</strong> vs JS{' '}
            <strong>{data.benchmark.jsMs} ms</strong> ({data.benchmark.speedup}×)
          </div>
        )}
        {data.memory && (
          <div style={{ border: '1px solid #E2E8F0', borderRadius: 8, overflow: 'hidden' }}>
            {data.memory.regions.map((r, i) => (
              <div
                key={r.name}
                style={{
                  display: 'flex',
                  justifyContent: 'space-between',
                  padding: '6px 10px',
                  fontSize: 11.5,
                  ...mono,
                  borderTop: i === 0 ? 'none' : '1px solid #F1F5F9',
                  color: '#334155',
                }}
              >
                <span style={{ color: COLOR.ink, fontWeight: 600 }}>{r.name}</span>
                <span>
                  {r.type}[{r.elements}] · @{r.byteOffset} ({r.byteLength}B)
                </span>
              </div>
            ))}
          </div>
        )}
      </div>
    )
  }

  if (view.kind === 'proofs') {
    const { data } = view
    return (
      <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
        <div style={{ ...mono, fontSize: 12, color: '#475569' }}>
          {data.file} · <strong style={{ color: COLOR.primary }}>{data.count} theorems</strong> ·{' '}
          {data.sorryCount} sorry · {data.toolchain}
        </div>
        <div style={{ border: '1px solid #E2E8F0', borderRadius: 8, overflow: 'hidden' }}>
          {data.theorems.map((t, i) => (
            <div
              key={t.name}
              style={{
                padding: '8px 10px',
                borderTop: i === 0 ? 'none' : '1px solid #F1F5F9',
              }}
            >
              <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8, ...mono, fontSize: 12 }}>
                <span style={{ color: COLOR.primary, fontWeight: 600 }}>{t.name}</span>
                <span style={{ color: '#94A3B8' }}>L{t.line}</span>
              </div>
              <div style={{ fontSize: 12, color: '#475569', marginTop: 2 }}>{t.doc}</div>
            </div>
          ))}
        </div>
      </div>
    )
  }

  const { data } = view
  const rows = [
    { label: 'LCP', value: data.lcpMs !== null ? `${data.lcpMs} ms` : 'pending', rating: data.ratings.lcp },
    { label: 'INP', value: data.inpMs !== null ? `${data.inpMs} ms` : 'pending', rating: data.ratings.inp },
    { label: 'CLS', value: String(data.cls), rating: data.ratings.cls },
    { label: 'FCP', value: data.fcpMs !== null ? `${data.fcpMs} ms` : 'pending', rating: '—' },
    { label: 'TTFB', value: data.ttfbMs !== null ? `${data.ttfbMs} ms` : 'pending', rating: '—' },
  ]
  return (
    <div style={{ border: '1px solid #E2E8F0', borderRadius: 8, overflow: 'hidden' }}>
      {rows.map((r, i) => (
        <div
          key={r.label}
          style={{
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            padding: '8px 12px',
            borderTop: i === 0 ? 'none' : '1px solid #F1F5F9',
            ...mono,
            fontSize: 12.5,
          }}
        >
          <span style={{ fontWeight: 600, color: COLOR.ink }}>{r.label}</span>
          <span style={{ color: COLOR.primary }}>{r.value}</span>
          <span style={{ color: '#64748B', fontSize: 11.5 }}>{r.rating}</span>
        </div>
      ))}
    </div>
  )
}

function StatCard({ label, value, sub }: { label: string; value: string; sub: string }) {
  return (
    <div
      style={{
        padding: '8px 10px',
        border: '1px solid #E2E8F0',
        borderRadius: 8,
        background: '#F8FAFC',
      }}
    >
      <div
        style={{
          fontSize: 10.5,
          textTransform: 'uppercase',
          letterSpacing: '0.05em',
          color: '#64748B',
          fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace',
        }}
      >
        {label}
      </div>
      <div style={{ fontSize: 13.5, fontWeight: 600, color: COLOR.ink, marginTop: 2 }}>{value}</div>
      <div
        style={{
          fontSize: 11,
          color: '#64748B',
          fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace',
          marginTop: 1,
        }}
      >
        {sub}
      </div>
    </div>
  )
}
