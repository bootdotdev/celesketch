import localProject from './setup-prompts/local-project.md?raw'
import publicGithub from './setup-prompts/public-github.md?raw'
import fromScratch from './setup-prompts/from-scratch.md?raw'

export const setupSources = new Map([
  ['/setup-prompts/local-project.md', localProject],
  ['/setup-prompts/public-github.md', publicGithub],
  ['/setup-prompts/from-scratch.md', fromScratch],
])

export const modelingSource = `Model what the user asked for: a public GitHub repository (clone it into a fresh temporary directory), an architecture they described, or otherwise the project in the current folder. If none of those applies, ask what to model before creating components.`

export function agentSetup(base: string, source = modelingSource) {
  const url = base + '/mcp'
  return new Response(`# Connect Celesketch

Celesketch is a remote MCP server at ${url}. If you already have its tools, call \`ping\` with the project ID from the user prompt. If that succeeds, the server is already saved: skip to **Build the map**.

## 1. Start sign-in

\`\`\`sh
curl -s -X POST ${base}/api/agent/connect -H 'Content-Type: application/json' \\
  -d '{"projectId":"<project id from the user prompt>","client":"<your name, e.g. Claude Code>"}'
\`\`\`

The response has \`code\` and \`url\`.

## 2. Open the approval page for the user

Open \`url\` in the user's default browser yourself: \`open "<url>"\` on macOS, \`xdg-open "<url>"\` on Linux, \`start "" "<url>"\` on Windows. Then tell the user, in one sentence, to click **Approve** in the Celesketch tab you opened. Only show the URL if you could not open a browser.

## 3. Wait for approval

Pick a directory outside any git repository, such as one from \`mktemp -d\`, and use its literal path as \`<dir>\` from here on. Then run:

\`\`\`sh
for i in $(seq 40); do
  s=$(curl -s -o <dir>/token.json -w '%{http_code}' -X POST ${base}/api/agent/token -H 'Content-Type: application/json' -d '{"code":"<code>"}')
  [ "$s" = 202 ] || break
  sleep 2
done
[ "$s" = 200 ] && sed -E 's/.*"accessToken":"([^"]+)".*/\\1/' <dir>/token.json > <dir>/token && rm <dir>/token.json
echo "$s"
\`\`\`

It prints the last status:

- **200**: approved. The access token is now in \`<dir>/token\`.
- **202**: the user has not approved yet. Run it again.
- **403**: the user denied it. Stop and tell them.
- **410**: expired. Start again from step 1.

The token must never appear in your output, in chat, or in a file tracked by git.

## 4. Call the tools over HTTP

Clients load MCP servers only when a session starts, so in this session call the tools with this helper, even if you already have celesketch tools. Put the project ID from the user prompt in its third line:

\`\`\`sh
cat > <dir>/cs <<'EOF'
#!/bin/sh
# cs: list the tools.  cs <tool>: show its arguments.  cs <tool> '<arguments as JSON>': call it.
u="${url}/tools\${1:+/$1}?projectId=<project id>"
h="Authorization: Bearer $(cat "$(dirname "$0")/token")"
if [ $# -lt 2 ]; then curl -s "$u" -H "$h"; else curl -s "$u" -H "$h" -H 'Content-Type: application/json' -d "$2"; fi
EOF
chmod +x <dir>/cs
<dir>/cs ping '{}'
\`\`\`

The helper adds \`projectId\` to every call, so leave it out of the arguments. Keep the arguments in single quotes.

## 5. Save the server for later sessions

So that new sessions have the tools built in, add an HTTP MCP server named **celesketch** at ${url} with the header \`Authorization: Bearer <token>\` to user-level configuration, replacing any existing celesketch entry.

- Claude Code: \`claude mcp remove celesketch --scope user; claude mcp add --scope user --transport http celesketch ${url} --header "Authorization: Bearer $(cat <dir>/token)"\`
- Gemini CLI: \`gemini mcp remove celesketch; gemini mcp add --transport http celesketch ${url} --header "Authorization: Bearer $(cat <dir>/token)"\`
- Codex, in \`~/.codex/config.toml\`:

\`\`\`toml
[mcp_servers.celesketch]
url = "${url}"
http_headers = { Authorization = "Bearer <token>" }
\`\`\`

- Cursor, in \`~/.cursor/mcp.json\`: \`{"mcpServers":{"celesketch":{"url":"${url}","headers":{"Authorization":"Bearer <token>"}}}}\`
- VS Code, in the user-level \`mcp.json\`: \`{"servers":{"celesketch":{"type":"http","url":"${url}","headers":{"Authorization":"Bearer <token>"}}}}\`
- Windsurf, in \`~/.codeium/windsurf/mcp_config.json\`: \`{"mcpServers":{"celesketch":{"serverUrl":"${url}","headers":{"Authorization":"Bearer <token>"}}}}\`

Write the token into the file without printing it, and don't display the saved entry afterwards.

## Build the map

${source.trim()}

Then follow the guide that \`ping\` returned, through to its last step.
`, { headers: { 'Content-Type': 'text/markdown; charset=utf-8' } })
}
