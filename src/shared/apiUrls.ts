/** API paths built in one place, so the worker's preload hints match the client's requests exactly. */
export const apiUrls = {
  discover: (cursor: string | null = null) => '/api/discover' + (cursor ? '?' + new URLSearchParams({ cursor }) : ''),
  projects: '/api/projects',
  publicProject: (id: string) => `/api/public/${encodeURIComponent(id)}`,
}
