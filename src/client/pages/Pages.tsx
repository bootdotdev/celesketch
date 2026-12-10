import { pollWhileVisible } from '../wake'
import { bootdevDemo, DEMO_ID } from '../../shared/bootdevDemo'
import { useEffect, useRef, useState } from 'react'
import { Link, useLocation, useNavigate, useParams, useSearchParams } from 'react-router-dom'
import { marketing as copy } from '../../shared/marketing'
import { safeNext } from '../../shared/auth-next'
import { fromDocument } from '../../shared/model'
import { apiUrls } from '../../shared/apiUrls'
import { api, ApiError, prefetchOnIntent, type ProjectStars, type ProjectSummary } from '../api'
import { loadAccount, useAccountStore } from '../account'
import { ProjectStage } from '../scene/ProjectStage'
import { resetExplorer } from '../store'
import { DeleteAccountDialog } from './DeleteAccount'
import { Logo } from './EditorPage'
import { ProjectStar } from './ProjectStar'

import { Icon } from '../Icon'
import { AgentSteps, isWaiting, markWaiting } from '../editor/Panels'

const GITHUB_PATH = 'M8 0c4.42 0 8 3.58 8 8a8.013 8.013 0 0 1-5.45 7.59c-.4.08-.55-.17-.55-.38 0-.27.01-1.13.01-2.2 0-.75-.25-1.23-.54-1.48 1.78-.2 3.65-.88 3.65-3.95 0-.88-.31-1.59-.82-2.15.08-.2.36-1.02-.08-2.12 0 0-.67-.22-2.2.82-.64-.18-1.32-.27-2-.27-.68 0-1.36.09-2 .27-1.53-1.03-2.2-.82-2.2-.82-.44 1.1-.16 1.92-.08 2.12-.51.56-.82 1.28-.82 2.15 0 3.06 1.86 3.75 3.64 3.95-.23.2-.44.55-.51 1.07-.46.21-1.61.55-2.33-.66-.15-.24-.6-.83-1.23-.82-.67.01-.27.38.01.53.34.19.73.9.82 1.13.16.45.68 1.31 2.69.94 0 .67.01 1.3.01 1.49 0 .21-.15.45-.55.38A7.995 7.995 0 0 1 0 8c0-4.42 3.58-8 8-8Z'

function GithubMark() {
  return <svg width="18" height="18" viewBox="0 0 16 16" fill="currentColor" aria-hidden><path d={GITHUB_PATH} /></svg>
}

function UpdatesToggle({ checked, onChange }: { checked: boolean; onChange: (checked: boolean) => void }) {
  return <label className="updates"><input type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} /><span>{copy.updates}</span></label>
}

async function startGithub(next: string, updates: boolean) {
  const res = await fetch('/api/auth/github/start?' + new URLSearchParams({ next, updates: updates ? '1' : '0' }), { headers: { Accept: 'application/json' } })
  const result = await res.json()
  if (!res.ok) throw new Error(result.error.message)
  location.assign(result.url)
}

function useAccount() {
  const navigate = useNavigate()
  const me = useAccountStore(s => s.me)
  useEffect(loadAccount, [])
  async function signOut() {
    await api.logout()
    useAccountStore.setState({ me: null })
    navigate('/', { replace: true })
  }
  return { me, signOut }
}

function AccountControls({ me, signOut }: ReturnType<typeof useAccount>) {
  if (!me) return null
  return <div className="account-controls">
    <span className="meta">{me.email}</span>
    <button type="button" className="text-link verb" onClick={signOut}>Sign out</button>
  </div>
}

const START = '/projects'
const headline = copy.headline.split(', ')

/** A message passed along in navigation state, like the one after deleting an account. Shown once, then dropped from history. */
function useNotice() {
  const location = useLocation()
  const navigate = useNavigate()
  const [notice, setNotice] = useState(() => (location.state as { notice?: string } | null)?.notice)
  useEffect(() => {
    if (!notice) return
    navigate(location.pathname + location.search, { replace: true })
    const timer = setTimeout(() => setNotice(undefined), 8000)
    return () => clearTimeout(timer)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])
  return notice
}

