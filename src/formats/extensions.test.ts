import { describe, expect, it } from 'vitest'
import {
  acceptAttribute,
  fileKind,
  isOpenableFile,
  isPreviewFile,
  pathLooksOpenable,
} from './extensions'

describe('openable CAD and native preview extensions', () => {
  it('keeps DWG and DXF on the drawing path', () => {
    expect(fileKind('plan.DWG')).toBe('cad')
    expect(fileKind('site.dxf')).toBe('cad')
    expect(isPreviewFile('plan.dwg')).toBe(false)
  })

  it('recognizes SolidWorks and Revit native suffixes', () => {
    expect(fileKind('bracket.sldprt')).toBe('solidworks')
    expect(fileKind('frame.SLDASM')).toBe('solidworks')
    expect(fileKind('sheet.slddrw')).toBe('solidworks')
    expect(fileKind('tower.rvt')).toBe('revit')
    expect(fileKind('door.rfa')).toBe('revit')
    expect(fileKind('template.rte')).toBe('revit')
  })

  it('rejects unrelated files', () => {
    expect(fileKind('notes.txt')).toBe('unknown')
    expect(isOpenableFile('model.step')).toBe(false)
    expect(pathLooksOpenable('/tmp/part.sldprt')).toBe(true)
    expect(pathLooksOpenable('/tmp/readme.md')).toBe(false)
  })

  it('lists every openable suffix on the file picker', () => {
    const accept = acceptAttribute()
    for (const ext of ['dwg', 'dxf', 'sldprt', 'sldasm', 'slddrw', 'rvt', 'rfa', 'rte']) {
      expect(accept).toContain(`.${ext}`)
    }
  })
})
