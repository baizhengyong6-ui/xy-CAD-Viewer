import type { AcTrView2d } from '@mlightcad/cad-simple-viewer'
import { AcGeBox2d } from '@mlightcad/data-model'
import type { Point2 } from '../measure/math'
import {
  convertDarkCadPixelsToWhitePaper,
  imageLooksLikeDarkCadBackground,
  pdfPageForImage,
  plotBoxIsUsable,
  screenCropFromWorldBox,
  type PlotBox,
} from './exportRegion'

export interface ExportLabel {
  at: Point2
  text: string
}

function webglCanvas(container: HTMLElement): HTMLCanvasElement | null {
  for (const canvas of container.querySelectorAll('canvas')) {
    const gl = canvas.getContext('webgl2') ?? canvas.getContext('webgl')
    if (gl) return canvas
  }
  return container.querySelector('canvas')
}

function readFlipped(gl: WebGL2RenderingContext | WebGLRenderingContext): HTMLCanvasElement | null {
  const width = gl.drawingBufferWidth
  const height = gl.drawingBufferHeight
  if (width <= 0 || height <= 0) return null
  const pixels = new Uint8Array(width * height * 4)
  gl.readPixels(0, 0, width, height, gl.RGBA, gl.UNSIGNED_BYTE, pixels)
  let ink = 0
  for (let i = 3; i < pixels.length; i += 16) ink += pixels[i] ?? 0
  if (ink === 0) return null
  const flipped = new Uint8ClampedArray(pixels.length)
  for (let y = 0; y < height; y += 1) {
    const src = (height - 1 - y) * width * 4
    flipped.set(pixels.subarray(src, src + width * 4), y * width * 4)
  }
  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = height
  const ctx = canvas.getContext('2d')
  if (!ctx) return null
  const image = new ImageData(flipped, width, height)
  ctx.putImageData(image, 0, 0)
  return canvas
}

function nextFrame(): Promise<void> {
  return new Promise((resolve) => {
    requestAnimationFrame(() => resolve())
  })
}

function drawLabels(
  ctx: CanvasRenderingContext2D,
  labels: ExportLabel[],
  locate: (point: Point2) => Point2,
  scaleX: number,
  scaleY: number,
  paper: 'dark' | 'white',
): void {
  ctx.save()
  ctx.font = `${Math.round(14 * scaleX)}px "Lantu Sans", sans-serif`
  ctx.textBaseline = 'middle'
  for (const label of labels) {
    const screen = locate(label.at)
    const pad = 6 * scaleX
    const metrics = ctx.measureText(label.text)
    const boxWidth = metrics.width + pad * 2
    const boxHeight = 22 * scaleY
    if (paper === 'white') {
      ctx.fillStyle = 'rgba(255, 255, 255, 0.92)'
      ctx.fillRect(screen.x - boxWidth / 2, screen.y - boxHeight / 2, boxWidth, boxHeight)
      ctx.strokeStyle = '#8a5a12'
      ctx.lineWidth = Math.max(1, scaleX)
      ctx.strokeRect(screen.x - boxWidth / 2, screen.y - boxHeight / 2, boxWidth, boxHeight)
      ctx.fillStyle = '#1c1810'
    } else {
      ctx.fillStyle = 'rgba(20, 24, 22, 0.88)'
      ctx.fillRect(screen.x - boxWidth / 2, screen.y - boxHeight / 2, boxWidth, boxHeight)
      ctx.strokeStyle = '#e2a23a'
      ctx.lineWidth = Math.max(1, scaleX)
      ctx.strokeRect(screen.x - boxWidth / 2, screen.y - boxHeight / 2, boxWidth, boxHeight)
      ctx.fillStyle = '#f4efe4'
    }
    ctx.textAlign = 'center'
    ctx.fillText(label.text, screen.x, screen.y)
  }
  ctx.restore()
}

