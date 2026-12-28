import '@fontsource-variable/figtree'
import '@fontsource-variable/gabarito'
import '../shared/index.css'
import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { Landing } from './Landing.tsx'

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <Landing />
  </StrictMode>,
)
