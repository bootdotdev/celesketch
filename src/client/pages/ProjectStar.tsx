import { useState } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import { api, ApiError, type ProjectStars } from '../api'
import { Icon } from '../Icon'

interface Props extends ProjectStars {
  id: string
  name: string
  onChange: (updated: ProjectStars) => void
  onError: (message: string) => void
}

export function ProjectStar({ id, name, stars: savedStars, starred: savedStarred, onChange, onError }: Props) {
  const [optimistic, setOptimistic] = useState<ProjectStars | null>(null)
  const navigate = useNavigate()
  const location = useLocation()
  if (savedStarred === null) return null
  const { stars, starred } = optimistic ?? { stars: savedStars, starred: savedStarred }
  const count = stars + (stars === 1 ? ' star' : ' stars')

  async function toggle() {
    if (optimistic) return
    setOptimistic({ stars: stars + (starred ? -1 : 1), starred: !starred })
    try {
      onChange(await api.setStar(id, !starred))
    } catch (error) {
      if (error instanceof ApiError && error.status === 401) {
        const next = location.pathname === '/discover' ? '/p/' + id : location.pathname + location.search
        navigate('/?' + new URLSearchParams({ next }))
      } else onError(error instanceof Error ? error.message : 'Could not update star')
    } finally {
      setOptimistic(null)
    }
  }
  return <button type="button" className="project-star" aria-pressed={!!starred} aria-busy={!!optimistic}
    title={starred ? 'Remove star' : 'Star project'} aria-label={`Star ${name || 'Untitled'}, ${count}`} onClick={toggle}><Icon name="star" />{stars}</button>
}
