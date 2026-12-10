// Secrets are optional during local development and absent from Wrangler's generated bindings.
interface Env {
  GITHUB_CLIENT_SECRET?: string
  CUSTOMERIO_APP_API_KEY?: string
  CUSTOMERIO_CDP_API_KEY?: string
}
