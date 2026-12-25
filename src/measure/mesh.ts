export interface Point3 {
  x: number
  y: number
  z: number
}

export function distance3(a: Point3, b: Point3): number {
  return Math.hypot(b.x - a.x, b.y - a.y, b.z - a.z)
}

export function angle3(arm1: Point3, vertex: Point3, arm2: Point3): number {
  const ax = arm1.x - vertex.x
  const ay = arm1.y - vertex.y
  const az = arm1.z - vertex.z
  const bx = arm2.x - vertex.x
  const by = arm2.y - vertex.y
  const bz = arm2.z - vertex.z
  const denom = Math.hypot(ax, ay, az) * Math.hypot(bx, by, bz)
  if (denom === 0) return 0
  const cosine = Math.min(1, Math.max(-1, (ax * bx + ay * by + az * bz) / denom))
  return (Math.acos(cosine) * 180) / Math.PI
}

/** Newell area of a 3D polygon, in square model units. */
export function polygonArea3(points: Point3[]): number {
  if (points.length < 3) return 0
  let nx = 0
  let ny = 0
  let nz = 0
  for (let i = 0; i < points.length; i += 1) {
    const current = points[i]
    const next = points[(i + 1) % points.length]
    nx += (current.y - next.y) * (current.z + next.z)
    ny += (current.z - next.z) * (current.x + next.x)
    nz += (current.x - next.x) * (current.y + next.y)
  }
  return Math.hypot(nx, ny, nz) / 2
}

export function formatPoint3(point: Point3, digits: number): string {
  return `${point.x.toFixed(digits)}, ${point.y.toFixed(digits)}, ${point.z.toFixed(digits)}`
}
