import { describe, expect, it } from 'vitest'
import { pageHead, sitemap } from './discovery'
import type { ProjectRow } from './db'

const base = 'https://celesketch.com'
const draft = { id: 'private', name: 'Secret rename', description: 'Private notes', is_public: 0 } as ProjectRow
const published = { ...draft, id: 'public', name: 'Map "<Atlas>"', components: 8, is_public: 1, revision: 1, description: 'Overview', updated_at: '2026-11-29T00:00:00Z' }

describe('public discovery', () => {
  it('gives private projects the same metadata as missing projects', () => {
    expect(pageHead(base, '/p/private', draft)).toEqual(pageHead(base, '/p/private'))
    const head = pageHead(base, '/p/public', published)
    expect(head.tags).toContain('Map &quot;&lt;Atlas&gt;&quot;')
    expect(head.tags).toContain('8 components')
    expect(JSON.stringify(head)).not.toMatch(/Secret rename|Private notes/)
  })
  it('includes only public project URLs and uses the last edit time', () => {
    const xml = sitemap(base, [draft, published])
    expect(xml).not.toContain('/p/private')
    expect(xml).toContain('/p/public</loc><lastmod>' + published.updated_at)
  })
})
