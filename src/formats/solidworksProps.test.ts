import { describe, expect, it } from 'vitest'
import { assemblyPartRows, assemblyPartsCsv, propertiesFromXml } from './solidworksProps'

describe('SolidWorks properties', () => {
  it('reads named document properties from XML', () => {
    const rows = propertiesFromXml(
      '<cp:coreProperties><dc:lastModifiedBy>andyeske</dc:lastModifiedBy></cp:coreProperties><property name="SW-File Name"><vt:lpstr>2x4 LEGO brick</vt:lpstr></property>',
    )
    expect(rows).toEqual([
      { key: 'savedBy', value: 'andyeske' },
      { key: 'SW-File Name', value: '2x4 LEGO brick' },
    ])
  })

  it('counts repeated assembly parts and writes CSV', () => {
    const rows = assemblyPartRows(['box', 'screw', 'screw'])
    expect(rows).toEqual([
      { name: 'box', count: 1 },
      { name: 'screw', count: 2 },
    ])
    expect(assemblyPartsCsv(rows)).toContain('screw,2')
  })
})
