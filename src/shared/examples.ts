import type { ArchitectureDocument } from './model'

export const EXAMPLE_SAAS: ArchitectureDocument = {
  formatVersion: 1,
  name: 'Hypothetical: tiny SaaS',
  components: [
    { id: 'browser', parent: null, type: 'client', color: 'theme-1', name: 'React web app', position: [-5, 2, 2] },
    { id: 'lb', parent: null, type: 'load-balancer', color: 'theme-1', name: 'Load balancer', position: [-3, 1, 2] },
    { id: 'region', parent: null, type: 'cloud', name: 'us-east', position: [0, 0, 0] },
    { id: 'web-1', parent: 'region', type: 'page-service', color: 'theme-1', name: 'Web 1', position: [-2, 1, -2], replicaGroupId: 'web' },
    { id: 'web-2', parent: 'region', type: 'page-service', color: 'theme-1', name: 'Web 2', position: [-2, 1, 0], replicaGroupId: 'web' },
    { id: 'web-3', parent: 'region', type: 'page-service', color: 'theme-1', name: 'Web 3', position: [-2, 1, 2], replicaGroupId: 'web' },
    { id: 'db', parent: 'region', type: 'sql-database', name: 'MySQL', position: [0, -1, 0] },
    { id: 'q', parent: 'region', type: 'queue', color: 'theme-2', name: 'RabbitMQ jobs', position: [2, -1, -2] },
    { id: 'gpu', parent: 'region', type: 'gpu', color: 'theme-2', name: 'Embeddings', position: [4, -1, -2] },
  ],
  connections: [
    { id: 'c1', name: 'HTTPS', direction: 'forward', from: { componentId: 'browser' }, to: { componentId: 'lb' }, traffic: { encrypted: true, frequency: 'medium' } },
    { id: 'c2', name: 'Requests', direction: 'forward', from: { componentId: 'lb' }, to: { componentId: 'web-1' }, traffic: { frequency: 'medium' } },
    { id: 'c3', name: 'Requests', direction: 'forward', from: { componentId: 'lb' }, to: { componentId: 'web-2' }, traffic: { frequency: 'medium' } },
    { id: 'c4', name: 'Requests', direction: 'forward', from: { componentId: 'lb' }, to: { componentId: 'web-3' }, traffic: { frequency: 'medium' } },
    { id: 'c5', name: 'SQL', direction: 'both', from: { componentId: 'web-2' }, to: { componentId: 'db' } },
    { id: 'c6', name: 'Enqueue', direction: 'forward', from: { componentId: 'web-3' }, to: { componentId: 'q' } },
    { id: 'c7', name: 'Embed', direction: 'forward', from: { componentId: 'q' }, to: { componentId: 'gpu' }, traffic: { speed: 'low' } },
  ],
}
