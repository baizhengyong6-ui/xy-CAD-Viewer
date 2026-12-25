import { AcCmColorUtil } from '@mlightcad/data-model'
import {
  resolveAnnotationStyle,
  type DimensionSampleLike,
  type DimStyleRecordLike,
  type ResolvedAnnotationStyle,
  type RgbColor,
} from './dimStyle'

interface ColorLike {
  red?: number
  green?: number
  blue?: number
  RGB?: number
  isForeground?: boolean
  isByLayer?: boolean
  isByBlock?: boolean
}

interface EntityLike {
  dxfTypeName?: string
  layer?: string
  lineType?: string
  color?: ColorLike
  resolvedColor?: ColorLike
  dimensionStyleName?: string | null
  dimBlockId?: string | null
  dimensionStyle?: DimStyleRecordLike
  getDimBlockTableRecord?: (blockId?: string) => BlockLike | undefined
  height?: number
  scaleFactors?: { x?: number }
}

interface BlockLike {
  name?: string
  newIterator?: () => Iterable<EntityLike>
}

export interface DatabaseLike {
  dimstyle?: string
  tables?: {
    dimStyleTable?: { newIterator?: () => Iterable<DimStyleRecordLike>; getAt?: (name: string) => DimStyleRecordLike | undefined }
    layerTable?: { getAt?: (name: string) => { color?: ColorLike; lineType?: string } | undefined }
    blockTable?: { newIterator?: () => Iterable<BlockLike>; getAt?: (name: string) => BlockLike | undefined }
  }
}

function rgbOf(color: ColorLike | undefined, fallback: RgbColor): RgbColor {
  if (!color) return fallback
  if (color.isForeground) return { r: 255, g: 255, b: 255 }
  if (typeof color.red === 'number' && typeof color.green === 'number' && typeof color.blue === 'number') {
    return { r: color.red, g: color.green, b: color.blue }
  }
  if (typeof color.RGB === 'number') {
    return { r: (color.RGB >> 16) & 255, g: (color.RGB >> 8) & 255, b: color.RGB & 255 }
  }
  return fallback
}

function palette(index: number): number | undefined {
  const packed = AcCmColorUtil.getColorByIndex(index)
  return typeof packed === 'number' ? packed : undefined
}

function readStyleRecord(record: DimStyleRecordLike): DimStyleRecordLike {
  return {
    name: record.name,
    dimtxt: record.dimtxt,
    dimasz: record.dimasz,
    dimtsz: record.dimtsz,
    dimscale: record.dimscale,
    dimclrd: record.dimclrd,
    dimclre: record.dimclre,
    dimclrt: record.dimclrt,
    dimtxsty: record.dimtxsty,
    dimlwd: record.dimlwd,
  }
}

function readBlockAppearance(block: BlockLike | undefined): { textHeight?: number; arrowSize?: number } {
  if (!block?.newIterator) return {}
  let textHeight: number | undefined
  let arrowSize: number | undefined
  for (const entity of block.newIterator()) {
    const type = (entity.dxfTypeName ?? '').toUpperCase()
    if ((type === 'MTEXT' || type === 'TEXT') && textHeight == null) {
      const height = entity.height
      if (typeof height === 'number' && height > 0) textHeight = height
    }
    if (type === 'INSERT' && arrowSize == null) {
      const scale = entity.scaleFactors?.x
      if (typeof scale === 'number' && scale > 0) arrowSize = Math.abs(scale)
    }
  }
  return { textHeight, arrowSize }
}

function dimensionBlock(db: DatabaseLike, entity: EntityLike): BlockLike | undefined {
  if (typeof entity.getDimBlockTableRecord === 'function') {
    const block = entity.getDimBlockTableRecord()
    if (block) return block
  }
  const id = entity.dimBlockId
  if (id && db.tables?.blockTable?.getAt) return db.tables.blockTable.getAt(id)
  return undefined
}

function collectDimensions(db: DatabaseLike): DimensionSampleLike[] {
  const samples: DimensionSampleLike[] = []
  const blocks = db.tables?.blockTable?.newIterator?.()
  if (!blocks) return samples
  for (const block of blocks) {
    const name = block.name ?? ''
    if (name.startsWith('*D')) continue
    if (!block.newIterator) continue
    for (const entity of block.newIterator()) {
      if ((entity.dxfTypeName ?? '').toUpperCase() !== 'DIMENSION') continue
      const layerName = entity.layer ?? '0'
      const layer = db.tables?.layerTable?.getAt?.(layerName)
      const layerColor = rgbOf(layer?.color, { r: 255, g: 255, b: 255 })
      const appearance = readBlockAppearance(dimensionBlock(db, entity))
      const byLayer = entity.color?.isByLayer === true || entity.resolvedColor?.isByLayer === true
      samples.push({
        styleName: entity.dimensionStyleName?.trim() || entity.dimensionStyle?.name || 'Standard',
        layer: layerName,
        lineType: entity.lineType || layer?.lineType || 'ByLayer',
        entityColor: byLayer ? layerColor : rgbOf(entity.resolvedColor ?? entity.color, layerColor),
        layerColor,
        blockTextHeight: appearance.textHeight,
        blockArrowSize: appearance.arrowSize,
      })
    }
  }
  return samples
}

function collectStyles(db: DatabaseLike): DimStyleRecordLike[] {
  const styles: DimStyleRecordLike[] = []
  const iterator = db.tables?.dimStyleTable?.newIterator?.()
  if (!iterator) return styles
  for (const record of iterator) styles.push(readStyleRecord(record))
  return styles
}

export function readDrawingAnnotationStyle(db: DatabaseLike): ResolvedAnnotationStyle {
  return resolveAnnotationStyle(
    {
      currentStyleName: db.dimstyle ?? '',
      styles: collectStyles(db),
      dimensions: collectDimensions(db),
    },
    palette,
  )
}
