import { useCallback, useEffect, useState } from 'react'
import { useParams } from 'react-router-dom'
import { bootdevDemo } from '../../shared/bootdevDemo'
import { cardCamera, type FitMargins } from '../../shared/camera'
import { marketing } from '../../shared/marketing'
import { fromDocument, ROOT, type ArchitectureDocument } from '../../shared/model'
import { api } from '../api'
import { LOGO_FACES, LOGO_FILLS, LOGO_H, LOGO_W } from '../logoMark'
import { Explorer, type InitialView } from '../scene/Explorer'
import { routesFor } from '../scene/routes'
import { resetExplorer } from '../store'

const CARD_W = 1200
const CARD_H = 630
const EDGE = 56
const INK = '#fcfaf2'
const SANS = 'Inter, system-ui, sans-serif'
const BASELINE = CARD_H - 54

/** The homepage card pairs the bundled demo with the site headline. A project card pairs the project with its name. */
type Caption = { home: true } | { home?: false; name: string }

// NDC bounds for the map, clear of the caption at the bottom.
const MARGINS: Record<'home' | 'project', FitMargins> = {
  home: { xMin: -0.45, xMax: 0.98, yMin: -0.58, yMax: 0.84 },
  project: { xMin: -0.9, xMax: 0.9, yMin: -0.6, yMax: 0.8 },
}

function drawLogo(ctx: CanvasRenderingContext2D, x: number, y: number, size: number) {
  const scale = size / LOGO_H
  ctx.save()
  ctx.translate(x, y)
  ctx.scale(scale, scale)
  ctx.strokeStyle = '#fef3c4'
  ctx.lineWidth = Math.max(1.3, size / 30) / scale
  ctx.lineJoin = 'round'
  ctx.shadowColor = 'rgba(254, 243, 196, 0.5)'
  ctx.shadowBlur = size / 4
  for (const [face, points] of LOGO_FACES) {
    ctx.beginPath()
    for (let i = 0; i < points.length; i += 2) ctx.lineTo(points[i], points[i + 1])
    ctx.closePath()
    ctx.fillStyle = LOGO_FILLS[face]
    ctx.fill()
    ctx.stroke()
  }
  ctx.restore()
}

function fillTrackedText(ctx: CanvasRenderingContext2D, text: string, x: number, y: number, tracking: number, align: 'left' | 'right' = 'left') {
  const chars = Array.from(text)
  const widths = chars.map(ch => ctx.measureText(ch).width)
  const total = widths.reduce((sum, w) => sum + w, 0) + Math.max(0, chars.length - 1) * tracking
  let cx = align === 'right' ? x - total : x
  ctx.textAlign = 'left'
  for (let i = 0; i < chars.length; i++) {
    ctx.fillText(chars[i], cx, y)
    cx += widths[i] + tracking
  }
}

/** Sets the largest font size from max down to min at which the text fits, and cuts it with an ellipsis if even min is too wide. */
function fitLine(ctx: CanvasRenderingContext2D, text: string, max: number, min: number, width: number) {
  let size = max
  for (; size > min; size -= 2) {
    ctx.font = `600 ${size}px ${SANS}`
    if (ctx.measureText(text).width <= width) return text
  }
  ctx.font = `600 ${min}px ${SANS}`
  const chars = Array.from(text)
  while (chars.length > 1 && ctx.measureText(chars.join('') + '…').width > width) chars.pop()
  return chars.length === Array.from(text).length ? text : chars.join('').trimEnd() + '…'
}

