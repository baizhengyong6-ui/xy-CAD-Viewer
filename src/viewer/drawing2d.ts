import type { SolidWorksDrawing } from '../formats/solidworksDrawing'
import { drawingBounds } from '../formats/solidworksDrawing'

type ViewKind = 'top' | 'front' | 'right' | 'iso'

function project(point: [number, number, number], view: ViewKind): { x: number; y: number } {
  if (view === 'top') return { x: point[0], y: point[1] }
  if (view === 'front') return { x: point[0], y: point[2] }
  if (view === 'right') return { x: point[1], y: point[2] }
  return { x: (point[0] - point[2]) * 0.75, y: point[1] + (point[0] + point[2]) * 0.35 }
}

export class Drawing2dViewer {
  readonly canvas: HTMLCanvasElement
  private drawing: SolidWorksDrawing | null = null
  private scale = 1
  private offset = { x: 0, y: 0 }
  private drag: { x: number; y: number; ox: number; oy: number } | null = null
  private readonly host: HTMLElement
  private readonly resizeObserver: ResizeObserver

  constructor(host: HTMLElement) {
    this.host = host
    this.canvas = document.createElement('canvas')
    this.canvas.dataset.testid = 'drawing2d-canvas'
    this.canvas.style.display = 'block'
    this.canvas.style.width = '100%'
    this.canvas.style.height = '100%'
    this.canvas.style.background = '#ffffff'
    host.appendChild(this.canvas)
    this.canvas.addEventListener('wheel', this.onWheel, { passive: false })
    this.canvas.addEventListener('pointerdown', this.onPointerDown)
    this.canvas.addEventListener('pointermove', this.onPointerMove)
    this.canvas.addEventListener('pointerup', this.onPointerUp)
    this.resizeObserver = new ResizeObserver(() => this.draw())
    this.resizeObserver.observe(host)
  }

  show(drawing: SolidWorksDrawing): void {
    this.drawing = drawing
    this.scale = 1
    this.offset = { x: 0, y: 0 }
    this.draw()
  }

  zoomBy(factor: number): void {
    this.scale = Math.min(20, Math.max(0.2, this.scale * factor))
    this.draw()
  }

  fit(): void {
    this.scale = 1
    this.offset = { x: 0, y: 0 }
    this.draw()
  }

  capturePng(): string {
    this.draw()
    return this.canvas.toDataURL('image/png')
  }

  dispose(): void {
    this.resizeObserver.disconnect()
    this.canvas.removeEventListener('wheel', this.onWheel)
    this.canvas.removeEventListener('pointerdown', this.onPointerDown)
    this.canvas.removeEventListener('pointermove', this.onPointerMove)
    this.canvas.removeEventListener('pointerup', this.onPointerUp)
    this.canvas.remove()
  }

  private onWheel = (event: WheelEvent): void => {
    event.preventDefault()
    this.zoomBy(event.deltaY < 0 ? 1.12 : 1 / 1.12)
  }

  private onPointerDown = (event: PointerEvent): void => {
    if (event.button !== 0 && event.button !== 1) return
    event.preventDefault()
    this.drag = { x: event.clientX, y: event.clientY, ox: this.offset.x, oy: this.offset.y }
    this.canvas.setPointerCapture(event.pointerId)
  }

  private onPointerMove = (event: PointerEvent): void => {
    if (!this.drag) return
    this.offset = {
      x: this.drag.ox + event.clientX - this.drag.x,
      y: this.drag.oy + event.clientY - this.drag.y,
    }
    this.draw()
  }

  private onPointerUp = (): void => {
    this.drag = null
  }

  private draw(): void {
    const width = Math.max(this.host.clientWidth, 1)
    const height = Math.max(this.host.clientHeight, 1)
    const ratio = Math.min(window.devicePixelRatio || 1, 2)
    this.canvas.width = Math.floor(width * ratio)
    this.canvas.height = Math.floor(height * ratio)
    const ctx = this.canvas.getContext('2d')
    if (!ctx) return
    ctx.setTransform(ratio, 0, 0, ratio, 0, 0)
    ctx.fillStyle = '#ffffff'
    ctx.fillRect(0, 0, width, height)
    if (!this.drawing) return
    const bounds = drawingBounds(this.drawing)
    const views: Array<{ id: ViewKind; title: string; x: number; y: number }> = [
      { id: 'front', title: '前视', x: 0, y: 0 },
      { id: 'top', title: '上视', x: 1, y: 0 },
      { id: 'right', title: '右视', x: 0, y: 1 },
      { id: 'iso', title: '轴测', x: 1, y: 1 },
    ]
    const cellW = width / 2
    const cellH = (height - 36) / 2
    ctx.save()
    ctx.translate(this.offset.x, this.offset.y)
    ctx.translate(width / 2, height / 2)
    ctx.scale(this.scale, this.scale)
    ctx.translate(-width / 2, -height / 2)
    for (const view of views) {
      this.drawView(ctx, view, bounds, cellW, cellH)
    }
    ctx.restore()
    ctx.fillStyle = '#1c241e'
    ctx.font = '13px "Lantu Sans", sans-serif'
    const notes = this.drawing.notes.slice(0, 6).join('  ·  ')
    ctx.fillText(notes || '工程图缓存边线', 12, height - 14)
    this.canvas.dataset.offset = `${Math.round(this.offset.x)},${Math.round(this.offset.y)}`
  }

  private drawView(
    ctx: CanvasRenderingContext2D,
    view: { id: ViewKind; title: string; x: number; y: number },
    bounds: { min: [number, number, number]; max: [number, number, number] },
    cellW: number,
    cellH: number,
  ): void {
    if (!this.drawing) return
    const projected = this.drawing.polylines.map((line) => line.points.map((point) => project(point, view.id)))
    let minX = Infinity
    let minY = Infinity
    let maxX = -Infinity
    let maxY = -Infinity
    for (const line of projected) {
      for (const point of line) {
        if (point.x < minX) minX = point.x
        if (point.y < minY) minY = point.y
        if (point.x > maxX) maxX = point.x
        if (point.y > maxY) maxY = point.y
      }
    }
    void bounds
    const pad = 28
    const spanX = Math.max(maxX - minX, 1e-6)
    const spanY = Math.max(maxY - minY, 1e-6)
    const scale = Math.min((cellW - pad * 2) / spanX, (cellH - pad * 2) / spanY)
    const ox = view.x * cellW + cellW / 2
    const oy = view.y * cellH + cellH / 2
    ctx.strokeStyle = '#1a1a1a'
    ctx.lineWidth = 1
    ctx.beginPath()
    for (const line of projected) {
      line.forEach((point, index) => {
        const x = ox + (point.x - (minX + maxX) / 2) * scale
        const y = oy - (point.y - (minY + maxY) / 2) * scale
        if (index === 0) ctx.moveTo(x, y)
        else ctx.lineTo(x, y)
      })
    }
    ctx.stroke()
    ctx.fillStyle = '#33443a'
    ctx.font = '12px "Lantu Sans", sans-serif'
    ctx.fillText(view.title, view.x * cellW + 10, view.y * cellH + 18)
  }
}
