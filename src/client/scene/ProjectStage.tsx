import { useRendererUnavailable } from '../scene/Render'
import { useEffect, useState, type ReactNode, type SyntheticEvent } from 'react'
import { EnterSelected, Inspector } from '../editor/Inspector'
import { SceneLoading } from '../pages/EditorPage'
import { useShortcuts } from '../shortcuts'
import { useExplorer } from '../store'
import { useWorldHistory } from '../worldHistory'
import { ControlsGuide } from './ControlsGuide'
import { Explorer, type InitialView } from './Explorer'
import { Breadcrumbs, FadeOverlay } from './Hud'

interface Props {
  ready: boolean
  initialView?: InitialView
  embedded?: boolean
  logo?: ReactNode
  children?: ReactNode
  overlay?: ReactNode
}

export function ProjectStage({ ready, initialView, embedded = false, logo, children, overlay }: Props) {
  const name = useExplorer(s => s.model.name)
  const rendererUnavailable = useRendererUnavailable()
  const [sceneReady, setSceneReady] = useState(false)
  const [settled, setSettled] = useState(false)
  const [interacted, setInteracted] = useState(false)
  const [focused, setFocused] = useState(false)
  const keysEnabled = !embedded || focused
  useShortcuts({ editable: false, enabled: keysEnabled })
  useWorldHistory(!embedded)
  useEffect(() => {
    if (!ready) setSceneReady(false)
  }, [ready])
  useEffect(() => {
    if (!embedded || !sceneReady) return
    const timer = setTimeout(() => setSettled(true), 1000)
    return () => clearTimeout(timer)
  }, [embedded, sceneReady])
  function activate(e: SyntheticEvent<HTMLDivElement>) {
    if (!e.currentTarget.contains(document.activeElement)) e.currentTarget.focus({ preventScroll: true })
    setInteracted(true)
  }
  return <div className={embedded ? 'stage home-frame' : 'stage full'} {...(embedded && {
    role: 'region', 'aria-label': 'Featured project preview', tabIndex: 0,
    onFocus: () => { setFocused(true); setInteracted(true) },
    onBlur: (e) => { if (!e.currentTarget.contains(e.relatedTarget)) setFocused(false) },
    onPointerDownCapture: activate,
    onWheelCapture: activate,
  })}>
    {ready && <div className={embedded ? 'scene-fade' : 'scene-fade quick'} data-ready={sceneReady || (ready && rendererUnavailable)}>
      <Explorer initialView={initialView} onReady={() => setSceneReady(true)} autoRotate={embedded && !interacted}
        holdRotation={!settled} keysEnabled={keysEnabled} />
    </div>}
    <SceneLoading done={sceneReady || (ready && rendererUnavailable)} />
    <header className="top viewer-top">
      {logo}
      {ready && <><Breadcrumbs root={<span className="viewer-name">{embedded && <span className="viewer-kind">Project: </span>}{name || 'Untitled'}</span>} />
        {embedded && <EnterSelected className="cta viewer-cta" />}{children}</>}
    </header>
    {overlay}
    {ready && <ControlsGuide embedded={embedded} />}
    <FadeOverlay />
    {ready && <Inspector enterInHeader={embedded} />}
  </div>
}