export function HomePage({ auth = 'login' }: { auth?: AuthMode }) {
  const account = useAccount()
  const { me } = account
  const notice = useNotice()
  const [ready, setReady] = useState(false)
  useEffect(() => {
    resetExplorer({ model: fromDocument(bootdevDemo), editable: false, sendOp: null })
    setReady(true)
  }, [])
  return (
    <div className="home">
      <header className="home-top">
        <span className="brand"><Logo /> Celesketch</span>
        <AccountControls {...account} />
      </header>
      <div className="home-content">
        <ProjectStage embedded ready={ready} overlay={ready &&
          <Link className="discover-link enter-project" to={'/p/' + DEMO_ID} {...prefetchOnIntent(apiUrls.publicProject(DEMO_ID))}>Enter project <Icon name="right" /></Link>} />
        <main className="hero">
          <h1>{headline[0]},<br />{headline[1]}</h1>
          <p>{copy.description}</p>
          <div className="hero-cta">
            {/* While the account is unknown, the hidden form holds the space so nothing below moves when the answer arrives. */}
            {auth === 'login' && me
              ? <Link className="cta big" to="/projects" {...prefetchOnIntent(apiUrls.projects)}>Projects</Link>
              : <div className="auth-slot" data-concealed={auth === 'login' && me === undefined}>
                <AuthPanel initial={auth} />
              </div>}
            {auth === 'login' && me === undefined && <span role="status" className="meta account-loading late">Loading account…</span>}
          </div>
          <Link className="discover-link" to="/discover" {...prefetchOnIntent(apiUrls.discover())}>{copy.discover} <Icon name="right" /></Link>
          {notice && <div className="toasts" role="status"><div className="toast"><span className="t">{notice}</span></div></div>}
        </main>
      </div>
      <footer className="home-footer">
        <a href={copy.learnUrl}>{copy.credit}</a>
        <Link to="/about">About</Link>
        <a className="footer-github" href={copy.repoUrl} aria-label="Celesketch on GitHub"><GithubMark /></a>
        <span className="footer-legal"><Link to="/terms">Terms</Link><Link to="/privacy">Privacy</Link></span>
      </footer>
    </div>
  )
}

export function AboutPage() {
  return <div className="about-page">
    <header className="home-top"><Link to="/" className="brand"><Logo /> Celesketch</Link></header>
    <main>
      <h1>{copy.aboutHeading}</h1>
      <p>{copy.aboutBody}</p>
      <p>{copy.aboutCourses} <a href={copy.learnUrl}>{copy.learnLink}</a>!</p>
      <p>{copy.aboutSignoff}</p>
    </main>
  </div>
}

type AuthMode = 'login' | 'signup' | 'forgot' | 'verify' | 'reset'
const labels = { login: 'Sign in', signup: 'Create account', forgot: 'Send reset link', verify: 'Verify email', reset: 'Reset password' }

