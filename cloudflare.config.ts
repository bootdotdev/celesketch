import { bindings, defineConfig, exports } from "cf/config";

// D1 migrations live in ./migrations, the default for `cf d1 migrations apply` (see package.json scripts).
export default defineConfig(({ mode }) => {
	// `cf dev` only fills `bindings.secret()` values from .dev.vars, so in development PUBLIC_URL and GITHUB_CLIENT_ID
	// come from .dev.vars too (see .dev.vars.example). The Worker treats every one of these as optional.
	const dev = mode === "development";
	return {
		accountId: "457aa2d0c7c1dc66571f034320e9afea",
		worker: {
			name: "celesketch",
			compatibilityDate: "2026-11-01",
			compatibilityFlags: [
				"nodejs_compat",
			],
			entrypoint: "src/worker/index.ts",
			// www.celesketch.com is attached once by hand as a Workers custom domain (the bare domain redirects to it
			// through a Cloudflare Redirect Rule), so CI needs no DNS permission.
			workersDev: false,
			observability: {
				enabled: true,
			},
			assets: {
				notFoundHandling: "single-page-application",
				runWorkerFirst: [
					"/",
					"/about",
					"/discover",
					"/projects",
					"/terms",
					"/privacy",
					"/p/*",
					"/og/*",
					"/sitemap.xml",
					"/robots.txt",
					"/api/*",
					"/mcp",
					"/mcp/*",
					"/.well-known/*",
					"/authorize",
					"/token",
					"/register",
					"/agent-setup.md",
					"/setup-prompts/*",
				],
			},
			env: {
				PUBLIC_URL: dev ? bindings.secret() : bindings.text("https://www.celesketch.com"),
				GITHUB_CLIENT_ID: dev ? bindings.secret() : bindings.text("Ov23liPhwzyQRXgnURDW"),
				// Set with `cf workers secrets update <NAME> --worker celesketch`. Deploys check that they exist.
				GITHUB_CLIENT_SECRET: bindings.secret(),
				CUSTOMERIO_APP_API_KEY: bindings.secret(),
				CUSTOMERIO_CDP_API_KEY: bindings.secret(),
				DB: bindings.d1({
					name: "celesketch-projects",
					id: "6732c229-ea8c-400b-a5e4-b6fddc781149",
				}),
				OAUTH_KV: bindings.kv({
					id: "03073da924464afda052e67cdd941e65",
				}),
				PREVIEWS: bindings.r2({
					name: "celesketch-previews",
				}),
				PROJECTS: bindings.durableObject({
					worker: "celesketch",
					exportName: "ProjectStore",
				}),
				API_LIMIT: bindings.rateLimit({
					namespace: "614001",
					simple: {
						limit: 1200,
						period: 60,
					},
				}),
				REGISTER_LIMIT: bindings.rateLimit({
					namespace: "614002",
					simple: {
						limit: 20,
						period: 60,
					},
				}),
				ASSETS: bindings.assets(),
			},
			// Both SQLite namespaces are live: ProjectStore holds projects, ProjectDO is the retained alpha namespace.
			exports: {
				ProjectDO: exports.durableObject({
					storage: "sqlite",
				}),
				ProjectStore: exports.durableObject({
					storage: "sqlite",
				}),
			},
		},
	};
});
