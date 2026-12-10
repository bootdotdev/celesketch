import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { BrowserRouter, Navigate, Route, Routes, useLocation } from 'react-router-dom'
import { EditorPage } from './pages/EditorPage'
import { PreviewCard } from './pages/PreviewCard'
import { AboutPage, ConnectPage, ConsentPage, HomePage, ProjectsPage } from './pages/Pages'
import { ViewerPage } from './pages/ViewerPage'
import { DiscoverPage } from './pages/DiscoverPage'
import { PrivacyPage, TermsPage } from './pages/Legal'
import { useExplorer } from './store'
import './styles.css'

const menuSelector = 'details.more-menu[open], details.project-menu[open]'
document.addEventListener('pointerdown', event => {
  let closed = false
  document.querySelectorAll<HTMLDetailsElement>(menuSelector).forEach(menu => {
    if (!menu.contains(event.target as Node)) {
      menu.open = false
      closed = true
    }
  })
  // a click that only closes a menu shouldn't also act on the scene (e.g. open the insert palette)
  if (closed) useExplorer.setState({ suppressClicksUntil: performance.now() + 400 })
}, true)
document.addEventListener('keydown', event => {
  if (event.key !== 'Escape') return
  const menus = document.querySelectorAll<HTMLDetailsElement>(menuSelector)
  if (!menus.length) return
  menus.forEach(menu => { menu.open = false; menu.querySelector('summary')?.focus() })
  event.stopPropagation()
}, true)

// Old /login links (and bookmarks) land on the homepage, which is the sign-in page.
function ToHome() {
  const { search } = useLocation()
  return <Navigate to={'/' + search} replace />
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <BrowserRouter>
      <Routes>
        <Route path="/" element={<HomePage />} />
        <Route path="/discover" element={<DiscoverPage />} />
        <Route path="/card/home" element={<PreviewCard home />} />
        <Route path="/card/:id/:revision" element={<PreviewCard />} />
        <Route path="/about" element={<AboutPage />} />
        <Route path="/terms" element={<TermsPage />} />
        <Route path="/privacy" element={<PrivacyPage />} />
        <Route path="/authorize" element={<ConsentPage />} />
        <Route path="/connect/:id" element={<ConnectPage />} />
        <Route path="/verify" element={<HomePage key="verify" auth="verify" />} />
        <Route path="/reset" element={<HomePage key="reset" auth="reset" />} />
        <Route path="/login" element={<ToHome />} />
        <Route path="/projects" element={<ProjectsPage />} />
        <Route path="/edit/:id" element={<EditorPage />} />
        <Route path="/p/:id" element={<ViewerPage />} />
      </Routes>
    </BrowserRouter>
  </StrictMode>,
)

document.addEventListener('keydown', event => {
  const menu = (event.target as Element)?.closest('details.more-menu[open]')
  if (event.target instanceof HTMLSelectElement) return
  if (!menu || !['ArrowDown','ArrowUp','Home','End'].includes(event.key)) return
  const rows = Array.from(menu.querySelectorAll<HTMLElement>('.menu :is(a, button, select):not(:disabled)'))
    .filter(row => row.getClientRects().length > 0)
  if (!rows.length) return
  const index = rows.indexOf(document.activeElement as HTMLElement)
  const next = event.key === 'Home' ? 0 : event.key === 'End' ? rows.length - 1 :
    (index + (event.key === 'ArrowDown' ? 1 : -1) + rows.length) % rows.length
  event.preventDefault()
  rows[next].focus()
})
