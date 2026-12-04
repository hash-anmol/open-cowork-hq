import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { registerSW } from 'virtual:pwa-register'
import './index.css'
import App from './App'

// Check for a new version often, so both of you always run the same build.
registerSW({
  immediate: true,
  onRegisteredSW(_url, r) {
    if (!r) return
    setInterval(() => r.update(), 10 * 60_000)
    document.addEventListener('visibilitychange', () => {
      if (!document.hidden) r.update()
    })
  },
})

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
)
