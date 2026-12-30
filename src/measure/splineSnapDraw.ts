import { AcApDocManager, AcApSettingManager } from '@mlightcad/cad-simple-viewer'
import {
  AcDbEntity,
  AcDbOsnapMode,
  acdbHasOsnapMode,
  type AcDbObjectId,
} from '@mlightcad/data-model'
import type { SnapCandidate, Vec2 } from './snap'
import { snapCurveFromPrimitive, splineSnapCandidates, type SnapCurve } from './splineSnap'

interface PickHit {
  id: AcDbObjectId
  children?: Array<{ id: AcDbObjectId }>
  viewportId?: AcDbObjectId
}

interface SnapPickView {
  pick: (point: Vec2, hitRadius?: number) => PickHit[]
  screenToWorld: (point: { x: number; y: number }) => { x: number; y: number }
}

function entityById(id: AcDbObjectId): AcDbEntity | null {
  try {
    const object = AcApDocManager.instance.curDocument.database.getObjectById(id)
    return object instanceof AcDbEntity ? object : null
  } catch {
    return null
  }
}

function curvesFromEntity(entity: AcDbEntity): SnapCurve[] {
  const curves: SnapCurve[] = []
  for (const primitive of entity.subGetIntersectCurves()) {
    const curve = snapCurveFromPrimitive(primitive)
    if (curve) curves.push(curve)
  }
  return curves
}

function collectNearbyCurves(view: SnapPickView, cursor: Vec2, hitRadiusPx: number): SnapCurve[] {
  const curves: SnapCurve[] = []
  const seen = new Set<string>()
  let hits: PickHit[] = []
  try {
    hits = view.pick(cursor, hitRadiusPx)
  } catch {
    return curves
  }
  for (const hit of hits) {
    if (hit.viewportId != null) continue
    const ids = hit.children && hit.children.length > 0 ? hit.children.map((child) => child.id) : [hit.id]
    for (const id of ids) {
      const key = String(id)
      if (seen.has(key)) continue
      seen.add(key)
      const entity = entityById(id)
      if (!entity) continue
      curves.push(...curvesFromEntity(entity))
    }
  }
  return curves
}

export function worldSnapTolerance(view: SnapPickView, hitRadiusPx: number): number {
  const origin = view.screenToWorld({ x: 0, y: 0 })
  const offset = view.screenToWorld({ x: hitRadiusPx, y: 0 })
  return Math.hypot(offset.x - origin.x, offset.y - origin.y)
}

/** Extra spline endpoint and intersection snaps near the cursor. */
export function collectSplineSnaps(view: SnapPickView, cursor: Vec2, hitRadiusPx: number): SnapCandidate[] {
  const mask = AcApSettingManager.instance.osnapModes
  const kinds = {
    endpoint: acdbHasOsnapMode(mask, AcDbOsnapMode.EndPoint),
    intersection: acdbHasOsnapMode(mask, AcDbOsnapMode.Intersection),
  }
  if (!kinds.endpoint && !kinds.intersection) return []
  const curves = collectNearbyCurves(view, cursor, hitRadiusPx)
  if (!curves.some((curve) => curve.kind === 'spline')) return []
  return splineSnapCandidates(curves, cursor, worldSnapTolerance(view, hitRadiusPx), kinds)
}
