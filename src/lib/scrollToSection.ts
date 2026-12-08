import { featuredProjects } from '../data/projects'

type ScrollBehaviorOption = ScrollBehavior | undefined

function documentTop(el: Element) {
  return el.getBoundingClientRect().top + window.scrollY
}

function navOffset() {
  return window.innerWidth < 1024 ? 84 : 76
}

function scrollToTop(top: number, behavior: ScrollBehaviorOption = 'smooth') {
  window.scrollTo({
    top: Math.max(0, Math.round(top)),
    behavior,
  })
}

function jumpToTop(top: number) {
  const root = document.documentElement
  const previousScrollBehavior = root.style.scrollBehavior
  root.style.scrollBehavior = 'auto'
  window.scrollTo(0, Math.max(0, Math.round(top)))
  root.style.scrollBehavior = previousScrollBehavior
}

function projectsContainer() {
  return document.getElementById('projects')?.parentElement ?? null
}

function rem(value: number) {
  const rootFontSize = Number.parseFloat(getComputedStyle(document.documentElement).fontSize) || 16
  return value * rootFontSize
}

function clamp(min: number, preferred: number, max: number) {
  return Math.min(Math.max(preferred, min), max)
}

function projectCardHeight() {
  const stack = document.querySelector<HTMLElement>('#projects > div')
  return stack?.offsetHeight || (window.innerWidth < 1024 ? clamp(320, window.innerHeight * 0.45, 420) : 500)
}

function experienceHeight() {
  return document.getElementById('experience')?.offsetHeight ?? 550
}

function experienceTopInsideViewport() {
  const cardH = projectCardHeight()

  if (window.innerWidth < 1024) {
    const stickyTop = rem(4)
    const stickyPaddingTop = rem(0.75)
    const gap = 96
    const expOverflow = Math.max(
      0,
      stickyPaddingTop + cardH + gap + experienceHeight() - window.innerHeight
    )
    return stickyTop + stickyPaddingTop + cardH + gap - expOverflow + 20
  }

  const stackShift = Math.max(0, (window.innerHeight - cardH) / 2 - 96)
  const gap = clamp(rem(2), window.innerHeight * 0.04, rem(3))
  return (window.innerHeight - cardH) / 2 - stackShift + cardH + gap - 335
}

export function sectionScrollTop(href: string) {
  const offset = navOffset()

  if (href === '#about') {
    if (window.innerWidth < 1024) {
      const about = document.getElementById('about')
      if (about) return documentTop(about) - offset
    }
    return window.innerHeight
  }

  if (href === '#projects') {
    const intro = document.getElementById('projects-intro')
    const container = projectsContainer()
    const nudge = window.innerWidth < 1024 ? 20 : 14
    return documentTop(intro ?? container ?? document.body) - offset + nudge
  }

  if (href === '#experience') {
    const container = projectsContainer()
    const section = document.getElementById('projects')
    const experience = document.getElementById('experience')
    if (container && section && experience && window.innerWidth >= 1024) {
      // Experience rides inside the sticky projects rail. Once the last card
      // has landed it moves up 1:1 with scroll, so solve for the scroll
      // position that puts its heading just below the navbar.
      const sectionStyle = getComputedStyle(section)
      const stickyTop = Number.parseFloat(sectionStyle.top) || 0
      const stickyPaddingTop = Number.parseFloat(sectionStyle.paddingTop) || 0
      const cardH = section.querySelector<HTMLElement>(':scope > div[aria-hidden]')?.offsetHeight ?? 500
      const cardCount = section.querySelectorAll('[data-project-card]').length || featuredProjects.length
      const cardRail = (cardCount - 1) * (cardH + 150)
      const heading = experience.querySelector('h2') ?? experience
      const headingInset = heading.getBoundingClientRect().top - experience.getBoundingClientRect().top
      const headingTopAtRest = stickyTop + stickyPaddingTop + cardH + 96 + headingInset
      const desiredHeadingTop = 150
      return documentTop(container) + cardRail + headingTopAtRest - desiredHeadingTop
    }
    if (container) {
      const nudge = window.innerWidth < 1024 ? 70 : 25
      return documentTop(container) + container.offsetHeight - window.innerHeight + experienceTopInsideViewport() - offset - 50 + nudge
    }
  }

  if (href === '#education') {
    const education = document.getElementById('education')
    if (education) {
      const nudge = window.innerWidth < 1024 ? 25 : 145
      return documentTop(education) + nudge
    }
  }

  if (href === '#open-source') {
    const el = document.getElementById('open-source')
    if (el) {
      const nudge = window.innerWidth < 1024 ? 23 : 13
      return documentTop(el) - offset + nudge
    }
  }

  if (href === '#contact') {
    const contact = document.getElementById('contact')
    const content = contact?.firstElementChild
    if (content) {
      return documentTop(content) - offset - 40
    }
    if (contact) {
      return documentTop(contact) - offset - 40
    }
  }

  if (href === '#projects-platformer') {
    const rail = document.getElementById('projects-rail')
    if (rail) return documentTop(rail)
  }

  if (href === '#github') {
    const target =
      document.getElementById('github') ??
      document.querySelector('.projects-intro-heatmap-placeholder') ??
      document.getElementById('projects-intro')
    if (target) {
      return documentTop(target) - offset
    }
  }

  if (href.startsWith('#')) {
    const el = document.querySelector(href)
    if (el) {
      return documentTop(el) - offset
    }
  }

  return null
}

export function scrollToSection(href: string, behavior: ScrollBehaviorOption = 'smooth') {
  const top = sectionScrollTop(href)
  if (top !== null) {
    scrollToTop(top, behavior)
  }
}

export function jumpToSection(href: string) {
  const top = sectionScrollTop(href)
  if (top !== null) {
    jumpToTop(top)
  }
}
