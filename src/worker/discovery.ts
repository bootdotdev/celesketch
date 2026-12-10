import { marketing as copy } from '../shared/marketing'
import type { ProjectRow } from './db'

const xml = (value: string) => value.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;')

export function pageHead(base: string, path: string, project?: ProjectRow) {
  const pub = project?.is_public ? project : undefined
  const name = pub?.name || 'Untitled'
  const title = pub ? name + ' · Celesketch' : path === '/about' ? copy.aboutTitle
    : path === '/discover' ? 'Discover projects · Celesketch' : copy.headline + ' · Celesketch'
  const description = pub ? copy.projectDescription(name, pub.components ?? 0) : path === '/about' ? copy.aboutBody : copy.description
  const url = new URL(path, base).href
  const image = new URL(pub ? '/og/' + pub.id + '.png?v=' + pub.revision : '/social.png', base).href
  const tags = Object.entries({ title, description, image, url, type: 'website', site_name: 'Celesketch' })
    .map(([key, value]) => `<meta property="og:${key}" content="${xml(value)}">`).join('\n')
  const schema = JSON.stringify({ '@context': 'https://schema.org', '@type': 'WebApplication', name: 'Celesketch', url, description, applicationCategory: 'DeveloperApplication', operatingSystem: 'Web', publisher: { '@type': 'Organization', name: 'Boot.dev', url: 'https://www.boot.dev' } }).replace(/</g, '\\u003c')
  return { title, tags: `<meta name="description" content="${xml(description)}"><link rel="canonical" href="${xml(url)}">${tags}<meta name="twitter:card" content="summary_large_image">` + (path === '/' ? `<script type="application/ld+json">${schema}</script>` : '') }
}

export function sitemap(base: string, projects: Pick<ProjectRow, 'id' | 'updated_at' | 'is_public'>[]) {
  const entry = (path: string, at?: string | null) => `<url><loc>${xml(new URL(path, base).href)}</loc>${at ? '<lastmod>' + xml(at) + '</lastmod>' : ''}</url>`
  return '<?xml version="1.0" encoding="UTF-8"?><urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">' + entry('/') + entry('/about') + entry('/discover') + projects.filter(p => p.is_public).map(p => entry('/p/' + p.id, p.updated_at)).join('') + '</urlset>'
}
