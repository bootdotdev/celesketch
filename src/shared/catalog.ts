// Types describe silhouettes, not products: put
// product names (Postgres, Redis, Nuxt…) in the name.

export interface ComponentType {
  type: string
  label: string
  category: 'Software' | 'Clients' | 'Edge & network' | 'Security' | 'Compute' | 'Data' | 'Operations' | 'External services' | 'Containers' | 'Other'
  keywords: string[]
  container?: boolean
  description: string
}

export const CATALOG: ComponentType[] = [
  { type: 'view', keywords: ['page', 'screen', 'menu', 'pane', 'window'], label: 'View', category: 'Software', description: 'A significant screen, menu or pane such as a lesson view or timeline.' },
  { type: 'module', keywords: ['internal', 'package', 'subsystem', 'renderer'], label: 'Module', category: 'Software', description: 'A coherent piece of code maintained in this project, such as its Markdown widget renderer.' },
  { type: 'code-dependency', keywords: ['library', 'framework', 'sdk', 'import', 'vendored', 'package'], label: 'Code dependency', category: 'Software', description: 'Code imported, bundled or linked into the project whose source of truth lives elsewhere, such as CodeMirror.' },
  { type: 'algorithm', keywords: ['calculation', 'parser', 'solver', 'transformation'], label: 'Algorithm', category: 'Software', description: 'A computation worth tracing from inputs to results, such as pathfinding or syntax highlighting.' },
  { type: 'handler', keywords: ['callback', 'event', 'command', 'endpoint', 'listener'], label: 'Handler', category: 'Software', description: 'An entry point that turns a request, command or event into application work.' },
  { type: 'file-system', keywords: ['filesystem', 'files', 'directories', 'workspace', 'disk'], label: 'File system', category: 'Data', description: 'Local files or directories that software reads, writes or watches. Name the resource, such as Project workspace.' },
  { type: 'client', keywords: ['browser', 'website', 'web app', 'frontend', 'spa'], label: 'Web client', category: 'Clients', description: 'A website or web app running in a browser. A floating browser window.' },
  { type: 'iot', keywords: ['device', 'sensor', 'camera', 'microphone', 'router', 'embedded', 'smart home'], label: 'IoT device', category: 'Clients', description: 'Sensors, smart devices, and embedded hardware that talk to the system. A small sensor puck sending out radio ripples.' },
  { type: 'desktop-app', keywords: ['electron', 'cli', 'terminal', 'native', 'mac', 'windows'], label: 'Desktop app', category: 'Clients', description: 'A native desktop application (Electron, macOS/Windows apps) or a CLI. A computer.' },
  { type: 'mobile-app', keywords: ['ios', 'android', 'react native', 'flutter', 'phone', 'app'], label: 'Mobile app', category: 'Clients', description: 'A native iOS or Android app. A phone.' },
  { type: 'cdn', keywords: ['cloudflare', 'fastly', 'akamai', 'cloudfront', 'edge'], label: 'CDN / edge network', category: 'Edge & network', description: 'A glowing Earth: a globally distributed edge network.' },
  { type: 'load-balancer', keywords: ['lb', 'alb', 'elb', 'haproxy', 'traffic distribution'], label: 'Load balancer', category: 'Edge & network', description: 'Spreads traffic across replicas. One intake feeds packets to three outlets in turn.' },
  { type: 'gateway', keywords: ['api gateway', 'kong', 'nginx', 'ingress', 'traefik', 'envoy', 'reverse proxy', 'rate limit'], label: 'Ingress / API gateway', category: 'Edge & network', description: 'Where traffic enters: an ingress, API gateway, or reverse proxy, including rate limiting, quotas, and routing (Kong, nginx, AWS API Gateway). A gate that traffic passes through.' },
  { type: 'server', keywords: ['api', 'backend', 'rest', 'express', 'django', 'rails', 'go', 'node'], label: 'API service', category: 'Compute', description: 'Answers API requests with structured data.' },
  { type: 'page-service', keywords: ['ssr', 'nuxt', 'next', 'nextjs', 'html', 'server rendering'], label: 'Page service', category: 'Compute', description: 'Renders HTML pages for browsers.' },
  { type: 'asset-service', keywords: ['static', 'assets', 'images', 'files', 'media', 'video'], label: 'Asset service', category: 'Compute', description: 'Delivers static files, images, and video.' },
  { type: 'compute', keywords: ['background job', 'cron', 'sidekiq', 'celery', 'consumer', 'queue worker', 'batch', 'etl', 'bot'], label: 'Worker', category: 'Compute', description: 'Background work that is not waiting on a caller: queue consumers, cron jobs, schedulers, batch/ETL jobs, bots. A slowly turning Möbius strip: a loop that never ends.' },
  { type: 'function', keywords: ['lambda', 'serverless', 'cloud function', 'edge function', 'cloudflare worker', 'handler'], label: 'Function', category: 'Compute', description: 'A callable compute unit such as a serverless or edge function. An upright hex tile with a glowing λ.' },
  { type: 'gpu', keywords: ['ai', 'llm', 'openai', 'anthropic', 'claude', 'gemini', 'gpt', 'model', 'inference', 'ml', 'elevenlabs'], label: 'AI / LLM', category: 'Compute', description: 'Any AI model: a hosted LLM API (OpenAI, Anthropic, Gemini, ElevenLabs) or GPUs you run yourself. A GPU card with slowly turning fans.' },
  { type: 'search', keywords: ['elasticsearch', 'algolia', 'typesense', 'meilisearch', 'opensearch', 'full text'], label: 'Search index', category: 'Data', description: 'Full-text search (Typesense, Algolia, Elasticsearch). A magnifying glass scanning a document.' },
  { type: 'warehouse', keywords: ['bigquery', 'snowflake', 'redshift', 'clickhouse', 'databricks', 'analytics db'], label: 'Data warehouse', category: 'Data', description: 'Analytics storage (BigQuery, Snowflake, Redshift). A tower of thin slabs with a query scanning down through it.' },
  { type: 'vector-database', keywords: ['pinecone', 'pgvector', 'weaviate', 'qdrant', 'embeddings', 'rag'], label: 'Vector database', category: 'Data', description: 'Embeddings for AI search (Pinecone, pgvector, Weaviate). A cloud of points drifting into clusters.' },
  { type: 'timeseries-database', keywords: ['prometheus', 'influxdb', 'timescale', 'metrics db'], label: 'Time-series database', category: 'Data', description: 'Metrics and time-stamped data (Prometheus, InfluxDB, TimescaleDB). Stacked discs wrapped in a scrolling line chart.' },
  { type: 'cold-storage', keywords: ['glacier', 'backup', 'archive', 'snapshot', 'coldline', 'tape'], label: 'Backup / cold storage', category: 'Data', description: 'Cheap, massive, slow-to-reach storage for backups, snapshots, and archives (S3 Glacier, Coldline, tape). Snow-capped mountain peaks.' },
  { type: 'sql-database', keywords: ['postgres', 'postgresql', 'mysql', 'mariadb', 'rds', 'aurora', 'cloud sql', 'sqlite', 'sql server', 'supabase', 'neon', 'planetscale', 'cockroach'], label: 'SQL database', category: 'Data', description: 'Counter-rotating disks with activity lights along their rims.' },
  { type: 'nosql-database', keywords: ['mongodb', 'dynamo', 'dynamodb', 'firestore', 'cassandra', 'couchbase'], label: 'NoSQL database', category: 'Data', description: 'Stacked hexagonal disks turning in alternating directions.' },
  { type: 'storage', keywords: ['s3', 'gcs', 'r2', 'blob', 'bucket', 'minio'], label: 'Object storage', category: 'Data', description: 'A bucket.' },
  { type: 'cache', keywords: ['redis', 'valkey', 'memcached', 'elasticache'], label: 'Cache', category: 'Data', description: 'A memory block with a spinning lightning bolt and cycling buttons.' },
  { type: 'queue', keywords: ['queue', 'kafka', 'sqs', 'sns', 'pubsub', 'rabbitmq', 'nats', 'kinesis', 'event bus', 'topic'], label: 'Stream', category: 'Data', description: 'Anything that moves messages or events: a queue, a pub/sub topic, an event stream, or a stream-processing pipeline (SQS, Kafka, Pub/Sub, SNS, Flink). Packets flowing through an open frame.' },
  { type: 'messaging', keywords: ['email', 'sms', 'push', 'twilio', 'sendgrid', 'ses', 'customer.io', 'discord', 'slack', 'mailgun'], label: 'Email & messaging', category: 'External services', description: 'Email, SMS, chat, and notifications (Customer.io, SES, Twilio, Discord). A glowing envelope.' },
  { type: 'payments', keywords: ['stripe', 'paypal', 'billing', 'checkout', 'braintree', 'bank'], label: 'Payments API', category: 'External services', description: 'A payment or financial provider (Stripe, PayPal, a bank). A bank with glowing coins in orbit.' },
  { type: 'auth', keywords: ['login', 'sso', 'oauth', 'auth0', 'clerk', 'cognito', 'okta', 'identity', 'jwt'], label: 'Auth / identity', category: 'Security', description: 'Sign-in, session management and credential handling, including external identity providers. A digital padlock with its key turning.' },
  { type: 'firewall', keywords: ['waf', 'security group', 'ddos', 'shield'], label: 'Firewall / WAF', category: 'Security', description: 'Traffic filtering and protection (Cloudflare WAF, security groups, DDoS protection). A glowing hex shield.' },
  { type: 'observability', keywords: ['monitoring', 'analytics', 'posthog', 'datadog', 'grafana', 'prometheus', 'sentry', 'logs', 'metrics', 'tracing', 'google analytics'], label: 'Monitoring & analytics', category: 'Operations', description: 'Metrics, logs, product analytics, and alerting (PostHog, Datadog, Grafana, Google Analytics). A heartbeat line sweeping across a vital-signs monitor.' },
  { type: 'cicd', keywords: ['ci', 'cd', 'github actions', 'cloud build', 'jenkins', 'circleci', 'deploy', 'pipeline'], label: 'Build & deploy', category: 'Operations', description: 'Source control and CI/CD (GitHub, Cloud Build, container registries). A thick infinity loop with orbs circulating.' },
  { type: 'git', keywords: ['github', 'gitlab', 'bitbucket', 'gitea', 'repo', 'source control'], label: 'Git server', category: 'Operations', description: 'Source control (GitHub, GitLab, Gitea, Bitbucket): where the deploy pipeline starts. A branching commit graph with commits flowing along it.' },
  { type: 'registry', keywords: ['docker hub', 'ghcr', 'ecr', 'artifact registry', 'npm', 'images', 'containers'], label: 'Container registry', category: 'Operations', description: 'Where built images and artifacts live (Docker Hub, GHCR, Artifact Registry, ECR, npm). A stack of shipping containers with an image moving between bays.' },
  { type: 'cloud', keywords: ['gcp', 'google cloud', 'aws', 'amazon', 'azure', 'region', 'account', 'vpc', 'project', 'oracle', 'digitalocean', 'linode', 'hetzner', 'cloudflare account'], label: 'Cloud', category: 'Containers', container: true, description: 'A cloud provider, account, or region (GCP, AWS…). A slowly morphing cloud with a neon rim.' },
  { type: 'cluster', keywords: ['kubernetes', 'k8s', 'gke', 'eks', 'aks', 'nomad', 'swarm', 'ecs', 'fleet'], label: 'Cluster', category: 'Containers', container: true, description: 'A Kubernetes or compute cluster.' },
  { type: 'box', keywords: ['other', 'misc', 'custom', 'thing'], label: 'Generic component', category: 'Other', description: 'Anything else. A circuit chip that supports nesting and wiring like any other type.' },
]

