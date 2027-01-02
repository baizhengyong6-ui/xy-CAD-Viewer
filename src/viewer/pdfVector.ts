import type { jsPDF } from 'jspdf'
import type { PlotBox } from './exportRegion'

export type PdfPaper = 'a4' | 'a3' | 'a0'
export type PdfScaleMode = 'fit' | '1:1' | '1:50' | '1:100'

export interface PdfExportOptions {
  paper: PdfPaper
  scale: PdfScaleMode
}

export interface PdfPath {
  kind: 'line' | 'polyline' | 'circle' | 'arc' | 'text'
  points?: Array<{ x: number; y: number }>
  center?: { x: number; y: number }
  radius?: number
  startAngle?: number
  endAngle?: number
  text?: string
  height?: number
  closed?: boolean
}

const PAPER_MM: Record<PdfPaper, { short: number; long: number }> = {
  a4: { short: 210, long: 297 },
  a3: { short: 297, long: 420 },
  a0: { short: 841, long: 1189 },
}

const MARGIN_MM = 8
const PDF_FONT_FILE = 'NotoSansSC-Regular.ttf'
const PDF_FONT_NAME = 'NotoSansSC'

let cachedPdfFont: Uint8Array | null | undefined

function needsUnicodeFont(text: string): boolean {
  for (const char of text) {
    if ((char.codePointAt(0) ?? 0) > 0xff) return true
  }
  return false
}

function asciiPdfText(text: string): string {
  return text.replaceAll('览图', 'Lantu').replace(/[^\u0020-\u007e]/g, '')
}

function bytesToBase64(bytes: Uint8Array): string {
  let binary = ''
  for (let i = 0; i < bytes.length; i += 0x8000) {
    binary += String.fromCharCode(...bytes.subarray(i, Math.min(bytes.length, i + 0x8000)))
  }
  return btoa(binary)
}

export function providePdfFontBytes(bytes: Uint8Array | null): void {
  cachedPdfFont = bytes
}

async function loadPdfFontBytes(): Promise<Uint8Array | null> {
  if (cachedPdfFont !== undefined) return cachedPdfFont
  cachedPdfFont = null
  if (typeof window === 'undefined') return cachedPdfFont
  try {
    const href = new URL(`${import.meta.env.BASE_URL}cad-data/fonts/${PDF_FONT_FILE}`, window.location.href).href
    const response = await fetch(href)
    if (response.ok) cachedPdfFont = new Uint8Array(await response.arrayBuffer())
  } catch {
    cachedPdfFont = null
  }
  return cachedPdfFont
}

async function preparePdfText(pdf: jsPDF, texts: string[]): Promise<(text: string) => string> {
  if (!texts.some(needsUnicodeFont)) return (text) => text
  const bytes = await loadPdfFontBytes()
  if (!bytes) return asciiPdfText
  pdf.addFileToVFS(PDF_FONT_FILE, bytesToBase64(bytes))
  pdf.addFont(PDF_FONT_FILE, PDF_FONT_NAME, 'normal', undefined, 'Identity-H')
  pdf.setFont(PDF_FONT_NAME)
  return (text) => text
}

export function paperSize(paper: PdfPaper, landscape: boolean): { width: number; height: number } {
  const size = PAPER_MM[paper]
  return landscape ? { width: size.long, height: size.short } : { width: size.short, height: size.long }
}

export function drawingMmPerUnit(insunits: number): number {
  if (insunits === 4) return 1
  if (insunits === 5) return 10
  if (insunits === 6) return 1000
  if (insunits === 1) return 25.4
  if (insunits === 2) return 304.8
  return 1
}

export function scaleDenominator(scale: PdfScaleMode): number | null {
  if (scale === 'fit') return null
  if (scale === '1:1') return 1
  if (scale === '1:50') return 50
  return 100
}

export function layoutPdfWindow(
  box: PlotBox,
  options: PdfExportOptions,
  insunits: number,
): {
  pageWidth: number
  pageHeight: number
  originX: number
  originY: number
  mmPerUnit: number
} {
  const worldW = Math.max(box.maxX - box.minX, 1e-9)
  const worldH = Math.max(box.maxY - box.minY, 1e-9)
  const landscape = worldW >= worldH
  const page = paperSize(options.paper, landscape)
  const usableW = page.width - MARGIN_MM * 2
  const usableH = page.height - MARGIN_MM * 2
  const unitMm = drawingMmPerUnit(insunits)
  const denom = scaleDenominator(options.scale)
  const mmPerUnit = denom === null ? Math.min(usableW / worldW, usableH / worldH) : unitMm / denom
  const drawW = worldW * mmPerUnit
  const drawH = worldH * mmPerUnit
  return {
    pageWidth: page.width,
    pageHeight: page.height,
    originX: (page.width - drawW) / 2,
    originY: (page.height - drawH) / 2,
    mmPerUnit,
  }
}

function inBox(point: { x: number; y: number }, box: PlotBox, pad: number): boolean {
  return point.x >= box.minX - pad && point.x <= box.maxX + pad && point.y >= box.minY - pad && point.y <= box.maxY + pad
}

