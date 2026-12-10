import { useRef } from 'react'
import { Icon } from '../Icon'
import { useExplorer } from '../store'

type Binding = readonly [gesture: string, action: string]

const mouse: Binding[] = [
  ['Drag empty space', 'Orbit the view'],
  ['Right-drag', 'Pan'],
  ['Scroll or middle-drag', 'Zoom'],
  ['Trackpad swipe', 'Fly forward or back, or slide sideways'],
  ['Click', 'Select a component or connection'],
  ['Double-click', 'Enter a component'],
]
const keyboard: Binding[] = [
  ['Space or F', 'Restore the cinematic view of this level'],
  ['W A S D', 'Fly forward, left, back, or right'],
  ['Q / E', 'Fly down / up'],
  ['Shift / Alt', 'Fly faster / slower'],
  ['Arrow keys', 'Orbit the camera'],
  ['Enter', 'Enter the selection'],
  ['U, Esc, or browser Back', 'Go up one level'],
  ['Esc', 'Cancel a tool, clear selection, or skip a camera journey'],
]
const touch: Binding[] = [
  ['Drag empty space', 'Orbit the view'],
  ['Pinch or spread', 'Zoom'],
  ['Slide two fingers', 'Pan'],
  ['Twist two fingers', 'Rotate the view'],
  ['Tap', 'Select a component or connection'],
  ['Double-tap', 'Enter a component'],
]
const editing: Binding[] = [
  ['Drag a component', 'Move it on the grid'],
  ['Shift-click or ⌘-click', 'Add to or remove from the selection'],
  ['Shift-drag', 'Duplicate a component'],
  ['Arrows / Shift + ↑ or ↓', 'Move the selection / change its height'],
  ['[ / ]', 'Lower / raise the placement layer'],
  ['C / V', 'Connect / switch to selection'],
  ['R or F2', 'Rename the selection'],
  ['T', 'Change component type'],
  ['G', 'Group or ungroup selected replicas'],
  ['Delete or Backspace', 'Delete the selection'],
  ['Ctrl or ⌘ + Z', 'Undo'],
]

function Bindings({ title, rows }: { title: string; rows: Binding[] }) {
  return <section><h3>{title}</h3><dl>{rows.map(([gesture, action]) =>
    <div key={gesture}><dt>{gesture}</dt><dd>{action}</dd></div>
  )}</dl></section>
}

export function ControlsGuide({ embedded = false }: { embedded?: boolean }) {
  const dialog = useRef<HTMLDialogElement>(null)
  const wasOpen = useRef(false)
  const editable = useExplorer(s => s.editable)
  const director = useExplorer(s => s.director)
  if (!director) return null
  return <>
    <button className="btn controls-trigger" aria-haspopup="dialog"
      // Pressing the button blurs the open guide, which closes it before the click arrives.
      onPointerDown={() => { wasOpen.current = !!dialog.current?.open }} onPointerLeave={() => { wasOpen.current = false }}
      onClick={() => {
        const d = dialog.current
        if (!d) return
        if (!embedded) d.showModal()
        else if (wasOpen.current || d.open) d.close()
        else d.show()
        wasOpen.current = false
      }}>
      <Icon name="controls" /> Controls
    </button>
    <dialog ref={dialog} className="modal controls-guide" aria-labelledby="controls-title"
      onKeyDown={e => { if (embedded && e.key === 'Escape') dialog.current?.close() }}
      onBlur={e => { if (embedded && !e.currentTarget.contains(e.relatedTarget)) dialog.current?.close() }}
      onClick={e => { if (e.target === dialog.current) dialog.current?.close() }}>
      <div>
        <header><h2 id="controls-title">Controls</h2>
          <button className="icon-btn" aria-label="Close controls" onClick={() => dialog.current?.close()}><Icon name="close" /></button>
        </header>
        <div className="mouse-controls">
          <Bindings title="Mouse & trackpad" rows={mouse} />
          <Bindings title="Keyboard" rows={keyboard} />
          {editable && <Bindings title="Editing" rows={editing} />}
        </div>
        <div className="touch-controls">
          <Bindings title="Touch" rows={touch} />
          {editable && <Bindings title="Editing" rows={[
            ['Tap, then drag', 'Move a selected component'],
            ['Tap an empty cell', 'Choose a component to add'],
            ['Layer arrows', 'Change the placement layer'],
          ]} />}
        </div>
      </div>
    </dialog>
  </>
}