function drawFooter(
  ctx: CanvasRenderingContext2D,
  footer: string,
  width: number,
  height: number,
  scaleX: number,
  scaleY: number,
  paper: 'dark' | 'white',
): void {
  const bar = Math.round(28 * scaleY)
  ctx.fillStyle = paper === 'white' ? 'rgba(255, 255, 255, 0.94)' : 'rgba(16, 20, 18, 0.9)'
  ctx.fillRect(0, height - bar, width, bar)
  ctx.fillStyle = paper === 'white' ? '#1c241e' : '#e7efe8'
  ctx.font = `${Math.round(13 * scaleX)}px "Lantu Sans", sans-serif`
  ctx.textAlign = 'left'
  ctx.textBaseline = 'middle'
  ctx.fillText(footer, 12 * scaleX, height - bar / 2)
}

function paintWhitePaper(ctx: CanvasRenderingContext2D, width: number, height: number): void {
  const image = ctx.getImageData(0, 0, width, height)
  if (imageLooksLikeDarkCadBackground(image.data, width, height)) {
    convertDarkCadPixelsToWhitePaper(image.data)
    ctx.putImageData(image, 0, 0)
  }
}

async function captureLiveCanvas(
  view: AcTrView2d,
  labels: ExportLabel[],
  footer: string,
  paper: 'dark' | 'white',
): Promise<HTMLCanvasElement> {
  await document.fonts.load('16px "Lantu Sans"')
  const container = view.container
  view.activeLayoutView.render(view.cadScene)
  const source = webglCanvas(container)
  if (!source) throw new Error('missing canvas')
  const gl = source.getContext('webgl2') ?? source.getContext('webgl')
  const base = gl ? readFlipped(gl) : null
  const width = base?.width ?? source.width
  const height = base?.height ?? source.height
  const out = document.createElement('canvas')
  out.width = width
  out.height = height
  const ctx = out.getContext('2d')
  if (!ctx) throw new Error('2d context')
  ctx.fillStyle = paper === 'white' ? '#ffffff' : '#141816'
  ctx.fillRect(0, 0, width, height)
  if (base) ctx.drawImage(base, 0, 0)
  else ctx.drawImage(source, 0, 0)

  const rect = source.getBoundingClientRect()
  const scaleX = width / Math.max(source.clientWidth, 1)
  const scaleY = height / Math.max(source.clientHeight, 1)
  for (const canvas of container.querySelectorAll('canvas')) {
    if (canvas === source) continue
    const box = canvas.getBoundingClientRect()
    ctx.drawImage(
      canvas,
      (box.left - rect.left) * scaleX,
      (box.top - rect.top) * scaleY,
      box.width * scaleX,
      box.height * scaleY,
    )
  }

  if (paper === 'white') paintWhitePaper(ctx, width, height)

  drawLabels(
    ctx,
    labels,
    (point) => {
      const screen = view.worldToScreen(point)
      return { x: screen.x * scaleX, y: screen.y * scaleY }
    },
    scaleX,
    scaleY,
    paper,
  )
  if (paper === 'dark') drawFooter(ctx, footer, width, height, scaleX, scaleY, paper)
  return out
}

export async function captureView(
  view: AcTrView2d,
  labels: ExportLabel[],
  footer: string,
): Promise<string> {
  const canvas = await captureLiveCanvas(view, labels, footer, 'dark')
  return canvas.toDataURL('image/png')
}

function cropCanvas(
  source: HTMLCanvasElement,
  rect: { x: number; y: number; width: number; height: number },
): HTMLCanvasElement {
  const out = document.createElement('canvas')
  out.width = rect.width
  out.height = rect.height
  const ctx = out.getContext('2d')
  if (!ctx) throw new Error('2d context')
  ctx.fillStyle = '#ffffff'
  ctx.fillRect(0, 0, rect.width, rect.height)
  ctx.drawImage(source, rect.x, rect.y, rect.width, rect.height, 0, 0, rect.width, rect.height)
  return out
}

