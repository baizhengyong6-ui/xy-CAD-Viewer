import { describe, expect, it } from 'vitest'
import { readDrawingAnnotationStyle } from './readDimStyle'

function iterator<T>(items: T[]): Iterable<T> {
  return items
}

describe('reading annotation style from a drawing database', () => {
  it('reads DIMENSION blocks and prefers the most used style', () => {
    const dimBlock = {
      name: '*D1',
      newIterator: () =>
        iterator([
          { dxfTypeName: 'MTEXT', height: 1 },
          { dxfTypeName: 'INSERT', scaleFactors: { x: 0.25 } },
        ]),
    }
    const model = {
      name: '*Model_Space',
      newIterator: () =>
        iterator([
          {
            dxfTypeName: 'DIMENSION',
            layer: '标注',
            lineType: 'ByLayer',
            dimensionStyleName: 'Standard',
            dimBlockId: '*D1',
            color: { isByLayer: true },
            resolvedColor: { red: 255, green: 255, blue: 255 },
          },
        ]),
    }
    const db = {
      dimstyle: 'EZDXF',
      tables: {
        dimStyleTable: {
          newIterator: () =>
            iterator([
              {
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
              },
              {
                name: 'EZDXF',
                dimtxt: 0.25,
                dimasz: 0.175,
                dimtsz: 0,
                dimscale: 1,
                dimclrd: 0,
                dimclre: 0,
                dimclrt: 0,
                dimtxsty: 'Standard',
                dimlwd: -2,
              },
            ]),
        },
        layerTable: {
          getAt: (name: string) =>
            name === '标注' ? { color: { red: 255, green: 255, blue: 0 }, lineType: 'Continuous' } : undefined,
        },
        blockTable: {
          newIterator: () => iterator([model, dimBlock]),
          getAt: (name: string) => (name === '*D1' ? dimBlock : undefined),
        },
      },
    }

    const resolved = readDrawingAnnotationStyle(db)
    expect(resolved.source).toBe('most-used')
    expect(resolved.styleName).toBe('Standard')
    expect(resolved.textHeight).toBe(1)
    expect(resolved.arrowSize).toBe(0.25)
    expect(resolved.color).toEqual({ r: 255, g: 255, b: 0 })
  })

  it('falls back when model space has no DIMENSION', () => {
    const resolved = readDrawingAnnotationStyle({
      dimstyle: 'Standard',
      tables: {
        dimStyleTable: { newIterator: () => iterator([]) },
        blockTable: {
          newIterator: () =>
            iterator([
              {
                name: '*Model_Space',
                newIterator: () => iterator([{ dxfTypeName: 'LINE' }]),
              },
            ]),
        },
      },
    })
    expect(resolved.source).toBe('fallback')
  })
})
