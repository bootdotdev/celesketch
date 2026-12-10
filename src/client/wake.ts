export function streamWake(open: () => void) {
  const controller = new AbortController()
  const options = { signal: controller.signal, capture: true, passive: true }
  let asleep = false
  let lastInput = -Infinity
  const wake = () => {
    if (!asleep) return
    asleep = false
    open()
  }
  const input = () => {
    lastInput = Date.now()
    wake()
  }
  for (const event of ['pointerdown', 'keydown', 'wheel']) window.addEventListener(event, input, options)
  window.addEventListener('focus', wake, { signal: controller.signal })
  document.addEventListener('visibilitychange', () => { if (!document.hidden) wake() }, options)
  return {
    watch(es: EventSource) {
      es.addEventListener('idle', () => {
        es.close()
        asleep = true
        if (!document.hidden && Date.now() - lastInput < 5 * 60_000) wake()
      }, { once: true })
    },
    dispose: () => controller.abort(),
  }
}

export function pollWhileVisible(tick: () => void, ms: number) {
  let timer: ReturnType<typeof setInterval> | undefined
  const update = () => {
    clearInterval(timer)
    if (document.hidden) return
    tick()
    timer = setInterval(tick, ms)
  }
  document.addEventListener('visibilitychange', update)
  update()
  return () => {
    clearInterval(timer)
    document.removeEventListener('visibilitychange', update)
  }
}
