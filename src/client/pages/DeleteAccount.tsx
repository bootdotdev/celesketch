import { useEffect, useRef, useState } from 'react'
import { api, ApiError } from '../api'
import { Icon } from '../Icon'

function whatGetsDeleted(email: string, projects: number | null) {
  const account = <>the account for <strong>{email}</strong></>
  if (projects === 0) return <>This permanently deletes {account}.</>
  if (projects === 1) return <>This permanently deletes {account} and its project.</>
  return <>This permanently deletes {account} and all{projects ? ' ' + projects : ''} of its projects.</>
}

/** Nothing is sent until the user types "delete", and the server checks the word again. */
export function DeleteAccountDialog({ email, projects, onClose, onDeleted }: {
  email: string
  projects: number | null
  onClose: () => void
  onDeleted: () => void
}) {
  const dialog = useRef<HTMLDialogElement>(null)
  const input = useRef<HTMLInputElement>(null)
  const [typed, setTyped] = useState('')
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  useEffect(() => {
    if (!dialog.current?.open) dialog.current?.showModal()
    input.current?.focus()
  }, [])
  const confirmed = typed.trim().toLowerCase() === 'delete'
  const close = () => dialog.current?.close()
  async function submit(event: React.FormEvent) {
    event.preventDefault()
    if (!confirmed || busy) return
    setBusy(true)
    setErr('')
    try {
      await api.deleteAccount(typed)
      onDeleted()
    } catch (e) {
      setErr(e instanceof ApiError ? e.body.message : 'Your account could not be deleted. Try again.')
      setBusy(false)
    }
  }
  return <dialog ref={dialog} className="modal confirm-dialog" aria-labelledby="delete-account-title" aria-describedby="delete-account-detail"
    onCancel={e => { if (busy) e.preventDefault() }} onClose={onClose}
    onClick={e => { if (e.target === dialog.current && !busy) close() }}>
    <form onSubmit={submit}>
      <header>
        <h2 id="delete-account-title" className="verb">Delete account</h2>
        <button type="button" className="icon-btn" aria-label="Close" disabled={busy} onClick={close}><Icon name="close" /></button>
      </header>
      <div id="delete-account-detail">
        <p>{whatGetsDeleted(email, projects)}</p>
        <p>{projects === 0 ? 'Connected agents lose access.' : 'Public links stop working and connected agents lose access.'} You can't undo this.</p>
      </div>
      <label className="confirm-word">
        <span>Type <strong>delete</strong> to confirm</span>
        <input ref={input} value={typed} onChange={e => setTyped(e.target.value)} disabled={busy}
          autoComplete="off" autoCapitalize="none" autoCorrect="off" spellCheck={false} enterKeyHint="done" />
      </label>
      {err && <p className="err" role="alert">{err}</p>}
      <div className="confirm-actions">
        <button type="button" className="btn" disabled={busy} onClick={close}>Cancel</button>
        <button type="submit" className="btn destructive" disabled={!confirmed || busy}>{busy ? 'Deleting…' : 'Delete account'}</button>
      </div>
    </form>
  </dialog>
}
