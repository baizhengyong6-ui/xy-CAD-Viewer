import type { SolidWorksDrawing } from '../formats/solidworksDrawing'
import type { PlotBox } from './exportRegion'
import type { PdfPath } from './pdfVector'

export function drawingPdfPaths(drawing: SolidWorksDrawing): { paths: PdfPath[]; box: PlotBox } | null {
  const sheet = drawing.sheet
  if (!sheet) return null
  const paths: PdfPath[] = []
  const addLine = (x1: number, y1: number, x2: number, y2: number) => {
    paths.push({ kind: 'line', points: [{ x: x1, y: y1 }, { x: x2, y: y2 }] })
  }
  for (const line of sheet.border) addLine(line.x1, line.y1, line.x2, line.y2)
  for (const view of sheet.views) {
    for (const line of view.lines) addLine(line.x1, line.y1, line.x2, line.y2)
  }
  for (const item of [...sheet.dimensions, ...sheet.labels]) {
    paths.push({ kind: 'text', points: [{ x: item.x, y: item.y }], text: item.text, height: 0.003 })
  }
  return {
    paths,
    box: { minX: 0, minY: 0, maxX: sheet.width, maxY: sheet.height },
  }
}

export function projectedEdgePaths(
  segments: Array<{ x1: number; y1: number; x2: number; y2: number }>,
): { paths: PdfPath[]; box: PlotBox } | null {
  if (segments.length === 0) return null
  let minX = Infinity
  let minY = Infinity
  let maxX = -Infinity
  let maxY = -Infinity
  const paths: PdfPath[] = []
  for (const segment of segments) {
    if (![segment.x1, segment.y1, segment.x2, segment.y2].every((value) => Number.isFinite(value))) continue
    minX = Math.min(minX, segment.x1, segment.x2)
    minY = Math.min(minY, segment.y1, segment.y2)
    maxX = Math.max(maxX, segment.x1, segment.x2)
    maxY = Math.max(maxY, segment.y1, segment.y2)
    paths.push({ kind: 'line', points: [{ x: segment.x1, y: segment.y1 }, { x: segment.x2, y: segment.y2 }] })
  }
  if (paths.length === 0 || !(maxX > minX) || !(maxY > minY)) return null
  return { paths, box: { minX, minY, maxX, maxY } }
}
