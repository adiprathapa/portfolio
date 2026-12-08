/** Site-wide identity and navigation, shared by the navbar, footer and contact. */

export const SITE = {
  name: 'Adi Prathapa',
  email: 'aprathapa01@gmail.com',
  github: 'https://github.com/adiprathapa',
  githubUser: 'adiprathapa',
  linkedin: 'https://www.linkedin.com/in/adi-prathapa',
  calendar: '/calendar.html',
  privacy: '/privacy.html',
  allProjects: '/projects/',
  anime: '/anime',
  support: '/support',
  buyMeACoffee: 'https://buymeacoffee.com/adiprathapa',
} as const

export interface NavLink {
  label: string
  href: string
}

/** Homepage sections, in page order. */
export const sectionLinks: NavLink[] = [
  { label: 'About', href: '#about' },
  { label: 'Projects', href: '#projects' },
  { label: 'Experience', href: '#experience' },
  { label: 'Education', href: '#education' },
  { label: 'Open Source', href: '#open-source' },
  { label: 'Contact', href: '#contact' },
]

/** Primary navbar links (homepage sections + top-level standalone pages). */
export const navLinks: NavLink[] = [
  ...sectionLinks,
  { label: 'Support', href: SITE.support },
]

export const resourceLinks: NavLink[] = [
  { label: 'All projects', href: SITE.allProjects },
  { label: 'Anime', href: SITE.anime },
  { label: 'Calendar', href: SITE.calendar },
  { label: 'Support', href: SITE.support },
  { label: 'Privacy', href: SITE.privacy },
]
