import {
  acapResetMeasurementDrawStyle,
  acapSetMeasurementDrawColor,
  acapSetMeasurementTextHeight,
  listLayoutMeasurements,
  republishMeasurement,
  type AcTrView2d,
} from '@mlightcad/cad-simple-viewer'
import { AcCmColor, type AcDbDatabase } from '@mlightcad/data-model'
import { FALLBACK_ANNOTATION_STYLE, type ResolvedAnnotationStyle } from './dimStyle'
import { readDrawingAnnotationStyle, type DatabaseLike } from './readDimStyle'

let activeStyle: ResolvedAnnotationStyle = { ...FALLBACK_ANNOTATION_STYLE, color: { ...FALLBACK_ANNOTATION_STYLE.color } }
let patchingArrows = false
const patchedArrowIds = new Set<string>()

export function getActiveAnnotationStyle(): ResolvedAnnotationStyle {
  return activeStyle
}

export function resetDrawingAnnotationStyle(): void {
  activeStyle = { ...FALLBACK_ANNOTATION_STYLE, color: { ...FALLBACK_ANNOTATION_STYLE.color } }
  patchedArrowIds.clear()
  acapResetMeasurementDrawStyle()
}

export function applyDrawingAnnotationStyle(db: AcDbDatabase | DatabaseLike): ResolvedAnnotationStyle {
  const resolved = readDrawingAnnotationStyle(db)
  activeStyle = resolved
  patchedArrowIds.clear()
  if (resolved.source === 'fallback') {
    acapResetMeasurementDrawStyle()
    return resolved
  }
  const color = new AcCmColor()
  color.setRGB(resolved.color.r, resolved.color.g, resolved.color.b)
  acapSetMeasurementDrawColor(color)
  if (resolved.textHeight > 0) acapSetMeasurementTextHeight('custom', resolved.textHeight)
  return resolved
}

/**
 * Distance overlays freeze a screen-sized arrow on commit. Rewrite that size to
 * the drawing's DIMASZ / anonymous-block arrow so the overlay matches DIMENSION.
 */
export function syncMeasurementArrowSizes(view: AcTrView2d, db: AcDbDatabase): void {
  if (patchingArrows) return
  const arrow = activeStyle.source === 'fallback' ? 0 : activeStyle.arrowSize
  if (!(arrow > 0)) return
  const pending = listLayoutMeasurements(view).filter((record) => {
    if (patchedArrowIds.has(record.id)) return false
    if (record.type !== 'distance' && record.type !== 'angle' && record.type !== 'arc') {
      patchedArrowIds.add(record.id)
      return false
    }
    const current = record.style.arrowSizeWcs
    if (typeof current === 'number' && Math.abs(current - arrow) <= 1e-9) {
      patchedArrowIds.add(record.id)
      return false
    }
    return true
  })
  if (pending.length === 0) return
  patchingArrows = true
  try {
    for (const record of pending) {
      republishMeasurement(view, db, {
        ...record,
        style: { ...record.style, arrowSizeWcs: arrow },
      })
      patchedArrowIds.add(record.id)
    }
  } finally {
    patchingArrows = false
  }
}
