import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import '../index.css'
import { initAnalytics } from '../lib/analytics'
import { PageShell } from '../components/PageShell'
import { SupportPage } from './SupportPage'

initAnalytics()

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <PageShell page="support">
      <SupportPage />
    </PageShell>
  </StrictMode>,
)