function AuthPanel({ initial }: { initial: AuthMode }) {
  const [params] = useSearchParams()
  const [mode, setMode] = useState(initial)
  const [err, setErr] = useState('')
  const [sent, setSent] = useState(false)
  const [busy, setBusy] = useState(false)
  const [updates, setUpdates] = useState(true)
  const [emailOpen, setEmailOpen] = useState(() => params.get('email') === '1' || initial !== 'login')
  const next = params.has('next') ? safeNext(params.get('next'), location.origin) : START
  const credentials = mode === 'login' || mode === 'signup'
  function change(to: AuthMode) {
    setErr('')
    setSent(false)
    setMode(to)
  }
  async function run(work: () => Promise<void>) {
    setBusy(true)
    setErr('')
    try { await work() } catch (e) { setErr(e instanceof Error ? e.message : 'Request failed') }
    finally { setBusy(false) }
  }
  function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const data = new FormData(event.currentTarget)
    void run(async () => {
      await api.auth(mode, {
        email: String(data.get('email') ?? ''), password: String(data.get('password') ?? ''),
        token: new URLSearchParams(location.hash.slice(1)).get('token') ?? '', next, updates,
      })
      if (mode === 'login') location.assign(next)
      else if (mode === 'verify') location.replace(next) // verified and signed in on whatever device opened the link
      else if (mode === 'reset') location.replace('/?' + new URLSearchParams({ next, email: '1' }))
      else setSent(true)
    })
  }
  // Signup asks only for the email. Whoever opens the verification link chooses the password.
  const askPassword = mode === 'login' || mode === 'verify' || mode === 'reset'
  // The link carries its address so a password manager saves it with the new password. Unnamed: it is not submitted.
  const linkEmail = mode === 'verify' || mode === 'reset' ? new URLSearchParams(location.hash.slice(1)).get('email') : null
  const toggle = <UpdatesToggle checked={updates} onChange={setUpdates} />
  return <>
    <form className="login" key={mode} onSubmit={submit} data-concealed={sent}>
      {credentials && <button type="button" className="cta big github" onClick={() => void run(() => startGithub(next, updates))} disabled={busy}><GithubMark /> {copy.github}</button>}
      {credentials && !emailOpen && <><button type="button" className="hero-alt" onClick={() => setEmailOpen(true)} disabled={busy}>{copy.email}</button>{toggle}</>}
      {(!credentials || emailOpen) && <>
        {(credentials || mode === 'forgot') && <input name="email" aria-label="Email" required type="email" autoComplete="email" autoFocus={credentials} placeholder="Email" />}
        {linkEmail && <input aria-label="Email" type="email" autoComplete="username" readOnly value={linkEmail} />}
        {askPassword && <input name="password" aria-label="Password" required type="password" autoComplete={mode === 'login' ? 'current-password' : 'new-password'} autoFocus={mode === 'verify'} minLength={mode === 'login' ? undefined : 12} maxLength={256} placeholder={mode === 'reset' ? 'New password' : mode === 'verify' ? 'Choose a password' : 'Password'} />}
        <button className={credentials ? 'btn' : 'cta'} type="submit" disabled={busy}>{labels[mode]}</button>
        {credentials && toggle}
        <div className="auth-links">
          {mode === 'login' ? <><button type="button" disabled={busy} onClick={() => change('signup')}>Create account</button><button type="button" disabled={busy} onClick={() => change('forgot')}>Forgot password</button></>
            : <button type="button" disabled={busy} onClick={() => change('login')}>Sign in</button>}
        </div>
      </>}
    </form>
    {sent && <div className="login"><h2 role="status">Check your email</h2><button type="button" className="btn" onClick={() => change('login')}>Sign in</button></div>}
    {err && <div className="toasts" role="alert"><div className="toast error"><span className="t">{err}</span></div></div>}
  </>
}

export function ConnectPage() {
  const { id = '' } = useParams()
  const nav = useNavigate()
  const [request, setRequest] = useState<Awaited<ReturnType<typeof api.agentRequest>> | null>(null)
  const [err, setErr] = useState('')
  const [busy, setBusy] = useState(false)
  useEffect(() => {
    api.agentRequest(id).then(setRequest).catch((e) => {
      if (e instanceof ApiError && e.status === 401) nav('/?' + new URLSearchParams({ next: '/connect/' + id }), { replace: true })
      else setErr((e as Error).message)
    })
  }, [id, nav])
  const decide = (decision: 'approve' | 'deny') => {
    setBusy(true)
    api.agentDecide(id, decision).then((r) => {
      if (r.status === 'approved' && request) markWaiting(request.project.id)
      setRequest((q) => q && { ...q, status: r.status })
    }).catch((e) => setErr((e as Error).message)).finally(() => setBusy(false))
  }
  const done = request && request.status !== 'pending'
  return <main className="center-page connect-page">
    <div className="login">
      <span className="brand"><Logo /> Celesketch</span>
      {err ? <h2 role="alert">{err}</h2> : !request ? <span role="status" className="late">Loading request…</span> : <>
        <h1>{done ? (request.status === 'denied' ? 'Denied' : 'Agent approved') : 'Approve agent'}</h1>
        <span className="meta">{request.client ?? 'Coding agent'} · {request.project.name || 'Untitled'}</span>
        {done
          ? request.status !== 'denied' && <Link className="cta" to={`/edit/${request.project.id}`}>{copy.onboardWatch}</Link>
          : <>
            {/* Anyone can start a request and send this link, and the agent names itself, so say what approving does. */}
            <p className="connect-warning">
              If you didn't just ask your coding agent to connect, don't approve. It can read and edit your projects for 90 days.
            </p>
            <button className="cta" disabled={busy} onClick={() => decide('approve')}>Approve</button>
            <button className="btn" disabled={busy} onClick={() => decide('deny')}>Deny</button>
          </>}
      </>}
    </div>
  </main>
}

