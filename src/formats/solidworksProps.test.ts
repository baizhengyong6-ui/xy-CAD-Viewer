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

  it('drops sheet format records and other internal property strings', () => {
    const rows = propertiesFromXml(`
      <property name="SW-File Name"><vt:lpstr>2x4 LEGO brick</vt:lpstr></property>
      <property name="SW-Configuration Name"><vt:lpstr>Saturday, January 27, 2024</vt:lpstr></property>
      <property name="SW-All Sheet Format Data"><vt:lpstr>Sheet1@0.000000@0.279400@0.215900</vt:lpstr></property>
      <property name="SW-Config-Model-View-Sheet-List"><vt:lpstr>5:@@Default@0@C:\\Users\\andyeske\\Desktop\\part.SLDPRT</vt:lpstr></property>
      <property name="IsCPReArchEnabled"><vt:i4>1</vt:i4></property>
    `)
    expect(rows).toEqual([{ key: 'SW-File Name', value: '2x4 LEGO brick' }])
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
