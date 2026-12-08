import type { Connect, Plugin } from 'vite'

const SUPPORT_PATH_RE = /^\/support\/?$/

const rewrite: Connect.NextHandleFunction = (req, _res, next) => {
  const [pathname, query] = (req.url ?? '').split('?')
  if (SUPPORT_PATH_RE.test(pathname)) {
    req.url = `/support/index.html${query ? `?${query}` : ''}`
  }
  next()
}

export function supportPage(): Plugin {
  return {
    name: 'support-page',
    configureServer(server) {
      server.middlewares.use(rewrite)
    },
    configurePreviewServer(server) {
      server.middlewares.use(rewrite)
    },
  }
}
