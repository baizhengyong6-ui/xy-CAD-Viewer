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
    const textPx = Math.max(8, fit * 0.0042)
    ctx.font = `${textPx}px "Lantu Sans", sans-serif`
    ctx.textBaseline = 'alphabetic'
    for (const item of [...sheet.dimensions, ...sheet.labels]) {
      const at = map(item.x, item.y)
      const title = item.x > 0.15 && item.y < 0.07
      if (title) {
        ctx.save()
        const cell = titleCell(item.x, item.y)
        const a = map(cell.minX, cell.maxY)
        const b = map(cell.maxX, cell.minY)
        const cellHeight = Math.max(2, b.y - a.y - 2)
        const cellWidth = Math.max(2, b.x - a.x - 2)
        const heading = /LEGO|brick|How to CAD/i.test(item.text)
        let titlePx = heading ? Math.min(cellHeight * 0.72, textPx * 1.7) : Math.min(cellHeight * 0.62, textPx)
        ctx.font = `${titlePx}px "Lantu Sans", sans-serif`
        const measured = ctx.measureText(item.text).width
        if (measured > cellWidth) {
          titlePx = Math.max(6, titlePx * (cellWidth / measured))
          ctx.font = `${titlePx}px "Lantu Sans", sans-serif`
        }
        ctx.beginPath()
        ctx.rect(a.x + 1, a.y + 1, cellWidth, cellHeight)
        ctx.clip()
        ctx.fillText(item.text, at.x, at.y)
        ctx.restore()
        ctx.font = `${textPx}px "Lantu Sans", sans-serif`
      } else {
        ctx.fillText(item.text, at.x, at.y)
      }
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

function titleCell(x: number, y: number): { minX: number; minY: number; maxX: number; maxY: number } {
  if (x < 0.1966) {
    const rows = [0.034, 0.0388, 0.0435, 0.0483, 0.0531, 0.0578, 0.0626]
    let minY = 0.0127
    let maxY = 0.034
    for (let i = 0; i < rows.length - 1; i += 1) {
      if (y >= rows[i] && y < rows[i + 1]) {
        minY = rows[i]
        maxY = rows[i + 1]
      }
    }
    if (y >= 0.0578) {
      minY = 0.0578
      maxY = 0.0626
    }
    const cols = [0.1535, 0.1726, 0.1845, 0.1966]
    let minX = cols[0]
    let maxX = cols[1]
    for (let i = 0; i < cols.length - 1; i += 1) {
      if (x >= cols[i] && x < cols[i + 1]) {
        minX = cols[i]
        maxX = cols[i + 1]
      }
    }
    if (y < 0.034) return { minX: 0.1535, minY: 0.0127, maxX: 0.1966, maxY: 0.034 }
    return { minX, minY, maxX, maxY }
  }
  if (y >= 0.0533) return { minX: 0.1966, minY: 0.0533, maxX: 0.2667, maxY: 0.0626 }
  if (y >= 0.031) return { minX: 0.1966, minY: 0.031, maxX: 0.2667, maxY: 0.0533 }
  if (y >= 0.0181) {
    if (x < 0.2067) return { minX: 0.1966, minY: 0.0181, maxX: 0.2067, maxY: 0.031 }
    if (x < 0.2522) return { minX: 0.2067, minY: 0.0181, maxX: 0.2522, maxY: 0.031 }
    return { minX: 0.2522, minY: 0.0181, maxX: 0.2667, maxY: 0.031 }
  }
  if (x < 0.2175) return { minX: 0.1966, minY: 0.0127, maxX: 0.2175, maxY: 0.0181 }
  if (x < 0.2422) return { minX: 0.2175, minY: 0.0127, maxX: 0.2422, maxY: 0.0181 }
  return { minX: 0.2422, minY: 0.0127, maxX: 0.2667, maxY: 0.0181 }
}
