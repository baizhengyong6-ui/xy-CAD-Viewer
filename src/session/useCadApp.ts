import {
  AcApDocManager,
  AcApI18n,
  AcApOpenViewMode,
  AcApSettingManager,
  AcEdOpenMode,
  AcEdPromptBoxOptions,
  AcEdPromptStatus,
  AcEdViewMode,
  acapListFindLayouts,
  clearLayoutMeasurements,
  eventBus,
  listLayoutMeasurements,
  notifyMeasurementLayoutChanged,
  refreshMeasurementValueLabels,
  removeMeasurement,
  resetMeasurementUnitOverride,
  setMeasurementUnitOverride,
  subscribeMeasurements,
  type AcApMeasurementRecord,
  type AcTrView2d,
} from '@mlightcad/cad-simple-viewer'
import {
  applyDrawingAnnotationStyle,
  getActiveAnnotationStyle,
  resetDrawingAnnotationStyle,
  syncMeasurementArrowSizes,
} from '../measure/applyDimStyle'
import {
  SNAP_KIND_ORDER,
  SNAP_STORAGE_KEY,
  readSnapSettings,
  snapMask,
  type SnapKindFlags,
  type SnapSettings,
} from '../measure/osnapSettings'
import { FontManager } from '@mlightcad/mtext-renderer'
import { onBeforeUnmount, reactive } from 'vue'
import { createDefaultDwgParser } from '../dwg/active'
import { dwgParseTimeoutMs } from '../dwg/parseTimeout'
import { fileKind } from '../formats/extensions'
import { inspectNativeFile, NativePreviewError } from '../formats/preview'
import { parseSolidWorksMesh } from '../formats/solidworksMesh'
import type { SolidWorksDrawing } from '../formats/solidworksDrawing'
import { readAssemblyTree } from '../formats/solidworksAssembly'
import {
  assemblyPartRows,
  assemblyPartsCsv,
  readSolidWorksProperties,
} from '../formats/solidworksProps'
import {
  revitElementProperties,
  revitPlanSvg,
  revitScheduleCsv,
  revitScheduleRows,
  type RevitScheduleRow,
} from '../formats/revitInspect'
import { drawingPdfPaths, projectedEdgePaths } from '../viewer/nativePdf'
import {
  drawingAngle,
  drawingArea,
  drawingDistance,
} from '../measure/drawingSnap'
import { Drawing2dViewer } from '../viewer/drawing2d'
import { glbTriangleCount, parseRevitGeometry } from '../formats/revitMesh'
import type { TriangleMesh } from '../formats/mesh'
import { Model3dViewer } from '../viewer/model3d'
import { groupsFromParts, type ModelGroup } from '../viewer/modelGroups'
import {
  collectPdfPaths,
  renderVectorPdf,
  type PdfExportOptions,
  type PdfPaper,
  type PdfScaleMode,
} from '../viewer/pdfVector'
import type { StandardViewId, UpAxis } from '../viewer/standardViews'
import { angle3, distance3, formatPoint3, polygonArea3, type Point3 } from '../measure/mesh'
import { distance3 as snapDistance3 } from '../measure/snap3d'
import { i18n } from '../i18n'
import { installMiddlePanGuard, keepMiddleButtonPan } from '../input/middlePan'
import { buildMeasurementCsv, measurementCsvFilename, measurementUnitLabel } from '../measure/csv'
import {
  formatAngle,
  formatArea,
  formatLength,
  formatMeasurementCopy,
  formatPoint,
  resolveDisplayUnit,
} from '../measure/format'
import { arcLengthFromPoints, distance, interiorAngle, polygonArea, unitSymbol, type Point2 } from '../measure/math'
import { cadDataBaseUrl, publicUrl } from '../runtime/assets'
import {
  cloneDrawingBytes,
  forgetRecent,
  listRecent,
  loadRecent,
  rememberOpenedFile,
  type RecentFile,
} from '../storage/recent'
import { planRecentOpen } from '../storage/recentOpen'
import { capturePlotRegion, captureView, dataUrlToBytes, downloadDataUrl, renderPdfBytes, type ExportLabel } from '../viewer/exportImage'
import { plotBoxFromUnknown, plotBoxIsUsable } from '../viewer/exportRegion'
import { describeEntity, type PropertyRow } from '../viewer/properties'
import { installBridge } from '../shell/bridge'
import {
  bindDesktopOpens,
  isDesktopShell,
  noteRuntime,
  pickDrawingPath,
  readDrawingPath,
  saveExportFile,
} from '../shell/desktop'
import { harmonyInboxOpener, startHarmonyInbox } from '../shell/harmony'
import { formatByteSize, isMemoryFailure, MOBILE_DRAWING_LIMIT_BYTES } from '../shell/limits'
import {
  bindAndroidOpens,
  isAndroidShell,
  isHarmonyShell,
  isMobileShell,
  openAndroidDrawing,
  requestHarmonyPick,
  shareMobileFile,
} from '../shell/mobile'
import { configureTouchSnap } from '../shell/touchSnap'
import {
  captureVisibility,
  isolateVisibility,
  restoreVisibility,
  type LayerVisibilityMap,
} from './layers'
import { isMeasureTool, shouldContinueMeasure, type MeasureToolId } from './measureTool'
import {
  canOpenAnotherTab,
  findTabByName,
  tabLimit,
  type TabModel,
} from './tabs'

export type ToolId = 'select' | 'pan' | 'distance' | 'area' | 'angle' | 'arc' | 'point'

export interface LayerRow {
  name: string
  isOn: boolean
  isFrozen: boolean
  cssColor: string
}

export interface LayoutRow {
  name: string
  btrId: string
  tabOrder: number
}

export interface MeasureRow {
  id: string
  type: string
  drawing: string
  scaled: string
  copyText: string
}

const COMMANDS: Record<Exclude<ToolId, 'pan' | 'select'>, string> = {
  distance: 'measuredistance',
  area: 'measurearea',
  angle: 'measureangle',
  arc: 'measurearc',
  point: 'measurepoint',
}

const SETTINGS_KEY = 'lantu-settings'

export const SAMPLE_FILES = [
  { id: 'measure-fixture', file: 'dxf/measure-fixture.dxf', label: 'samples.measure' },
  { id: 'plan-zh', file: 'dxf/plan-zh.dxf', label: 'samples.plan' },
  { id: 'entities', file: 'dxf/entities.dxf', label: 'samples.entities' },
  { id: 'measure-dwg', file: 'dwg/measure-fixture.dwg', label: 'samples.measureDwg' },
  { id: 'plan-dwg', file: 'dwg/plan-zh.dwg', label: 'samples.planDwg' },
  { id: 'libredwg-line', file: 'dwg/libredwg-line-r2004.dwg', label: 'samples.libredwgLine' },
  { id: 'libredwg-text', file: 'dwg/libredwg-text-r2004.dwg', label: 'samples.libredwgText' },
  { id: 'nist-sldprt', file: 'native/nist_ftc_06.sldprt', label: 'samples.solidworks' },
  { id: 'nist-sldasm', file: 'native/nist_mtc_box.sldasm', label: 'samples.solidworksAsm' },
  { id: 'lego-slddrw', file: 'native/lego_brick.slddrw', label: 'samples.solidworksDrw' },
  { id: 'office-rvt', file: 'native/office_layout_2024.rvt', label: 'samples.revitProject' },
  { id: 'bimo-rfa', file: 'native/bimo_evaporator_2025.rfa', label: 'samples.revit' },
  { id: 'bimo-rte', file: 'native/bimo_hvac_2025.rte', label: 'samples.revitTemplate' },
  { id: 'empty-rfa', file: 'native/empty.rfa', label: 'samples.revitEmpty' },
] as const

export interface PreviewView {
  url: string | null
  mime: string
  missing: boolean
  banner: string
  metadata: PropertyRow[]
}

export interface ModelView {
  banner: string
  metadata: PropertyRow[]
  triangles: number
  groups: ModelGroup[]
  canSplitParts: boolean
  partNote: string
  wireframe: boolean
  sectionOn: boolean
  sectionAxis: 'x' | 'y' | 'z'
  sectionT: number
  cubeCss: string
  areaPointCount: number
  hiddenGroups: string[]
  isolatedGroup: string | null
  storeys: string[]
}

interface PreviewSession {
  id: string
  name: string
  url: string | null
  mime: string
  missing: boolean
  banner: string
  metadata: PropertyRow[]
}

interface ModelSession {
  id: string
  name: string
  banner: string
  metadata: PropertyRow[]
  triangles: number
  mesh: TriangleMesh | null
  glb: Uint8Array | null
  measurements: MeasureRow[]
  groups: ModelGroup[]
  canSplitParts: boolean
  upAxis: UpAxis
  hiddenGroups: string[]
  isolatedGroup: string | null
  groupSnapshot: { hidden: string[]; isolated: string | null } | null
  parts: Array<{ id: string; name: string; mesh: TriangleMesh }>
  revitModel: unknown
  revitBytes: Uint8Array | null
  storeys: Array<{ name: string; elevation: number }>
  partRows: Array<{ name: string; count: number }>
}

interface DrawingSession {
  id: string
  name: string
  banner: string
  metadata: PropertyRow[]
  drawing: SolidWorksDrawing
  measurements: MeasureRow[]
}

function translate(key: string, params?: Record<string, unknown>): string {
  return i18n.global.t(key, params ?? {})
}

function downloadBytes(bytes: Uint8Array, filename: string, mime: string): void {
  const blob = new Blob([bytes.slice()], { type: mime })
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = filename
  document.body.appendChild(link)
  link.click()
  link.remove()
  window.setTimeout(() => URL.revokeObjectURL(url), 1500)
}

function readSettings(): { unit: number; scale: number; precision: number } {
  try {
    const raw = localStorage.getItem(SETTINGS_KEY)
    if (!raw) return { unit: -1, scale: 1, precision: 2 }
    const parsed = JSON.parse(raw) as { unit?: number; scale?: number; precision?: number }
    return {
      unit: typeof parsed.unit === 'number' ? parsed.unit : -1,
      scale: typeof parsed.scale === 'number' && parsed.scale > 0 ? parsed.scale : 1,
      precision: typeof parsed.precision === 'number' ? parsed.precision : 2,
    }
  } catch {
    return { unit: -1, scale: 1, precision: 2 }
  }
}

function pointOf(value: { x: number; y: number }): Point2 {
  return { x: value.x, y: value.y }
}

