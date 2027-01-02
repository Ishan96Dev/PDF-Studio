import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { App } from './app/App'
import { initTheme } from './theme/theme'
import './theme/tokens.css'
import './app/shell.css'

// Themed before the first render, so nothing flashes. A failure here must not
// leave a blank window.
void initTheme()
  .catch(console.error)
  .then(() =>
    createRoot(document.getElementById('root')!).render(
      <StrictMode>
        <App />
      </StrictMode>
    )
  )