export const CATALOG_BY_TYPE: Record<string, ComponentType> = Object.fromEntries(CATALOG.map((t) => [t.type, t]))

export function typeInfo(type: string): ComponentType {
  return CATALOG_BY_TYPE[type] ?? CATALOG_BY_TYPE.box
}

export const GRID_PADDING = [4, 1, 4] as const
export const CELL = 1.7
export const UNIT = 1.3

export interface Box {
  min: [number, number, number]
  max: [number, number, number]
}

export function cellCenter(p: [number, number, number]): [number, number, number] {
  return [p[0] * CELL, p[1] * CELL, p[2] * CELL]
}

export function boundsOf(c: { position: [number, number, number] }): Box {
  const [x, y, z] = cellCenter(c.position)
  const h = UNIT / 2
  return { min: [x - h, y - h, z - h], max: [x + h, y + h, z + h] }
}

export function boxCenter(b: Box): [number, number, number] {
  return [(b.min[0] + b.max[0]) / 2, (b.min[1] + b.max[1]) / 2, (b.min[2] + b.max[2]) / 2]
}

export function labelAnchorOf(c: { position: [number, number, number] }): [number, number, number] {
  const b = boundsOf(c)
  return [(b.min[0] + b.max[0]) / 2, b.min[1] - 0.24, b.max[2]]
}

export function componentBadge(children: number, links: number): string {
  const counts = []
  if (children) counts.push(`${children} inside`)
  if (links) counts.push(`${links} ${links === 1 ? 'connection' : 'connections'}`)
  return counts.join(' · ')
}
