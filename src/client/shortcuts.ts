import { useEffect } from 'react'
import { ROOT } from '../shared/model'
import { moveSelection, requestDelete } from './scene/interactions'
import { useExplorer } from './store'

export const isTextEntry = (target: EventTarget | null) => target instanceof HTMLElement &&
  (target.isContentEditable || !!target.closest('input, textarea, select, [role="textbox"]'))

export const blocksSceneKeys = () => !!document.querySelector('dialog[open], [role="dialog"], details.more-menu[open], details.project-menu[open]')

export function useShortcuts(opts: { editable: boolean; enabled?: boolean; onUndo?: () => void }) {
  useEffect(() => {
    if (opts.enabled === false) return
    const down = (e: KeyboardEvent) => {
      const s = useExplorer.getState()
      if (s.drag && e.key === 'Shift') {
        if (!s.drag.clone) s.set({ drag: { ...s.drag, clone: true } })
        return
      }
      const tag = (e.target as HTMLElement)?.tagName
      if (e.defaultPrevented || blocksSceneKeys()) return
      if ((tag === 'BUTTON' || tag === 'SUMMARY' || tag === 'A') && e.key === 'Enter') return
      if (isTextEntry(e.target)) return
      if (e.key === 'Control' || e.key === 'Meta') s.set({ gridBoost: true })
      if (e.code === 'Space') {
        if (e.metaKey || e.ctrlKey || e.altKey || e.shiftKey || s.drag ||
            (e.target instanceof Element && e.target.closest('button, summary, a, [role="button"]'))) return
        e.preventDefault()
        if (e.repeat) return
        if (!s.transitioning) s.director?.fit()
        return
      }
      if (s.transitioning) {
        if (e.key === 'Escape') s.director?.skip()
        return
      }
      const mod = e.metaKey || e.ctrlKey
      if (opts.editable && mod && e.key.toLowerCase() === 'z' && !e.shiftKey) {
        e.preventDefault()
        opts.onUndo?.()
        return
      }
      if (mod) return
      switch (e.key) {
        case 'Escape':
          if (s.mode.kind !== 'select') s.set({ mode: { kind: 'select' } })
          else if (s.selection.components.length || s.selection.connections?.length) s.select({ components: [] })
          else if (s.world !== ROOT && !s.insertCell && !s.changeTypeIds) s.director?.exit()
          break
        case 'f':
        case 'F':
          s.director?.fit()
          break
        case 'u':
        case 'U':
          if (s.world !== ROOT) s.director?.exit()
          break
        case 'Enter':
          if (s.selection.components.length === 1) s.director?.enter(s.selection.components[0])
          break
      }
      if (!opts.editable) return
      if (e.key.startsWith('Arrow') && !s.selection.components.length) return
      switch (e.key) {
        case 'r':
        case 'R':
        case 'F2':
          e.preventDefault()
          document.querySelector<HTMLInputElement>('.stack .name input')?.focus()
          break
        case 't':
        case 'T':
          document.querySelector<HTMLButtonElement>('.stack .type')?.click()
          break
        case 'g':
        case 'G':
          document.querySelector<HTMLButtonElement>('.stack [aria-keyshortcuts="G"]')?.click()
          break
        case 'Delete':
        case 'Backspace':
          e.preventDefault()
          requestDelete()
          break
        case 'v':
        case 'V':
          s.set({ mode: { kind: 'select' } })
          break
        case 'c':
        case 'C':
          if (s.selection.connections?.length) document.querySelector<HTMLButtonElement>('.stack [aria-keyshortcuts="C"]')?.click()
          else s.set({ mode: { kind: 'connect', from: s.selection.components } })
          break
        case '[':
          s.set({ layer: s.layer - 1 })
          break
        case ']':
          s.set({ layer: s.layer + 1 })
          break
        case 'ArrowLeft':
          e.preventDefault()
          moveSelection([-1, 0, 0])
          break
        case 'ArrowRight':
          e.preventDefault()
          moveSelection([1, 0, 0])
          break
        case 'ArrowUp':
          e.preventDefault()
          moveSelection(e.shiftKey ? [0, 1, 0] : [0, 0, -1])
          break
        case 'ArrowDown':
          e.preventDefault()
          moveSelection(e.shiftKey ? [0, -1, 0] : [0, 0, 1])
          break
      }
    }
    const up = (e: KeyboardEvent) => {
      const s = useExplorer.getState()
      if (e.key === 'Shift' && s.drag?.clone) s.set({ drag: { ...s.drag, clone: false } })
      if (e.key === 'Control' || e.key === 'Meta') useExplorer.getState().set({ gridBoost: false })
    }
    const blur = () => useExplorer.getState().set({ gridBoost: false, drag: null })
    // finish drags anywhere
    const pointerUp = async (e: PointerEvent) => {
      const s = useExplorer.getState()
      const d = s.drag
      if (!d) return
      s.set({ drag: null })
      const off: [number, number, number] = [d.cell[0] - d.start[0], d.cell[1] - d.start[1], d.cell[2] - d.start[2]]
      if (!off.some(Boolean) || !s.editable || !d.ids.every(id => s.model.components[id]?.parent === s.world)) return
      if (e.shiftKey) {
        const result = await s.sendOp?.({ type: 'cloneComponents', ids: d.ids, offset: off })
        if (result) useExplorer.getState().select({ components: result.createdIds.slice(0, d.ids.length) })
      } else {
        s.sendOp?.({ type: 'moveComponents', target: { ids: d.ids }, offset: off })
      }
    }
    window.addEventListener('keydown', down)
    window.addEventListener('keyup', up)
    window.addEventListener('blur', blur)
    document.addEventListener('visibilitychange', blur)
    window.addEventListener('pointerup', pointerUp)
    const pointerDown = () => {
      const s = useExplorer.getState()
      if (s.transitioning) {
        s.director?.skip()
        s.set({ suppressClicksUntil: performance.now() + 600 })
      }
      if (s.hover) s.set({ hover: null })
    }
    window.addEventListener('pointerdown', pointerDown)
    return () => {
      window.removeEventListener('pointerdown', pointerDown)
      window.removeEventListener('keydown', down)
      window.removeEventListener('keyup', up)
      window.removeEventListener('blur', blur)
      document.removeEventListener('visibilitychange', blur)
      window.removeEventListener('pointerup', pointerUp)
    }
  }, [opts.editable, opts.enabled, opts.onUndo])
}
