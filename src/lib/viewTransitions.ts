const PROJECT_DETAIL_RE = /^\/projects\/([a-z0-9-]+)\/?(?:index\.html)?$/
const PROJECTS_INDEX_RE = /^\/projects\/?(?:index\.html)?$/

interface NavigationHistoryEntryLike {
  url?: string | null
}

interface NavigationActivationLike {
  from?: NavigationHistoryEntryLike | null
  entry?: NavigationHistoryEntryLike | null
}

interface ViewTransitionLike {
  finished: Promise<void>
  skipTransition: () => void
}

interface PageSwapEventLike extends Event {
  activation?: NavigationActivationLike | null
  viewTransition?: ViewTransitionLike | null
}

interface PageRevealEventLike extends Event {
  viewTransition?: ViewTransitionLike | null
}

interface WindowWithNavigation extends Window {
  navigation?: {
    activation?: NavigationActivationLike | null
  }
}

const activeElements = new Set<HTMLElement>()
let initialized = false

function prefersReducedMotion(): boolean {
  return typeof window !== 'undefined' && Boolean(window.matchMedia?.('(prefers-reduced-motion: reduce)').matches)
}

function parseSameOriginUrl(rawUrl: string | null | undefined): URL | null {
  if (!rawUrl || typeof window === 'undefined') return null
  try {
    const parsed = new URL(rawUrl, window.location.origin)
    return parsed.origin === window.location.origin ? parsed : null
  } catch {
    return null
  }
}

function parseProjectDetailSlug(rawUrl: string | null | undefined): string | null {
  const url = parseSameOriginUrl(rawUrl)
  if (!url) return null
  const match = url.pathname.match(PROJECT_DETAIL_RE)
  return match?.[1] ?? null
}

function isProjectsIndexPath(rawUrl: string | null | undefined): boolean {
  const url = parseSameOriginUrl(rawUrl)
  if (!url) return false
  return PROJECTS_INDEX_RE.test(url.pathname) || url.pathname === '/' || url.pathname === '/index.html'
}

export function projectViewTransitionName(slug: string): string {
  return `project-${slug}`
}

function clearActiveViewTransitionNames() {
  for (const el of activeElements) {
    el.style.viewTransitionName = ''
  }
  activeElements.clear()
}

function assignProjectViewTransitionName(el: HTMLElement | null, slug: string) {
  clearActiveViewTransitionNames()
  if (!el) return
  el.style.viewTransitionName = projectViewTransitionName(slug)
  activeElements.add(el)
}

function findProjectCard(slug: string): HTMLElement | null {
  return document.querySelector<HTMLElement>(`[data-vt-project-card="${slug}"]`)
}

function findProjectHero(slug: string): HTMLElement | null {
  return document.querySelector<HTMLElement>(`[data-vt-project-hero="${slug}"]`)
}

function handlePageSwap(event: Event) {
  const swapEvent = event as PageSwapEventLike
  if (!swapEvent.viewTransition || prefersReducedMotion()) return

  clearActiveViewTransitionNames()

  const fromUrl = swapEvent.activation?.from?.url ?? window.location.href
  const toUrl = swapEvent.activation?.entry?.url
  const toSlug = parseProjectDetailSlug(toUrl)
  const fromSlug = parseProjectDetailSlug(fromUrl)

  if (toSlug) {
    assignProjectViewTransitionName(findProjectCard(toSlug), toSlug)
  } else if (fromSlug && isProjectsIndexPath(toUrl)) {
    assignProjectViewTransitionName(findProjectHero(fromSlug), fromSlug)
  }

  swapEvent.viewTransition.finished.finally(clearActiveViewTransitionNames)
}

function handlePageReveal(event: Event) {
  const revealEvent = event as PageRevealEventLike
  if (!revealEvent.viewTransition) return

  if (document.documentElement.classList.contains('section-arrival')) {
    revealEvent.viewTransition.skipTransition()
    return
  }

  if (prefersReducedMotion()) return

  clearActiveViewTransitionNames()

  const activation = (window as WindowWithNavigation).navigation?.activation
  const fromUrl = activation?.from?.url
  const toUrl = activation?.entry?.url ?? window.location.href
  const toSlug = parseProjectDetailSlug(toUrl)
  const fromSlug = parseProjectDetailSlug(fromUrl)

  if (toSlug) {
    const hero = findProjectHero(toSlug)
    if (hero) {
      assignProjectViewTransitionName(hero, toSlug)
    } else {
      requestAnimationFrame(() => assignProjectViewTransitionName(findProjectHero(toSlug), toSlug))
    }
  } else if (fromSlug && isProjectsIndexPath(toUrl)) {
    const card = findProjectCard(fromSlug)
    if (card) {
      assignProjectViewTransitionName(card, fromSlug)
    } else {
      requestAnimationFrame(() => assignProjectViewTransitionName(findProjectCard(fromSlug), fromSlug))
    }
  }

  revealEvent.viewTransition.finished.finally(clearActiveViewTransitionNames)
}

function handlePageShow(event: PageTransitionEvent) {
  if (event.persisted) {
    clearActiveViewTransitionNames()
  }
}

export function initViewTransitions() {
  if (initialized || typeof window === 'undefined') return
  initialized = true

  window.addEventListener('pageswap', handlePageSwap)
  window.addEventListener('pagereveal', handlePageReveal)
  window.addEventListener('pageshow', handlePageShow)
}
