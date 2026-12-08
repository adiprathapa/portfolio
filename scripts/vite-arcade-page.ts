import type { Connect, Plugin } from 'vite'

const ARCADE_PATH_RE = /^\/arcade\/?$/

const rewrite: Connect.NextHandleFunction = (req, _res, next) => {
  const [pathname, query] = (req.url ?? '').split('?')
  if (ARCADE_PATH_RE.test(pathname)) {
    req.url = `/arcade/index.html${query ? `?${query}` : ''}`
  }
  next()
}

export function arcadePage(): Plugin {
  return {
    name: 'arcade-page',
    configureServer(server) {
      server.middlewares.use(rewrite)
    },
    configurePreviewServer(server) {
      server.middlewares.use(rewrite)
    },
  }
}
