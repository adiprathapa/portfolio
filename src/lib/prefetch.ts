import { initViewTransitions } from './viewTransitions'

const warmedLinks = new Set<string>()

const PRERENDERED_ROUTE_PATTERNS = [
  '/projects/*',
  '/arcade',
  '/arcade/',
  '/anime',
  '/anime/',
  '/support',
  '/support/',
] as const

const PRERENDERED_PATH_RE = /^\/(?:projects(?:\/.*)?|(?:arcade|anime|support)\/?)$/

type ScriptElementConstructorWithSupports = typeof HTMLScriptElement & {
  supports?: (type: string) => boolean
}

export function supportsSpeculationRules(): boolean {
  return (
    typeof HTMLScriptElement !== 'undefined' &&
    Boolean((HTMLScriptElement as ScriptElementConstructorWithSupports).supports?.('speculationrules'))
  )
}

function isPrerenderedBySpeculationRules(href: string): boolean {
  if (typeof window === 'undefined') return false
  try {
    const url = new URL(href, window.location.origin)
    return url.origin === window.location.origin && PRERENDERED_PATH_RE.test(url.pathname)
  } catch {
    return false
  }
}

export function ensureSpeculationRules() {
  if (typeof document === 'undefined' || !supportsSpeculationRules()) return
  if (document.querySelector('script[type="speculationrules"]')) return

  const script = document.createElement('script')
  script.type = 'speculationrules'
  script.textContent = JSON.stringify({
    prerender: [
      {
        where: {
          href_matches: [...PRERENDERED_ROUTE_PATTERNS],
        },
        eagerness: 'moderate',
      },
    ],
  })
  document.head.appendChild(script)
}

function appendLink(rel: string, href: string, extras: Record<string, string> = {}) {
  const key = `${rel}:${href}`
  if (warmedLinks.has(key)) return

  warmedLinks.add(key)
  const link = document.createElement('link')
  link.rel = rel
  link.href = href
  Object.entries(extras).forEach(([name, value]) => link.setAttribute(name, value))
  document.head.appendChild(link)
}

function prefetchDocument(href: string) {
  appendLink('prefetch', href, { as: 'document' })
}

function preconnect(origin: string) {
  appendLink('preconnect', origin, { crossorigin: 'anonymous' })
}

export function warmDocument(href: string) {
  if (supportsSpeculationRules() && isPrerenderedBySpeculationRules(href)) return
  prefetchDocument(href)
}

export function warmCalendarPage() {
  prefetchDocument('/calendar.html')
  preconnect('https://app.cal.com')
  preconnect('https://cal.com')
}

ensureSpeculationRules()
initViewTransitions()
