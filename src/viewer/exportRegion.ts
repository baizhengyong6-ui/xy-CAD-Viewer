import type { Point2 } from '../measure/math'

export interface PlotBox {
  minX: number
  minY: number
  maxX: number
  maxY: number
}

export interface PixelRect {
  x: number
  y: number
  width: number
  height: number
}

export interface PdfPageLayout {
  orientation: 'landscape' | 'portrait'
  pageWidth: number
  pageHeight: number
  x: number
  y: number
  width: number
  height: number
}

const A4_LONG = 297
const A4_SHORT = 210
const PDF_MARGIN_MM = 8

export function normalizePlotBox(a: Point2, b: Point2): PlotBox {
  return {
    minX: Math.min(a.x, b.x),
    minY: Math.min(a.y, b.y),
    maxX: Math.max(a.x, b.x),
    maxY: Math.max(a.y, b.y),
  }
}

export function plotBoxFromUnknown(value: { min: Point2; max: Point2 }): PlotBox {
  return normalizePlotBox(value.min, value.max)
}

export function plotBoxIsUsable(box: PlotBox): boolean {
  const width = box.maxX - box.minX
  const height = box.maxY - box.minY
  return Number.isFinite(width) && Number.isFinite(height) && width > 1e-9 && height > 1e-9
}

export function plotOutputSize(box: PlotBox, longSide = 2400): { width: number; height: number } {
  const worldWidth = Math.max(box.maxX - box.minX, Number.EPSILON)
  const worldHeight = Math.max(box.maxY - box.minY, Number.EPSILON)
  const side = Math.max(1, Math.round(longSide))
  if (worldWidth >= worldHeight) {
    return { width: side, height: Math.max(1, Math.round((side * worldHeight) / worldWidth)) }
  }
  return { width: Math.max(1, Math.round((side * worldWidth) / worldHeight)), height: side }
}

export function worldToPlotPixel(point: Point2, box: PlotBox, width: number, height: number): Point2 {
  const worldWidth = Math.max(box.maxX - box.minX, Number.EPSILON)
  const worldHeight = Math.max(box.maxY - box.minY, Number.EPSILON)
  return {
    x: ((point.x - box.minX) / worldWidth) * width,
    y: ((box.maxY - point.y) / worldHeight) * height,
  }
}

export function screenCropFromWorldBox(
  box: PlotBox,
  worldToScreen: (point: Point2) => Point2,
  scaleX: number,
  scaleY: number,
  canvasWidth: number,
  canvasHeight: number,
  padPx = 2,
): PixelRect | null {
  const corners = [
    worldToScreen({ x: box.minX, y: box.minY }),
    worldToScreen({ x: box.maxX, y: box.minY }),
    worldToScreen({ x: box.minX, y: box.maxY }),
    worldToScreen({ x: box.maxX, y: box.maxY }),
  ]
  const xs = corners.map((point) => point.x * scaleX)
  const ys = corners.map((point) => point.y * scaleY)
  const left = Math.max(0, Math.floor(Math.min(...xs) - padPx))
  const top = Math.max(0, Math.floor(Math.min(...ys) - padPx))
  const right = Math.min(canvasWidth, Math.ceil(Math.max(...xs) + padPx))
  const bottom = Math.min(canvasHeight, Math.ceil(Math.max(...ys) + padPx))
  const width = right - left
  const height = bottom - top
  if (width < 2 || height < 2) return null
  return { x: left, y: top, width, height }
}

export function pdfPageForImage(imageWidth: number, imageHeight: number): PdfPageLayout {
  const landscape = imageWidth >= imageHeight
  const pageWidth = landscape ? A4_LONG : A4_SHORT
  const pageHeight = landscape ? A4_SHORT : A4_LONG
  const maxWidth = pageWidth - PDF_MARGIN_MM * 2
  const maxHeight = pageHeight - PDF_MARGIN_MM * 2
  const ratio = imageWidth > 0 ? imageHeight / imageWidth : 0.7
  let width = maxWidth
  let height = width * ratio
  if (height > maxHeight) {
    height = maxHeight
    width = height / Math.max(ratio, 0.01)
  }
  return {
    orientation: landscape ? 'landscape' : 'portrait',
    pageWidth,
    pageHeight,
    x: (pageWidth - width) / 2,
    y: (pageHeight - height) / 2,
    width,
    height,
  }
}

function luminance(r: number, g: number, b: number): number {
  return 0.2126 * r + 0.7152 * g + 0.0722 * b
}

function chroma(r: number, g: number, b: number): number {
  return Math.max(r, g, b) - Math.min(r, g, b)
}

export function imageLooksLikeDarkCadBackground(
  pixels: Uint8ClampedArray | Uint8Array,
  width: number,
  height: number,
): boolean {
  if (width <= 0 || height <= 0 || pixels.length < 4) return false
  const samples = [
    0,
    (width - 1) * 4,
    (height - 1) * width * 4,
    ((height - 1) * width + (width - 1)) * 4,
  ]
  let dark = 0
  for (const index of samples) {
    const r = pixels[index] ?? 0
    const g = pixels[index + 1] ?? 0
    const b = pixels[index + 2] ?? 0
    if (luminance(r, g, b) < 80) dark += 1
  }
  return dark >= 3
}

/** Turn a dark CAD screenshot into white paper, keeping light linework visible. */
export function convertDarkCadPixelsToWhitePaper(pixels: Uint8ClampedArray | Uint8Array): void {
  for (let index = 0; index < pixels.length; index += 4) {
    const r = pixels[index] ?? 0
    const g = pixels[index + 1] ?? 0
    const b = pixels[index + 2] ?? 0
    const lum = luminance(r, g, b)
    const sat = chroma(r, g, b)
    if (sat < 28) {
      if (lum < 52) {
        pixels[index] = 255
        pixels[index + 1] = 255
        pixels[index + 2] = 255
        pixels[index + 3] = 255
      } else if (lum > 188) {
        pixels[index] = 24
        pixels[index + 1] = 24
        pixels[index + 2] = 24
        pixels[index + 3] = 255
      }
      continue
    }
    if (lum > 210) {
      pixels[index] = Math.round(r * 0.42)
      pixels[index + 1] = Math.round(g * 0.42)
      pixels[index + 2] = Math.round(b * 0.42)
    }
  }
}
