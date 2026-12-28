import '@fontsource-variable/figtree'
import '@fontsource-variable/gabarito'
import '../shared/index.css'
import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { PRIVACY } from '../shared/links.ts'
import { Legal } from './Legal.tsx'

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <Legal page={location.pathname.startsWith(PRIVACY.slice(0, -1)) ? 'privacy' : 'terms'} />
  </StrictMode>,
)
