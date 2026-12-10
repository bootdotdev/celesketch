import * as THREE from 'three'
import { mix, color } from 'three/tsl'
import { NodeMaterial, type Node } from 'three/webgpu'
import { sceneBrightness } from './sceneBrightness'

export type Emphasis = 'rest' | 'bright' | 'dim'
type Variant = Exclude<Emphasis, 'rest'> | 'ghost' | 'blockedGhost'
const variants = new WeakMap<THREE.Material, Partial<Record<Variant, THREE.Material>>>()

const ghostTint = new THREE.Color('white')
const blockedTint = new THREE.Color('#ff394f')

type ModelMaterial = THREE.Material
  & Partial<Pick<THREE.MeshStandardMaterial, 'color' | 'emissive' | 'map' | 'emissiveMap'>>
  & Partial<Pick<NodeMaterial, 'colorNode'>>

function variant(base: ModelMaterial, emphasis: Variant) {
  if (!base.visible) return base
  // Selection/hover never brightens a model's own edge lines: that reads as a second outline
  // hugging the model. The white selection box is the only outline; dimming still applies.
  if (emphasis === 'bright' && ('isLineBasicMaterial' in base || 'isLineBasicNodeMaterial' in base)) return base
  let pair = variants.get(base)
  if (!pair) {
    const owned: Partial<Record<Variant, THREE.Material>> = {}
    pair = owned
    variants.set(base, pair)
    const dispose = () => {
      Object.values(owned).forEach(material => material.dispose())
      variants.delete(base)
      base.removeEventListener('dispose', dispose)
    }
    base.addEventListener('dispose', dispose)
  }
  const cached = pair[emphasis]
  const mat: ModelMaterial = cached ?? base.clone()
  const ghost = emphasis === 'ghost' || emphasis === 'blockedGhost'
  const blocked = emphasis === 'blockedGhost'
  const tint = blocked ? blockedTint : ghostTint
  const amount = blocked ? 0.6 : 0.12
  const level = emphasis === 'bright' ? sceneBrightness.focusBoost : sceneBrightness.unfocused

  // JSX materials can change color and swap canvas textures without changing identity.
  // Refresh these inputs even when the focus material is already compiled.
  if (mat.color && base.color) {
    mat.color.copy(base.color)
    if (ghost) mat.color.lerp(tint, amount)
    else if (!mat.colorNode) mat.color.multiplyScalar(level)
  }
  if (mat.emissive && base.emissive) {
    if (ghost) {
      const peak = Math.max(base.emissive.r, base.emissive.g, base.emissive.b)
      mat.emissive.copy(base.emissive).lerp(tint.clone().multiplyScalar(peak), amount)
    } else mat.emissive = base.emissive
  }
  for (const key of ['map', 'emissiveMap'] as const) {
    if (mat[key] !== base[key]) {
      mat[key] = base[key]
      mat.needsUpdate = true
    }
  }
  if (cached) return mat

  if (ghost) {
    mat.transparent = true
    mat.depthWrite = false
    mat.depthTest = !blocked && base.depthTest
    mat.toneMapped = false
    mat.alphaTest *= 0.35
    Object.defineProperty(mat, 'opacity', { get: () => base.opacity * 0.35 })
    if (mat instanceof NodeMaterial) {
      if (mat.colorNode) mat.colorNode = mix(mat.colorNode as Node<'vec3'>, color(tint), amount)
      if (mat.opacityNode) mat.opacityNode = (mat.opacityNode as Node<'float'>).mul(0.35)
    }
    pair[emphasis] = mat
    return mat
  }
  if (mat instanceof NodeMaterial && mat.colorNode)
    mat.colorNode = mat.colorNode.mul(level)

  // Models animate the original material. Read its current values whenever the
  // renderer updates a uniform, so selection needs no frame loop or traversal.
  if ('emissiveIntensity' in base && typeof base.emissiveIntensity === 'number') {
    const source = base as THREE.MeshStandardMaterial
    Object.defineProperty(mat, 'emissiveIntensity', {
      get: () => source.emissiveIntensity * level,
    })
  }
  Object.defineProperty(mat, 'opacity', {
    get: () => base.opacity,
  })
  pair[emphasis] = mat
  return mat
}

export function emphasize(group: THREE.Group, emphasis: Variant) {
  const restore: (() => void)[] = []
  group.traverse((obj) => {
    if (!('material' in obj)) return
    const mesh = obj as THREE.Mesh
    const base = mesh.material
    const next = Array.isArray(base) ? base.map((m) => variant(m, emphasis)) : variant(base, emphasis)
    mesh.material = next
    restore.push(() => {
      if (mesh.material === next) mesh.material = base
    })
  })
  return () => restore.forEach((undo) => undo())
}
