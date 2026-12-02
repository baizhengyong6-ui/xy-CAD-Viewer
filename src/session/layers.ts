/** Pure layer-list helpers. No viewer runtime imports, so unit tests can call them directly. */

export interface LayerVisibilitySource {
  name: string
  isOn: boolean
}

/** `name → isOn` snapshot. Missing names are not implied. */
export type LayerVisibilityMap = Record<string, boolean>

/** Case-insensitive name filter. A blank query returns every layer, in the original order. */
export function filterLayers<T extends { name: string }>(layers: readonly T[], query: string): T[] {
  const needle = query.trim().toLowerCase()
  if (needle.length === 0) return layers.slice()
  return layers.filter((layer) => layer.name.toLowerCase().includes(needle))
}

export function captureVisibility(layers: readonly LayerVisibilitySource[]): LayerVisibilityMap {
  const snapshot: LayerVisibilityMap = {}
  for (const layer of layers) snapshot[layer.name] = layer.isOn
  return snapshot
}

/**
 * Target layer on, every other layer off.
 * A missing name returns the current visibilities and does not invent a row.
 */
export function isolateVisibility(layers: readonly LayerVisibilitySource[], name: string): LayerVisibilityMap {
  const current = captureVisibility(layers)
  if (!Object.prototype.hasOwnProperty.call(current, name)) return current
  const next: LayerVisibilityMap = {}
  for (const layer of layers) next[layer.name] = layer.name === name
  return next
}

/** Apply `snapshot`. Layers the snapshot does not mention keep their current `isOn`. */
export function restoreVisibility(
  layers: readonly LayerVisibilitySource[],
  snapshot: Readonly<LayerVisibilityMap>,
): LayerVisibilityMap {
  const next: LayerVisibilityMap = {}
  for (const layer of layers) {
    const saved = snapshot[layer.name]
    next[layer.name] = saved === undefined ? layer.isOn : saved
  }
  return next
}
