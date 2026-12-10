import { defineConfig } from 'vitest/config'

// Tests cover the pure shared/core logic, so they skip the Cloudflare plugin.
export default defineConfig({ test: { include: ['src/**/*.test.ts'] } })