export function collectPdfPaths(entities: Iterable<object>, box: PlotBox): PdfPath[] {
  const paths: PdfPath[] = []
  const pad = Math.max(box.maxX - box.minX, box.maxY - box.minY) * 0.02
  for (const entity of entities) {
    const row = entity as {
      dxfTypeName?: string
      visibility?: boolean
      startPoint?: { x: number; y: number }
      endPoint?: { x: number; y: number }
      center?: { x: number; y: number }
      radius?: number
      startAngle?: number
      endAngle?: number
      numberOfVertices?: number
      closed?: boolean
      getPoint2dAt?: (index: number) => { x: number; y: number }
      textString?: string
      contents?: string
      height?: number
      position?: { x: number; y: number }
    }
    if (row.visibility === false) continue
    const type = (row.dxfTypeName ?? '').toUpperCase()
    if (type === 'LINE' && row.startPoint && row.endPoint) {
      if (inBox(row.startPoint, box, pad) || inBox(row.endPoint, box, pad)) {
        paths.push({ kind: 'line', points: [row.startPoint, row.endPoint] })
      }
      continue
    }
    if ((type === 'LWPOLYLINE' || type === 'POLYLINE') && row.numberOfVertices && row.getPoint2dAt) {
      const points = []
      for (let i = 0; i < row.numberOfVertices; i += 1) points.push(row.getPoint2dAt(i))
      if (points.some((point) => inBox(point, box, pad))) {
        paths.push({ kind: 'polyline', points, closed: Boolean(row.closed) })
      }
      continue
    }
    if (type === 'CIRCLE' && row.center && typeof row.radius === 'number') {
      if (inBox(row.center, box, pad + row.radius)) {
        paths.push({ kind: 'circle', center: row.center, radius: row.radius })
      }
      continue
    }
    if (type === 'ARC' && row.center && typeof row.radius === 'number') {
      if (inBox(row.center, box, pad + row.radius)) {
        paths.push({
          kind: 'arc',
          center: row.center,
          radius: row.radius,
          startAngle: row.startAngle ?? 0,
          endAngle: row.endAngle ?? Math.PI * 2,
        })
      }
      continue
    }
    if ((type === 'TEXT' || type === 'MTEXT') && (row.textString || row.contents) && row.position) {
      if (inBox(row.position, box, pad)) {
        paths.push({
          kind: 'text',
          points: [row.position],
          text: String(row.textString || row.contents).replace(/\\P/g, ' '),
          height: row.height ?? 2.5,
        })
      }
    }
  }
  return paths
}

export async function renderVectorPdf(
  paths: PdfPath[],
  box: PlotBox,
  options: PdfExportOptions,
  insunits: number,
  footer: string,
): Promise<Uint8Array> {
  const { jsPDF } = await import('jspdf')
  const layout = layoutPdfWindow(box, options, insunits)
  const pdf = new jsPDF({
    orientation: layout.pageWidth >= layout.pageHeight ? 'landscape' : 'portrait',
    unit: 'mm',
    format: [layout.pageWidth, layout.pageHeight],
  })
  pdf.setFillColor(255, 255, 255)
  pdf.rect(0, 0, layout.pageWidth, layout.pageHeight, 'F')
  pdf.setDrawColor(20, 20, 20)
  pdf.setTextColor(20, 20, 20)
  pdf.setLineWidth(0.18)
  const encodeText = await preparePdfText(pdf, [footer, ...paths.flatMap((path) => (path.text ? [path.text] : []))])

  const map = (point: { x: number; y: number }) => ({
    x: layout.originX + (point.x - box.minX) * layout.mmPerUnit,
    y: layout.originY + (box.maxY - point.y) * layout.mmPerUnit,
  })

  for (const path of paths) {
    if (path.kind === 'line' && path.points && path.points.length >= 2) {
      const a = map(path.points[0])
      const b = map(path.points[1])
      pdf.line(a.x, a.y, b.x, b.y)
    } else if (path.kind === 'polyline' && path.points && path.points.length >= 2) {
      for (let i = 1; i < path.points.length; i += 1) {
        const a = map(path.points[i - 1])
        const b = map(path.points[i])
        pdf.line(a.x, a.y, b.x, b.y)
      }
      if (path.closed) {
        const a = map(path.points[path.points.length - 1])
        const b = map(path.points[0])
        pdf.line(a.x, a.y, b.x, b.y)
      }
    } else if (path.kind === 'circle' && path.center && path.radius) {
      const c = map(path.center)
      pdf.circle(c.x, c.y, path.radius * layout.mmPerUnit)
    } else if (path.kind === 'arc' && path.center && path.radius) {
      const steps = 24
      let start = path.startAngle ?? 0
      let end = path.endAngle ?? Math.PI * 2
      if (end < start) end += Math.PI * 2
      let prev = map({
        x: path.center.x + Math.cos(start) * path.radius,
        y: path.center.y + Math.sin(start) * path.radius,
      })
      for (let i = 1; i <= steps; i += 1) {
        const angle = start + ((end - start) * i) / steps
        const next = map({
          x: path.center.x + Math.cos(angle) * path.radius,
          y: path.center.y + Math.sin(angle) * path.radius,
        })
        pdf.line(prev.x, prev.y, next.x, next.y)
        prev = next
      }
    } else if (path.kind === 'text' && path.points && path.text) {
      const at = map(path.points[0])
      pdf.setFontSize(Math.max(6, (path.height ?? 2.5) * layout.mmPerUnit * 2.2))
      pdf.text(encodeText(path.text), at.x, at.y)
    }
  }
  pdf.setFontSize(9)
  pdf.text(encodeText(footer), MARGIN_MM, layout.pageHeight - 4)
  return new Uint8Array(pdf.output('arraybuffer'))
}
