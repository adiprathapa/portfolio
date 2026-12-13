import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import App from './App'
import { LazyCommandPalette } from './components/LazyCommandPalette'
import { initAnalytics } from './lib/analytics'

initAnalytics()

const loadDevConsole = () => {
  void import('./lib/devConsole').then((m) => m.initDevConsole())
}
if (typeof window.requestIdleCallback === 'function') {
  window.requestIdleCallback(loadDevConsole, { timeout: 3000 })
} else {
  window.setTimeout(loadDevConsole, 1200)
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
    <LazyCommandPalette />
  </StrictMode>,
)
