import { describe, expect, it } from 'vitest'
import {
  convertDarkCadPixelsToWhitePaper,
  imageLooksLikeDarkCadBackground,
  normalizePlotBox,
  pdfPageForImage,
  plotBoxFromUnknown,
  plotBoxIsUsable,
  plotOutputSize,
  screenCropFromWorldBox,
  worldToPlotPixel,
} from './exportRegion'

describe('PDF plot window', () => {
  it('normalizes any two corners into a top-left / bottom-right box', () => {
    expect(normalizePlotBox({ x: 100, y: 0 }, { x: 0, y: 50 })).toEqual({
      minX: 0,
      minY: 0,
      maxX: 100,
      maxY: 50,
    })
    expect(plotBoxFromUnknown({ min: { x: 8, y: 2 }, max: { x: 1, y: 9 } })).toEqual({
      minX: 1,
      minY: 2,
      maxX: 8,
      maxY: 9,
    })
  })

  it('rejects a zero-area window', () => {
    expect(plotBoxIsUsable({ minX: 0, minY: 0, maxX: 10, maxY: 4 })).toBe(true)
    expect(plotBoxIsUsable({ minX: 3, minY: 3, maxX: 3, maxY: 9 })).toBe(false)
    expect(plotBoxIsUsable({ minX: 1, minY: 2, maxX: 4, maxY: 2 })).toBe(false)
  })

  it('sizes the export image from the selected drawing aspect', () => {
    expect(plotOutputSize({ minX: 0, minY: 0, maxX: 200, maxY: 100 }, 2400)).toEqual({
      width: 2400,
      height: 1200,
    })
    expect(plotOutputSize({ minX: 0, minY: 0, maxX: 50, maxY: 100 }, 2400)).toEqual({
      width: 1200,
      height: 2400,
    })
  })

  it('maps drawing coordinates onto the exported page with Y down', () => {
    const box = { minX: 0, minY: 0, maxX: 100, maxY: 50 }
    expect(worldToPlotPixel({ x: 0, y: 50 }, box, 200, 100)).toEqual({ x: 0, y: 0 })
    expect(worldToPlotPixel({ x: 100, y: 0 }, box, 200, 100)).toEqual({ x: 200, y: 100 })
    expect(worldToPlotPixel({ x: 50, y: 25 }, box, 200, 100)).toEqual({ x: 100, y: 50 })
  })

  it('crops the live canvas to the selected world window', () => {
    const crop = screenCropFromWorldBox(
      { minX: 0, minY: 0, maxX: 100, maxY: 50 },
      (point) => ({ x: point.x, y: 50 - point.y }),
      2,
      2,
      400,
      200,
      0,
    )
    expect(crop).toEqual({ x: 0, y: 0, width: 200, height: 100 })
  })

  it('chooses A4 orientation from the exported image', () => {
    const landscape = pdfPageForImage(2400, 1200)
    expect(landscape.orientation).toBe('landscape')
    expect(landscape.pageWidth).toBe(297)
    expect(landscape.width).toBeGreaterThan(landscape.height)

    const portrait = pdfPageForImage(1200, 2400)
    expect(portrait.orientation).toBe('portrait')
    expect(portrait.pageWidth).toBe(210)
    expect(portrait.height).toBeGreaterThan(portrait.width)
  })
})

describe('white paper conversion', () => {
  it('detects a dark CAD background from the corners', () => {
    const pixels = new Uint8ClampedArray(2 * 2 * 4)
    for (let i = 0; i < pixels.length; i += 4) {
      pixels[i] = 20
      pixels[i + 1] = 24
      pixels[i + 2] = 22
      pixels[i + 3] = 255
    }
    expect(imageLooksLikeDarkCadBackground(pixels, 2, 2)).toBe(true)
    pixels[0] = 255
    pixels[1] = 255
    pixels[2] = 255
    pixels[4] = 255
    pixels[5] = 255
    pixels[6] = 255
    pixels[8] = 255
    pixels[9] = 255
    pixels[10] = 255
    pixels[12] = 255
    pixels[13] = 255
    pixels[14] = 255
    expect(imageLooksLikeDarkCadBackground(pixels, 2, 2)).toBe(false)
  })

  it('turns dark background white and light linework dark', () => {
    const pixels = new Uint8ClampedArray([
      20, 24, 22, 255, // dark background
      244, 239, 228, 255, // light CAD line
      220, 40, 40, 255, // red stays red
      250, 250, 180, 255, // pale yellow is darkened so it stays visible
    ])
    convertDarkCadPixelsToWhitePaper(pixels)
    expect([...pixels.slice(0, 4)]).toEqual([255, 255, 255, 255])
    expect(pixels[4]).toBeLessThan(40)
    expect(pixels[5]).toBeLessThan(40)
    expect(pixels[6]).toBeLessThan(40)
    expect(pixels[8]).toBe(220)
    expect(pixels[9]).toBe(40)
    expect(pixels[10]).toBe(40)
    expect(pixels[12]).toBeLessThan(250)
    expect(pixels[13]).toBeLessThan(250)
  })
})
