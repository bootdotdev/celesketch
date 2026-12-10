import { useEffect, type ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { marketing as copy } from '../../shared/marketing'
import { Logo } from './EditorPage'

const UPDATED = 'December 10, 2026'
const contact = <a href="mailto:hello@boot.dev">hello@boot.dev</a>

function LegalPage({ title, tabTitle, children }: { title: string; tabTitle: string; children: ReactNode }) {
  // The worker sets the title on a direct visit. This covers arriving from a link inside the app.
  useEffect(() => {
    const previous = document.title
    document.title = tabTitle
    return () => { document.title = previous }
  }, [tabTitle])
  return <div className="about-page legal-page">
    <header className="home-top"><Link to="/" className="brand"><Logo /> Celesketch</Link></header>
    <main>
      <h1>{title}</h1>
      <p className="updated">Last updated {UPDATED}</p>
      {children}
      <p>Email {contact} with any questions. Celesketch is run by Ogdolo LLC, dba Boot.dev.</p>
    </main>
  </div>
}

export function PrivacyPage() {
  return <LegalPage title="Privacy policy" tabTitle={copy.privacyTitle}>
    <p>Celesketch is a free tool from Boot.dev.</p>
    <ul>
      <li>We store your email address, your projects, and either a hash of your password or your GitHub username and ID.</li>
      <li>
        We use your email for sign-in. If you leave "Keep me updated on your software courses" checked, we also subscribe
        you to Boot.dev's course emails. You can unsubscribe anytime.
      </li>
      <li>Projects are private unless you make them public. Public projects show up on Discover and in search engines.</li>
      <li>Cloudflare hosts the app and keeps standard request logs. Customer.io sends our emails.</li>
      <li>We don't sell your data or show ads.</li>
    </ul>
    <p>
      You can delete any project, or your whole account, from your projects page. It's deleted right away, though
      Cloudflare's backups can keep it for up to 30 days.
    </p>
  </LegalPage>
}

export function TermsPage() {
  return <LegalPage title="Terms of service" tabTitle={copy.termsTitle}>
    <p>Celesketch is a free tool from Boot.dev. By using it, you agree to these terms.</p>
    <ul>
      <li>Don't use it to break the law, share things you don't have the rights to, or attack the service.</li>
      <li>You keep whatever rights you have in your diagrams. You let us store them, and show the public ones to anyone.</li>
      <li>You're responsible for your account, including anything a coding agent you connect does with it.</li>
      <li>We can remove projects or accounts that break these rules, and we can change or shut down Celesketch anytime.</li>
      <li>
        Celesketch is provided as is, with no warranties. To the extent the law allows, Boot.dev isn't liable for damages or
        lost data from using it.
      </li>
    </ul>
  </LegalPage>
}
