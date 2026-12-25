import { describe, expect, it } from 'vitest'
import { entityVisible, groupsFromParts, groupsFromRevit } from './modelGroups'

describe('Revit model groups', () => {
  it('builds component, category and storey groups from the scene graph', () => {
    const groups = groupsFromRevit({
      name: 'Office',
      ifc_type: 'IFCPROJECT',
      children: [
        {
          name: 'Level 1',
          ifc_type: 'IFCBUILDINGSTOREY',
          children: [
            { name: 'Wall A', ifc_type: 'IFCWALL', entity_index: 1, children: [] },
            { name: 'Slab A', ifc_type: 'IFCSLAB', entity_index: 2, children: [] },
          ],
        },
      ],
    })
    expect(groups.filter((group) => group.kind === 'component')).toHaveLength(2)
    expect(groups.find((group) => group.id === 'category:IFCWALL')?.entityIndexes).toEqual([1])
    expect(groups.find((group) => group.id === 'storey:Level 1')?.entityIndexes).toEqual([1, 2])
  })

  it('hides and isolates by the stored entity index', () => {
    const groups = groupsFromRevit(null, [
      { name: 'Wall A', extras: { entityIndex: 1, ifcType: 'IFCWALL' } },
      { name: 'Slab A', extras: { entityIndex: 2, ifcType: 'IFCSLAB' } },
    ])
    expect(entityVisible(1, new Set(['component:1']), null, groups)).toBe(false)
    expect(entityVisible(2, new Set(['component:1']), null, groups)).toBe(true)
    expect(entityVisible(2, new Set(), 'category:IFCWALL', groups)).toBe(false)
    expect(entityVisible(1, new Set(), 'category:IFCWALL', groups)).toBe(true)
  })

  it('indexes only parts that have mesh faces', () => {
    const groups = groupsFromParts([
      { id: '21', name: 'box' },
      { id: '46', name: 'window', missing: true },
      { id: '22', name: 'cover' },
    ])
    expect(groups[0].entityIndexes).toEqual([1])
    expect(groups[1].entityIndexes).toEqual([])
    expect(groups[2].entityIndexes).toEqual([2])
  })
})
