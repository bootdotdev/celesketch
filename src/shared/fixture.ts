import type { ArchitectureDocument } from './model'

// Replica counts and traffic numbers are illustrative placeholders, not claims about production.
export const BOOTDEV_FIXTURE: ArchitectureDocument = {
  formatVersion: 1,
  name: 'Boot.dev',
  components: [
    { id: 'learners', parent: null, type: 'client', color: 'theme-1', name: "Learner's browser", position: [-6, 2, 0] },
    { id: 'cli', parent: null, type: 'desktop-app', color: 'theme-1', name: 'Boot.dev CLI', position: [-6, 2, -3] },
    { id: 'cloudflare', parent: null, type: 'cdn', color: 'theme-1', name: 'Cloudflare', position: [-3, 1, 0] },
    { id: 'gcp', parent: null, type: 'cloud', name: 'GCP', position: [0, 0, 0] },
    { id: 'github', parent: null, type: 'git', name: 'GitHub', position: [-3, -2, 0] },
    { id: 'saas', parent: null, type: 'cloud', name: 'Third-party services', position: [3, 0, -2] },

    { id: 'spa', parent: 'learners', type: 'client', color: 'theme-1', name: 'Nuxt app', position: [0, 1, 0] },
    { id: 'wasm-runners', parent: 'learners', type: 'function', color: 'theme-1', name: 'WASM code runners', position: [-2, 0, 0] },
    { id: 'shell', parent: 'learners', type: 'function', color: 'theme-1', name: 'Shell + Git', position: [2, 0, 0] },

    { id: 'nuxt', parent: 'cloudflare', type: 'page-service', color: 'theme-1', name: 'Nuxt SSR (Cloudflare Pages)', position: [0, 1, 0] },
    { id: 'edge-cache', parent: 'cloudflare', type: 'cache', color: 'theme-1', name: 'Edge cache', position: [-2, 0, 0] },
    { id: 'assets', parent: 'cloudflare', type: 'storage', color: 'theme-1', name: 'Cloudflare R2', position: [-3, -1, -3] },
    { id: 'search', parent: 'cloudflare', type: 'search', color: 'theme-1', name: 'AI Search index', position: [2, 0, 0] },
    { id: 'stream', parent: 'cloudflare', type: 'storage', color: 'theme-1', name: 'Cloudflare Stream', position: [2, 0, -2] },

    { id: 'cluster', parent: 'gcp', type: 'cluster', name: 'GKE cluster', position: [0, 1, 0] },
    { id: 'postgres', parent: 'gcp', type: 'sql-database', name: 'Postgres (Cloud SQL)', position: [-2, -1, 0] },
    { id: 'redis', parent: 'gcp', type: 'cache', name: 'Valkey', position: [2, -1, 0] },
    { id: 'pubsub', parent: 'gcp', type: 'queue', color: 'theme-2', name: 'Pub/Sub', position: [2, -1, -2] },
    { id: 'gcs', parent: 'gcp', type: 'storage', name: 'GCS buckets', position: [-5, -2, -3] },
    { id: 'cloudbuild', parent: 'gcp', type: 'cicd', name: 'Cloud Build', position: [-3, 1, -2] },
    { id: 'registry', parent: 'gcp', type: 'registry', name: 'Container registry (gcr.io)', position: [-3, 0, -2] },

    { id: 'ingress', parent: 'cluster', type: 'gateway', color: 'theme-1', name: 'GKE Gateway', position: [-3, 2, -3] },
    { id: 'api-1', parent: 'cluster', type: 'server', color: 'theme-1', name: 'Go API 1', position: [-3, 1, 0], replicaGroupId: 'api' },
    { id: 'api-2', parent: 'cluster', type: 'server', color: 'theme-1', name: 'Go API 2', position: [0, 1, 0], replicaGroupId: 'api' },
    { id: 'api-3', parent: 'cluster', type: 'server', color: 'theme-1', name: 'Go API 3', position: [3, 1, 0], replicaGroupId: 'api' },
    { id: 'worker-1', parent: 'cluster', type: 'compute', color: 'theme-2', name: 'challenge-worker', position: [-3, 0, 2] },
    { id: 'worker-2', parent: 'cluster', type: 'compute', color: 'theme-2', name: 'background-worker', position: [-1, 0, 2] },
    { id: 'discordbot', parent: 'cluster', type: 'compute', color: 'theme-2', name: 'discordbot', position: [1, 0, 2] },
    { id: 'imagegen', parent: 'cluster', type: 'asset-service', color: 'theme-2', name: 'image-gen-api', position: [3, 0, 2] },
    { id: 'sandbox', parent: 'cluster', type: 'cluster', color: 'theme-2', name: 'gVisor sandbox', position: [-3, -1, 4] },

    { id: 'submit-handler', parent: 'api-1', type: 'function', color: 'theme-1', name: 'Submit lesson', position: [0, 0, 0] },
    { id: 'auth-mw', parent: 'api-1', type: 'function', color: 'theme-1', name: 'Auth middleware', position: [0, 1, 0] },

    { id: 'compiler-go', parent: 'sandbox', type: 'compute', color: 'theme-2', name: 'compiler-go-api', position: [-2, 0, 0] },
    { id: 'compiler-rust', parent: 'sandbox', type: 'compute', color: 'theme-2', name: 'compiler-rust-api', position: [0, 0, 0] },
    { id: 'compiler-c', parent: 'sandbox', type: 'compute', color: 'theme-2', name: 'compiler-c-api', position: [2, 0, 0] },
    { id: 'courses-py', parent: 'sandbox', type: 'compute', color: 'theme-2', name: 'courses-py-api', position: [-2, 0, 2] },
    { id: 'courses-js', parent: 'sandbox', type: 'compute', color: 'theme-2', name: 'courses-js-api', position: [0, 0, 2] },
    { id: 'courses-sql', parent: 'sandbox', type: 'compute', color: 'theme-2', name: 'courses-sql-api', position: [2, 0, 2] },

    { id: 'payments', parent: 'saas', type: 'payments', color: 'theme-3', name: 'Stripe', position: [0, 0, 0] },
    { id: 'customerio', parent: 'saas', type: 'messaging', color: 'theme-3', name: 'Customer.io', position: [2, 0, 0] },
    { id: 'discord', parent: 'saas', type: 'messaging', color: 'theme-3', name: 'Discord', position: [-2, 0, 0] },
    { id: 'ai', parent: 'saas', type: 'cloud', name: 'AI providers', position: [0, 1, -2] },
    { id: 'ads', parent: 'saas', type: 'cloud', name: 'Analytics + ads', position: [0, -1, 2] },

    { id: 'openai', parent: 'ai', type: 'gpu', color: 'theme-3', name: 'OpenAI', position: [-2, 0, 0] },
    { id: 'anthropic', parent: 'ai', type: 'gpu', color: 'theme-3', name: 'Anthropic', position: [0, 0, 0] },
    { id: 'gemini', parent: 'ai', type: 'gpu', color: 'theme-3', name: 'Gemini (Vertex AI)', position: [2, 0, 0] },
    { id: 'elevenlabs', parent: 'ai', type: 'gpu', color: 'theme-3', name: 'ElevenLabs', position: [0, 0, 2] },

    { id: 'posthog', parent: 'ads', type: 'observability', color: 'theme-3', name: 'PostHog', position: [0, 0, 0] },
    { id: 'ga', parent: 'ads', type: 'observability', color: 'theme-3', name: 'Google Analytics', position: [-2, 0, 0] },
    { id: 'meta', parent: 'ads', type: 'observability', color: 'theme-3', name: 'Meta', position: [2, 0, 0] },
  ],
  connections: [
    { id: 'page-requests', name: 'Page requests', direction: 'forward', from: { componentId: 'spa' }, to: { componentId: 'nuxt' }, traffic: { encrypted: true, frequency: 'high' } },
    { id: 'video', name: 'Video streaming', direction: 'forward', from: { componentId: 'stream' }, to: { componentId: 'spa' }, traffic: { encrypted: true, thickness: 'medium' } },
    { id: 'product-analytics', name: 'Product events', direction: 'forward', from: { componentId: 'spa' }, to: { componentId: 'posthog' }, traffic: { encrypted: true, frequency: 'medium' } },
    { id: 'run-in-browser', name: 'Run lesson code', direction: 'both', from: { componentId: 'spa' }, to: { componentId: 'wasm-runners' } },
    { id: 'shell-cmds', name: 'Shell commands', direction: 'both', from: { componentId: 'spa' }, to: { componentId: 'shell' } },
    { id: 'cli-api', name: 'CLI lessons', direction: 'forward', from: { componentId: 'cli' }, to: { componentId: 'ingress' }, traffic: { encrypted: true, frequency: 'medium' } },

    { id: 'api-calls', name: 'API calls', direction: 'forward', from: { componentId: 'nuxt' }, to: { componentId: 'ingress' }, traffic: { encrypted: true, frequency: 'high', speed: 'medium' } },
    { id: 'telemetry', name: 'Telemetry', direction: 'forward', from: { componentId: 'nuxt' }, to: { componentId: 'ingress' }, traffic: { encrypted: true, frequency: 'medium' } },
    { id: 'edge-lookup', name: 'Cache lookups', direction: 'both', from: { componentId: 'nuxt' }, to: { componentId: 'edge-cache' }, traffic: { frequency: 'medium', speed: 'high' } },
    { id: 'asset-fetch', name: 'Asset fetches', direction: 'forward', from: { componentId: 'nuxt' }, to: { componentId: 'assets' }, traffic: { frequency: 'medium' } },
    { id: 'search-queries', name: 'Search queries', direction: 'both', from: { componentId: 'nuxt' }, to: { componentId: 'search' }, traffic: { frequency: 'medium' } },
    { id: 'checkout', name: 'Checkout', direction: 'forward', from: { componentId: 'nuxt' }, to: { componentId: 'payments' }, traffic: { encrypted: true, frequency: 'low' } },

    { id: 'route-1', name: 'Routed requests', direction: 'forward', from: { componentId: 'ingress' }, to: { componentId: 'api-1' }, traffic: { frequency: 'medium' } },
    { id: 'route-2', name: 'Routed requests', direction: 'forward', from: { componentId: 'ingress' }, to: { componentId: 'api-2' }, traffic: { frequency: 'medium' } },
    { id: 'route-3', name: 'Routed requests', direction: 'forward', from: { componentId: 'ingress' }, to: { componentId: 'api-3' }, traffic: { frequency: 'medium' } },
    { id: 'auth-to-submit', name: 'Authenticated request', direction: 'forward', from: { componentId: 'auth-mw' }, to: { componentId: 'submit-handler' } },
    { id: 'progress-writes', name: 'Progress writes', direction: 'forward', from: { componentId: 'submit-handler' }, to: { componentId: 'postgres' }, traffic: { encrypted: true, frequency: 'medium', speed: 'high' } },
    { id: 'queries-2', name: 'Queries', direction: 'both', from: { componentId: 'api-2' }, to: { componentId: 'postgres' }, traffic: { frequency: 'medium' } },
    { id: 'sessions', name: 'Rate limits + cache', direction: 'both', from: { componentId: 'api-3' }, to: { componentId: 'redis' }, traffic: { encrypted: true, frequency: 'medium', speed: 'high' } },
    { id: 'enqueue', name: 'Publish events', direction: 'forward', from: { componentId: 'api-2' }, to: { componentId: 'pubsub' }, traffic: { frequency: 'medium' } },
    { id: 'jobs-1', name: 'Challenge jobs', direction: 'forward', from: { componentId: 'pubsub' }, to: { componentId: 'worker-1' }, traffic: { frequency: 'medium' } },
    { id: 'jobs-2', name: 'Lesson events', direction: 'forward', from: { componentId: 'pubsub' }, to: { componentId: 'worker-2' }, traffic: { frequency: 'medium' } },
    { id: 'run-1', name: 'Verify challenges', direction: 'forward', from: { componentId: 'worker-1' }, to: { componentId: 'sandbox' } },
    { id: 'run-2', name: 'Compile, run, grade', direction: 'forward', from: { componentId: 'api-1' }, to: { componentId: 'sandbox' } },
    { id: 'certificates', name: 'Render certificates', direction: 'forward', from: { componentId: 'api-3' }, to: { componentId: 'imagegen' } },
    { id: 'images', name: 'Rendered images', direction: 'forward', from: { componentId: 'imagegen' }, to: { componentId: 'gcs' } },

    { id: 'ci', name: 'CI builds', direction: 'forward', from: { componentId: 'github' }, to: { componentId: 'cloudbuild' } },
    { id: 'push', name: 'Push images', direction: 'forward', from: { componentId: 'cloudbuild' }, to: { componentId: 'registry' } },
    { id: 'pulls', name: 'Image pulls', direction: 'forward', from: { componentId: 'registry' }, to: { componentId: 'cluster' } },
    { id: 'oauth', name: 'GitHub OAuth', direction: 'both', from: { componentId: 'api-2' }, to: { componentId: 'github' }, traffic: { encrypted: true } },

    { id: 'tutor', name: 'AI tutor prompts', direction: 'both', from: { componentId: 'api-3' }, to: { componentId: 'openai' }, traffic: { encrypted: true, speed: 'low', frequency: 'low' } },
    { id: 'webhooks', name: 'Payment webhooks', direction: 'forward', from: { componentId: 'payments' }, to: { componentId: 'api-1' }, traffic: { encrypted: true } },
    { id: 'emails', name: 'Lifecycle emails', direction: 'forward', from: { componentId: 'worker-2' }, to: { componentId: 'customerio' }, traffic: { encrypted: true } },
    { id: 'discord-gateway', name: 'Discord gateway', direction: 'both', from: { componentId: 'discordbot' }, to: { componentId: 'discord' }, traffic: { encrypted: true, frequency: 'low' } },
    { id: 'conversions', name: 'Ad conversions', direction: 'forward', from: { componentId: 'worker-2' }, to: { componentId: 'ads' }, traffic: { encrypted: true } },

    // an intentionally unfinished end
    { id: 'analytics', name: 'Analytics export (TBD)', direction: 'forward', from: { componentId: 'postgres' }, to: { parent: 'gcp', position: [-4, -1, 0] }, traffic: { frequency: 'low' } },
  ],
}
