/** Resolve the default measurement overlay style from a drawing's DIMENSION entities. */

export interface RgbColor {
  r: number
  g: number
  b: number
}

export interface DimStyleRecordLike {
  name: string
  dimtxt: number
  dimasz: number
  dimtsz: number
  dimscale: number
  dimclrd: number
  dimclre: number
  dimclrt: number
  dimtxsty: string
  dimlwd: number
}

export interface DimensionSampleLike {
  styleName: string
  layer: string
  lineType: string
  entityColor: RgbColor
  layerColor: RgbColor
  /** Text height read from the dimension's anonymous block, if present. */
  blockTextHeight?: number
  /** Arrow insert scale read from the dimension's anonymous block, if present. */
  blockArrowSize?: number
}

export interface DrawingDimStyleInput {
  currentStyleName: string
  styles: readonly DimStyleRecordLike[]
  dimensions: readonly DimensionSampleLike[]
}

export type AnnotationStyleSource = 'current' | 'most-used' | 'fallback'

export interface ResolvedAnnotationStyle {
  source: AnnotationStyleSource
  styleName: string
  color: RgbColor
  textHeight: number
  arrowSize: number
  lineType: string
  textStyle: string
  lineWeight: number
  reason: string
}

/** Factory overlay look used when the drawing has no DIMENSION entities. */
export const FALLBACK_ANNOTATION_COLOR: RgbColor = { r: 96, g: 165, b: 250 }
export const FALLBACK_ANNOTATION_STYLE: ResolvedAnnotationStyle = {
  source: 'fallback',
  styleName: '',
  color: FALLBACK_ANNOTATION_COLOR,
  textHeight: 0,
  arrowSize: 0,
  lineType: 'Continuous',
  textStyle: '',
  lineWeight: 0,
  reason: 'drawing has no DIMENSION entities',
}

const DARK_FOREGROUND: RgbColor = { r: 255, g: 255, b: 255 }

export function rgbFromPacked(packed: number): RgbColor {
  return {
    r: (packed >> 16) & 255,
    g: (packed >> 8) & 255,
    b: packed & 255,
  }
}

export function aciToRgb(index: number, palette: (index: number) => number | undefined): RgbColor {
  if (index === 7) return DARK_FOREGROUND
  const packed = palette(index)
  if (typeof packed !== 'number' || !Number.isFinite(packed)) return DARK_FOREGROUND
  return rgbFromPacked(packed)
}

/**
 * DIMCLRD / DIMCLRT: 0 = ByBlock, 256 = ByLayer, 1–255 = ACI, otherwise packed RGB.
 */
export function resolveDimStyleColor(
  raw: number,
  entityColor: RgbColor,
  layerColor: RgbColor,
  palette: (index: number) => number | undefined,
): RgbColor {
  if (!Number.isFinite(raw) || raw === 0) return entityColor
  if (raw === 256) return layerColor
  if (raw >= 1 && raw <= 255) return aciToRgb(raw, palette)
  if (raw > 255) return rgbFromPacked(raw >>> 0)
  return entityColor
}

function positive(value: number | undefined): number | undefined {
  return typeof value === 'number' && Number.isFinite(value) && value > 0 ? value : undefined
}

function median(values: number[]): number | undefined {
  if (values.length === 0) return undefined
  const sorted = values.slice().sort((a, b) => a - b)
  const mid = Math.floor(sorted.length / 2)
  if (sorted.length % 2 === 1) return sorted[mid]
  return ((sorted[mid - 1] ?? 0) + (sorted[mid] ?? 0)) / 2
}

function styleByName(styles: readonly DimStyleRecordLike[], name: string): DimStyleRecordLike | undefined {
  const needle = name.trim().toLowerCase()
  if (!needle) return undefined
  return styles.find((style) => style.name.trim().toLowerCase() === needle)
}

function featureScale(style: DimStyleRecordLike | undefined): number {
  const scale = style?.dimscale
  return typeof scale === 'number' && Number.isFinite(scale) && scale > 0 ? scale : 1
}

