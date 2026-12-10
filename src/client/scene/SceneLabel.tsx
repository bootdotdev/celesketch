import { useFrame, useThree } from '@react-three/fiber'
import { useLayoutEffect, useMemo, useRef, type ReactNode } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { Group, Vector3 } from 'three'
import type { Vec3 } from '../../shared/model'

export function SceneLabel({ position, center, priority, children }: {
  position: Vec3
  center?: boolean
  priority: number
  children: ReactNode
}) {
  const canvas = useThree(s => s.gl.domElement)
  const anchor = useRef<Group>(null)
  const host = useRef<HTMLDivElement>(null)
  const root = useRef<Root>(null)
  const point = useMemo(() => new Vector3(), [])

  useLayoutEffect(() => {
    const node = document.createElement('div')
    node.className = 'scene-label'
    canvas.parentElement!.appendChild(node)
    const labelRoot = createRoot(node)
    host.current = node
    root.current = labelRoot
    return () => {
      host.current = null
      root.current = null
      node.remove()
      // A DOM root must finish unmounting outside the scene renderer's commit.
      queueMicrotask(() => labelRoot.unmount())
    }
  }, [canvas])
  useLayoutEffect(() => { root.current?.render(children) }, [canvas, children])

  useFrame(({ camera, size }) => {
    const node = host.current
    if (!node || !anchor.current) return
    anchor.current.getWorldPosition(point).project(camera)
    node.hidden = point.z < -1 || point.z > 1
    node.style.zIndex = String(priority)
    node.style.transform = `translate3d(${(point.x + 1) * size.width / 2}px,${(1 - point.y) * size.height / 2}px,0)${center ? ' translate(-50%,-50%)' : ''}`
  })
  return <group ref={anchor} position={position} />
}
