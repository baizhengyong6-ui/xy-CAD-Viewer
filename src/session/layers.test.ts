import { describe, expect, it } from 'vitest'
import {
  captureVisibility,
  filterLayers,
  isolateVisibility,
  restoreVisibility,
  type LayerVisibilitySource,
} from './layers'

const layers: LayerVisibilitySource[] = [
  { name: '0', isOn: true },
  { name: 'Wall', isOn: false },
  { name: '墙', isOn: true },
  { name: '门窗', isOn: true },
]

describe('filterLayers', () => {
  it('returns every layer in the original order for an empty or blank query', () => {
    expect(filterLayers(layers, '').map((layer) => layer.name)).toEqual(['0', 'Wall', '墙', '门窗'])
    expect(filterLayers(layers, '   ')).toEqual(layers)
    expect(filterLayers([], '  ')).toEqual([])
  })

  it('matches a trimmed, case-insensitive substring and keeps relative order', () => {
    expect(filterLayers(layers, ' wall ').map((layer) => layer.name)).toEqual(['Wall'])
    expect(filterLayers(layers, '门').map((layer) => layer.name)).toEqual(['门窗'])
    expect(filterLayers(layers, 'W').map((layer) => layer.name)).toEqual(['Wall'])
    expect(filterLayers(layers, 'missing')).toEqual([])
  })

  it('does not remove layers from the source list', () => {
    const source = layers.slice()
    filterLayers(source, '墙')
    expect(source).toEqual(layers)
  })
})

describe('isolate and restore', () => {
  it('turns the named layer on and every other layer off', () => {
    expect(isolateVisibility(layers, 'Wall')).toEqual({
      '0': false,
      Wall: true,
      墙: false,
      门窗: false,
    })
    expect(layers.map((layer) => layer.isOn)).toEqual([true, false, true, true])
  })

  it('returns the current visibilities when the name is missing', () => {
    expect(isolateVisibility(layers, 'nope')).toEqual(captureVisibility(layers))
    expect(isolateVisibility(layers, '')).toEqual({ '0': true, Wall: false, 墙: true, 门窗: true })
  })

  it('restores a snapshot and leaves layers the snapshot does not mention', () => {
    const snapshot = captureVisibility(layers)
    const isolated: LayerVisibilitySource[] = [
      { name: '0', isOn: false },
      { name: 'Wall', isOn: true },
      { name: '墙', isOn: false },
      { name: '门窗', isOn: false },
      { name: 'New', isOn: true },
    ]
    expect(restoreVisibility(isolated, snapshot)).toEqual({
      '0': true,
      Wall: false,
      墙: true,
      门窗: true,
      New: true,
    })
  })

  it('keeps each snapshot independent of later edits and of other drawings', () => {
    const drawingA: LayerVisibilitySource[] = [
      { name: 'Wall', isOn: true },
      { name: 'Text', isOn: false },
    ]
    const drawingB: LayerVisibilitySource[] = [
      { name: 'Wall', isOn: false },
      { name: 'Text', isOn: true },
    ]
    const beforeA = captureVisibility(drawingA)
    const beforeB = captureVisibility(drawingB)
    const afterA = captureVisibility([
      { name: 'Wall', isOn: false },
      { name: 'Text', isOn: true },
    ])
    expect(beforeA).toEqual({ Wall: true, Text: false })
    expect(afterA).toEqual({ Wall: false, Text: true })
    expect(restoreVisibility(drawingA, beforeA)).toEqual({ Wall: true, Text: false })
    expect(restoreVisibility(drawingA, afterA)).toEqual({ Wall: false, Text: true })
    expect(restoreVisibility(drawingB, beforeB)).toEqual({ Wall: false, Text: true })
    expect(restoreVisibility(drawingB, beforeA)).toEqual({ Wall: true, Text: false })
    expect(beforeB).toEqual({ Wall: false, Text: true })
  })
})