function countStyles(dimensions: readonly DimensionSampleLike[]): Map<string, number> {
  const counts = new Map<string, number>()
  for (const dimension of dimensions) {
    const name = dimension.styleName.trim() || 'Standard'
    counts.set(name, (counts.get(name) ?? 0) + 1)
  }
  return counts
}

function mostUsedStyleName(counts: Map<string, number>, currentStyleName: string): string {
  let bestName = ''
  let bestCount = -1
  for (const [name, count] of counts) {
    if (count > bestCount) {
      bestName = name
      bestCount = count
      continue
    }
    if (count === bestCount && name.toLowerCase() === currentStyleName.trim().toLowerCase()) {
      bestName = name
    }
  }
  return bestName
}

function pickStyleName(
  currentStyleName: string,
  dimensions: readonly DimensionSampleLike[],
): { name: string; source: AnnotationStyleSource } {
  const counts = countStyles(dimensions)
  const current = currentStyleName.trim()
  if (current && counts.has(current)) {
    return { name: current, source: 'current' }
  }
  const currentMatch = [...counts.keys()].find((name) => name.toLowerCase() === current.toLowerCase())
  if (current && currentMatch) {
    return { name: currentMatch, source: 'current' }
  }
  return { name: mostUsedStyleName(counts, current), source: 'most-used' }
}

function samplesForStyle(
  dimensions: readonly DimensionSampleLike[],
  styleName: string,
): DimensionSampleLike[] {
  const needle = styleName.trim().toLowerCase()
  const matched = dimensions.filter((dimension) => (dimension.styleName.trim() || 'Standard').toLowerCase() === needle)
  return matched.length > 0 ? matched : [...dimensions]
}

/**
 * Choose the default style for new measurements.
 *
 * Existing DIMENSION entities decide the look. The drawing's current DIMSTYLE
 * wins when at least one of those dimensions uses it; otherwise the most
 * frequently used dimension style wins. With no DIMENSION entities the viewer
 * keeps its factory overlay style.
 */
export function resolveAnnotationStyle(
  input: DrawingDimStyleInput,
  palette: (index: number) => number | undefined = () => undefined,
): ResolvedAnnotationStyle {
  if (input.dimensions.length === 0) {
    return { ...FALLBACK_ANNOTATION_STYLE, color: { ...FALLBACK_ANNOTATION_COLOR } }
  }

  const picked = pickStyleName(input.currentStyleName, input.dimensions)
  const style = styleByName(input.styles, picked.name)
  const samples = samplesForStyle(input.dimensions, picked.name)
  const sample = samples[0]
  const scale = featureScale(style)

  const blockText = median(samples.map((item) => item.blockTextHeight).filter((value): value is number => positive(value) != null))
  const blockArrow = median(samples.map((item) => item.blockArrowSize).filter((value): value is number => positive(value) != null))
  const tableText = positive(style?.dimtxt) != null ? (style?.dimtxt ?? 0) * scale : undefined
  const tick = positive(style?.dimtsz)
  const tableArrow = tick != null ? tick * scale : positive(style?.dimasz) != null ? (style?.dimasz ?? 0) * scale : undefined

  const textHeight = blockText ?? tableText ?? 2.5
  const arrowSize = blockArrow ?? tableArrow ?? 2.5

  const entityColor = sample?.entityColor ?? DARK_FOREGROUND
  const layerColor = sample?.layerColor ?? entityColor
  const lineColor = resolveDimStyleColor(style?.dimclrd ?? 0, entityColor, layerColor, palette)
  const textColor = resolveDimStyleColor(style?.dimclrt ?? 0, entityColor, layerColor, palette)
  const color = style && style.dimclrd !== 0 && style.dimclrd !== 256 ? lineColor : style && style.dimclrt !== 0 && style.dimclrt !== 256 ? textColor : lineColor

  const lineType = sample?.lineType?.trim() || 'ByLayer'
  const reason =
    picked.source === 'current'
      ? `current DIMSTYLE ${picked.name} is used by existing dimensions`
      : `most used dimension style ${picked.name}`

  return {
    source: picked.source,
    styleName: style?.name ?? picked.name,
    color,
    textHeight,
    arrowSize,
    lineType,
    textStyle: style?.dimtxsty ?? '',
    lineWeight: style?.dimlwd ?? -1,
    reason,
  }
}
