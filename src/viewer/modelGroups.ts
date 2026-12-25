export type ModelGroupKind = 'component' | 'category' | 'storey' | 'part'

export interface ModelGroup {
  id: string
  name: string
  kind: ModelGroupKind
  entityIndexes: number[]
}

export interface RevitSceneNode {
  name?: string
  ifc_type?: string
  entity_index?: number
  storey_index?: number
  children?: RevitSceneNode[]
}

export interface GlbNodeInfo {
  name?: string
  extras?: { entityIndex?: number; ifcType?: string }
}

const CATEGORY_LABELS: Record<string, string> = {
  IFCWALL: '墙',
  IFCCURTAINWALL: '幕墙',
  IFCSLAB: '楼板',
  IFCROOF: '屋顶',
  IFCDOOR: '门',
  IFCWINDOW: '窗',
  IFCSTAIR: '楼梯',
  IFCRAILING: '栏杆',
  IFCFURNITURE: '家具',
  IFCPLATE: '板件',
  IFCMEMBER: '构件',
  IFCBEAM: '梁',
  IFCCOLUMN: '柱',
  IFCCOVERING: '覆盖层',
  IFCFLOWTERMINAL: '末端设备',
  IFCDUCTSEGMENT: '风管',
  IFCDUCTFITTING: '风管管件',
  IFCPIPESEGMENT: '管道',
  IFCPIPEFITTING: '管道管件',
  IFCBUILDINGELEMENTPROXY: '建筑构件',
  IFCSPACE: '空间',
}

export function categoryLabel(ifcType: string, locale: 'zh' | 'en' = 'zh'): string {
  if (locale === 'en') return ifcType.replace(/^IFC/, '')
  return CATEGORY_LABELS[ifcType] ?? ifcType.replace(/^IFC/, '')
}

export function parseGlbJson(bytes: Uint8Array): { nodes?: GlbNodeInfo[] } | null {
  if (bytes.byteLength < 20) return null
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  const jsonLength = view.getUint32(12, true)
  if (20 + jsonLength > bytes.byteLength) return null
  try {
    return JSON.parse(new TextDecoder().decode(bytes.subarray(20, 20 + jsonLength))) as { nodes?: GlbNodeInfo[] }
  } catch {
    return null
  }
}

function walkScene(
  node: RevitSceneNode,
  storey: string | null,
  visit: (node: RevitSceneNode, storey: string | null) => void,
): void {
  const nextStorey = node.ifc_type === 'IFCBUILDINGSTOREY' ? node.name || storey : storey
  visit(node, nextStorey)
  for (const child of node.children ?? []) walkScene(child, nextStorey, visit)
}

export function groupsFromRevit(scene: RevitSceneNode | null, glbNodes: GlbNodeInfo[] = []): ModelGroup[] {
  const components = new Map<number, { name: string; ifcType: string; storey: string }>()
  if (scene) {
    walkScene(scene, null, (node, storey) => {
      if (typeof node.entity_index !== 'number') return
      components.set(node.entity_index, {
        name: node.name || `构件 ${node.entity_index}`,
        ifcType: node.ifc_type || '',
        storey: storey || '未指定楼层',
      })
    })
  }
  for (const node of glbNodes) {
    const entityIndex = node.extras?.entityIndex
    if (typeof entityIndex !== 'number') continue
    const current = components.get(entityIndex)
    if (current) {
      if (!current.name && node.name) current.name = node.name
      if (!current.ifcType && node.extras?.ifcType) current.ifcType = node.extras.ifcType
      continue
    }
    components.set(entityIndex, {
      name: node.name || `构件 ${entityIndex}`,
      ifcType: node.extras?.ifcType || '',
      storey: '未指定楼层',
    })
  }
  if (components.size === 0) return []

  const groups: ModelGroup[] = []
  const byCategory = new Map<string, number[]>()
  const byStorey = new Map<string, number[]>()
  for (const [entityIndex, info] of [...components.entries()].sort((a, b) => a[0] - b[0])) {
    groups.push({
      id: `component:${entityIndex}`,
      name: info.name,
      kind: 'component',
      entityIndexes: [entityIndex],
    })
    if (info.ifcType) {
      const list = byCategory.get(info.ifcType) ?? []
      list.push(entityIndex)
      byCategory.set(info.ifcType, list)
    }
    const storeyList = byStorey.get(info.storey) ?? []
    storeyList.push(entityIndex)
    byStorey.set(info.storey, storeyList)
  }
  for (const [ifcType, entityIndexes] of [...byCategory.entries()].sort((a, b) => a[0].localeCompare(b[0]))) {
    groups.push({
      id: `category:${ifcType}`,
      name: categoryLabel(ifcType),
      kind: 'category',
      entityIndexes,
    })
  }
  for (const [storey, entityIndexes] of byStorey) {
    groups.push({
      id: `storey:${storey}`,
      name: storey,
      kind: 'storey',
      entityIndexes,
    })
  }
  return groups
}

export function groupsFromParts(
  parts: Array<{ id: string; name: string; missing?: boolean }>,
): ModelGroup[] {
  let visible = 0
  return parts.map((part) => {
    const entityIndexes = part.missing ? [] : [++visible]
    return {
      id: `part:${part.id}`,
      name: part.missing ? `${part.name}（显示网格中无此零件）` : part.name,
      kind: 'part' as const,
      entityIndexes,
    }
  })
}

export function entityVisible(
  entityIndex: number | undefined,
  hidden: ReadonlySet<string>,
  isolated: string | null,
  groups: readonly ModelGroup[],
): boolean {
  if (typeof entityIndex !== 'number') return isolated === null
  if (isolated) {
    const group = groups.find((item) => item.id === isolated)
    return Boolean(group?.entityIndexes.includes(entityIndex))
  }
  for (const id of hidden) {
    const group = groups.find((item) => item.id === id)
    if (group?.entityIndexes.includes(entityIndex)) return false
  }
  return true
}

export function meshVisible(
  mesh: { entityIndex?: number; ifcType?: string },
  hidden: ReadonlySet<string>,
  isolated: string | null,
  groups: readonly ModelGroup[],
): boolean {
  if (typeof mesh.entityIndex === 'number') return entityVisible(mesh.entityIndex, hidden, isolated, groups)
  if (mesh.ifcType) {
    if (isolated) return isolated === `category:${mesh.ifcType}`
    if (hidden.has(`category:${mesh.ifcType}`)) return false
  }
  return isolated === null
}
