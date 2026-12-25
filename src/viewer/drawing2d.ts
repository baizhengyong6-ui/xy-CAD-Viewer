import type { SolidWorksDrawing } from '../formats/solidworksDrawing'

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
    const sheet = this.drawing?.sheet
    if (!sheet) return
    const pad = 24
    const fit = Math.min((width - pad * 2) / sheet.width, (height - pad * 2) / sheet.height)
    ctx.save()
    ctx.translate(this.offset.x, this.offset.y)
    ctx.translate(width / 2, height / 2)
    ctx.scale(this.scale, this.scale)
    ctx.translate((-sheet.width * fit) / 2, (sheet.height * fit) / 2)
    const map = (x: number, y: number) => ({ x: x * fit, y: -y * fit })
    ctx.strokeStyle = '#1a1a1a'
    ctx.lineWidth = 1
    for (const line of sheet.border) {
      const a = map(line.x1, line.y1)
      const b = map(line.x2, line.y2)
      ctx.beginPath()
      ctx.moveTo(a.x, a.y)
      ctx.lineTo(b.x, b.y)
      ctx.stroke()
    }
    for (const view of sheet.views) {
      ctx.strokeStyle = '#1a1a1a'
      for (const line of view.lines) {
        const a = map(line.x1, line.y1)
        const b = map(line.x2, line.y2)
        ctx.setLineDash(line.hidden ? [4, 3] : [])
        ctx.beginPath()
        ctx.moveTo(a.x, a.y)
        ctx.lineTo(b.x, b.y)
        ctx.stroke()
      }
      ctx.setLineDash([])
      const hasStoredTitle = sheet.labels.some(
        (item) => /VIEW$|SECTION/.test(item.text) && item.x > view.bounds.minX - 0.02 && item.x < view.bounds.maxX + 0.04,
      )
      if (!hasStoredTitle) {
        const label = map(view.bounds.minX, view.bounds.maxY)
        ctx.fillStyle = '#33443a'
        ctx.font = '12px "Lantu Sans", sans-serif'
        ctx.fillText(view.label, label.x, label.y - 4)
      }
    }
    ctx.fillStyle = '#1c241e'
    for (const item of [...sheet.dimensions, ...sheet.labels]) {
      const at = map(item.x, item.y)
      ctx.font = item.text.length > 18 ? '7px "Lantu Sans", sans-serif' : '8px "Lantu Sans", sans-serif'
      ctx.fillText(item.text, at.x, at.y)
    }
    ctx.fillStyle = '#1a1a1a'
    for (const arrow of sheet.arrows ?? []) {
      const tip = map(arrow.x, arrow.y)
      const size = 5
      ctx.beginPath()
      ctx.moveTo(tip.x, tip.y)
      ctx.lineTo(tip.x - arrow.dx * size + arrow.dy * size * 0.4, tip.y + arrow.dy * size + arrow.dx * size * 0.4)
      ctx.lineTo(tip.x - arrow.dx * size - arrow.dy * size * 0.4, tip.y + arrow.dy * size - arrow.dx * size * 0.4)
      ctx.closePath()
      ctx.fill()
    }
    ctx.restore()
    this.canvas.dataset.offset = `${Math.round(this.offset.x)},${Math.round(this.offset.y)}`
    this.canvas.dataset.sheetViews = String(sheet.views.length)
  }
}
