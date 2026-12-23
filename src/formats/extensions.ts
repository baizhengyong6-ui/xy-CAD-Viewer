/** CAD drawings the existing LibreDWG / DXF path can parse. */
export const CAD_EXTENSIONS = ['dwg', 'dxf'] as const

/** Native SolidWorks containers. Geometry is proprietary; we only read the embedded preview. */
export const SOLIDWORKS_EXTENSIONS = ['sldprt', 'sldasm', 'slddrw'] as const

/** Native Revit containers. Geometry is proprietary; we only read the embedded preview. */
export const REVIT_EXTENSIONS = ['rvt', 'rfa', 'rte'] as const

export const PREVIEW_EXTENSIONS = [...SOLIDWORKS_EXTENSIONS, ...REVIT_EXTENSIONS] as const

export const OPENABLE_EXTENSIONS = [...CAD_EXTENSIONS, ...PREVIEW_EXTENSIONS] as const

export type CadExtension = (typeof CAD_EXTENSIONS)[number]
export type SolidWorksExtension = (typeof SOLIDWORKS_EXTENSIONS)[number]
export type RevitExtension = (typeof REVIT_EXTENSIONS)[number]
export type PreviewExtension = (typeof PREVIEW_EXTENSIONS)[number]
export type OpenableExtension = (typeof OPENABLE_EXTENSIONS)[number]

export type FileKind = 'cad' | 'solidworks' | 'revit' | 'unknown'

export function fileExtension(name: string): string {
  const base = name.split(/[/\\]/).pop() ?? name
  const dot = base.lastIndexOf('.')
  if (dot < 0 || dot === base.length - 1) return ''
  return base.slice(dot + 1).toLowerCase()
}

export function fileKind(name: string): FileKind {
  const ext = fileExtension(name)
  if ((CAD_EXTENSIONS as readonly string[]).includes(ext)) return 'cad'
  if ((SOLIDWORKS_EXTENSIONS as readonly string[]).includes(ext)) return 'solidworks'
  if ((REVIT_EXTENSIONS as readonly string[]).includes(ext)) return 'revit'
  return 'unknown'
}

export function isCadFile(name: string): boolean {
  return fileKind(name) === 'cad'
}

export function isPreviewFile(name: string): boolean {
  const kind = fileKind(name)
  return kind === 'solidworks' || kind === 'revit'
}

export function isOpenableFile(name: string): boolean {
  return fileKind(name) !== 'unknown'
}

/** Browser `<input accept>` list, including uppercase suffixes used by some exporters. */
export function acceptAttribute(): string {
  const lower = OPENABLE_EXTENSIONS.map((ext) => `.${ext}`)
  const upper = OPENABLE_EXTENSIONS.map((ext) => `.${ext.toUpperCase()}`)
  return [...lower, ...upper, 'application/acad'].join(',')
}

export function desktopDialogExtensions(): string[] {
  return [...OPENABLE_EXTENSIONS]
}

export function pathLooksOpenable(path: string): boolean {
  return isOpenableFile(path)
}
