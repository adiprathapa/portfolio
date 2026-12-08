export interface Contribution {
  id: string
  name: string
  logoSrc: string
  description: string
  note?: string
  prListUrl: string
  /** Each mark needs a different treatment to sit evenly on the light surface. */
  logoFilter: string
  /** Optional filter override on hover (defaults to `'none'` for full-color marks). */
  logoHoverFilter?: string
  /** Blend mode for the logo (defaults to `'multiply'` to knock out white backgrounds). */
  logoBlendMode?: 'multiply' | 'normal'
}

function prSearch(org: string) {
  return `https://github.com/search?q=is%3Apr+author%3Aadiprathapa+org%3A${org}&type=pullrequests`
}

export const contributions: Contribution[] = [
  {
    id: 'kiwix',
    name: 'Kiwix / openZIM',
    logoSrc: '/oss-logo-kiwix.webp',
    description: 'Shipped system wide dark mode, translation handling, and internationalized dialogs in the freeCodeCamp offliner.',
    prListUrl: prSearch('openzim'),
    logoFilter: 'grayscale(1) brightness(1.4) contrast(0.6)',
  },
  {
    id: 'kubeflow',
    name: 'Kubeflow',
    logoSrc: '/oss-logo-kubeflow.webp',
    description: 'Merged reserved MPI env var validation in Trainer runtimes and an in-cluster Spark Connect URL fix in the Python SDK, with another PR in review.',
    prListUrl: prSearch('kubeflow'),
    logoFilter: 'grayscale(1)',
  },
  {
    id: 'jenkins',
    name: 'Jenkins',
    logoSrc: '/oss-logo-jenkins.webp',
    description: 'Merged a custom update center URL flag in the plugin manager and unit tests in the AI chatbot plugin, with a credentials plugin PR in review.',
    prListUrl: prSearch('jenkinsci'),
    logoFilter: 'grayscale(1) contrast(1.4)',
  },
  {
    id: 'ccextractor',
    name: 'CCExtractor',
    logoSrc: '/logo-ccextractor-shaded.png',
    description: 'Merged Jest test suites hardening the CCSync Tasks page UI, covering Reports toggle behavior and multi-select utilities.',
    prListUrl: prSearch('CCExtractor'),
    logoFilter: 'grayscale(1) brightness(0.72) contrast(1.35)',
    logoHoverFilter: 'brightness(0.55) contrast(1.55)',
    logoBlendMode: 'normal',
  },
]