export function ConsentPage() {
  const { client, callback, consent } = document.head.dataset
  return <main className="center-page">
    <form className="login" method="post" action="/authorize">
      <span className="brand"><Logo /> Celesketch</span>
      <h1>{decodeURIComponent(client ?? '')}</h1>
      <span>{callback}</span>
      <input type="hidden" name="handle" value={consent} />
      <button className="cta" name="decision" value="authorize">Authorize</button>
      <button name="decision" value="cancel">Cancel</button>
    </form>
  </main>
}

type ProjectRow = ProjectSummary & ProjectStars
let lastProjects: ProjectRow[] | null = null
useAccountStore.subscribe(({ me }) => { if (!me) lastProjects = null })

export function ProjectsPage() {
  const nav = useNavigate()
  const [projects, setProjects] = useState<ProjectRow[] | null>(() => lastProjects)
  useEffect(() => { lastProjects = projects }, [projects])
  const account = useAccount()
  const { me } = account
  const [deleting, setDeleting] = useState(false)
  const accountDeleted = () => {
    useAccountStore.setState({ me: null })
    nav('/', { replace: true, state: { notice: 'Your account and projects were deleted.' } })
  }
  const [creating, setCreating] = useState(false)
  const [err, setErr] = useState('')
  const fileRef = useRef<HTMLInputElement>(null)
  const fresh = useRef(false)
  const load = () =>
    api
      .projects()
      .then(({ projects: latest }) => setProjects(current => {
        // The first answer replaces the remembered list, so ordering by latest edit applies on every visit.
        const first = !fresh.current
        fresh.current = true
        if (first || !current?.length) return latest
        // A background edit changes updated_at. Keep visible cards in place until navigation.
        const remaining = new Map(latest.map(row => [row.id, row]))
        const ordered = current.flatMap(({ id }) => {
          const row = remaining.get(id)
          remaining.delete(id)
          return row ? [row] : []
        })
        return ordered.concat([...remaining.values()])
      }))
      .catch((e) => {
        if (e instanceof ApiError && e.status === 401) nav('/')
        else setErr((e as Error).message)
      })
  const onboarding = projects?.length === 0
  const [blankId, setBlankId] = useState('')
  const [copied, setCopied] = useState(false)
  useEffect(() => { setCopied(!!blankId && isWaiting(blankId)) }, [blankId])
  useEffect(() => {
    if (!onboarding || !me) {
      setBlankId('')
      return
    }
    let active = true
    const key = 'cs-onboarding:' + me.id
    async function prepare() {
      let id
      try { id = sessionStorage.getItem(key) } catch { /* private mode */ }
      if (id) {
        try {
          await api.project(id)
        } catch (e) {
          if (!(e instanceof ApiError && e.status === 404)) throw e
          id = undefined
        }
      }
      if (!id) id = (await api.createProject()).id
      if (active) {
        try { sessionStorage.setItem(key, id) } catch { /* private mode */ }
        setBlankId(id)
      }
    }
    prepare().catch(e => { if (active) setErr((e as Error).message) })
    return () => { active = false }
  }, [onboarding, me])
  useEffect(() => {
    return pollWhileVisible(load, 4000)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])
  const create = async (agent = false) => {
    setCreating(true)
    try {
      const p = await api.createProject()
      nav(`/edit/${p.id}${agent ? '?agent=1' : ''}`)
    } catch (e) {
      setCreating(false)
      setErr((e as Error).message)
    }
  }
  const started = useRef(false)
  useEffect(() => {
    if (me && !started.current && new URLSearchParams(location.search).get('new') === '1') {
      started.current = true
      nav('/projects', { replace: true })
      void create()
    }
  }, [me])
  const importFile = async (f: File) => {
    setErr('')
    try {
      const doc = JSON.parse(await f.text())
      const p = await api.importProject(doc)
      nav(`/edit/${p.id}`)
    } catch (e) {
      setErr(e instanceof ApiError ? e.body.message : 'Not valid JSON: ' + String((e as Error).message))
    }
  }
  return (
    <div className="page">
      <header className="topbar">
        <Link to="/" className="brand">
          <Logo /> Celesketch
        </Link>
        <AccountControls {...account} />
      </header>
      <main className="projects">
        {!projects && !err && <p role="status" className="late">Loading projects…</p>}
        {onboarding && (
          <section className="onboard">
            <h1>{copy.onboardHeading}</h1>
            {/* Rendered before the blank project exists (its ID shows as a placeholder) so nothing pops in. */}
            <AgentSteps key={blankId} projectId={blankId} base={location.origin} onCopied={() => setCopied(true)} />
            <button className="cta" disabled={!copied || !blankId} onClick={() => nav(`/edit/${blankId}`)}>{copy.onboardWatch}</button>
          </section>
        )}
        {projects && !onboarding && (
          <div className="new-row">
            <button className="cta" disabled={creating} onClick={() => create(true)}>New with agent</button>
            <button className="btn" disabled={creating} onClick={() => create()}>New from scratch</button>
            <button className="btn" onClick={() => fileRef.current?.click()}>Import</button>
            <input ref={fileRef} type="file" accept=".json,application/json" hidden onChange={(e) => e.target.files?.[0] && importFile(e.target.files[0])} />
          </div>
        )}
        {err && <div className="toasts" role="alert"><div className="toast error">{err}</div></div>}
        {projects && !onboarding && <div className="proj-grid">
          {projects.map((p) => (
            <div key={p.id} className="proj-card">
              <Link to={`/edit/${p.id}`} className="proj-main">
                <div className="example-name">{p.name || 'Untitled'}</div>
                <div className="meta">
                  {p.components} component{p.components !== 1 && 's'} · {p.connections} connection{p.connections !== 1 && 's'}
                </div>
                <div className="status meta">{p.isPublic ? <span className="ok">Public</span> : <span className="muted">Private</span>}</div>
              </Link>
              <div className="proj-actions">
                <ProjectStar {...p} onError={setErr} onChange={updated => setProjects(current =>
                  current?.map(row => row.id === p.id ? { ...row, ...updated } : row) ?? null)} />
                {p.isPublic && (
                  <a className="icon-btn" aria-label="Open public project" href={`/p/${p.id}`} target="_blank" rel="noreferrer">
                    <Icon name="ext" />
                  </a>
                )}
                <button
                  className="icon-btn danger" aria-label={'Delete ' + (p.name || 'Untitled')}
                  onClick={async () => {
                    await api.deleteProject(p.id)
                    load()
                  }}
                >
                  <Icon name="trash" />
                </button>
              </div>
            </div>
          ))}
        </div>}
        {onboarding && (
          <div className="new-row quiet">
            <button className="text-link verb" disabled={creating} onClick={() => create()}>New from scratch</button>
            <button className="text-link verb" onClick={() => fileRef.current?.click()}>Import</button>
            <input ref={fileRef} type="file" accept=".json,application/json" hidden onChange={(e) => e.target.files?.[0] && importFile(e.target.files[0])} />
          </div>
        )}
        {projects && me && <footer className="account-footer">
          <button type="button" className="text-link verb" onClick={() => setDeleting(true)}>Delete account</button>
        </footer>}
      </main>
      {deleting && me && <DeleteAccountDialog email={me.email} projects={projects?.length ?? null}
        onClose={() => setDeleting(false)} onDeleted={accountDeleted} />}
    </div>
  )
}
