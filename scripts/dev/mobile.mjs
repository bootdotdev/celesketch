// usage: node scripts/dev/mobile.mjs <steps.json> <outDir> [w=390] [h=844]
// steps: [{ "go": "/path" }, { "wait": 1500 }, { "tap": "css selector" | [x, y] }, { "type": ["selector", "text"] },
//         { "swipe": [x1, y1, x2, y2] }, { "pinch": [cx, cy, fromGap, toGap] }, { "eval": "js" }, { "shot": "name" }]
// env: SS_UID=<cs_session cookie>, BASE=http://localhost:8787
import { spawn } from 'node:child_process'
import fs from 'node:fs'
const [stepsFile, outDir, w = '390', h = '844'] = process.argv.slice(2)
const base = process.env.BASE || 'http://localhost:8787'
const steps = JSON.parse(fs.readFileSync(stepsFile, 'utf8'))
fs.mkdirSync(outDir, { recursive: true })
const port = 9333 + Math.floor(Math.random() * 500)
const chrome = spawn('/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', [
  '--headless=new', `--remote-debugging-port=${port}`, `--user-data-dir=${process.env.TMPDIR}/cdp-m-${port}`,
  '--enable-unsafe-webgpu', '--enable-features=Vulkan', '--use-angle=metal', `--window-size=${w},${h}`, 'about:blank'], { stdio: 'ignore' })
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
let ws
for (let i = 0; i < 50; i++) { try { const v = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json(); const pg = v.find((t) => t.type === 'page'); if (pg) { ws = new WebSocket(pg.webSocketDebuggerUrl); break } } catch {} await sleep(200) }
await new Promise((r) => (ws.onopen = r))
let id = 0; const pending = new Map(); const logs = []
const send = (method, params = {}) => new Promise((res) => { const i = ++id; pending.set(i, res); ws.send(JSON.stringify({ id: i, method, params })) })
ws.onmessage = (m) => { const d = JSON.parse(m.data); if (d.id && pending.has(d.id)) { pending.get(d.id)(d.result ?? d); pending.delete(d.id) }
  if (d.method === 'Runtime.exceptionThrown') logs.push('[exception] ' + (d.params.exceptionDetails.exception?.description ?? d.params.exceptionDetails.text).slice(0, 400))
  if (d.method === 'Runtime.consoleAPICalled' && d.params.type === 'error') logs.push('[error] ' + d.params.args.map((a) => a.value ?? a.description ?? '').join(' ').slice(0, 300)) }
await send('Runtime.enable'); await send('Page.enable')
await send('Emulation.setDeviceMetricsOverride', { width: +w, height: +h, deviceScaleFactor: 2, mobile: true })
await send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 5 })
await send('Emulation.setUserAgentOverride', { userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1' })
if (process.env.SS_UID) await send('Network.setCookie', { name: 'cs_session', value: process.env.SS_UID, url: base + '/' })
const evaluate = async (expression) => (await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true })).result?.value
const center = async (sel) => JSON.parse(await evaluate(`(()=>{const e=document.querySelector(${JSON.stringify(sel)}); if(!e) return 'null'; e.scrollIntoView({block:'nearest'}); const r=e.getBoundingClientRect(); return JSON.stringify([r.x+r.width/2, r.y+r.height/2])})()`))
const touch = (type, points) => send('Input.dispatchTouchEvent', { type, touchPoints: points.map(([x, y], i) => ({ x, y, id: i })) })
for (const step of steps) {
  if (step.go) { await send('Page.navigate', { url: base + step.go }); await sleep(step.waitMs ?? 2500) }
  if (step.wait) await sleep(step.wait)
  if (step.eval) console.log('eval:', await evaluate(step.eval))
  if (step.tap) {
    const p = Array.isArray(step.tap) ? step.tap : await center(step.tap)
    if (!p) { console.log('tap: not found', step.tap); continue }
    await touch('touchStart', [p]); await sleep(60); await touch('touchEnd', []); await sleep(step.after ?? 500)
  }
  if (step.type) { await evaluate(`document.querySelector(${JSON.stringify(step.type[0])})?.focus()`); await send('Input.insertText', { text: step.type[1] }); await sleep(200) }
  if (step.swipe) {
    const [x1, y1, x2, y2] = step.swipe; const n = 16
    await touch('touchStart', [[x1, y1]])
    for (let i = 1; i <= n; i++) { await touch('touchMove', [[x1 + ((x2 - x1) * i) / n, y1 + ((y2 - y1) * i) / n]]); await sleep(16) }
    await touch('touchEnd', []); await sleep(step.after ?? 800)
  }
  if (step.pinch) {
    const [cx, cy, a, b] = step.pinch; const n = 16
    await touch('touchStart', [[cx - a / 2, cy], [cx + a / 2, cy]])
    for (let i = 1; i <= n; i++) { const g = a + ((b - a) * i) / n; await touch('touchMove', [[cx - g / 2, cy], [cx + g / 2, cy]]); await sleep(16) }
    await touch('touchEnd', []); await sleep(step.after ?? 800)
  }
  if (step.shot) { const s = await send('Page.captureScreenshot', { format: 'png' }); fs.writeFileSync(`${outDir}/${step.shot}.png`, Buffer.from(s.data, 'base64')); console.log('shot:', step.shot) }
}
if (logs.length) console.log(logs.slice(0, 20).join('\n'))
ws.close(); chrome.kill()
