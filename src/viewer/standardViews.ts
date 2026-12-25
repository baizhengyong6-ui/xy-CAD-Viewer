export type StandardViewId = 'front' | 'back' | 'left' | 'right' | 'top' | 'bottom' | 'iso'
export type UpAxis = 'y' | 'z'

export interface ViewPose {
  offset: { x: number; y: number; z: number }
  up: { x: number; y: number; z: number }
}

export const STANDARD_VIEW_ORDER: StandardViewId[] = ['front', 'back', 'left', 'right', 'top', 'bottom', 'iso']

/** Camera offset from the orbit target, and the camera up vector, for a model whose up axis is Y or Z. */
export function standardViewPose(view: StandardViewId, distance: number, upAxis: UpAxis): ViewPose {
  const d = Math.max(distance, 0.01)
  if (upAxis === 'z') {
    switch (view) {
      case 'front':
        return { offset: { x: 0, y: -d, z: 0 }, up: { x: 0, y: 0, z: 1 } }
      case 'back':
        return { offset: { x: 0, y: d, z: 0 }, up: { x: 0, y: 0, z: 1 } }
      case 'left':
        return { offset: { x: -d, y: 0, z: 0 }, up: { x: 0, y: 0, z: 1 } }
      case 'right':
        return { offset: { x: d, y: 0, z: 0 }, up: { x: 0, y: 0, z: 1 } }
      case 'top':
        return { offset: { x: 0, y: 0, z: d }, up: { x: 0, y: 1, z: 0 } }
      case 'bottom':
        return { offset: { x: 0, y: 0, z: -d }, up: { x: 0, y: -1, z: 0 } }
      default:
        return { offset: { x: d * 0.72, y: -d * 0.72, z: d * 0.62 }, up: { x: 0, y: 0, z: 1 } }
    }
  }
  switch (view) {
    case 'front':
      return { offset: { x: 0, y: 0, z: d }, up: { x: 0, y: 1, z: 0 } }
    case 'back':
      return { offset: { x: 0, y: 0, z: -d }, up: { x: 0, y: 1, z: 0 } }
    case 'left':
      return { offset: { x: -d, y: 0, z: 0 }, up: { x: 0, y: 1, z: 0 } }
    case 'right':
      return { offset: { x: d, y: 0, z: 0 }, up: { x: 0, y: 1, z: 0 } }
    case 'top':
      return { offset: { x: 0, y: d, z: 0 }, up: { x: 0, y: 0, z: -1 } }
    case 'bottom':
      return { offset: { x: 0, y: -d, z: 0 }, up: { x: 0, y: 0, z: 1 } }
    default:
      return { offset: { x: d * 0.72, y: d * 0.62, z: d * 0.72 }, up: { x: 0, y: 1, z: 0 } }
  }
}

export function viewCubeTransform(offset: { x: number; y: number; z: number }, upAxis: UpAxis): string {
  const length = Math.hypot(offset.x, offset.y, offset.z) || 1
  const x = offset.x / length
  const y = offset.y / length
  const z = offset.z / length
  if (upAxis === 'z') {
    const yaw = (Math.atan2(x, -y) * 180) / Math.PI
    const pitch = (Math.asin(Math.min(1, Math.max(-1, z))) * 180) / Math.PI
    return `rotateX(${-pitch}deg) rotateY(${-yaw}deg)`
  }
  const yaw = (Math.atan2(x, z) * 180) / Math.PI
  const pitch = (Math.asin(Math.min(1, Math.max(-1, y))) * 180) / Math.PI
  return `rotateX(${pitch}deg) rotateY(${-yaw}deg)`
}
