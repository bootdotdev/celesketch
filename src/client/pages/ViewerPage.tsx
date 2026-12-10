import { streamWake } from '../wake'
import { DEMO_ID } from '../../shared/bootdevDemo'
import { useEffect, useMemo, useState } from 'react'
import { Link, useLocation, useParams } from 'react-router-dom'
import { emptyModel, fromDocument, ROOT } from '../../shared/model'
import { marketing } from '../../shared/marketing'
import { api, ApiError, type ProjectStars } from '../api'
import { Icon } from '../Icon'
import type { InitialView } from '../scene/Explorer'
import { Toasts } from '../scene/Hud'
import { ProjectStage } from '../scene/ProjectStage'
import { resetExplorer, useExplorer } from '../store'
import { Logo } from './EditorPage'
import { ProjectStar } from './ProjectStar'

export function encodeView(world: string | null, pose: { position: number[]; target: number[] }): string {
  const r = (v: number[]) => v.map((x) => Math.round(x * 100) / 100)
  const json = JSON.stringify({ w: world, p: r(pose.position), t: r(pose.target) })
  return btoa(json).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}

export function decodeView(v: string | null): InitialView | undefined {
  if (!v) return undefined
  try {
    const json = JSON.parse(atob(v.replace(/-/g, '+').replace(/_/g, '/')))
    const ok = (a: unknown) => Array.isArray(a) && a.length === 3 && a.every((x) => typeof x === 'number' && Number.isFinite(x))
    if ((json.w !== null && typeof json.w !== 'string') || !ok(json.p) || !ok(json.t)) return undefined
    return { world: json.w, pose: { position: json.p, target: json.t } }
  } catch {
    return undefined
  }
}

export function ViewerPage() {
  const { id = '' } = useParams()
  const loc = useLocation()
  const [state, setState] = useState<'loading' | 'ready' | 'missing'>('loading')
  const name = useExplorer((s) => s.model.name)
  const description = useExplorer((s) => s.model.description)
  const initialView = useMemo(() => decodeView(new URLSearchParams(loc.search).get('v')), [loc.search])
  const [details, setDetails] = useState<(ProjectStars & { id: string; isOwner: boolean }) | null>(null)

  useEffect(() => {
    let es: EventSource | null = null
    let closed = false
    let shown = -1
    let wanted = -1
    let fetching = false
    let failures = 0
    let retry: ReturnType<typeof setTimeout> | undefined
    setState('loading')
    const unavailable = () => {
      if (closed) return
      closed = true
      clearTimeout(retry)
      wake?.dispose()
      es?.close()
      resetExplorer({ model: emptyModel(), editable: false, sendOp: null })
      setState('missing')
    }
    const chase = () => {
      if (closed || fetching || retry || wanted <= shown) return
      fetching = true
      load(false).then(
        () => {
          failures = 0
          fetching = false
          chase() // another edit may have been announced while we were fetching
        },
        (error) => {
          if (closed) return
          if (error instanceof ApiError && error.status === 404) return unavailable()
          fetching = false
          retry = setTimeout(() => {
            retry = undefined
            chase()
          }, Math.min(30000, 1000 * 2 ** failures++))
        },
      )
    }
    const load = (first: boolean) =>
      api.publicProject(id).then((r) => {
        if (closed) return
        shown = r.revision
        const model = fromDocument(r.document)
        if (first) {
          setDetails({ id, isOwner: r.isOwner, stars: r.stars, starred: r.starred })
          resetExplorer({ model, editable: false, sendOp: null })
          const query = new URLSearchParams(loc.search)
          const component = query.get('component')
          const connection = query.get('connection')
          if (component && model.components[component]?.parent === (initialView?.world ?? ROOT))
            useExplorer.getState().select({ components: [component] })
          else if (connection && model.connections[connection])
            useExplorer.getState().select({ components: [], connections: [connection] })
          setState('ready')
        } else {
          const s = useExplorer.getState()
          const world = s.world === ROOT || model.components[s.world] ? s.world : ROOT
          useExplorer.setState({ model, world, selection: {
            components: s.selection.components.filter(id => model.components[id]?.parent === world),
            connections: s.selection.connections?.filter(id => model.connections[id]),
          } })
        }
      })
    const open = () => {
      if (closed) return
      es = new EventSource(`/api/public/${id}/events`)
      es.addEventListener('private', unavailable)
      es.onerror = () => {
        // A viewer that missed revocation while offline gets a 404 when it reconnects.
        if (es?.readyState === EventSource.CLOSED) {
          api.publicProject(id).catch(error => {
            if (error instanceof ApiError && error.status === 404) unavailable()
          })
        }
      }
      es.addEventListener('revision', (ev) => {
        const { revision } = JSON.parse((ev as MessageEvent).data) as { revision: number }
        wanted = Math.max(wanted, revision)
        chase()
      })
      wake?.watch(es)
    }
    let wake: ReturnType<typeof streamWake> | undefined
    load(true)
      .then(() => {
        if (closed || id === DEMO_ID) return
        wake = streamWake(open)
        open()
      })
      .catch(unavailable)
    return () => {
      closed = true
      clearTimeout(retry)
      wake?.dispose()
      es?.close()
    }
  }, [id, loc.search, initialView])

  const copy = async () => {
    const s = useExplorer.getState()
    const url = new URL(`/p/${id}`, location.origin)
    if (s.director) url.searchParams.set('v', encodeView(s.world, s.director.getPose()))
    try {
      await navigator.clipboard.writeText(url.href)
    } catch {
      s.toast('error', 'Could not copy the link')
      return
    }
    s.toast('info', 'Copied')
  }

  if (state === 'missing')
    return (
      <div className="center-page">
        <h2>Project unavailable</h2>
        <Link className="cta" to="/">
          Explore
        </Link>
      </div>
    )

  return (
    <div className="viewer">
      <ProjectStage ready={state === 'ready'} initialView={initialView}
        logo={<Link to="/" className="logo" aria-label="Celesketch"><Logo /></Link>}
        overlay={<Link className="viewer-about" to="/about">About Celesketch</Link>}>
        {description && <p className="viewer-description">{description}</p>}
        <div className="spacer" />
        {details?.id === id && <>
          {details.starred !== null && <div className="viewer-actions">
            <ProjectStar key={id} {...details} name={name} onError={message => useExplorer.getState().toast('error', message)}
              onChange={updated => setDetails(current => current?.id === id ? { ...current, ...updated } : current)} />
            {details.isOwner && <button className="btn" onClick={copy}><Icon name="share" />Share</button>}
          </div>}
          <Link className="cta viewer-cta" to={details.isOwner ? '/edit/' + id : details.starred === null ? '/' : '/projects?new=1'}>
            {details.isOwner ? 'Edit' : marketing.start}
          </Link>
        </>}
      </ProjectStage>
      <Toasts />
    </div>
  )
}
