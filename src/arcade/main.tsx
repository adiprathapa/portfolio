import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import '../index.css'
import { initAnalytics } from '../lib/analytics'
import { PageShell } from '../components/PageShell'
import { ArcadePage } from './ArcadePage'

initAnalytics()

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <PageShell page="arcade">
      <ArcadePage />
    </PageShell>
  </StrictMode>,
)
