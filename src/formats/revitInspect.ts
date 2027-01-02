import {
  buildSchedule,
  elementInfoPanel,
  renderPlanSvg,
  savedParameters,
  scheduleCsv,
} from '../../vendor/rvt-rs/pkg/rvt.js'
import type { PropertyRow } from '../viewer/properties'

export interface RevitScheduleRow {
  entityIndex: number
  name: string
  category: string
  storey: string
}

export function revitElementProperties(
  model: unknown,
  bytes: Uint8Array,
  entityIndex: number,
): PropertyRow[] {
  const panel = elementInfoPanel(model, entityIndex) as {
    name?: string
    ifc_type?: string
    storey_name?: string
    type_guid?: string
  } | null
  if (!panel) return []
  const rows: PropertyRow[] = []
  if (panel.name) rows.push({ key: 'elementName', value: panel.name })
  if (panel.ifc_type) rows.push({ key: 'category', value: panel.ifc_type })
  if (panel.storey_name) rows.push({ key: 'storey', value: panel.storey_name })
  const id = Number(panel.type_guid)
  if (Number.isFinite(id)) {
    try {
      const parsed = JSON.parse(savedParameters(bytes, Float64Array.of(id), null)) as {
        elements?: Record<string, Array<{ name?: string | null; value?: unknown; si_value?: number | null; si_unit?: string | null }>>
      }
      const params = parsed.elements?.[String(id)] ?? []
      for (const param of params.slice(0, 24)) {
        const label = param.name?.trim()
        if (!label) continue
        const value =
          param.si_value !== null && param.si_value !== undefined && param.si_unit
            ? `${param.si_value} ${param.si_unit}`
            : String(param.value ?? '')
        if (!value) continue
        rows.push({ key: label, value })
      }
    } catch {
      // Parameters are optional; the name, category, and level still show.
    }
  }
  return rows
}

export function revitScheduleRows(model: unknown): RevitScheduleRow[] {
  const schedule = buildSchedule(model) as { rows?: Array<Record<string, unknown>> } | null
  return (schedule?.rows ?? []).map((row) => ({
    entityIndex: Number(row.entity_index ?? 0),
    name: String(row.name ?? ''),
    category: String(row.ifc_type ?? ''),
    storey: String(row.storey ?? ''),
  }))
}

export function revitScheduleCsv(model: unknown): string {
  return scheduleCsv(model, 'elements', true, true)
}

export function revitPlanSvg(model: unknown, storeyIndex: number | null): string {
  if (storeyIndex === null) {
    return renderPlanSvg(model, {
      width_px: 1200,
      height_px: 800,
      margin_px: 40,
      show_labels: false,
      background: '#FFFFFF',
    })
  }
  return storeyPlanSvg(model, storeyIndex)
}

function storeyPlanSvg(model: unknown, storeyIndex: number): string {
  const entities = ((model as { entities?: Array<Record<string, unknown>> })?.entities ?? []).filter(
    (entity) => entity.kind === 'BuildingElement' && entity.storey_index === storeyIndex && entity.ifc_type !== 'IFCOPENINGELEMENT',
  )
  const rings: Array<{ points: Array<[number, number]>; type: string }> = []
  for (const entity of entities) {
    const ring = footprint(entity)
    if (ring.length >= 3) rings.push({ points: ring, type: String(entity.ifc_type ?? '') })
  }
  if (rings.length === 0) return ''
  let minX = Infinity
  let minY = Infinity
  let maxX = -Infinity
  let maxY = -Infinity
  for (const ring of rings) {
    for (const [x, y] of ring.points) {
      minX = Math.min(minX, x)
      minY = Math.min(minY, y)
      maxX = Math.max(maxX, x)
      maxY = Math.max(maxY, y)
    }
  }
  const width = 1200
  const height = 800
  const margin = 40
  const scale = Math.min((width - margin * 2) / Math.max(maxX - minX, 1e-6), (height - margin * 2) / Math.max(maxY - minY, 1e-6))
  const map = (x: number, y: number) => ({
    x: margin + (x - minX) * scale,
    y: margin + (maxY - y) * scale,
  })
  const paths = rings
    .map((ring) => {
      const d = ring.points
        .map(([x, y], index) => {
          const point = map(x, y)
          return `${index === 0 ? 'M' : 'L'}${point.x.toFixed(1)} ${point.y.toFixed(1)}`
        })
        .join(' ')
      const wall = ring.type.includes('WALL')
      return `<path d="${d} Z" fill="${wall ? '#f4f4f4' : '#e7eef6'}" stroke="#1a1a1a" stroke-width="1"/>`
    })
    .join('')
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}"><rect width="${width}" height="${height}" fill="#FFFFFF"/>${paths}</svg>`
}

function footprint(entity: Record<string, unknown>): Array<[number, number]> {
  const location = Array.isArray(entity.location_feet) ? entity.location_feet.map(Number) : null
  const extrusion = entity.extrusion as
    | { width_feet?: number; depth_feet?: number; profile_override?: { ArbitraryClosed?: { points?: number[][] } } }
    | undefined
  if (!location || location.length < 2 || !extrusion) return []
  const rotation = Number(entity.rotation_radians ?? 0)
  const cos = Math.cos(rotation)
  const sin = Math.sin(rotation)
  const profile = extrusion.profile_override?.ArbitraryClosed?.points
  const local =
    profile && profile.length >= 3
      ? profile.map((point) => [Number(point[0]), Number(point[1])] as [number, number])
      : [
          [-Number(extrusion.width_feet ?? 0) / 2, -Number(extrusion.depth_feet ?? 0) / 2],
          [Number(extrusion.width_feet ?? 0) / 2, -Number(extrusion.depth_feet ?? 0) / 2],
          [Number(extrusion.width_feet ?? 0) / 2, Number(extrusion.depth_feet ?? 0) / 2],
          [-Number(extrusion.width_feet ?? 0) / 2, Number(extrusion.depth_feet ?? 0) / 2],
        ]
  return local.map(([x, y]) => [location[0] + x * cos - y * sin, location[1] + x * sin + y * cos])
}
