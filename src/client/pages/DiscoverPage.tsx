import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { apiUrls } from '../../shared/apiUrls'
import { api, prefetchOnIntent, type DiscoverProject, type ProjectStars } from '../api'
import { Logo } from './EditorPage'
import { ProjectStar } from './ProjectStar'

export function DiscoverPage() {
  const [projects, setProjects] = useState<DiscoverProject[]>([])
  const [nextCursor, setNextCursor] = useState<string | null>(null)
  const [request, setRequest] = useState<{ cursor: string | null }>({ cursor: null })
  const [loading, setLoading] = useState(true)
  const [loadError, setLoadError] = useState('')
  const [starError, setStarError] = useState('')

  useEffect(() => {
    const controller = new AbortController()
    setLoading(true)
    setLoadError('')
    api.discover(request.cursor, controller.signal).then(page => {
      if (controller.signal.aborted) return
      setProjects(current => {
        // Rows already on screen keep their place (and pick up fresh counts); new ones go after them. Ranking can
        // shift between pages, but re-sorting here would move rows the reader is looking at.
        const fresh = new Map(page.projects.map(p => [p.id, p]))
        const kept = current.map(p => fresh.get(p.id) ?? p)
        return kept.concat(page.projects.filter(p => !current.some(c => c.id === p.id)))
      })
      setNextCursor(page.nextCursor)
    }).catch(error => {
      if (!controller.signal.aborted) setLoadError(error.message)
    }).finally(() => {
      if (!controller.signal.aborted) setLoading(false)
    })
    return () => controller.abort()
  }, [request])

  // Starring keeps the row where it is; the ranking catches up on the next visit.
  function updateStars(id: string, updated: ProjectStars) {
    setStarError('')
    setProjects(current => current.map(row => row.id === id ? { ...row, ...updated } : row))
  }

  return <div className="page">
    <header className="topbar"><Link to="/" className="brand"><Logo /> Celesketch</Link></header>
    <main className="discover">
      <h1>Discover projects</h1>
      <ul className="discover-list">
        {projects.map(p => <li key={p.id}>
          <Link to={'/p/' + p.id} className="discover-project" {...prefetchOnIntent(apiUrls.publicProject(p.id))}>
            <strong>{p.name || 'Untitled'}</strong>
            {p.description && <span>{p.description}</span>}
            <small className="meta">
              {p.components} component{p.components === 1 ? '' : 's'} · {p.connections} connection{p.connections === 1 ? '' : 's'}
              {p.starred === null && ` · ${p.stars} star${p.stars === 1 ? '' : 's'}`}
            </small>
          </Link>
          <ProjectStar {...p} onError={setStarError} onChange={updated => updateStars(p.id, updated)} />
        </li>)}
      </ul>
      {starError && <div className="toasts" role="alert"><div className="toast error">{starError}</div></div>}
      {loadError && <p role="alert">{loadError}</p>}
      {loading && <p role="status" className="late">Loading projects…</p>}
      {!loading && (loadError || nextCursor) && <button className="btn" onClick={() => setRequest({ cursor: nextCursor })}>
        {loadError ? 'Try again' : 'Load more'}
      </button>}
      {!loading && !loadError && !projects.length && <p>No public projects yet.</p>}
    </main>
  </div>
}
