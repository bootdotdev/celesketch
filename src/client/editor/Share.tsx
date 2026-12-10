import { useState, type RefObject } from 'react'
import { marketing } from '../../shared/marketing'
import { Icon } from '../Icon'

interface ShareProps {
  menu: RefObject<HTMLDetailsElement | null>
  name: string
  url: string
  isPublic: boolean
  /** The switch already shows the new state, so it isn't dimmed. */
  busy: boolean
  onTogglePublic: () => void
}

export function Share({ menu, name, url, isPublic, busy, onTogglePublic }: ShareProps) {
  const [status, setStatus] = useState('Copy link')
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(url)
      setStatus('Copied')
    } catch {
      setStatus('Copy failed')
    }
  }
  return <details className="more-menu share" ref={menu} onToggle={() => setStatus('Copy link')}>
    <summary className="btn share-trigger"><Icon name="share" />Share</summary>
    <div className="menu panel share-menu">
      <button className="row" type="button" role="switch" aria-label="Public access" aria-checked={isPublic}
        aria-busy={busy} onClick={() => { setStatus('Copy link'); onTogglePublic() }}>
        <Icon name={isPublic ? 'unlock' : 'lock'} />{isPublic ? 'Public' : 'Private'}
        <span className="visibility-switch" aria-hidden="true" />
      </button>
      {isPublic && <>
        <a className="row" href={'https://twitter.com/intent/tweet?' + new URLSearchParams({ text: marketing.share(name || 'my app'), url })}
          target="_blank" rel="noreferrer"><Icon name="x" />X</a>
        <a className="row" href={'https://www.linkedin.com/sharing/share-offsite/?' + new URLSearchParams({ url })}
          target="_blank" rel="noreferrer"><Icon name="linkedin" />LinkedIn</a>
        <button className="row" type="button" onClick={copy}><Icon name="link" /><span role="status">{status}</span></button>
      </>}
    </div>
  </details>
}
