import { pollWhileVisible } from '../wake'
import { useEffect, useId, useRef, useState } from 'react'
import { marketing as copy } from '../../shared/marketing'
import { api } from '../api'
import { Icon } from '../Icon'

// "Waiting for agent" only shows after the user copied the prompt for that project, so manual editing is never nagged.
const waitingKey = (projectId: string) => 'cs-waiting:' + projectId
export function markWaiting(projectId: string) { try { sessionStorage.setItem(waitingKey(projectId), '1') } catch { /* private mode */ } }
export function isWaiting(projectId: string) { try { return sessionStorage.getItem(waitingKey(projectId)) === '1' } catch { return false } }
export function clearWaiting(projectId: string) { try { sessionStorage.removeItem(waitingKey(projectId)) } catch { /* private mode */ } }

// A blank project ID is 32 characters; the placeholder keeps the prompt the same length while it's created.
const PENDING_ID = '·'.repeat(32)

export function CopyPrompt({ prompt, onCopied, disabled }: { prompt: string; onCopied?: () => void; disabled?: boolean }) {
  const [copied, setCopied] = useState(false)
  const [copyFailed, setCopyFailed] = useState(false)
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined)
  useEffect(() => () => clearTimeout(timer.current), [])
  return <div className="prompt-card"><code>{prompt}</code><button className="copy-action" aria-label="Copy prompt" disabled={disabled} onClick={async () => {
    setCopyFailed(false)
    try { await navigator.clipboard.writeText(prompt) } catch { setCopyFailed(true); return }
    setCopied(true)
    onCopied?.()
    clearTimeout(timer.current)
    timer.current = setTimeout(() => setCopied(false), 1500)
  }}>{/* Sized by the longer label so the button keeps its width when it confirms. */}
    <span className="swap"><span role="status">{copied ? 'Copied ✓' : 'Copy prompt'}</span><span aria-hidden="true">Copy prompt</span><span aria-hidden="true">Copied ✓</span></span>
  </button>{copyFailed && <p role="alert">Select the prompt above and copy it manually.</p>}</div>
}

// The prompt itself says what the agent will do, so the agent isn't taking that on the linked page's word.
const SKETCH_ASK = { 'local-project': 'sketch this codebase', 'public-github': 'sketch a public GitHub repo', 'from-scratch': 'sketch a new architecture' }

export function AgentSteps({ projectId, base, onCopied }: { projectId: string; base: string; onCopied?: () => void }) {
  const accordionName = useId()
  const [copied, setCopied] = useState(() => !!projectId && isWaiting(projectId))
  const [status, setStatus] = useState<{ authorizedAt: number | null; agentAt: number | null }>({ authorizedAt: null, agentAt: null })
  const connected = !!status.agentAt
  useEffect(() => {
    if (!projectId || !copied || connected) return
    const tick = () => api.agentStatus(projectId).then(setStatus).catch(() => {})
    return pollWhileVisible(tick, 2000)
  }, [copied, connected, projectId])
  const authorized = !!status.authorizedAt || connected
  const promptCard = (source: 'local-project' | 'public-github' | 'from-scratch') => (
    <CopyPrompt prompt={`Follow ${base}/setup-prompts/${source}.md to connect to Celesketch, save its MCP server for later sessions, and ${SKETCH_ASK[source]} in project ${projectId || PENDING_ID}.`}
      disabled={!projectId} onCopied={() => { markWaiting(projectId); setCopied(true); onCopied?.() }} />
  )
  return <ol className="agent-steps">
    <li><span className="step">1</span><div className="step-body">
      <details className="prompt-option" name={accordionName} open>
        <summary>{copy.onboardLocalTitle}</summary>
        <p>{copy.onboardLocal}</p>
        {promptCard('local-project')}
      </details>
      <details className="prompt-option" name={accordionName}>
        <summary>{copy.onboardGithubTitle}</summary>
        <p>{copy.onboardGithub}</p>
        {promptCard('public-github')}
      </details>
      <details className="prompt-option" name={accordionName}>
        <summary>{copy.onboardIdeaTitle}</summary>
        <p>{copy.onboardIdea}</p>
        {promptCard('from-scratch')}
      </details>
    </div></li>
    <li className={authorized ? 'done' : copied ? 'live' : ''}>
      <span className="step">{authorized ? '✓' : '2'}</span><span role="status">{connected ? 'Your agent is connected' : authorized ? 'Approved. Waiting for your agent to connect…' : copy.onboardApprove}</span>
    </li>
  </ol>
}

export function AgentDialog({ projectId, base, onClose, onCopied }: { projectId: string; base: string; onClose: () => void; onCopied?: () => void }) {
  return <div className="modal-back" onClick={onClose}><section className="modal" role="dialog" aria-modal="true" aria-label="Connect your agent"
    onClick={e => e.stopPropagation()} onKeyDown={e => {
      if (e.key === 'Escape') onClose()
      if (e.key !== 'Tab') return
      const controls = Array.from(e.currentTarget.querySelectorAll<HTMLElement>('button, summary')).filter(el => el.getClientRects().length)
      const boundary = e.shiftKey ? controls[0] : controls[controls.length - 1]
      if (e.target === boundary) {
        e.preventDefault()
        controls[e.shiftKey ? controls.length - 1 : 0].focus()
      }
    }}>
    <header><h2 className="verb">Connect your agent</h2><button autoFocus className="icon-btn" aria-label="Close" onClick={onClose}><Icon name="close" /></button></header>
    <AgentSteps projectId={projectId} base={base} onCopied={onCopied} />
  </section></div>
}