export async function capturePlotRegion(
  view: AcTrView2d,
  box: PlotBox,
  labels: ExportLabel[],
  footer: string,
): Promise<string> {
  if (!plotBoxIsUsable(box)) throw new Error('empty plot box')
  await view.waitUntilIdle(20000)
  const previousBg = view.backgroundColor
  const previousCenter = { x: view.center.x, y: view.center.y }
  const previousZoom = view.internalCamera.zoom
  try {
    view.backgroundColor = 0xffffff
    view.zoomTo(new AcGeBox2d({ x: box.minX, y: box.minY }, { x: box.maxX, y: box.maxY }), 1.02)
    view.activeLayoutView.render(view.cadScene)
    await nextFrame()
    await nextFrame()

    const visibleLabels = labels.filter(
      (label) =>
        label.at.x >= box.minX &&
        label.at.x <= box.maxX &&
        label.at.y >= box.minY &&
        label.at.y <= box.maxY,
    )
    const live = await captureLiveCanvas(view, visibleLabels, footer, 'white')
    const source = webglCanvas(view.container)
    if (!source) throw new Error('missing canvas')
    const scaleX = live.width / Math.max(source.clientWidth, 1)
    const scaleY = live.height / Math.max(source.clientHeight, 1)
    const crop = screenCropFromWorldBox(
      box,
      (point) => view.worldToScreen(point),
      scaleX,
      scaleY,
      live.width,
      live.height,
    )
    if (!crop) throw new Error('empty crop')
    const cropped = cropCanvas(live, crop)
    const ctx = cropped.getContext('2d')
    if (!ctx) throw new Error('2d context')
    paintWhitePaper(ctx, cropped.width, cropped.height)
    const footerScaleX = Math.max(cropped.width / 1200, 1)
    const footerScaleY = Math.max(cropped.height / 800, 1)
    drawFooter(ctx, footer, cropped.width, cropped.height, footerScaleX, footerScaleY, 'white')
    return cropped.toDataURL('image/png')
  } finally {
    view.backgroundColor = previousBg
    view.flyTo(previousCenter, previousZoom)
    view.activeLayoutView.render(view.cadScene)
    view.isDirty = true
  }
}

export function dataUrlToBytes(dataUrl: string): Uint8Array {
  const comma = dataUrl.indexOf(',')
  const payload = comma >= 0 ? dataUrl.slice(comma + 1) : dataUrl
  const binary = atob(payload)
  const bytes = new Uint8Array(binary.length)
  for (let index = 0; index < binary.length; index += 1) bytes[index] = binary.charCodeAt(index)
  return bytes
}

function loadImage(dataUrl: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const image = new Image()
    image.onload = () => resolve(image)
    image.onerror = () => reject(new Error('pdf image'))
    image.src = dataUrl
  })
}

export async function renderPdfBytes(dataUrl: string): Promise<Uint8Array> {
  const image = await loadImage(dataUrl)
  const { jsPDF } = await import('jspdf')
  const page = pdfPageForImage(image.width, image.height)
  const pdf = new jsPDF({ orientation: page.orientation, unit: 'mm', format: 'a4' })
  pdf.addImage(dataUrl, 'PNG', page.x, page.y, page.width, page.height)
  return new Uint8Array(pdf.output('arraybuffer'))
}

export function downloadDataUrl(dataUrl: string, filename: string): void {
  const link = document.createElement('a')
  link.href = dataUrl
  link.download = filename
  document.body.appendChild(link)
  link.click()
  link.remove()
}

export async function downloadPdf(dataUrl: string, filename: string): Promise<void> {
  const bytes = await renderPdfBytes(dataUrl)
  const blob = new Blob([bytes.slice()], { type: 'application/pdf' })
  const url = URL.createObjectURL(blob)
  downloadDataUrl(url, filename)
  URL.revokeObjectURL(url)
}
