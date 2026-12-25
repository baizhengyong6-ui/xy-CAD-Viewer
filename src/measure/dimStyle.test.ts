import { describe, expect, it } from 'vitest'
import {
  FALLBACK_ANNOTATION_COLOR,
  resolveAnnotationStyle,
  resolveDimStyleColor,
  type DimStyleRecordLike,
  type DimensionSampleLike,
} from './dimStyle'

const palette = (index: number): number | undefined => {
  if (index === 1) return 0xff0000
  if (index === 2) return 0xffff00
  if (index === 3) return 0x00ff00
  if (index === 7) return 0xffffff
  return undefined
}

const standard: DimStyleRecordLike = {
  name: 'Standard',
  dimtxt: 2.5,
  dimasz: 2.5,
  dimtsz: 0,
  dimscale: 1,
  dimclrd: 0,
  dimclre: 0,
  dimclrt: 0,
  dimtxsty: 'Standard',
  dimlwd: -2,
}

const iso: DimStyleRecordLike = {
  ...standard,
  name: 'ISO-25',
  dimtxt: 2.5,
  dimasz: 2.5,
  dimscale: 2,
  dimclrd: 1,
  dimclrt: 3,
}

function sample(styleName: string, extra: Partial<DimensionSampleLike> = {}): DimensionSampleLike {
  return {
    styleName,
    layer: '标注',
    lineType: 'ByLayer',
    entityColor: { r: 255, g: 255, b: 0 },
    layerColor: { r: 255, g: 255, b: 0 },
    ...extra,
  }
}

describe('annotation style from drawing dimensions', () => {
  it('falls back when the drawing has no DIMENSION entities', () => {
    const resolved = resolveAnnotationStyle({
      currentStyleName: 'Standard',
      styles: [standard],
      dimensions: [],
    })
    expect(resolved.source).toBe('fallback')
    expect(resolved.color).toEqual(FALLBACK_ANNOTATION_COLOR)
    expect(resolved.textHeight).toBe(0)
    expect(resolved.arrowSize).toBe(0)
  })

  it('uses the current DIMSTYLE when existing dimensions use it', () => {
    const resolved = resolveAnnotationStyle(
      {
        currentStyleName: 'ISO-25',
        styles: [standard, iso],
        dimensions: [sample('Standard'), sample('ISO-25'), sample('ISO-25')],
      },
      palette,
    )
    expect(resolved.source).toBe('current')
    expect(resolved.styleName).toBe('ISO-25')
    expect(resolved.textHeight).toBe(5)
    expect(resolved.arrowSize).toBe(5)
    expect(resolved.color).toEqual({ r: 255, g: 0, b: 0 })
  })

  it('uses the most common style when the current DIMSTYLE is unused', () => {
    const resolved = resolveAnnotationStyle(
      {
        currentStyleName: 'EZDXF',
        styles: [standard, { ...standard, name: 'EZDXF', dimtxt: 0.25, dimasz: 0.18 }],
        dimensions: [
          sample('Standard', { blockTextHeight: 1, blockArrowSize: 0.25 }),
          sample('Standard', { blockTextHeight: 1, blockArrowSize: 0.25 }),
          sample('ISO-25'),
        ],
      },
      palette,
    )
    expect(resolved.source).toBe('most-used')
    expect(resolved.styleName).toBe('Standard')
    expect(resolved.textHeight).toBe(1)
    expect(resolved.arrowSize).toBe(0.25)
    expect(resolved.color).toEqual({ r: 255, g: 255, b: 0 })
  })

  it('resolves ByBlock dimension colours from the entity', () => {
    expect(resolveDimStyleColor(0, { r: 255, g: 255, b: 0 }, { r: 1, g: 2, b: 3 }, palette)).toEqual({
      r: 255,
      g: 255,
      b: 0,
    })
    expect(resolveDimStyleColor(256, { r: 9, g: 9, b: 9 }, { r: 255, g: 255, b: 0 }, palette)).toEqual({
      r: 255,
      g: 255,
      b: 0,
    })
    expect(resolveDimStyleColor(1, { r: 0, g: 0, b: 0 }, { r: 0, g: 0, b: 0 }, palette)).toEqual({
      r: 255,
      g: 0,
      b: 0,
    })
  })
})