function centroid(points: Point2[]): Point2 {
  if (points.length === 0) return { x: 0, y: 0 }
  const sum = points.reduce((acc, point) => ({ x: acc.x + point.x, y: acc.y + point.y }), { x: 0, y: 0 })
  return { x: sum.x / points.length, y: sum.y / points.length }
}

function labelAt(record: AcApMeasurementRecord): Point2 {
  const geometry = record.geometry
  if (geometry.type === 'distance') {
    return {
      x: (geometry.start.x + geometry.end.x) / 2,
      y: (geometry.start.y + geometry.end.y) / 2,
    }
  }
  if (geometry.type === 'area') return centroid(geometry.points.map(pointOf))
  if (geometry.type === 'angle') return pointOf(geometry.vertex)
  if (geometry.type === 'arc') return pointOf(geometry.through ?? geometry.start)
  return pointOf(geometry.position)
}

export function useCadApp() {
  const saved = readSettings()
  const savedSnap = readSnapSettings(typeof localStorage === 'undefined' ? null : localStorage.getItem(SNAP_STORAGE_KEY))
  const state = reactive({
    ready: false,
    opening: false,
    progress: 0,
    hasDrawing: false,
    preview: null as PreviewView | null,
    model: null as ModelView | null,
    viewReady: false,
    fileName: '',
    tabs: [] as TabModel[],
    activeTabId: '',
    showLayerMenu: false,
    showSnapMenu: false,
    snapEnabled: savedSnap.enabled,
    snapSuspended: false,
    snapKinds: savedSnap.kinds,
    error: '',
    notice: '',
    tool: 'select' as ToolId,
    layers: [] as LayerRow[],
    canRestoreLayers: false,
    layouts: [] as LayoutRow[],
    activeLayoutId: '',
    properties: [] as PropertyRow[],
    selectionCount: 0,
    measurements: [] as MeasureRow[],
    recent: [] as RecentFile[],
    showSamples: false,
    showRecentPanel: typeof window === 'undefined' || !window.matchMedia('(max-width: 900px)').matches,
    showInspect: true,
    unit: saved.unit,
    scale: saved.scale,
    precision: saved.precision,
    cursor: null as Point2 | null,
    copiedId: '',
    pdfSelecting: false,
    showModelGroupMenu: false,
    modelGroupQuery: '',
    drawing: null as { banner: string; metadata: PropertyRow[] } | null,
    planSvg: '',
    planNote: '',
    planStorey: -1,
    scheduleRows: [] as RevitScheduleRow[],
    scheduleNote: '',
    showSchedule: false,
    partRows: [] as Array<{ name: string; count: number }>,
    pdfPaper: 'a4' as PdfPaper,
    pdfScale: 'fit' as PdfScaleMode,
  })

  let toolToken = 0
  let stopMeasure: (() => void) | null = null
  let stopMiddlePan: (() => void) | null = null
  let layerListener: ((payload: { layers: LayerRow[] }) => void) | null = null
  let boundLayerStore: { events: { changed: { removeEventListener(listener: (payload: { layers: LayerRow[] }) => void): void } } } | null = null
  let selectionListener: (() => void) | null = null
  const tabIds = new WeakMap<object, string>()
  let tabSequence = 1
  const layerVisibilitySnapshots = new Map<string, LayerVisibilityMap>()
  const previewSessions = new Map<string, PreviewSession>()
  const previewOrder: string[] = []
  const modelSessions = new Map<string, ModelSession>()
  const modelOrder: string[] = []
  const drawingSessions = new Map<string, DrawingSession>()
  const drawingOrder: string[] = []
  let modelViewer: Model3dViewer | null = null
  let modelHost: HTMLElement | null = null
  let drawingViewer: Drawing2dViewer | null = null
  let drawingHost: HTMLElement | null = null
  let modelPickWait: ((point: Point3 | null) => void) | null = null
  let modelAreaFinish: (() => void) | null = null
  const modelHostWaiters: Array<() => void> = []

  function mobileTabs(): boolean {
    if (isMobileShell()) return true
    return typeof window !== 'undefined' && window.matchMedia('(max-width: 900px)').matches
  }

  function tabIdFor(doc: object): string {
    const existing = tabIds.get(doc)
    if (existing) return existing
    const id = `tab-${tabSequence}`
    tabSequence += 1
    tabIds.set(doc, id)
    return id
  }

  function openDocuments() {
    try {
      return AcApDocManager.instance.documents.filter((doc) => doc.fileName && !doc.isReusableUntitled)
    } catch {
      return []
    }
  }

  function documentForTab(id: string) {
    return openDocuments().find((doc) => tabIdFor(doc) === id)
  }

  function currentSnap(): SnapSettings {
    return { enabled: state.snapEnabled, kinds: { ...state.snapKinds } }
  }

  function applySnap(save: boolean): void {
    AcApSettingManager.instance.set('osnapModes', snapMask(currentSnap(), state.snapSuspended), { persist: false })
    applyModelSnap()
    if (!save || typeof localStorage === 'undefined') return
    localStorage.setItem(SNAP_STORAGE_KEY, JSON.stringify(currentSnap()))
  }

  function persistSettings(): void {
    localStorage.setItem(
      SETTINGS_KEY,
      JSON.stringify({ unit: state.unit, scale: state.scale, precision: state.precision }),
    )
  }

  function view(): AcTrView2d | null {
    try {
      return AcApDocManager.instance.curView
    } catch {
      return null
    }
  }

  function drawingUnits(): number {
    if (state.model || state.drawing) return 6
    try {
      return AcApDocManager.instance.curDocument.database.insunits ?? 0
    } catch {
      return 0
    }
  }

  function displayOptions(scaled: boolean) {
    return {
      drawingUnit: drawingUnits(),
      displayUnit: state.unit,
      precision: state.precision,
      ...(scaled ? { scale: state.scale } : {}),
    }
  }

  function formatShownLength(value: number): string {
    return formatLength(value, displayOptions(true))
  }

  function formatShownArea(value: number): string {
    return formatArea(value, displayOptions(true))
  }

  function refreshMeasurements(): void {
    const current = view()
    if (state.model) {
      const session = modelSessions.get(state.activeTabId)
      state.measurements = session ? [...session.measurements] : []
      return
    }
    if (state.drawing) {
      const session = drawingSessions.get(state.activeTabId)
      state.measurements = session ? [...session.measurements] : []
      return
    }
    if (state.preview || !current || !state.hasDrawing) {
      state.measurements = []
      return
    }
    state.measurements = listLayoutMeasurements(current).map((record) => {
      const built = summarize(record)
      return {
        id: record.id,
        type: record.type,
        drawing: built.drawing,
        scaled: built.scaled,
        copyText: built.copyText,
      }
    })
  }

  function summarize(record: AcApMeasurementRecord): { drawing: string; scaled: string; copyText: string } {
    const geometry = record.geometry
    const kind = translate(`measure.${record.type}`)
    let drawing = ''
    let scaled = ''
    if (geometry.type === 'distance') {
      const raw = distance(pointOf(geometry.start), pointOf(geometry.end))
      drawing = formatLength(raw, displayOptions(false))
      scaled = formatShownLength(raw)
    } else if (geometry.type === 'area') {
      const raw = polygonArea(geometry.points.map(pointOf))
      drawing = formatArea(raw, displayOptions(false))
      scaled = formatShownArea(raw)
    } else if (geometry.type === 'angle') {
      const raw = interiorAngle(pointOf(geometry.arm1), pointOf(geometry.vertex), pointOf(geometry.arm2))
      drawing = formatAngle(raw, state.precision)
      scaled = drawing
    } else if (geometry.type === 'arc') {
      const raw = arcLengthFromPoints(
        pointOf(geometry.center),
        geometry.radius,
        pointOf(geometry.start),
        pointOf(geometry.end),
        geometry.through ? pointOf(geometry.through) : undefined,
      )
      drawing = formatLength(raw, displayOptions(false))
      scaled = formatShownLength(raw)
    } else {
      drawing = formatPoint(geometry.position.x, geometry.position.y, displayOptions(false))
      scaled = drawing
    }
    const copyText = formatMeasurementCopy(
      kind,
      geometry.type,
      drawing,
      scaled,
      state.scale,
      translate('measure.drawing'),
      translate('measure.scaled'),
    )
    return { drawing, scaled, copyText }
  }

  function unbindLayers(): void {
    if (layerListener && boundLayerStore) boundLayerStore.events.changed.removeEventListener(layerListener)
    boundLayerStore = null
  }

  function refreshLayers(): void {
    unbindLayers()
    if (!state.hasDrawing) {
      state.layers = []
      return
    }
    const store = AcApDocManager.instance.curDocument.layerStore
    state.layers = store.getLayers().map((layer) => ({
      name: layer.name,
      isOn: layer.isOn,
      isFrozen: layer.isFrozen,
      cssColor: layer.cssColor,
    }))
    layerListener = (payload) => {
      state.layers = payload.layers.map((layer) => ({
        name: layer.name,
        isOn: layer.isOn,
        isFrozen: layer.isFrozen,
        cssColor: layer.cssColor,
      }))
    }
    store.events.changed.addEventListener(layerListener)
    boundLayerStore = store
  }

  function syncLayerRestore(): void {
    const open = new Set(state.tabs.map((tab) => tab.id))
    for (const id of layerVisibilitySnapshots.keys()) {
      if (!open.has(id)) layerVisibilitySnapshots.delete(id)
    }
    state.canRestoreLayers = state.activeTabId !== '' && layerVisibilitySnapshots.has(state.activeTabId)
  }

  function applyVisibility(next: Readonly<LayerVisibilityMap>): void {
    if (!state.hasDrawing) return
    const store = AcApDocManager.instance.curDocument.layerStore
    const names = state.layers.map((layer) => layer.name)
    for (const name of names) {
      if (next[name] === true) store.setLayerOn(name, true)
    }
    // Turning the current layer off moves CLAYER and can switch another layer back on.
    // Apply the offs after the ons, then once more so that fallback cannot stick.
    for (let pass = 0; pass < 2; pass += 1) {
      for (const name of names) {
        if (next[name] === false) store.setLayerOn(name, false)
      }
    }
  }

  function previewTabs(): TabModel[] {
    return previewOrder
      .map((id) => previewSessions.get(id))
      .filter((session): session is PreviewSession => Boolean(session))
      .map((session) => ({ id: session.id, name: session.name }))
  }

  function modelTabs(): TabModel[] {
    return modelOrder
      .map((id) => modelSessions.get(id))
      .filter((session): session is ModelSession => Boolean(session))
      .map((session) => ({ id: session.id, name: session.name }))
  }

  function drawingTabs(): TabModel[] {
    return drawingOrder
      .map((id) => drawingSessions.get(id))
      .filter((session): session is DrawingSession => Boolean(session))
      .map((session) => ({ id: session.id, name: session.name }))
  }

  function disposeDrawingViewer(): void {
    drawingViewer?.dispose()
    drawingViewer = null
  }

  function showDrawing(session: DrawingSession): void {
    cancelTool()
    disposeModelViewer()
    state.preview = null
    state.model = null
    state.drawing = { banner: session.banner, metadata: session.metadata }
    state.fileName = session.name
    state.activeTabId = session.id
    state.hasDrawing = false
    state.viewReady = true
    state.layouts = []
    state.activeLayoutId = ''
    state.properties = session.metadata
    state.selectionCount = 0
    state.measurements = [...session.measurements]
    state.layers = []
    state.planSvg = ''
    state.scheduleRows = []
    state.showSchedule = false
    state.partRows = []
    unbindLayers()
    rebuildTabs()
    if (!drawingHost) return
    if (!drawingViewer) drawingViewer = new Drawing2dViewer(drawingHost)
    drawingViewer.show(session.drawing)
    drawingViewer.setSnapEnabled(state.snapEnabled && !state.snapSuspended)
  }

  function openTabCount(): number {
    return openDocuments().length + previewSessions.size + modelSessions.size + drawingSessions.size
  }

  function disposeModelViewer(): void {
    modelPickWait?.(null)
    modelPickWait = null
    modelViewer?.dispose()
    modelViewer = null
  }

  async function ensureModelViewer(): Promise<Model3dViewer | null> {
    if (!modelHost) {
      await new Promise<void>((resolve) => {
        modelHostWaiters.push(resolve)
      })
    }
    if (!modelHost) return null
    if (!modelViewer) modelViewer = new Model3dViewer(modelHost)
    return modelViewer
  }

  async function showModel(session: ModelSession): Promise<void> {
    cancelTool()
    disposeDrawingViewer()
    state.preview = null
    state.drawing = null
    state.model = {
      banner: session.banner,
      metadata: session.metadata,
      triangles: session.triangles,
      groups: session.groups,
      canSplitParts: session.canSplitParts,
      partNote: session.canSplitParts ? translate('model.partSplitNote') : translate('model.noPartSplit'),
      wireframe: false,
      sectionOn: false,
      sectionAxis: session.upAxis === 'z' ? 'z' : 'y',
      sectionT: 0.5,
      cubeCss: '',
      areaPointCount: 0,
      hiddenGroups: [...session.hiddenGroups],
      isolatedGroup: session.isolatedGroup,
      storeys: session.storeys.map((storey) => storey.name),
    }
    state.showModelGroupMenu = false
    state.modelGroupQuery = ''
    state.fileName = session.name
    state.activeTabId = session.id
    state.hasDrawing = false
    state.viewReady = false
    state.layouts = []
    state.activeLayoutId = ''
    state.properties = session.metadata
    state.selectionCount = 0
    state.measurements = [...session.measurements]
    state.layers = []
    state.partRows = session.partRows
    state.planSvg = ''
    state.planNote = ''
    state.planStorey = -1
    state.scheduleRows = session.revitModel ? revitScheduleRows(session.revitModel) : []
    state.scheduleNote = session.revitModel
      ? state.scheduleRows.length > 0
        ? ''
        : translate('revit.scheduleEmpty')
      : ''
    state.showSchedule = false
    unbindLayers()
    rebuildTabs()
    await Promise.resolve()
    const viewer = await ensureModelViewer()
    if (!viewer) return
    viewer.setUpAxis(session.upAxis)
    viewer.setSnapOptions({
      enabled: state.snapEnabled && !state.snapSuspended,
      vertices: state.snapKinds.endpoint,
      edges: state.snapKinds.nearest || state.snapKinds.midpoint,
    })
    if (session.parts.length > 0) viewer.showMeshParts(session.parts, session.groups)
    else if (session.mesh) viewer.showMesh(session.mesh)
    else if (session.glb) session.triangles = await viewer.showGlb(session.glb, session.groups)
    viewer.setGroups(session.groups)
    viewer.setHiddenGroups(session.hiddenGroups, session.isolatedGroup)
    viewer.setWireframe(false)
    viewer.setSection(false)
    viewer.setSelectHandler(session.revitModel ? (entityIndex) => selectRevitElement(session, entityIndex) : null)
    viewer.fit()
    state.viewReady = true
    if (state.model) {
      state.model.triangles = session.triangles
      state.model.cubeCss = viewer.viewCubeCss()
    }
  }

  function showPreview(session: PreviewSession): void {
    cancelTool()
    disposeModelViewer()
    disposeDrawingViewer()
    state.model = null
    state.drawing = null
    state.preview = {
      url: session.url,
      mime: session.mime,
      missing: session.missing,
      banner: session.banner,
      metadata: session.metadata,
    }
    state.fileName = session.name
    state.activeTabId = session.id
    state.hasDrawing = false
    state.viewReady = true
    state.layouts = []
    state.activeLayoutId = ''
    state.properties = session.metadata
    state.selectionCount = 0
    state.measurements = []
    state.layers = []
    unbindLayers()
    rebuildTabs()
  }

  function rebuildTabs(): void {
    const docs = openDocuments()
    state.tabs = [
      ...docs.map((doc) => ({ id: tabIdFor(doc), name: doc.fileName })),
      ...modelTabs(),
      ...drawingTabs(),
      ...previewTabs(),
    ]
  }

  function syncDocumentUi(): void {
    rebuildTabs()
    if (state.model && modelSessions.has(state.activeTabId)) {
      const session = modelSessions.get(state.activeTabId)
      if (session) {
        void showModel(session)
        return
      }
    }
    if (drawingSessions.has(state.activeTabId)) {
      const session = drawingSessions.get(state.activeTabId)
      if (session) {
        showDrawing(session)
        return
      }
    }
    if (state.preview && previewSessions.has(state.activeTabId)) {
      const session = previewSessions.get(state.activeTabId)
      if (session) {
        showPreview(session)
        return
      }
    }
    disposeModelViewer()
    disposeDrawingViewer()
    state.model = null
    state.preview = null
    state.drawing = null
    let currentName = ''
    let currentId = ''
    try {
      const current = AcApDocManager.instance.curDocument
      if (current.fileName && !current.isReusableUntitled) {
        currentName = current.fileName
        currentId = tabIdFor(current)
      }
    } catch {
      currentName = ''
      currentId = ''
    }
    state.fileName = currentName
    state.activeTabId = currentId
    state.hasDrawing = currentId !== ''
    syncLayerRestore()
    if (!state.hasDrawing) {
      state.viewReady = false
      state.layouts = []
      state.activeLayoutId = ''
      state.properties = []
      state.selectionCount = 0
      state.measurements = []
      state.layers = []
      unbindLayers()
      resetDrawingAnnotationStyle()
      return
    }
    applyCurrentDrawingAnnotationStyle()
    refreshLayers()
    refreshLayouts()
    refreshProperties()
    refreshMeasurements()
  }

  function applyCurrentDrawingAnnotationStyle(): void {
    try {
      applyDrawingAnnotationStyle(AcApDocManager.instance.curDocument.database)
    } catch {
      resetDrawingAnnotationStyle()
    }
  }

  function refreshLayouts(): void {
    if (!state.hasDrawing) {
      state.layouts = []
      state.activeLayoutId = ''
      return
    }
    const db = AcApDocManager.instance.curDocument.database
    const current = view()
    state.layouts = acapListFindLayouts(db).map((layout) => ({
      name: layout.name,
      btrId: layout.btrId,
      tabOrder: layout.tabOrder,
    }))
    state.activeLayoutId = current?.activeLayoutBtrId ?? state.layouts[0]?.btrId ?? ''
  }

  function refreshProperties(): void {
    if (state.model) {
      state.properties = state.model.metadata
      state.selectionCount = 0
      return
    }
    if (state.preview) {
      state.properties = state.preview.metadata
      state.selectionCount = 0
      return
    }
    if (state.drawing) {
      const session = drawingSessions.get(state.activeTabId)
      state.properties = session?.metadata ?? []
      state.selectionCount = 0
      return
    }
    const current = view()
    if (!current || !state.hasDrawing) {
      state.properties = []
      state.selectionCount = 0
      return
    }
    const ids = current.selectionSet.ids
    state.selectionCount = ids.length
    const first = ids[0]
    if (!first) {
      state.properties = []
      return
    }
    const entity = AcApDocManager.instance.curDocument.database.getObjectById(first)
    if (!entity) {
      state.properties = []
      return
    }
    state.properties = describeEntity(
      entity,
      (value) => formatLength(value, displayOptions(false)),
      (value) => formatArea(value, displayOptions(false)),
    )
  }

  function syncViewerUnits(): void {
    const current = view()
    if (!current || !state.hasDrawing) return
    if (state.unit < 0) resetMeasurementUnitOverride()
    else setMeasurementUnitOverride({ lengthUnit: state.unit })
    refreshMeasurementValueLabels(current, AcApDocManager.instance.curDocument.database)
    refreshMeasurements()
  }

  async function rememberOpened(
    name: string,
    size: number,
    data: ArrayBuffer | null,
    path?: string,
  ): Promise<void> {
    try {
      await rememberOpenedFile({ name, size, data, path })
      state.recent = await listRecent()
    } catch {
      try {
        state.recent = await listRecent()
      } catch {
        // Recent files are optional; opening the drawing already succeeded.
      }
    }
  }

  async function openBuffer(
    name: string,
    data: ArrayBuffer,
    remember: boolean,
    path?: string,
  ): Promise<boolean> {
    const kind = fileKind(name)
    if (kind === 'unknown') {
      state.error = translate('errors.type')
      return false
    }
    if (state.pdfSelecting) cancelTool()
    if (isMobileShell() && data.byteLength > MOBILE_DRAWING_LIMIT_BYTES) {
      state.error = translate('errors.memory', { size: formatByteSize(data.byteLength) })
      return false
    }
    const existing = findTabByName(state.tabs, name)
    if (existing) {
      state.showSamples = false
      state.showLayerMenu = false
      await activateTab(existing.id)
      return true
    }
    if (!canOpenAnotherTab(openTabCount(), mobileTabs(), false)) {
      state.error = translate('tabs.tooMany', { count: tabLimit(mobileTabs()) })
      state.showSamples = false
      return false
    }
    if (kind === 'solidworks' || kind === 'revit') {
      return openPreview(name, data, remember, path)
    }
    cancelTool()
    const size = data.byteLength
    const cacheCopy = remember ? cloneDrawingBytes(data) : null
    state.opening = true
    state.progress = 0
    state.error = ''
    state.viewReady = false
    state.showSamples = false
    state.showLayerMenu = false
    try {
      const ok = await AcApDocManager.instance.openDocument(name, data, {
        mode: AcEdOpenMode.Read,
        progressiveRendering: true,
        openViewMode: AcApOpenViewMode.Extents,
        minimumChunkSize: 400,
        convertAllLayouts: true,
        timeout: dwgParseTimeoutMs(size),
      })
      if (!ok) {
        state.error = translate('errors.open')
        return false
      }
      disposeModelViewer()
      state.model = null
      state.preview = null
      syncDocumentUi()
      if (countDrawingEntities() === 0) {
        state.error = translate('errors.emptyDrawing')
        state.viewReady = false
        return false
      }
      const opened = view()
      if (opened) clearLayoutMeasurements(opened)
      state.measurements = []
      syncViewerUnits()
      const current = view()
      configureTouchSnap(current, () => state.snapEnabled && !state.snapSuspended)
      if (current) {
        await current.waitUntilIdle(60000)
        applyCurrentDrawingAnnotationStyle()
        current.zoomToFitDrawing()
      }
      state.viewReady = true
      setNavigation('select')
      keepMiddleButtonPan(view())
      if (remember) await rememberOpened(name, size, cacheCopy, path)
      return true
    } catch (error) {
      console.error(error)
      state.error = isMemoryFailure(error) ? translate('errors.memoryFail') : translate('errors.open')
      return false
    } finally {
      state.opening = false
    }
  }

  async function openPreview(
    name: string,
    data: ArrayBuffer,
    remember: boolean,
    path?: string,
  ): Promise<boolean> {
    cancelTool()
    state.opening = true
    state.progress = 0
    state.error = ''
    state.showSamples = false
    state.showLayerMenu = false
    try {
      const inspected = inspectNativeFile(name, data)
      const metadata: PropertyRow[] = inspected.metadata.map((row) => ({
        key: row.key,
        value: previewMetaValue(row.key, row.value),
      }))
      metadata.unshift({
        key: 'kind',
        value: translate(inspected.kind === 'solidworks' ? 'preview.solidworks' : 'preview.revit'),
      })

      const geometry = await readNativeGeometry(name, data, inspected.kind)
      if (inspected.kind === 'solidworks') {
        for (const row of readSolidWorksProperties(data instanceof Uint8Array ? data : new Uint8Array(data))) {
          metadata.push({ key: row.key, value: row.value })
        }
      }
      if (geometry.drawing) {
        metadata.push({
          key: 'geometry',
          value: translate('drawing.edges', { count: geometry.drawing.polylines.length }),
        })
        const session: DrawingSession = {
          id: `drawing-${tabSequence}`,
          name,
          banner: translate(geometry.drawing.polylines.length === 0 ? 'drawing.levels' : 'drawing.banner'),
          metadata,
          drawing: geometry.drawing,
          measurements: [],
        }
        tabSequence += 1
        drawingSessions.set(session.id, session)
        drawingOrder.push(session.id)
        showDrawing(session)
        if (remember) await rememberOpened(name, data.byteLength, cloneDrawingBytes(data), path)
        return true
      }
      if (geometry.mesh || geometry.glb) {
        const triangles = geometry.mesh?.triangleCount ?? (geometry.glb ? glbTriangleCount(geometry.glb) : 0)
        if (triangles > 0) {
          metadata.push({ key: 'geometry', value: translate('model.triangles', { count: triangles }) })
          const visibleParts = geometry.parts
            .filter((part) => part.mesh)
            .map((part) => ({ id: part.id, name: part.name, mesh: part.mesh! }))
          const session: ModelSession = {
            id: `model-${tabSequence}`,
            name,
            banner: translate(inspected.kind === 'solidworks' ? 'model.solidworksBanner' : 'model.revitBanner'),
            metadata,
            triangles,
            mesh: geometry.mesh,
            glb: geometry.glb,
            measurements: [],
            groups: geometry.groups,
            canSplitParts: geometry.canSplitParts,
            upAxis: geometry.upAxis,
            hiddenGroups: [],
            isolatedGroup: null,
            groupSnapshot: null,
            parts: visibleParts,
            revitModel: geometry.revitModel,
            revitBytes: geometry.revitBytes,
            storeys: geometry.storeys,
            partRows: geometry.partRows,
          }
          tabSequence += 1
          modelSessions.set(session.id, session)
          modelOrder.push(session.id)
          await showModel(session)
          if (remember) await rememberOpened(name, data.byteLength, cloneDrawingBytes(data), path)
          return true
        }
      }
      const fallback = geometry.reason
        ? translate('preview.fallback', { reason: geometry.reason })
        : translate(inspected.preview ? 'preview.banner' : 'preview.missingBanner')
      let url: string | null = null
      let mime = ''
      if (inspected.preview) {
        mime = inspected.preview.mime
        const blob = new Blob([inspected.preview.bytes.slice()], { type: mime })
        url = URL.createObjectURL(blob)
      }
      const session: PreviewSession = {
        id: `preview-${tabSequence}`,
        name,
        url,
        mime,
        missing: !inspected.preview,
        banner: fallback,
        metadata,
      }
      tabSequence += 1
      previewSessions.set(session.id, session)
      previewOrder.push(session.id)
      showPreview(session)
      if (!inspected.preview) state.notice = translate('preview.missing')
      if (remember) await rememberOpened(name, data.byteLength, cloneDrawingBytes(data), path)
      return true
    } catch (error) {
      console.error(error)
      if (error instanceof NativePreviewError && error.code === 'corrupt') {
        state.error = translate('errors.nativeCorrupt')
      } else if (error instanceof NativePreviewError) {
        state.error = translate('errors.nativeUnrecognized')
      } else {
        state.error = isMemoryFailure(error) ? translate('errors.memoryFail') : translate('errors.nativeOpen')
      }
      return false
    } finally {
      state.opening = false
    }
  }

  async function readNativeGeometry(
    name: string,
    data: ArrayBuffer,
    kind: 'solidworks' | 'revit',
  ): Promise<{
    mesh: TriangleMesh | null
    glb: Uint8Array | null
    reason: string | null
    groups: ModelGroup[]
    canSplitParts: boolean
    upAxis: UpAxis
    parts: Array<{ id: string; name: string; mesh: TriangleMesh | null; missing: boolean }>
    drawing: SolidWorksDrawing | null
    revitModel: unknown
    revitBytes: Uint8Array | null
    storeys: Array<{ name: string; elevation: number }>
    partRows: Array<{ name: string; count: number }>
  }> {
    const emptyNative = {
      revitModel: null as unknown,
      revitBytes: null as Uint8Array | null,
      storeys: [] as Array<{ name: string; elevation: number }>,
      partRows: [] as Array<{ name: string; count: number }>,
    }
    if (kind === 'solidworks') {
      const parsed = parseSolidWorksMesh(name, data)
      const bytes = data instanceof Uint8Array ? data : new Uint8Array(data)
      const tree = /\.sldasm$/i.test(name) ? readAssemblyTree(bytes) : null
      const partRows = tree ? assemblyPartRows(tree.instances.map((item) => item.name)) : []
      if (parsed.drawing) {
        return {
          mesh: null,
          glb: null,
          reason: null,
          groups: [],
          canSplitParts: false,
          upAxis: 'y',
          parts: [],
          drawing: parsed.drawing,
          ...emptyNative,
        }
      }
      if (parsed.mesh) {
        const groups = parsed.hasPartIdentity ? groupsFromParts(parsed.parts) : []
        return {
          mesh: parsed.mesh,
          glb: null,
          reason: null,
          groups,
          canSplitParts: parsed.hasPartIdentity,
          upAxis: 'y',
          parts: parsed.parts,
          drawing: null,
          ...emptyNative,
          partRows,
        }
      }
      if (parsed.reason === 'drawing') {
        return {
          mesh: null,
          glb: null,
          reason: translate('preview.reasonDrawing'),
          groups: [],
          canSplitParts: false,
          upAxis: 'y',
          parts: [],
          drawing: null,
          ...emptyNative,
        }
      }
      return {
        mesh: null,
        glb: null,
        reason: translate('preview.reasonSolidWorks', { detail: parsed.reason ?? '' }),
        groups: [],
        canSplitParts: false,
        upAxis: 'y',
        parts: [],
        drawing: null,
        ...emptyNative,
      }
    }
    const parsed = await parseRevitGeometry(data)
    const revitNative = {
      revitModel: parsed.model,
      revitBytes: parsed.bytes,
      storeys: parsed.storeys,
      partRows: [] as Array<{ name: string; count: number }>,
    }
    if (parsed.glb && glbTriangleCount(parsed.glb) > 0) {
      return {
        mesh: null,
        glb: parsed.glb,
        reason: null,
        groups: parsed.groups,
        canSplitParts: parsed.groups.length > 0,
        upAxis: 'z',
        parts: [],
        drawing: null,
        ...revitNative,
      }
    }
    if (parsed.storeys.length > 0) {
      const height = 0.08 + parsed.storeys.length * 0.04
      return {
        mesh: null,
        glb: null,
        reason: null,
        groups: [],
        canSplitParts: false,
        upAxis: 'z',
        parts: [],
        drawing: {
          polylines: [],
          notes: parsed.storeys.map((storey) => storey.name),
          viewNames: [],
          sheet: {
            width: 0.28,
            height,
            views: [],
            dimensions: [],
            labels: parsed.storeys.map((storey, index) => ({
              text: `${storey.name}  ${storey.elevation.toFixed(2)} ft`,
              x: 0.04,
              y: 0.04 + index * 0.04,
            })),
            border: parsed.storeys.map((_, index) => ({
              x1: 0.03,
              y1: 0.03 + index * 0.04,
              x2: 0.25,
              y2: 0.03 + index * 0.04,
            })),
            arrows: [],
          },
        },
        ...revitNative,
      }
    }
    return {
      mesh: null,
      glb: null,
      reason: translate('preview.reasonRevit', {
        detail:
          parsed.reason ??
          (/\.rfa$/i.test(name)
            ? translate('preview.reasonFamilyMesh')
            : /\.(rte|rvt)$/i.test(name)
              ? translate('preview.reasonTemplateEmpty')
              : translate('preview.reasonNoMesh')),
      }),
      groups: [],
      canSplitParts: false,
      upAxis: 'z',
      parts: [],
      drawing: null,
      ...revitNative,
    }
  }

  function previewMetaValue(key: string, value: string): string {
    if (key === 'container' && value === 'ole') return translate('preview.ole')
    if (key === 'container' && value === 'solidworks-modern') return translate('preview.modern')
    if (key === 'worksharing' && /^not enabled$/i.test(value)) return translate('preview.worksharingOff')
    if (key === 'worksharing' && /^enabled$/i.test(value)) return translate('preview.worksharingOn')
    return value
  }

  async function openFile(file: File): Promise<void> {
    await openBuffer(file.name, await file.arrayBuffer(), true)
  }

  async function openSample(file: string): Promise<void> {
    const response = await fetch(publicUrl(`samples/${file}`))
    if (!response.ok) {
      state.error = translate('errors.open')
      state.showSamples = false
      return
    }
    const name = file.split('/').pop() ?? file
    await openBuffer(name, await response.arrayBuffer(), false)
  }

  async function activateTab(id: string): Promise<void> {
    const model = modelSessions.get(id)
    if (model) {
      state.showLayerMenu = false
      await showModel(model)
      return
    }
    const drawing = drawingSessions.get(id)
    if (drawing) {
      state.showLayerMenu = false
      showDrawing(drawing)
      return
    }
    const preview = previewSessions.get(id)
    if (preview) {
      state.showLayerMenu = false
      showPreview(preview)
      return
    }
    const doc = documentForTab(id)
    if (!doc) return
    cancelTool()
    state.showLayerMenu = false
    disposeModelViewer()
    disposeDrawingViewer()
    state.model = null
    state.preview = null
    state.drawing = null
    const ok = await AcApDocManager.instance.activateDocument(doc)
    if (!ok) return
    syncDocumentUi()
    state.viewReady = true
    setNavigation('select')
    keepMiddleButtonPan(view())
  }

  async function closeTab(id: string): Promise<void> {
    const model = modelSessions.get(id)
    if (model) {
      state.showLayerMenu = false
      modelSessions.delete(id)
      const index = modelOrder.indexOf(id)
      if (index >= 0) modelOrder.splice(index, 1)
      if (state.activeTabId === id) {
        disposeModelViewer()
        state.model = null
        const nextModel = modelOrder[Math.min(Math.max(index, 0), modelOrder.length - 1)]
        const nextPreview = previewOrder[0]
        const cad = openDocuments()[0]
        if (nextModel && modelSessions.get(nextModel)) await showModel(modelSessions.get(nextModel)!)
        else if (nextPreview && previewSessions.get(nextPreview)) showPreview(previewSessions.get(nextPreview)!)
        else if (cad) await activateTab(tabIdFor(cad))
        else {
          state.fileName = ''
          state.activeTabId = ''
          state.viewReady = false
          rebuildTabs()
        }
      } else {
        rebuildTabs()
      }
      return
    }
    const drawing = drawingSessions.get(id)
    if (drawing) {
      state.showLayerMenu = false
      drawingSessions.delete(id)
      const index = drawingOrder.indexOf(id)
      if (index >= 0) drawingOrder.splice(index, 1)
      if (state.activeTabId === id) {
        disposeDrawingViewer()
        state.drawing = null
        const nextDrawing = drawingOrder[Math.min(Math.max(index, 0), drawingOrder.length - 1)]
        const nextModel = modelOrder[0]
        const nextPreview = previewOrder[0]
        const cad = openDocuments()[0]
        if (nextDrawing && drawingSessions.get(nextDrawing)) showDrawing(drawingSessions.get(nextDrawing)!)
        else if (nextModel && modelSessions.get(nextModel)) await showModel(modelSessions.get(nextModel)!)
        else if (nextPreview && previewSessions.get(nextPreview)) showPreview(previewSessions.get(nextPreview)!)
        else if (cad) await activateTab(tabIdFor(cad))
        else {
          state.fileName = ''
          state.activeTabId = ''
          state.viewReady = false
          rebuildTabs()
        }
      } else {
        rebuildTabs()
      }
      return
    }
    const preview = previewSessions.get(id)
    if (preview) {
      state.showLayerMenu = false
      if (preview.url) URL.revokeObjectURL(preview.url)
      previewSessions.delete(id)
      const index = previewOrder.indexOf(id)
      if (index >= 0) previewOrder.splice(index, 1)
      if (state.activeTabId === id) {
        state.preview = null
        const nextPreview = previewOrder[Math.min(Math.max(index, 0), previewOrder.length - 1)]
        const cad = openDocuments()[0]
        if (nextPreview && previewSessions.get(nextPreview)) showPreview(previewSessions.get(nextPreview)!)
        else if (cad) await activateTab(tabIdFor(cad))
        else {
          state.fileName = ''
          state.activeTabId = ''
          state.viewReady = false
          rebuildTabs()
        }
      } else {
        rebuildTabs()
      }
      return
    }
    const doc = documentForTab(id)
    if (!doc) return
    if (state.activeTabId === id) cancelTool()
    state.showLayerMenu = false
    await AcApDocManager.instance.closeDocument(doc)
    syncDocumentUi()
    if (state.hasDrawing) state.viewReady = true
    else if (modelOrder.length > 0) {
      const last = modelSessions.get(modelOrder[modelOrder.length - 1])
      if (last) await showModel(last)
    } else if (previewOrder.length > 0) {
      const last = previewSessions.get(previewOrder[previewOrder.length - 1])
      if (last) showPreview(last)
    }
  }

  async function openRecent(entry: RecentFile): Promise<boolean> {
    const plan = planRecentOpen(entry, isDesktopShell())
    if (plan.kind === 'path') {
      try {
        const drawing = await readDrawingPath(plan.path)
        await openBuffer(drawing.name, drawing.data, true, plan.path)
        return true
      } catch (error) {
        console.error(error)
      }
    }
    if (plan.kind === 'path' || plan.kind === 'cache') {
      const data = await loadRecent(entry.id)
      if (data) {
        await openBuffer(entry.name, data, true, entry.path)
        return true
      }
    }
    state.notice = translate('recent.reselect')
    state.error = ''
    return false
  }

  function setNavigation(tool: 'select' | 'pan'): void {
    const current = view()
    if (current) {
      try {
        current.mode = tool === 'pan' ? AcEdViewMode.PAN : AcEdViewMode.SELECTION
      } catch {
        // The view can be mid-teardown when a measure command ends.
      }
    }
    keepMiddleButtonPan(current)
    state.tool = tool
  }

  function isCommandActive(): boolean {
    try {
      return Boolean(AcApDocManager.instance.editor.isActive)
    } catch {
      return false
    }
  }

  function cancelTool(): void {
    state.pdfSelecting = false
    toolToken += 1
    modelPickWait?.(null)
    modelPickWait = null
    modelAreaFinish = null
    modelViewer?.setPickHandler(null)
    modelViewer?.clearMeasureMarks()
    drawingPickWait?.(null)
    drawingPickWait = null
    drawingViewer?.setPickHandler(null)
    drawingViewer?.clearMeasureMarks()
    if (state.model) {
      state.tool = 'select'
      if (state.model) state.model.areaPointCount = 0
      return
    }
    if (state.drawing) {
      state.tool = 'select'
      return
    }
    if (!state.hasDrawing) return
    try {
      AcApDocManager.instance.editor.cancelActiveInput()
    } catch {
      // The viewer is not mounted yet.
    }
    setNavigation('select')
  }

  async function runTool(tool: ToolId): Promise<void> {
    if (state.preview) {
      state.error = translate('preview.cannotMeasure')
      return
    }
    if (state.model) {
      await runModelTool(tool)
      return
    }
    if (state.drawing) {
      await runDrawingTool(tool)
      return
    }
    if (!state.hasDrawing) {
      state.error = translate('errors.empty')
      return
    }
    const token = ++toolToken
    AcApDocManager.instance.editor.cancelActiveInput()
    if (tool === 'pan') {
      setNavigation(state.tool === 'pan' ? 'select' : 'pan')
      return
    }
    if (tool === 'select') {
      setNavigation('select')
      return
    }
    if (isMeasureTool(tool) && state.tool === tool) {
      cancelTool()
      return
    }
    state.tool = tool
    applyCurrentDrawingAnnotationStyle()
    await runMeasureTool(tool, token)
  }

  let drawingPickWait: ((point: Point2 | null) => void) | null = null

  async function runDrawingTool(tool: ToolId): Promise<void> {
    if (tool === 'pan' || tool === 'select') {
      state.tool = tool === 'pan' && state.tool === 'pan' ? 'select' : tool
      drawingViewer?.setPickHandler(null)
      return
    }
    if (tool === 'arc' || tool === 'point') {
      state.error = translate('drawing.measureLimited')
      return
    }
    if (isMeasureTool(tool) && state.tool === tool) {
      cancelTool()
      return
    }
    const session = drawingSessions.get(state.activeTabId)
    if (!session || !drawingViewer) return
    const token = ++toolToken
    state.tool = tool
    drawingViewer.setSnapEnabled(state.snapEnabled && !state.snapSuspended)
    while (toolToken === token && state.tool === tool) {
      const points = tool === 'area' ? await collectDrawingArea(token) : await collectDrawingPoints(tool, token)
      if (!points || toolToken !== token) return
      if (tool === 'area' && points.length < 3) continue
      session.measurements.push(drawingMeasureRow(tool, points, session.measurements.length + 1))
      refreshMeasurements()
      drawingViewer.clearMeasureMarks()
    }
  }

  async function collectDrawingPoints(tool: ToolId, token: number): Promise<Point2[] | null> {
    const needed = tool === 'distance' ? 2 : 3
    const points: Point2[] = []
    for (let i = 0; i < needed; i += 1) {
      const point = await waitDrawingPick()
      if (!point || toolToken !== token) return null
      if (i === 0) drawingViewer?.clearMeasureMarks()
      points.push(point)
      drawingViewer?.setMeasureMarks(points)
    }
    return points
  }

  async function collectDrawingArea(token: number): Promise<Point2[] | null> {
    const points: Point2[] = []
    drawingViewer?.clearMeasureMarks()
    while (toolToken === token) {
      const point = await waitDrawingPick()
      if (toolToken !== token) return null
      if (!point) return points.length >= 3 ? points : null
      if (points.length >= 3 && distance(point, points[0]) <= (drawingViewer?.snapRadius() ?? 0.002)) return points
      points.push(point)
      drawingViewer?.setMeasureMarks(points, points.length >= 3)
    }
    return null
  }

  function waitDrawingPick(): Promise<Point2 | null> {
    return new Promise((resolve) => {
      drawingPickWait = resolve
      drawingViewer?.setPickHandler((point) => {
        drawingPickWait = null
        resolve(point)
      })
    })
  }

  function drawingMeasureRow(tool: ToolId, points: Point2[], index: number): MeasureRow {
    let drawing = ''
    let scaled = ''
    if (tool === 'distance') {
      const raw = drawingDistance(points[0], points[1])
      drawing = formatLength(raw, displayOptions(false))
      scaled = formatShownLength(raw)
    } else if (tool === 'area') {
      const raw = drawingArea(points)
      drawing = formatArea(raw, displayOptions(false))
      scaled = formatShownArea(raw)
    } else {
      const raw = drawingAngle(points[0], points[1], points[2])
      drawing = `${raw.toFixed(state.precision)}°`
      scaled = drawing
    }
    return {
      id: `drawing-${index}-${Date.now()}`,
      type: tool,
      drawing,
      scaled,
      copyText: `${translate(`measure.${tool}`)}  ${scaled}`,
    }
  }

  function selectRevitElement(session: ModelSession, entityIndex: number): void {
    if (!session.revitModel || !session.revitBytes || state.tool !== 'select') return
    const rows = revitElementProperties(session.revitModel, session.revitBytes, entityIndex)
    state.properties = rows.length > 0 ? rows : session.metadata
    state.selectionCount = rows.length > 0 ? 1 : 0
  }

  async function runModelTool(tool: ToolId): Promise<void> {
    if (tool === 'pan' || tool === 'select') {
      state.tool = tool === 'pan' && state.tool === 'pan' ? 'select' : tool
      modelViewer?.setPickHandler(null)
      return
    }
    if (tool === 'arc') {
      state.error = translate('model.arcUnsupported')
      return
    }
    if (isMeasureTool(tool) && state.tool === tool) {
      cancelTool()
      return
    }
    const session = modelSessions.get(state.activeTabId)
    if (!session || !modelViewer) return
    const token = ++toolToken
    state.tool = tool
    applyModelSnap()
    while (toolToken === token && state.tool === tool) {
      const points = tool === 'area' ? await collectModelArea(token) : await collectModelPoints(tool, token)
      if (!points || toolToken !== token) return
      if (tool === 'area' && points.length < 3) continue
      session.measurements.push(modelMeasureRow(tool, points, session.measurements.length + 1))
      refreshMeasurements()
      modelViewer.clearMeasureMarks()
      if (state.model) state.model.areaPointCount = 0
    }
    if (toolToken === token) {
      state.tool = 'select'
      modelViewer.setPickHandler(null)
    }
  }

  async function collectModelPoints(tool: ToolId, token: number): Promise<Point3[] | null> {
    const needed = tool === 'point' ? 1 : tool === 'distance' ? 2 : 3
    const points: Point3[] = []
    for (let i = 0; i < needed; i += 1) {
      const point = await waitModelPick()
      if (!point || toolToken !== token) return null
      if (i === 0) modelViewer?.clearMeasureMarks()
      points.push(point)
      modelViewer?.setMeasureMarks(points)
    }
    return points
  }

  async function collectModelArea(token: number): Promise<Point3[] | null> {
    const points: Point3[] = []
    if (state.model) state.model.areaPointCount = 0
    modelViewer?.clearMeasureMarks()
    while (toolToken === token) {
      const point = await waitModelPick(true)
      if (toolToken !== token) return null
      if (!point) {
        if (points.length >= 3) return points
        continue
      }
      if (points.length >= 3 && snapDistance3(point, points[0]) <= closeAreaTolerance()) {
        return points
      }
      if (points.length === 0) modelViewer?.clearMeasureMarks()
      points.push(point)
      if (state.model) state.model.areaPointCount = points.length
      modelViewer?.setMeasureMarks(points, points.length >= 3)
    }
    return null
  }

  function closeAreaTolerance(): number {
    const vertex = modelViewer?.sampleSnapVertex()
    if (!vertex) return 0.002
    return Math.max(0.002, Math.hypot(vertex.x, vertex.y, vertex.z) * 0.01)
  }

  function waitModelPick(allowFinish = false): Promise<Point3 | null> {
    return new Promise((resolve) => {
      modelPickWait = resolve
      modelAreaFinish = allowFinish
        ? () => {
            modelPickWait = null
            modelAreaFinish = null
            modelViewer?.setPickHandler(null)
            resolve(null)
          }
        : null
      modelViewer?.setPickHandler((point) => {
        modelPickWait = null
        modelAreaFinish = null
        modelViewer?.setPickHandler(null)
        resolve(point)
      })
    })
  }

  function applyModelSnap(): void {
    modelViewer?.setSnapOptions({
      enabled: state.snapEnabled && !state.snapSuspended,
      vertices: state.snapKinds.endpoint,
      edges: state.snapKinds.nearest || state.snapKinds.midpoint,
    })
  }

  function currentModelSession(): ModelSession | null {
    return modelSessions.get(state.activeTabId) ?? null
  }

  function syncModelViewFlags(): void {
    if (!state.model || !modelViewer) return
    state.model.cubeCss = modelViewer.viewCubeCss()
  }

  function modelMeasureRow(tool: ToolId, points: Point3[], index: number): MeasureRow {
    let drawing = ''
    let scaled = ''
    if (tool === 'distance') {
      const raw = distance3(points[0], points[1])
      drawing = formatLength(raw, displayOptions(false))
      scaled = formatShownLength(raw)
    } else if (tool === 'area') {
      const raw = polygonArea3(points)
      drawing = formatArea(raw, displayOptions(false))
      scaled = formatShownArea(raw)
    } else if (tool === 'angle') {
      const raw = angle3(points[0], points[1], points[2])
      drawing = `${raw.toFixed(state.precision)}°`
      scaled = drawing
    } else {
      drawing = formatPoint3(points[0], state.precision)
      scaled = drawing
    }
    return {
      id: `model-${index}-${Date.now()}`,
      type: tool,
      drawing,
      scaled,
      copyText: `${translate(`measure.${tool}`)}  ${scaled}`,
    }
  }

  async function runMeasureTool(tool: MeasureToolId, token: number): Promise<void> {
    try {
      while (toolToken === token && state.tool === tool) {
        applyCurrentDrawingAnnotationStyle()
        refreshMeasurements()
        const previousCount = state.measurements.length
        await AcApDocManager.instance.executeCommandString(COMMANDS[tool])
        refreshMeasurements()
        if (
          !shouldContinueMeasure({
            token,
            activeToken: toolToken,
            tool,
            activeTool: state.tool,
            previousCount,
            nextCount: state.measurements.length,
          })
        ) {
          break
        }
      }
    } catch (error) {
      console.error(error)
    } finally {
      if (toolToken === token) setNavigation('select')
      refreshMeasurements()
    }
  }

  function worldToClient(x: number, y: number): Point2 | null {
    const current = view()
    if (!current) return null
    const canvas = current.container.querySelector('canvas')
    if (!canvas) return null
    const screen = current.worldToScreen({ x, y })
    const rect = canvas.getBoundingClientRect()
    const scaleX = rect.width / Math.max(canvas.clientWidth, 1)
    const scaleY = rect.height / Math.max(canvas.clientHeight, 1)
    return { x: rect.left + screen.x * scaleX, y: rect.top + screen.y * scaleY }
  }

  async function mount(host: HTMLElement): Promise<void> {
    AcApI18n.setCurrentLocale(i18n.global.locale.value === 'en' ? 'en' : 'zh')
    const baseUrl = cadDataBaseUrl()
    FontManager.instance.baseUrl = baseUrl
    FontManager.instance.setDefaultFonts(['simsun'])
    FontManager.instance.setFontMapping({
      hztxt: 'simsun',
      gbcbig: 'simsun',
      txt: 'simsun',
      simplex: 'simsun',
      romans: 'simsun',
      Arial: 'simsun',
      '宋体': 'simsun',
      '黑体': 'simsun',
      '微软雅黑': 'simsun',
      '楷体': 'simsun',
    })
    const dwgParser = publicUrl('workers/libredwg-parser-worker.js')
    const mtext = publicUrl('workers/mtext-renderer-worker.js')
    createDefaultDwgParser().register(dwgParser)
    AcApDocManager.createInstance({
      container: host,
      autoResize: true,
      baseUrl,
      preloadDefaultFonts: true,
      builtinOpenFileDialog: false,
      notificationCenter: false,
      webworkerFileUrls: { dwgParser, mtextRender: mtext },
    })
    configureTouchSnap(view(), () => state.snapEnabled && !state.snapSuspended)
    keepMiddleButtonPan(view())
    stopMiddlePan?.()
    stopMiddlePan = installMiddlePanGuard(host, () => keepMiddleButtonPan(view()))
    applySnap(false)
    await AcApDocManager.instance.loadDefaultFonts(['simsun'])
    stopMeasure = subscribeMeasurements(() => {
      refreshMeasurements()
      const current = view()
      if (!current || !state.hasDrawing) return
      try {
        syncMeasurementArrowSizes(current, AcApDocManager.instance.curDocument.database)
      } catch {
        // Overlay republish is best-effort; the measurement itself is already stored.
      }
    })
    selectionListener = () => refreshProperties()
    const selection = AcApDocManager.instance.curView.selectionSet
    selection.events.selectionAdded.addEventListener(selectionListener)
    selection.events.selectionRemoved.addEventListener(selectionListener)
    eventBus.on('open-file-progress', (payload: { percentage?: number }) => {
      if (typeof payload.percentage === 'number') state.progress = payload.percentage
    })
    eventBus.on('fonts-not-found', () => {
      state.notice = translate('errors.font')
    })
    eventBus.on('failed-to-open-file', () => {
      state.error = translate('errors.open')
      state.opening = false
    })
    host.addEventListener('pointermove', (event) => {
      const current = view()
      const canvas = host.querySelector('canvas')
      if (!current || !canvas || !state.hasDrawing) return
      const rect = canvas.getBoundingClientRect()
      const local = current.screenToWorld({
        x: event.clientX - rect.left,
        y: event.clientY - rect.top,
      })
      state.cursor = { x: local.x, y: local.y }
    })
    installBridge({
      openCadFile: (name, data, path) => openBuffer(name, data, true, path),
      worldToClient,
      modelToClient: (x: number, y: number, z: number) => modelViewer?.worldToClient({ x, y, z }) ?? null,
      modelSampleVertex: () => modelViewer?.sampleSnapVertex() ?? null,
      measurementDrawStyle: () => {
        const style = getActiveAnnotationStyle()
        return {
          source: style.source,
          styleName: style.styleName,
          color: { ...style.color },
          textHeight: style.textHeight,
          arrowSize: style.arrowSize,
        }
      },
    })
    if (isDesktopShell()) {
      void probeDesktopAssets()
      void bindDesktopOpens(async (path) => {
        try {
          const drawing = await readDrawingPath(path)
          const size = drawing.data.byteLength
          const opened = await openBuffer(drawing.name, drawing.data, true, path)
          await noteRuntime(`opened ${path} name=${drawing.name} bytes=${size} ok=${opened}`)
        } catch (error) {
          console.error(error)
          state.error = translate('errors.open')
        }
      })
    }
    if (isAndroidShell()) {
      const report = (error: unknown) => {
        console.error(error)
        const message = error instanceof Error ? error.message : String(error)
        if (isMemoryFailure(error) || message.includes('out of memory')) state.error = translate('errors.memoryFail')
        else if (message.includes('unsupported type')) state.error = translate('errors.type')
        else state.error = translate('errors.open')
      }
      void bindAndroidOpens(report).catch(report)
    }
    if (isHarmonyShell()) {
      startHarmonyInbox(async (id, name) => {
        try {
          await harmonyInboxOpener()(id, name)
        } catch (error) {
          console.error(error)
          state.error = isMemoryFailure(error) ? translate('errors.memoryFail') : translate('errors.open')
        }
      })
    }
    state.recent = await listRecent()
    state.ready = true
  }

  async function probeDesktopAssets(): Promise<void> {
    const urls = [
      publicUrl('workers/libredwg-parser-worker.js'),
      publicUrl('workers/libredwg-web.wasm'),
      publicUrl('workers/mtext-renderer-worker.js'),
      publicUrl('cad-data/fonts/fonts.json'),
      publicUrl('cad-data/fonts/NotoSansSC-Regular.otf'),
    ]
    for (const url of urls) {
      try {
        const response = await fetch(url)
        await noteRuntime(
          `asset ${response.status} ${response.headers.get('content-type') ?? ''} ${url}`,
        )
      } catch (error) {
        await noteRuntime(`asset error ${url} ${String(error)}`)
      }
    }
    const canvas = document.createElement('canvas')
    const gl = canvas.getContext('webgl2') ?? canvas.getContext('webgl')
    const renderer = gl ? String(gl.getParameter(gl.RENDERER)) : 'unavailable'
    await noteRuntime(`webgl ${gl ? 'ok' : 'missing'} ${renderer} origin=${window.location.origin}`)
  }

  async function openNative(): Promise<void> {
    try {
      const path = await pickDrawingPath()
      if (!path) return
      const drawing = await readDrawingPath(path)
      await openBuffer(drawing.name, drawing.data, true, path)
    } catch (error) {
      console.error(error)
      state.error = translate('errors.open')
    }
  }

  function exportLabels(): ExportLabel[] {
    const current = view()
    if (!current) return []
    return listLayoutMeasurements(current).map((record) => {
      const row = state.measurements.find((item) => item.id === record.id)
      return { at: labelAt(record), text: row?.scaled ?? row?.drawing ?? '' }
    })
  }

  async function exportPng(): Promise<void> {
    if (state.model && modelViewer) {
      try {
        const dataUrl = modelViewer.capturePng()
        const stem = state.fileName.replace(/\.[^.]+$/, '')
        const bytes = dataUrlToBytes(dataUrl)
        if (isMobileShell()) await shareMobileFile('png', bytes, `${stem}.png`)
        else if (isDesktopShell()) await saveExportFile('png', bytes, `${stem}.png`)
        else downloadDataUrl(dataUrl, `${stem}.png`)
      } catch (error) {
        console.error(error)
        state.error = translate('errors.export')
      }
      return
    }
    const current = view()
    if (state.preview) {
      state.error = translate('preview.cannotExport')
      return
    }
    if (!current || !state.hasDrawing) {
      state.error = translate('errors.empty')
      return
    }
    try {
      const footer = translate('export.footer', { name: state.fileName })
      const dataUrl = await captureView(current, exportLabels(), footer)
      const stem = state.fileName.replace(/\.(dwg|dxf)$/i, '')
      const bytes = dataUrlToBytes(dataUrl)
      if (isMobileShell()) await shareMobileFile('png', bytes, `${stem}.png`)
      else if (isDesktopShell()) await saveExportFile('png', bytes, `${stem}.png`)
      else downloadDataUrl(dataUrl, `${stem}.png`)
    } catch (error) {
      console.error(error)
      state.error = translate('errors.export')
    }
  }

  function pdfOptions(): PdfExportOptions {
    return { paper: state.pdfPaper, scale: state.pdfScale }
  }

  async function savePdfBytes(bytes: Uint8Array, filename: string): Promise<void> {
    if (isMobileShell()) await shareMobileFile('pdf', bytes, filename)
    else if (isDesktopShell()) await saveExportFile('pdf', bytes, filename)
    else {
      const blob = new Blob([bytes.slice()], { type: 'application/pdf' })
      const url = URL.createObjectURL(blob)
      downloadDataUrl(url, filename)
      URL.revokeObjectURL(url)
    }
  }

  function countDrawingEntities(): number {
    try {
      const db = AcApDocManager.instance.curDocument.database
      let count = 0
      for (const block of db.tables.blockTable.newIterator()) {
        count += block.newIterator().toArray().length
      }
      return count
    } catch {
      return 0
    }
  }

  function currentLayoutEntities(): object[] {
    const db = AcApDocManager.instance.curDocument.database
    const current = view()
    const btrId = current?.activeLayoutBtrId
    const block =
      (btrId ? db.tables.blockTable.getIdAt(btrId as never) : null) ?? db.tables.blockTable.modelSpace
    return block.newIterator().toArray()
  }

  async function exportPdf(): Promise<void> {
    if (state.preview) {
      state.error = translate('preview.cannotExport')
      return
    }
    if (state.drawing) {
      const session = drawingSessions.get(state.activeTabId)
      const packed = session ? drawingPdfPaths(session.drawing) : null
      if (!packed) {
        state.error = translate('errors.export')
        return
      }
      const stem = state.fileName.replace(/\.[^.]+$/, '')
      const footer = translate('export.footer', { name: state.fileName })
      await savePdfBytes(await renderVectorPdf(packed.paths, packed.box, pdfOptions(), 6, footer), `${stem}.pdf`)
      return
    }
    if (state.model) {
      const packed = projectedEdgePaths(modelViewer?.projectedEdges() ?? [])
      if (!packed) {
        state.error = translate('errors.export')
        return
      }
      const stem = state.fileName.replace(/\.[^.]+$/, '')
      const footer = translate('export.footer', { name: state.fileName })
      await savePdfBytes(await renderVectorPdf(packed.paths, packed.box, { paper: state.pdfPaper, scale: 'fit' }, 6, footer), `${stem}.pdf`)
      return
    }
    const current = view()
    if (!current || !state.hasDrawing) {
      state.error = translate('errors.empty')
      return
    }
    if (state.pdfSelecting) return
    cancelTool()
    const tabId = state.activeTabId
    state.pdfSelecting = true
    try {
      const options = new AcEdPromptBoxOptions(
        translate('export.pdfTopLeft'),
        translate('export.pdfBottomRight'),
      )
      const picked = await AcApDocManager.instance.editor.getBox(options)
      if (picked.status !== AcEdPromptStatus.OK || !picked.value) return
      if (state.activeTabId !== tabId) return
      const box = plotBoxFromUnknown(picked.value)
      if (!plotBoxIsUsable(box)) {
        state.error = translate('export.pdfTooSmall')
        return
      }
      const footer = translate('export.footer', { name: state.fileName })
      const paths = collectPdfPaths(currentLayoutEntities(), box)
      const stem = state.fileName.replace(/\.(dwg|dxf)$/i, '')
      const bytes =
        paths.length > 0
          ? await renderVectorPdf(paths, box, pdfOptions(), drawingUnits(), footer)
          : await renderPdfBytes(await capturePlotRegion(current, box, exportLabels(), footer))
      await savePdfBytes(bytes, `${stem}.pdf`)
    } catch (error) {
      console.error(error)
      state.error = translate('errors.export')
    } finally {
      state.pdfSelecting = false
      setNavigation('select')
    }
  }

  async function exportMeasurementsCsv(): Promise<void> {
    if (state.measurements.length === 0) return
    try {
      const symbol = unitSymbol(resolveDisplayUnit(state.unit, drawingUnits()))
      const csv = buildMeasurementCsv(
        state.measurements.map((row) => ({
          kind: translate(`measure.${row.type}`),
          result: row.scaled,
          drawing: row.drawing,
          unit: measurementUnitLabel(row.type, symbol),
        })),
        {
          index: translate('measure.csv.index'),
          kind: translate('measure.csv.kind'),
          result: translate('measure.csv.result'),
          drawing: translate('measure.csv.drawing'),
          unit: translate('measure.csv.unit'),
          scale: translate('measure.csv.scale'),
        },
        state.scale,
      )
      const filename = measurementCsvFilename(state.fileName)
      const bytes = new TextEncoder().encode(csv)
      if (isMobileShell()) await shareMobileFile('csv', bytes, filename)
      else if (isDesktopShell()) await saveExportFile('csv', bytes, filename)
      else downloadBytes(bytes, filename, 'text/csv;charset=utf-8')
    } catch (error) {
      console.error(error)
      state.error = translate('errors.export')
    }
  }

  onBeforeUnmount(() => {
    stopMeasure?.()
    stopMiddlePan?.()
    unbindLayers()
    disposeModelViewer()
    disposeDrawingViewer()
    for (const session of previewSessions.values()) {
      if (session.url) URL.revokeObjectURL(session.url)
    }
  })

  return {
    state,
    mount,
    openFile,
    openNative,
    async openMobile() {
      try {
        if (isAndroidShell()) await openAndroidDrawing()
        else if (isHarmonyShell()) requestHarmonyPick()
        else state.error = translate('errors.open')
      } catch (error) {
        console.error(error)
        const message = error instanceof Error ? error.message : String(error)
        if (isMemoryFailure(error) || message.includes('out of memory')) state.error = translate('errors.memoryFail')
        else if (message.includes('unsupported type')) state.error = translate('errors.type')
        else state.error = translate('errors.open')
      }
    },
    openSample,
    openRecent,
    activateTab,
    closeTab,
    toggleSnap() {
      state.snapEnabled = !state.snapEnabled
      state.showSnapMenu = false
      applySnap(true)
    },
    setSnapKind(kind: keyof SnapKindFlags, on: boolean) {
      state.snapKinds = { ...state.snapKinds, [kind]: on }
      applySnap(true)
    },
    setSnapSuspended(suspended: boolean) {
      if (state.snapSuspended === suspended) return
      state.snapSuspended = suspended
      applySnap(false)
    },
    snapKindOrder: SNAP_KIND_ORDER,
    async removeRecent(id: string) {
      await forgetRecent(id)
      state.recent = await listRecent()
    },
    toggleLayer(name: string, isOn: boolean) {
      if (!state.hasDrawing) return
      AcApDocManager.instance.curDocument.layerStore.setLayerOn(name, isOn)
    },
    setLayerFrozen(name: string, frozen: boolean) {
      if (!state.hasDrawing) return
      AcApDocManager.instance.curDocument.layerStore.setLayerFrozen(name, frozen)
    },
    showAllLayers() {
      if (!state.hasDrawing) return
      AcApDocManager.instance.curDocument.layerStore.setAllLayersOn()
    },
    isolateLayer(name: string) {
      if (!state.hasDrawing || state.activeTabId === '') return
      if (!state.layers.some((layer) => layer.name === name)) return
      layerVisibilitySnapshots.set(state.activeTabId, captureVisibility(state.layers))
      state.canRestoreLayers = true
      applyVisibility(isolateVisibility(state.layers, name))
    },
    restoreLayers() {
      const id = state.activeTabId
      if (!state.hasDrawing || id === '') return
      const snapshot = layerVisibilitySnapshots.get(id)
      if (!snapshot) return
      applyVisibility(restoreVisibility(state.layers, snapshot))
      layerVisibilitySnapshots.delete(id)
      state.canRestoreLayers = false
    },
    activateLayout(btrId: string) {
      const current = view()
      if (!current) return
      current.activeLayoutBtrId = btrId
      state.activeLayoutId = btrId
      notifyMeasurementLayoutChanged()
      current.zoomToFitDrawing(undefined, btrId)
      if (state.tool === 'pan') current.mode = AcEdViewMode.PAN
      keepMiddleButtonPan(current)
      refreshMeasurements()
    },
    attachModelHost(host: HTMLElement | null) {
      modelHost = host
      if (!host) return
      const waiters = modelHostWaiters.splice(0)
      for (const waiter of waiters) waiter()
    },
    attachDrawingHost(host: HTMLElement | null) {
      drawingHost = host
      if (host && state.drawing) {
        const session = drawingSessions.get(state.activeTabId)
        if (session) showDrawing(session)
      }
    },
    setStandardView(view: StandardViewId) {
      modelViewer?.setStandardView(view)
      syncModelViewFlags()
    },
    refreshModelCube() {
      syncModelViewFlags()
    },
    setModelWireframe(on: boolean) {
      if (!state.model) return
      state.model.wireframe = on
      modelViewer?.setWireframe(on)
    },
    setModelSection(on: boolean, axis?: 'x' | 'y' | 'z', t?: number) {
      if (!state.model) return
      if (axis) state.model.sectionAxis = axis
      if (typeof t === 'number') state.model.sectionT = t
      state.model.sectionOn = on
      modelViewer?.setSection(on, state.model.sectionAxis, state.model.sectionT)
    },
    finishModelArea() {
      modelAreaFinish?.()
    },
    toggleModelGroup(id: string, on: boolean) {
      const session = currentModelSession()
      if (!session || !state.model) return
      const hidden = new Set(session.hiddenGroups)
      if (on) hidden.delete(id)
      else hidden.add(id)
      session.hiddenGroups = [...hidden]
      session.isolatedGroup = null
      if (state.model) {
        state.model.hiddenGroups = [...session.hiddenGroups]
        state.model.isolatedGroup = null
      }
      modelViewer?.setHiddenGroups(session.hiddenGroups, null)
    },
    isolateModelGroup(id: string) {
      const session = currentModelSession()
      if (!session || !state.model) return
      if (!session.groups.some((group) => group.id === id)) return
      session.groupSnapshot = { hidden: [...session.hiddenGroups], isolated: session.isolatedGroup }
      session.isolatedGroup = id
      if (state.model) state.model.isolatedGroup = id
      modelViewer?.setHiddenGroups(session.hiddenGroups, id)
    },
    restoreModelGroups() {
      const session = currentModelSession()
      if (!session || !state.model) return
      if (session.groupSnapshot) {
        session.hiddenGroups = [...session.groupSnapshot.hidden]
        session.isolatedGroup = session.groupSnapshot.isolated
        session.groupSnapshot = null
      } else {
        session.hiddenGroups = []
        session.isolatedGroup = null
      }
      if (state.model) {
        state.model.hiddenGroups = [...session.hiddenGroups]
        state.model.isolatedGroup = session.isolatedGroup
      }
      modelViewer?.setHiddenGroups(session.hiddenGroups, session.isolatedGroup)
    },
    showAllModelGroups() {
      const session = currentModelSession()
      if (!session || !state.model) return
      session.hiddenGroups = []
      session.isolatedGroup = null
      session.groupSnapshot = null
      state.model.hiddenGroups = []
      state.model.isolatedGroup = null
      modelViewer?.setHiddenGroups([], null)
    },
    modelGroupOn(id: string) {
      const model = state.model
      if (!model) return true
      if (model.isolatedGroup) return model.isolatedGroup === id
      return !model.hiddenGroups.includes(id)
    },
    zoomExtents() {
      if (state.drawing) {
        drawingViewer?.fit()
        return
      }
      if (state.model) {
        modelViewer?.fit()
        syncModelViewFlags()
        return
      }
      view()?.zoomToFitDrawing()
    },
    zoomBy(factor: number) {
      if (state.drawing) {
        drawingViewer?.zoomBy(factor)
        return
      }
      if (state.model) {
        modelViewer?.zoomBy(factor)
        return
      }
      const current = view()
      if (!current) return
      const rect = current.container.getBoundingClientRect()
      const center = current.screenToWorld({ x: rect.width / 2, y: rect.height / 2 })
      current.flyTo({ x: center.x, y: center.y }, current.internalCamera.zoom * factor)
    },
    runTool,
    isCommandActive,
    cancelTool,
    clearMeasurements() {
      if (state.drawing) {
        const session = drawingSessions.get(state.activeTabId)
        if (session) session.measurements = []
        drawingViewer?.clearMeasureMarks()
        refreshMeasurements()
        return
      }
      if (state.model) {
        const session = modelSessions.get(state.activeTabId)
        if (session) session.measurements = []
        refreshMeasurements()
        return
      }
      const current = view()
      if (!current) return
      clearLayoutMeasurements(current)
      refreshMeasurements()
    },
    deleteMeasurement(id: string) {
      if (state.drawing) {
        const session = drawingSessions.get(state.activeTabId)
        if (session) session.measurements = session.measurements.filter((row) => row.id !== id)
        refreshMeasurements()
        return
      }
      if (state.model) {
        const session = modelSessions.get(state.activeTabId)
        if (session) session.measurements = session.measurements.filter((row) => row.id !== id)
        refreshMeasurements()
        return
      }
      const current = view()
      if (!current) return
      removeMeasurement(current, id)
      refreshMeasurements()
    },
    async copyMeasurement(row: MeasureRow) {
      try {
        await navigator.clipboard.writeText(row.copyText)
      } catch {
        const area = document.createElement('textarea')
        area.value = row.copyText
        document.body.appendChild(area)
        area.select()
        document.execCommand('copy')
        area.remove()
      }
      state.copiedId = row.id
      window.setTimeout(() => {
        if (state.copiedId === row.id) state.copiedId = ''
      }, 1200)
    },
    setUnit(unit: number) {
      state.unit = unit
      persistSettings()
      syncViewerUnits()
    },
    setScale(scale: number) {
      state.scale = scale > 0 ? scale : 1
      persistSettings()
      refreshMeasurements()
    },
    setPrecision(precision: number) {
      state.precision = precision
      persistSettings()
      refreshMeasurements()
      refreshProperties()
    },
    setViewerLocale(locale: 'zh-CN' | 'en') {
      i18n.global.locale.value = locale
      AcApI18n.setCurrentLocale(locale === 'en' ? 'en' : 'zh')
    },
    setPdfPaper(paper: PdfPaper) {
      state.pdfPaper = paper
    },
    setPdfScale(scale: PdfScaleMode) {
      state.pdfScale = scale
    },
    exportPng,
    exportPdf,
    exportMeasurementsCsv,
    showRevitPlan(storeyIndex: number) {
      const session = modelSessions.get(state.activeTabId)
      if (!session?.revitModel) {
        state.planSvg = ''
        state.planNote = translate('revit.planMissing')
        return
      }
      state.planStorey = storeyIndex
      const svg = revitPlanSvg(session.revitModel, storeyIndex < 0 ? null : storeyIndex)
      state.planSvg = svg
      state.planNote = svg ? '' : translate('revit.planEmpty')
    },
    closeRevitPlan() {
      state.planSvg = ''
      state.planNote = ''
    },
    toggleSchedule() {
      state.showSchedule = !state.showSchedule
    },
    async exportScheduleCsv() {
      const session = modelSessions.get(state.activeTabId)
      if (!session?.revitModel || state.scheduleRows.length === 0) return
      const bytes = new TextEncoder().encode(revitScheduleCsv(session.revitModel))
      const filename = `${state.fileName.replace(/\.[^.]+$/, '')}-schedule.csv`
      if (isMobileShell()) await shareMobileFile('csv', bytes, filename)
      else if (isDesktopShell()) await saveExportFile('csv', bytes, filename)
      else downloadBytes(bytes, filename, 'text/csv;charset=utf-8')
    },
    async exportPartListCsv() {
      if (state.partRows.length === 0) return
      const bytes = new TextEncoder().encode(assemblyPartsCsv(state.partRows))
      const filename = `${state.fileName.replace(/\.[^.]+$/, '')}-parts.csv`
      if (isMobileShell()) await shareMobileFile('csv', bytes, filename)
      else if (isDesktopShell()) await saveExportFile('csv', bytes, filename)
      else downloadBytes(bytes, filename, 'text/csv;charset=utf-8')
    },
    dismissError() {
      state.error = ''
      state.notice = ''
    },
  }
}
