// usage: node shot.mjs <url> <out.png> [waitMs] [w] [h]
import { spawn } from 'node:child_process'
const [url, out, waitMs = '9000', w = '1400', h = '850'] = process.argv.slice(2)
const port = 9333 + Math.floor(Math.random() * 500)
const chrome = spawn('/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', [
  '--headless=new', `--remote-debugging-port=${port}`, `--user-data-dir=${process.env.TMPDIR}/cdp-${port}`,
  '--enable-unsafe-webgpu', '--enable-features=Vulkan', '--use-angle=metal', `--window-size=${w},${h}`, 'about:blank'], { stdio: 'ignore' })
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
let ws
for (let i = 0; i < 50; i++) { try { const v = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json(); const pg = v.find((t) => t.type === 'page'); if (pg) { ws = new WebSocket(pg.webSocketDebuggerUrl); break } } catch {} await sleep(200) }
await new Promise((r) => (ws.onopen = r))
let id = 0; const pending = new Map()
const send = (method, params = {}) => new Promise((res) => { const i = ++id; pending.set(i, res); ws.send(JSON.stringify({ id: i, method, params })) })
const logs = []
ws.onmessage = (m) => { const d = JSON.parse(m.data); if (d.id && pending.has(d.id)) { pending.get(d.id)(d.result ?? d); pending.delete(d.id) }
  if (d.method === 'Runtime.consoleAPICalled') logs.push(`[${d.params.type}] ` + d.params.args.map((a) => a.value ?? a.description ?? '').join(' ').slice(0, 400))
  if (d.method === 'Runtime.exceptionThrown') logs.push('[exception] ' + (d.params.exceptionDetails.exception?.description ?? d.params.exceptionDetails.text).slice(0, 600)) }
await send('Runtime.enable'); await send('Page.enable'); await send('Network.enable')
await send('Emulation.setDeviceMetricsOverride', { width: +w, height: +h, deviceScaleFactor: 1, mobile: false })
if (process.env.SS_UID) await send('Network.setCookie', { name: 'cs_session', value: process.env.SS_UID, url: 'http://localhost:8787/' })
await send('Page.navigate', { url })
await sleep(+waitMs)
if (process.env.DRAG) {
  const az = async () => (await send('Runtime.evaluate', { expression: '(()=>{const p=globalThis.__explorer.getState().director.getPose();const dx=p.position[0]-p.target[0],dz=p.position[2]-p.target[2],dy=p.position[1]-p.target[1];return JSON.stringify({az:Math.atan2(dx,dz),pol:Math.atan2(Math.hypot(dx,dz),dy)})})()', returnByValue: true })).result.value
  if (process.env.PRE) await send('Runtime.evaluate', { expression: process.env.PRE, awaitPromise: true })
  const tgt = async () => (await send('Runtime.evaluate', { expression: 'JSON.stringify(globalThis.__explorer.getState().director.getPose().target.map(v=>+v.toFixed(2)))', returnByValue: true })).result.value
  console.log('target before drag', await tgt())
  const before = await az()
  const [x1, y1, x2, y2] = process.env.DRAG.split(',').map(Number)
  const steps = 20
  await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: x1, y: y1 })
  await send('Input.dispatchMouseEvent', { type: 'mousePressed', x: x1, y: y1, button: 'left', buttons: 1, clickCount: 1 })
  for (let i = 1; i <= steps; i++) { await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: x1 + ((x2 - x1) * i) / steps, y: y1 + ((y2 - y1) * i) / steps, button: 'left', buttons: 1 }); await sleep(16) }
  await send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: x2, y: y2, button: 'left', buttons: 1, clickCount: 1 })
  await sleep(1500)
  console.log('drag before', before, 'after', await az(), 'target after', await tgt())
}
const info = await send("Runtime.evaluate", { expression: process.env.EVAL || `JSON.stringify({gpu: !!navigator.gpu, title: document.title})`, returnByValue: true, awaitPromise: true })
const shot = await send('Page.captureScreenshot', { format: 'png' })
const fs = await import('node:fs'); fs.writeFileSync(out, Buffer.from(shot.data, 'base64'))
console.log(info.result?.value); console.log(logs.slice(0, 40).join('\n'))
ws.close(); chrome.kill()
