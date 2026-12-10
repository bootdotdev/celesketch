// Saves a share card as a PNG. With no arguments it renders the homepage card into public/social.png,
// so rerun it whenever the demo map in src/shared/bootdevDemo.ts changes. Start `npm run dev` first.
// usage: node scripts/dev/card.mjs [out=public/social.png] [path=/card/home]
import { spawn } from 'node:child_process'
import fs from 'node:fs'
const [out = 'public/social.png', path = '/card/home'] = process.argv.slice(2)
const base = process.env.BASE || 'http://localhost:8787'
const port = 9333 + Math.floor(Math.random() * 500)
const chrome = spawn('/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', [
  '--headless=new', `--remote-debugging-port=${port}`, `--user-data-dir=${process.env.TMPDIR}/cdp-card-${port}`,
  '--enable-unsafe-webgpu', '--enable-features=Vulkan', '--use-angle=metal', '--window-size=1200,630', 'about:blank'], { stdio: 'ignore' })
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
let ws
for (let i = 0; i < 50 && !ws; i++) {
  try { const pg = (await (await fetch(`http://127.0.0.1:${port}/json/list`)).json()).find((t) => t.type === 'page'); if (pg) ws = new WebSocket(pg.webSocketDebuggerUrl) } catch {}
  if (!ws) await sleep(200)
}
await new Promise((r) => (ws.onopen = r))
let id = 0; const pending = new Map()
const send = (method, params = {}) => new Promise((res) => { const i = ++id; pending.set(i, res); ws.send(JSON.stringify({ id: i, method, params })) })
ws.onmessage = (m) => { const d = JSON.parse(m.data); if (d.id && pending.has(d.id)) { pending.get(d.id)(d.result ?? d); pending.delete(d.id) } }
const evaluate = async (expression) => (await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true })).result?.value
await send('Page.enable')
// The card posts its PNG to its parent window, which is the page itself when the card is opened directly.
await send('Page.addScriptToEvaluateOnNewDocument', { source: `window.__card = new Promise(resolve => addEventListener('message', e => {
  if (e.data?.type !== 'celesketch-preview') return
  if (!e.data.blob) return resolve(null)
  const reader = new FileReader()
  reader.onload = () => resolve(reader.result)
  reader.readAsDataURL(e.data.blob)
}))` })
// Twice the pixels, like a retina screen, then the card scales the render down to 1200x630.
await send('Emulation.setDeviceMetricsOverride', { width: 1200, height: 630, deviceScaleFactor: 2, mobile: false })
await send('Page.navigate', { url: base + path })
let png = null
for (let i = 0; i < 150 && png === null; i++) {
  await sleep(200)
  if (await evaluate('location.pathname') !== path) continue
  png = await evaluate('Promise.race([window.__card, new Promise(r => setTimeout(() => r(null), 60000))])')
  break
}
ws.close(); chrome.kill()
if (!png) {
  console.error('No card from ' + base + path + '. Is `npm run dev` running, and is that project public at that revision?')
  process.exit(1)
}
fs.writeFileSync(out, Buffer.from(png.slice(png.indexOf(',') + 1), 'base64'))
console.log('Saved ' + out)