function composite(scene: HTMLCanvasElement, caption: Caption) {
  const canvas = document.createElement('canvas')
  canvas.width = CARD_W
  canvas.height = CARD_H
  const ctx = canvas.getContext('2d')!
  ctx.fillStyle = '#050504'
  ctx.fillRect(0, 0, CARD_W, CARD_H)
  ctx.drawImage(scene, 0, 0, CARD_W, CARD_H)

  // Shade the corners that carry text, so stars and glowing pipes never cut through a letter.
  const topLeft = ctx.createRadialGradient(EDGE + 150, 76, 20, EDGE + 150, 76, 380)
  topLeft.addColorStop(0, 'rgba(5, 5, 4, 0.8)')
  topLeft.addColorStop(1, 'rgba(5, 5, 4, 0)')
  ctx.fillStyle = topLeft
  ctx.fillRect(0, 0, 640, 380)
  const scrimTop = caption.home ? 360 : 440
  const scrim = ctx.createLinearGradient(0, scrimTop, 0, CARD_H)
  scrim.addColorStop(0, 'rgba(5, 5, 4, 0)')
  scrim.addColorStop(0.45, 'rgba(5, 5, 4, 0.82)')
  scrim.addColorStop(1, 'rgba(5, 5, 4, 0.97)')
  ctx.fillStyle = scrim
  ctx.fillRect(0, scrimTop, CARD_W, CARD_H - scrimTop)

  const logo = 64
  const logoTop = 46
  drawLogo(ctx, EDGE, logoTop, logo)
  ctx.save()
  ctx.fillStyle = INK
  ctx.font = `600 36px ${SANS}`
  ctx.textBaseline = 'alphabetic'
  // Center the capitals on the mark, whatever the font's own metrics are.
  const capHeight = ctx.measureText('CELESKETCH').actualBoundingBoxAscent
  fillTrackedText(ctx, 'CELESKETCH', EDGE + logo * LOGO_W / LOGO_H + 22, logoTop + logo / 2 + capHeight / 2, 36 * 0.24)
  ctx.restore()

  ctx.save()
  ctx.fillStyle = INK
  ctx.textBaseline = 'alphabetic'
  if ('letterSpacing' in ctx) ctx.letterSpacing = '-0.03em'
  if (caption.home) {
    // Broken after the comma, like the homepage headline.
    const [first, second] = marketing.headline.split(', ')
    ctx.font = `600 70px ${SANS}`
    ctx.textAlign = 'left'
    ctx.fillText(first + ',', EDGE - 3, BASELINE - 76)
    ctx.fillText(second, EDGE - 3, BASELINE)
  } else {
    const name = fitLine(ctx, caption.name || 'Untitled', 72, 40, CARD_W - 2 * EDGE)
    ctx.textAlign = 'right'
    ctx.fillText(name, CARD_W - EDGE, BASELINE)
  }
  ctx.restore()

  return new Promise<Blob>((resolve, reject) => canvas.toBlob(blob => blob ? resolve(blob) : reject(Error('Preview unavailable')), 'image/png'))
}

async function loadCard(home: boolean, id: string, revision: string | undefined) {
  if (home) return bootdevDemo
  const snapshot = await api.publicProject(id)
  if (String(snapshot.revision) !== revision) throw Error('Revision changed')
  return snapshot.document
}

/**
 * A separate frame gives the public project its own renderer, store and camera. /card/home renders the
 * homepage card from the bundled demo instead, and scripts/dev/card.mjs saves it as public/social.png.
 */
export function PreviewCard({ home = false }: { home?: boolean }) {
  const { id = '', revision } = useParams()
  const [state, setState] = useState<{ doc: ArchitectureDocument; initialView: InitialView }>()
  useEffect(() => {
    let active = true
    loadCard(home, id, revision).then(async doc => {
      const model = fromDocument(doc)
      const [routes] = await Promise.all([
        routesFor(model, ROOT),
        Promise.race([document.fonts.load(`600 72px ${SANS}`), new Promise(r => setTimeout(r, 1500))]),
      ])
      const cam = cardCamera(model, routes, CARD_W / CARD_H, MARGINS[home ? 'home' : 'project'])
      if (active) {
        resetExplorer({ model, editable: false, sendOp: null })
        setState({ doc, initialView: { world: ROOT, pose: { position: cam.position, target: cam.target } } })
      }
    }).catch(() => active && parent.postMessage({ type: 'celesketch-preview' }, location.origin))
    return () => { active = false }
  }, [home, id, revision])
  const capture = useCallback((canvas: HTMLCanvasElement) => {
    const caption: Caption = home ? { home: true } : { name: state!.doc.name }
    composite(canvas, caption).then(blob => parent.postMessage({ type: 'celesketch-preview', blob }, location.origin))
  }, [home, state])
  return state ? <Explorer initialView={state.initialView} onCapture={capture} /> : null
}

export async function uploadCard(id: string, revision: number, signal: AbortSignal) {
  signal.throwIfAborted()
  const frame = document.createElement('iframe')
  frame.className = 'capture-frame'
  frame.tabIndex = -1
  frame.setAttribute('aria-hidden', 'true')
  frame.src = '/card/' + encodeURIComponent(id) + '/' + revision
  const blob = await new Promise<Blob>((resolve, reject) => {
    const finish = (blob?: Blob) => {
      clearTimeout(timer)
      window.removeEventListener('message', receive)
      signal.removeEventListener('abort', cancel)
      frame.remove()
      if (blob) resolve(blob)
      else reject(Error('Preview unavailable'))
    }
    const receive = (e: MessageEvent) => {
      if (e.origin === location.origin && e.source === frame.contentWindow && e.data?.type === 'celesketch-preview') finish(e.data.blob)
    }
    const timer = setTimeout(finish, 30000)
    const cancel = () => finish()
    signal.addEventListener('abort', cancel, { once: true })
    window.addEventListener('message', receive)
    document.body.append(frame)
  })
  const res = await fetch('/api/projects/' + id + '/preview/' + revision, { method: 'PUT', body: blob, signal })
  if (!res.ok) throw Error('Preview upload failed')
}
