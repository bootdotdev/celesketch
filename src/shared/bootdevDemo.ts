import type { ArchitectureDocument } from './model'
import { DEFAULT_THEME } from './themes'

export const DEMO_ID = 'bootdev'

export const bootdevDemo: ArchitectureDocument = {
  formatVersion: 1,
  name: 'Boot.dev',
  theme: DEFAULT_THEME,
  components: [
    { id: 'browser', parent: null, type: 'client', name: 'Learner browser', color: 'theme-1', position: [-1, 1, -2] },
    { id: 'cli', parent: null, type: 'desktop-app', name: 'Boot.dev CLI', color: 'theme-1', position: [1, 1, -2] },
    { id: 'pages', parent: null, type: 'cdn', name: 'Cloudflare Pages', color: 'theme-1', position: [-2, 0, 0] },
    { id: 'gke', parent: null, type: 'cluster', name: 'GKE cluster', color: 'theme-2', position: [0, 0, 0] },
    { id: 'stripe', parent: null, type: 'payments', name: 'Stripe', position: [2, 0, 0] },
    { id: 'llm', parent: null, type: 'gpu', name: 'Claude, Gemini, GPT', position: [4, 0, 0] },
    { id: 'valkey', parent: null, type: 'cache', name: 'Valkey', color: 'theme-3', position: [-1, -1, 2] },
    { id: 'postgres', parent: null, type: 'sql-database', name: 'Cloud SQL Postgres', color: 'theme-3', position: [1, -1, 2] },
    { id: 'pubsub', parent: null, type: 'queue', name: 'Pub/Sub', color: 'theme-4', position: [3, -1, 2] },

    { id: 'lesson', parent: 'browser', type: 'view', name: 'Lesson page', color: 'theme-1', position: [-2, 0, 0] },
    { id: 'editor', parent: 'browser', type: 'module', name: 'Code editor', color: 'theme-1', position: [0, 0, 0] },
    { id: 'runner', parent: 'browser', type: 'compute', name: 'Code runner', color: 'theme-1', position: [2, 0, 0] },
    { id: 'boots-panel', parent: 'browser', type: 'view', name: 'Boots chat', color: 'theme-1', position: [0, 0, 2] },

    { id: 'gateway', parent: 'gke', type: 'gateway', name: 'GKE Gateway', color: 'theme-2', position: [-2, 0, 0] },
    { id: 'api', parent: 'gke', type: 'server', name: 'Go API', color: 'theme-2', position: [0, 0, 0] },
    { id: 'sandbox', parent: 'gke', type: 'cluster', name: 'Code sandboxes', position: [2, 0, -2] },
    { id: 'worker', parent: 'gke', type: 'compute', name: 'Background worker', color: 'theme-4', position: [0, 0, 2] },

    { id: 'auth', parent: 'api', type: 'auth', name: 'Auth & rate limits', color: 'theme-2', position: [-2, 0, 0] },
    { id: 'compile', parent: 'api', type: 'handler', name: 'Compile proxy', color: 'theme-2', position: [0, 0, -2] },
    { id: 'submit', parent: 'api', type: 'handler', name: 'Submit lesson', color: 'theme-2', position: [0, 0, 0] },
    { id: 'boots', parent: 'api', type: 'handler', name: 'Boots tutor', color: 'theme-2', position: [0, 0, 2] },
    { id: 'billing', parent: 'api', type: 'handler', name: 'Stripe webhooks', color: 'theme-2', position: [2, 0, -2] },
    { id: 'progress', parent: 'api', type: 'module', name: 'XP & progress', color: 'theme-2', position: [2, 0, 0] },
    { id: 'content', parent: 'api', type: 'module', name: 'Course content', color: 'theme-2', position: [2, 0, 2] },

    { id: 'compiler-go', parent: 'sandbox', type: 'function', name: 'Go compiler', color: 'theme-2', position: [-2, 0, 0] },
    { id: 'compiler-c', parent: 'sandbox', type: 'function', name: 'C compiler', color: 'theme-2', position: [0, 0, 0] },
    { id: 'compiler-rust', parent: 'sandbox', type: 'function', name: 'Rust compiler', color: 'theme-2', position: [2, 0, 0] },
    { id: 'sql-runner', parent: 'sandbox', type: 'function', name: 'SQL runner', color: 'theme-2', position: [0, 0, 2] },
  ],
  connections: [
    { id: 'load', name: 'Nuxt app', from: { componentId: 'pages' }, to: { componentId: 'lesson' }, direction: 'forward' },
    { id: 'edit', name: 'Starter code', from: { componentId: 'lesson' }, to: { componentId: 'editor' }, direction: 'forward' },
    { id: 'run', name: 'Run code', from: { componentId: 'editor' }, to: { componentId: 'runner' }, direction: 'both' },
    { id: 'share', name: 'Current code', from: { componentId: 'editor' }, to: { componentId: 'boots-panel' }, direction: 'forward' },
    { id: 'build', name: 'Code to compile', from: { componentId: 'runner' }, to: { componentId: 'gateway' }, direction: 'both' },
    { id: 'answer', name: 'Submit answer', from: { componentId: 'lesson' }, to: { componentId: 'gateway' }, direction: 'forward', traffic: { frequency: 'high' } },
    { id: 'ask', name: 'Ask Boots', from: { componentId: 'boots-panel' }, to: { componentId: 'gateway' }, direction: 'both' },
    { id: 'cli-answer', name: 'CLI submissions', from: { componentId: 'cli' }, to: { componentId: 'gateway' }, direction: 'forward' },

    { id: 'route', name: 'API requests', from: { componentId: 'gateway' }, to: { componentId: 'auth' }, direction: 'forward', traffic: { frequency: 'high' } },
    { id: 'limits', name: 'Rate limits', from: { componentId: 'auth' }, to: { componentId: 'valkey' }, direction: 'both' },
    { id: 'to-compile', name: 'Compile requests', from: { componentId: 'auth' }, to: { componentId: 'compile' }, direction: 'forward' },
    { id: 'to-submit', name: 'Submissions', from: { componentId: 'auth' }, to: { componentId: 'submit' }, direction: 'forward', traffic: { frequency: 'high' } },
    { id: 'to-boots', name: 'Chat messages', from: { componentId: 'auth' }, to: { componentId: 'boots' }, direction: 'forward' },

    { id: 'compile-go', name: 'Go to WASM', from: { componentId: 'compile' }, to: { componentId: 'compiler-go' }, direction: 'both' },
    { id: 'compile-c', name: 'C to WASM', from: { componentId: 'compile' }, to: { componentId: 'compiler-c' }, direction: 'both' },
    { id: 'compile-rust', name: 'Rust to WASM', from: { componentId: 'compile' }, to: { componentId: 'compiler-rust' }, direction: 'both' },
    { id: 'check-sql', name: 'Check SQL', from: { componentId: 'submit' }, to: { componentId: 'sql-runner' }, direction: 'both' },

    { id: 'complete', name: 'Lesson passed', from: { componentId: 'submit' }, to: { componentId: 'progress' }, direction: 'forward', traffic: { frequency: 'high' } },
    { id: 'save', name: 'Save progress', from: { componentId: 'progress' }, to: { componentId: 'postgres' }, direction: 'forward', traffic: { frequency: 'high' } },
    { id: 'publish', name: 'Lesson events', from: { componentId: 'progress' }, to: { componentId: 'pubsub' }, direction: 'forward' },
    { id: 'jobs', name: 'Lesson events', from: { componentId: 'pubsub' }, to: { componentId: 'worker' }, direction: 'forward' },
    { id: 'leagues', name: 'League standings', from: { componentId: 'worker' }, to: { componentId: 'postgres' }, direction: 'forward' },

    { id: 'context', name: 'Lesson context', from: { componentId: 'content' }, to: { componentId: 'boots' }, direction: 'forward' },
    { id: 'prompt', name: 'Tutor prompts', from: { componentId: 'boots' }, to: { componentId: 'llm' }, direction: 'both' },
    { id: 'webhooks', name: 'Payment webhooks', from: { componentId: 'stripe' }, to: { componentId: 'billing' }, direction: 'forward' },
    { id: 'members', name: 'Memberships', from: { componentId: 'billing' }, to: { componentId: 'postgres' }, direction: 'forward' },
  ],
}
