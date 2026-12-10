import { create } from 'zustand'
import { api, onUnauthorized, type UserInfo } from './api'

/** undefined while unknown, null when signed out. */
interface AccountState {
  me: UserInfo | null | undefined
}

// The worker embeds the session on pages it renders, so the first paint already knows who is signed in.
function snapshot(): UserInfo | null | undefined {
  const value = document.head.dataset.account
  delete document.head.dataset.account
  return value ? JSON.parse(decodeURIComponent(value)) : undefined
}

export const useAccountStore = create<AccountState>(() => ({ me: snapshot() }))

// The store is filled once, so a session that expires (or ends in another tab) is only noticed when a request
// is refused. Clearing it then means home shows the sign-in form instead of a Projects button that bounces back.
onUnauthorized(() => useAccountStore.setState({ me: null }))

let loading: Promise<void> | null = null
export function loadAccount() {
  if (useAccountStore.getState().me !== undefined) return
  loading ??= api.me()
    .then(r => useAccountStore.setState({ me: r.user }))
    .catch(() => useAccountStore.setState({ me: null }))
    .finally(() => { loading = null })
}
