export const TOUCH_TWIST_MIN_SPAN_PX = 16
export const TOUCH_TWIST_THRESHOLD_RAD = (4 * Math.PI) / 180

export interface TouchPoint {
  x: number
  y: number
}

export function shortestAngleDelta(from: number, to: number): number {
  let delta = to - from
  while (delta > Math.PI) delta -= Math.PI * 2
  while (delta <= -Math.PI) delta += Math.PI * 2
  return delta
}

function segmentOriginDistanceSq(a: TouchPoint, b: TouchPoint): number {
  const dx = b.x - a.x
  const dy = b.y - a.y
  const lenSq = dx * dx + dy * dy
  if (lenSq === 0) return a.x * a.x + a.y * a.y
  const t = Math.max(0, Math.min(1, -(a.x * dx + a.y * dy) / lenSq))
  const cx = a.x + t * dx
  const cy = a.y + t * dy
  return cx * cx + cy * cy
}

/**
 * Pointer positions are updated as events arrive and sampled once per frame
 * via `sample()` so simultaneous two-finger pans don't create transient
 * single-finger angle spikes between paired `pointermove` events.
 */
export class TouchTwistTracker {
  private readonly pointers = new Map<number, TouchPoint>()
  private prevVector: TouchPoint | null = null
  private accumulated = 0
  private engaged = false

  constructor(
    private readonly minSpanPx = TOUCH_TWIST_MIN_SPAN_PX,
    private readonly thresholdRad = TOUCH_TWIST_THRESHOLD_RAD,
  ) {}

  down(id: number, x: number, y: number): void {
    this.pointers.set(id, { x, y })
    this.resetGesture()
  }

  move(id: number, x: number, y: number): void {
    if (!this.pointers.has(id)) return
    this.pointers.set(id, { x, y })
  }

  up(id: number): void {
    if (!this.pointers.delete(id)) return
    this.resetGesture()
  }

  clear(): void {
    this.pointers.clear()
    this.prevVector = null
    this.accumulated = 0
    this.engaged = false
  }

  resetGesture(): void {
    this.prevVector = this.pointers.size === 2 ? this.currentVector() : null
    this.accumulated = 0
    this.engaged = false
  }

  sample(): number {
    if (this.pointers.size !== 2) return 0

    const curr = this.currentVector()
    if (curr === null) {
      this.prevVector = null
      return 0
    }
    if (this.prevVector === null) {
      this.prevVector = curr
      return 0
    }
    // Re-baseline if the relative finger vector passed through the minimum-span deadzone
    // between samples (e.g. a fast pinch/cross-over that flips the vector by ~π).
    if (segmentOriginDistanceSq(this.prevVector, curr) < this.minSpanPx * this.minSpanPx) {
      this.prevVector = curr
      return 0
    }

    const delta = shortestAngleDelta(
      Math.atan2(this.prevVector.y, this.prevVector.x),
      Math.atan2(curr.y, curr.x),
    )
    this.prevVector = curr
    if (!delta) return 0
    if (this.engaged) return delta

    this.accumulated += delta
    if (Math.abs(this.accumulated) < this.thresholdRad) return 0

    this.engaged = true
    return this.accumulated - Math.sign(this.accumulated) * this.thresholdRad
  }

  private currentVector(): TouchPoint | null {
    if (this.pointers.size !== 2) return null
    const [a, b] = this.pointers.values()
    const x = b.x - a.x
    const y = b.y - a.y
    if (x * x + y * y < this.minSpanPx * this.minSpanPx) return null
    return { x, y }
  }
}
