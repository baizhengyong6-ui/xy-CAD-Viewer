<script setup lang="ts">
import { computed, onMounted, onBeforeUnmount, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import { preventMiddleAutoscroll } from './input/middlePan'
import { formatChord, isTypingTarget, matchShortcut, SHORTCUT_HINTS, type ShortcutAction } from './input/shortcuts'
import { filterLayers } from './session/layers'
import { acceptAttribute } from './formats/extensions'
import { SAMPLE_FILES, useCadApp, type MeasureRow } from './session/useCadApp'
import { STANDARD_VIEW_ORDER, type StandardViewId } from './viewer/standardViews'
import { formatOpenedAt } from './session/tabs'
import { fetchAppInfo, isDesktopShell, type DesktopInfo } from './shell/desktop'
import { isMobileShell } from './shell/mobile'
import { APP_VERSION } from './version'
import type { PropertyRow } from './viewer/properties'

const { t, locale } = useI18n()
const host = ref<HTMLElement | null>(null)
const modelHost = ref<HTMLElement | null>(null)
const drawingHost = ref<HTMLElement | null>(null)
const fileInput = ref<HTMLInputElement | null>(null)
const dragging = ref(false)
const scaleDraft = ref('1')
const showAbout = ref(false)
const showShortcuts = ref(false)
const about = ref<DesktopInfo | null>(null)
const layerMenu = ref<HTMLElement | null>(null)
const layerQuery = ref('')
const layerPopStyle = ref<Record<string, string> | undefined>()
const snapMenu = ref<HTMLElement | null>(null)
const compact = ref(false)
const cad = useCadApp()
const visibleLayers = computed(() => filterLayers(cad.state.layers, layerQuery.value))
const visibleModelGroups = computed(() =>
  filterLayers(cad.state.model?.groups ?? [], cad.state.modelGroupQuery),
)
const modelGroupKinds = ['storey', 'category', 'component', 'part'] as const
const fileAccept = acceptAttribute()
const previewScale = ref(1)
const previewOffset = ref({ x: 0, y: 0 })
const previewDrag = ref<{ x: number; y: number; ox: number; oy: number } | null>(null)

watch(
  () => cad.state.activeTabId,
  () => {
    previewScale.value = 1
    previewOffset.value = { x: 0, y: 0 }
    previewDrag.value = null
  },
)

function onPreviewWheel(event: WheelEvent): void {
  event.preventDefault()
  const next = previewScale.value * (event.deltaY < 0 ? 1.12 : 1 / 1.12)
  previewScale.value = Math.min(8, Math.max(0.2, next))
}

function onPreviewPointerDown(event: PointerEvent): void {
  preventMiddleAutoscroll(event)
  previewDrag.value = {
    x: event.clientX,
    y: event.clientY,
    ox: previewOffset.value.x,
    oy: previewOffset.value.y,
  }
  ;(event.currentTarget as HTMLElement).setPointerCapture(event.pointerId)
}

function onPreviewAuxClick(event: MouseEvent): void {
  preventMiddleAutoscroll(event)
}

function onPreviewPointerMove(event: PointerEvent): void {
  const drag = previewDrag.value
  if (!drag) return
  previewOffset.value = {
    x: drag.ox + event.clientX - drag.x,
    y: drag.oy + event.clientY - drag.y,
  }
}

function onPreviewPointerUp(): void {
  previewDrag.value = null
}

function placeLayerPop(): void {
  const button = layerMenu.value?.querySelector('button')
  if (!compact.value || !(button instanceof HTMLElement)) {
    layerPopStyle.value = undefined
    return
  }
  const rect = button.getBoundingClientRect()
  const top = Math.round(rect.bottom + 6)
  layerPopStyle.value = {
    position: 'fixed',
    top: `${top}px`,
    left: '0.5rem',
    right: '0.5rem',
    width: 'auto',
    zIndex: '20',
    maxHeight: `${Math.max(180, window.innerHeight - top - 8)}px`,
  }
}

watch(
  () => cad.state.showLayerMenu,
  (open) => {
    if (!open) {
      layerQuery.value = ''
      layerPopStyle.value = undefined
      return
    }
    placeLayerPop()
  },
)
const appVersion = APP_VERSION

const macShortcuts = computed(() => {
  if (typeof navigator === 'undefined') return false
  const nav = navigator as Navigator & { userAgentData?: { platform?: string } }
  const platform = nav.userAgentData?.platform || navigator.platform || ''
  return /mac|iphone|ipad|ipod/i.test(platform)
})

function shortcutTitle(action: ShortcutAction): string {
  const hint = SHORTCUT_HINTS.find((item) => item.action === action)
  if (!hint) return ''
  return `${t(hint.labelKey)} (${formatChord(hint.keys, macShortcuts.value)})`
}

function buttonChord(action: ShortcutAction): string {
  const hint = SHORTCUT_HINTS.find((item) => item.action === action)
  if (!hint || (hint.keys.length > 1 && action !== 'snap')) return ''
  return formatChord(hint.keys, macShortcuts.value)
}

function runShortcut(action: ShortcutAction): void {
  switch (action) {
    case 'open':
      requestOpen()
      break
    case 'samples':
      cad.state.showSamples = true
      break
    case 'recent':
      cad.state.showRecentPanel = !cad.state.showRecentPanel
      break
    case 'snap':
      cad.toggleSnap()
      break
    case 'pan':
      void cad.runTool('pan')
      break
    case 'zoom-in':
      cad.zoomBy(1.25)
      break
    case 'zoom-out':
      cad.zoomBy(1 / 1.25)
      break
    case 'zoom-extents':
      cad.zoomExtents()
      break
    case 'distance':
      void cad.runTool('distance')
      break
    case 'area':
      void cad.runTool('area')
      break
    case 'angle':
      void cad.runTool('angle')
      break
    case 'arc':
      void cad.runTool('arc')
      break
    case 'point':
      void cad.runTool('point')
      break
    case 'clear':
      cad.clearMeasurements()
      break
    case 'png':
      void cad.exportPng()
      break
    case 'pdf':
      void cad.exportPdf()
      break
    case 'help':
      showShortcuts.value = true
      break
    case 'escape':
      break
  }
}

function handleEscape(event: KeyboardEvent): void {
  if (showShortcuts.value) {
    showShortcuts.value = false
    event.preventDefault()
    event.stopPropagation()
    return
  }
  cad.state.showLayerMenu = false
  cad.state.showSnapMenu = false
  if (showAbout.value) {
    showAbout.value = false
    event.preventDefault()
    event.stopPropagation()
    return
  }
  if (cad.state.showSamples) {
    cad.state.showSamples = false
    event.preventDefault()
    event.stopPropagation()
    return
  }
  if (compact.value && cad.state.showRecentPanel) {
    cad.state.showRecentPanel = false
    event.preventDefault()
    event.stopPropagation()
    return
  }
  if (cad.state.pdfSelecting || cad.state.tool !== 'select' || cad.isCommandActive()) {
    cad.cancelTool()
    event.preventDefault()
    event.stopPropagation()
  }
}

function onKeyDown(event: KeyboardEvent): void {
  if (event.key === 'Shift') cad.setSnapSuspended(true)
  const typing = isTypingTarget(event.target)
  const pdfNav =
    cad.state.pdfSelecting &&
    (event.key === 'f' ||
      event.key === 'F' ||
      event.code === 'KeyF' ||
      event.key === '+' ||
      event.key === '=' ||
      event.key === '-' ||
      event.key === '_' ||
      event.code === 'Equal' ||
      event.code === 'Minus')
  const action = matchShortcut({
    key: event.key,
    code: event.code,
    ctrlKey: event.ctrlKey,
    metaKey: event.metaKey,
    altKey: event.altKey,
    shiftKey: event.shiftKey,
    repeat: event.repeat,
    composing: event.isComposing || event.keyCode === 229,
    typing: typing && !pdfNav,
    commandActive: cad.isCommandActive(),
  })
  if (event.key === 'Enter' && cad.state.model && cad.state.tool === 'area' && !typing) {
    cad.finishModelArea()
    event.preventDefault()
    event.stopPropagation()
    return
  }
  if (!action) return
  if (action === 'escape') {
    handleEscape(event)
    return
  }
  if (showShortcuts.value || showAbout.value || cad.state.showSamples) {
    event.preventDefault()
    event.stopPropagation()
    return
  }
  event.preventDefault()
  event.stopPropagation()
  runShortcut(action)
}

function onKeyUp(event: KeyboardEvent): void {
  if (event.key === 'Shift') cad.setSnapSuspended(false)
}

function onPointerDown(event: PointerEvent): void {
  const target = event.target
  if (!(target instanceof Node)) return
  if (layerMenu.value && !layerMenu.value.contains(target)) cad.state.showLayerMenu = false
  if (snapMenu.value && !snapMenu.value.contains(target)) cad.state.showSnapMenu = false
}

const snapStatusText = computed(() => {
  if (!cad.state.snapEnabled || cad.state.snapSuspended) return t('snap.off')
  const kinds = cad.snapKindOrder
    .filter((kind) => cad.state.snapKinds[kind])
    .map((kind) => t(`snap.kinds.${kind}`))
    .join(' · ')
  return kinds ? t('snap.on', { kinds }) : t('snap.off')
})

function requestOpen(): void {
  if (isDesktopShell()) void cad.openNative()
  else if (isMobileShell()) void cad.openMobile()
  else fileInput.value?.click()
}

async function openRecentEntry(entry: (typeof cad.state.recent)[number]): Promise<void> {
  const opened = await cad.openRecent(entry)
  if (!opened) requestOpen()
}

async function openAbout(): Promise<void> {
  showAbout.value = true
  if (!about.value) about.value = await fetchAppInfo()
}

onMounted(async () => {
  window.addEventListener('keydown', onKeyDown, true)
  window.addEventListener('keyup', onKeyUp, true)
  window.addEventListener('pointerdown', onPointerDown, true)
  window.addEventListener('resize', onResize)
  scaleDraft.value = String(cad.state.scale)
  const query = window.matchMedia('(max-width: 900px)')
  const applyCompact = () => {
    compact.value = query.matches
    if (query.matches) {
      cad.state.showRecentPanel = false
      cad.state.showInspect = false
    }
    if (cad.state.showLayerMenu) placeLayerPop()
  }
  applyCompact()
  query.addEventListener('change', applyCompact)
  cad.attachModelHost(modelHost.value)
  cad.attachDrawingHost(drawingHost.value)
  if (host.value) await cad.mount(host.value)
  tickCube()
})

function onResize(): void {
  if (cad.state.showLayerMenu) placeLayerPop()
}

onBeforeUnmount(() => {
  window.removeEventListener('keydown', onKeyDown, true)
  window.removeEventListener('keyup', onKeyUp, true)
  window.removeEventListener('pointerdown', onPointerDown, true)
  window.removeEventListener('resize', onResize)
  cancelAnimationFrame(cubeFrame)
})

const hint = computed(() => {
  if (cad.state.pdfSelecting) return t('export.pdfHint')
  if (cad.state.model && cad.state.tool === 'area') return t('model.areaHint')
  if (cad.state.model && (cad.state.tool === 'distance' || cad.state.tool === 'angle' || cad.state.tool === 'point')) {
    return t('model.measureHint')
  }
  if (cad.state.drawing && (cad.state.tool === 'distance' || cad.state.tool === 'area' || cad.state.tool === 'angle')) {
    return t('drawing.measureHint')
  }
  return t(`measure.hints.${cad.state.tool}`)
})

function viewLabel(view: StandardViewId): string {
  return t(`model.views.${view}`)
}

let cubeFrame = 0
function tickCube(): void {
  if (cad.state.model) cad.refreshModelCube()
  cubeFrame = requestAnimationFrame(tickCube)
}

function chooseFiles(list: FileList | null): void {
  const file = list?.[0]
  if (file) void cad.openFile(file)
  if (fileInput.value) fileInput.value.value = ''
}

function onDrop(event: DragEvent): void {
  dragging.value = false
  chooseFiles(event.dataTransfer?.files ?? null)
}

function propLabel(row: PropertyRow): string {
  const key = `properties.${row.key}`
  const label = t(key)
  return label === key ? row.key : label
}

function propValue(row: PropertyRow): string {
  if (row.key === 'type') {
    const key = `entity.${row.value}`
    const label = t(key)
    return label === key ? row.value : label
  }
  if (row.key === 'closed') return t(`properties.${row.value}`)
  return row.value
}

function layoutLabel(name: string): string {
  if (name === 'Model' || name === '模型') return t('layouts.model')
  return name
}

function formatSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`
}

function commitScale(): void {
  const value = Number(scaleDraft.value)
  if (Number.isFinite(value) && value > 0) cad.setScale(value)
  scaleDraft.value = String(cad.state.scale)
}

function applyPreset(scale: number): void {
  scaleDraft.value = String(scale)
  cad.setScale(scale)
}

function coordText(): string {
  const cursor = cad.state.cursor
  if (!cursor) return '—'
  const digits = cad.state.precision
  return `${cursor.x.toFixed(digits)}, ${cursor.y.toFixed(digits)}`
}

function measureKind(row: MeasureRow): string {
  return t(`measure.${row.type}`)
}

function openedLabel(openedAt: number): string {
  return formatOpenedAt(openedAt)
}
</script>

<template>
  <div
    class="app"
    @dragenter.prevent="dragging = true"
    @dragover.prevent="dragging = true"
    @dragleave.prevent="dragging = false"
    @drop.prevent="onDrop"
  >
    <div class="tabbar" role="tablist" data-testid="tab-bar" :aria-label="t('tabs.close')">
      <div
        v-for="tab in cad.state.tabs"
        :key="tab.id"
        class="tab"
        role="tab"
        :aria-selected="tab.id === cad.state.activeTabId"
        :data-testid="`tab-${tab.id}`"
        @click="cad.activateTab(tab.id)"
      >
        <span class="tab-name">{{ tab.name }}</span>
        <button
          type="button"
          class="tab-close"
          :aria-label="t('tabs.close')"
          data-testid="close-tab"
          @click.stop="cad.closeTab(tab.id)"
        >
          ×
        </button>
      </div>
    </div>

    <header class="topbar">
      <div class="brand">
        <span class="mark" aria-hidden="true" />
        <div>
          <strong>{{ t('app.name') }}</strong>
          <small>{{ t('app.tagline') }}</small>
        </div>
      </div>

      <div class="tools">
        <button type="button" data-testid="open-file" :title="shortcutTitle('open')" @click="requestOpen()">
          {{ t('toolbar.open') }}
        </button>
        <button type="button" data-testid="open-samples" :title="shortcutTitle('samples')" @click="cad.state.showSamples = true">
          {{ t('toolbar.samples') }}
          <kbd>{{ buttonChord('samples') }}</kbd>
        </button>
        <button
          type="button"
          data-testid="open-recent"
          :title="shortcutTitle('recent')"
          :aria-expanded="cad.state.showRecentPanel"
          @click="cad.state.showRecentPanel = !cad.state.showRecentPanel"
        >
          {{ t('toolbar.recent') }}
          <kbd>{{ buttonChord('recent') }}</kbd>
        </button>
        <span class="sep" />
        <div ref="layerMenu" class="layer-menu">
          <button
            type="button"
            data-testid="layer-menu"
            :aria-expanded="cad.state.showLayerMenu"
            :disabled="!cad.state.hasDrawing || Boolean(cad.state.preview || cad.state.model)"
            @click.stop="cad.state.showLayerMenu = !cad.state.showLayerMenu"
          >
            {{ t('toolbar.layers') }}
          </button>
          <div
            v-if="cad.state.showLayerMenu"
            class="layer-pop layer-panel"
            data-testid="layer-pop"
            :style="layerPopStyle"
            @click.stop
          >
            <label class="layer-search">
              <span class="sr-only">{{ t('layers.search') }}</span>
              <input
                v-model="layerQuery"
                type="search"
                data-testid="layer-search"
                autocomplete="off"
                spellcheck="false"
                :placeholder="t('layers.search')"
                :aria-label="t('layers.search')"
              />
            </label>
            <div class="panel-head">
              <h2>{{ t('layers.title') }}</h2>
              <button type="button" class="text" data-testid="layer-show-all" @click="cad.showAllLayers()">
                {{ t('layers.showAll') }}
              </button>
              <button
                type="button"
                class="text"
                data-testid="layer-restore"
                :disabled="!cad.state.canRestoreLayers"
                @click="cad.restoreLayers()"
              >
                {{ t('layers.restore') }}
              </button>
            </div>
            <p v-if="cad.state.layers.length === 0" class="muted">{{ t('layers.empty') }}</p>
            <p v-else-if="visibleLayers.length === 0" class="muted">{{ t('layers.noMatch') }}</p>
            <ul v-else class="layer-list">
              <li v-for="layer in visibleLayers" :key="layer.name">
                <label>
                  <input
                    type="checkbox"
                    :data-testid="`layer-${layer.name}`"
                    :checked="layer.isOn"
                    @change="cad.toggleLayer(layer.name, ($event.target as HTMLInputElement).checked)"
                  />
                  <i :style="{ background: layer.cssColor }" />
                  <span class="name">{{ layer.name }}</span>
                </label>
                <span class="layer-actions">
                  <button
                    type="button"
                    :class="{ 'is-frozen': layer.isFrozen }"
                    :data-testid="`freeze-${layer.name}`"
                    :aria-pressed="layer.isFrozen"
                    :title="layer.isFrozen ? t('layers.thaw') : t('layers.freeze')"
                    @click="cad.setLayerFrozen(layer.name, !layer.isFrozen)"
                  >
                    {{ layer.isFrozen ? t('layers.thaw') : t('layers.freeze') }}
                  </button>
                  <button
                    type="button"
                    :data-testid="`isolate-${layer.name}`"
                    :title="t('layers.isolate')"
                    @click="cad.isolateLayer(layer.name)"
                  >
                    {{ t('layers.isolate') }}
                  </button>
                </span>
              </li>
            </ul>
          </div>
        </div>
        <span class="sep" />
        <div ref="snapMenu" class="layer-menu snap-controls">
          <button
            type="button"
            data-testid="snap-toggle"
            :class="{ on: cad.state.snapEnabled && !cad.state.snapSuspended }"
            :title="shortcutTitle('snap')"
            @click.stop="cad.toggleSnap()"
          >
            {{ t('toolbar.snap') }}
            <kbd>{{ buttonChord('snap') }}</kbd>
          </button>
          <button
            type="button"
            class="snap-more"
            data-testid="snap-menu"
            :aria-expanded="cad.state.showSnapMenu"
            :aria-label="t('toolbar.snap')"
            @click.stop="cad.state.showSnapMenu = !cad.state.showSnapMenu"
          >
            ▾
          </button>
          <div v-if="cad.state.showSnapMenu" class="layer-pop" data-testid="snap-pop" @click.stop>
            <div class="panel-head">
              <h2>{{ t('toolbar.snap') }}</h2>
              <button type="button" class="text" @click="cad.toggleSnap()">
                {{ cad.state.snapEnabled ? t('snap.disable') : t('snap.enable') }}
              </button>
            </div>
            <ul class="layer-list">
              <li v-for="kind in cad.snapKindOrder" :key="kind">
                <label>
                  <input
                    type="checkbox"
                    :data-testid="`snap-${kind}`"
                    :checked="cad.state.snapKinds[kind]"
                    @change="cad.setSnapKind(kind, ($event.target as HTMLInputElement).checked)"
                  />
                  <span>{{ t(`snap.kinds.${kind}`) }}</span>
                </label>
              </li>
            </ul>
          </div>
        </div>
        <span class="sep" />
        <button
          type="button"
          data-testid="tool-pan"
          :class="{ on: cad.state.tool === 'pan' }"
          :title="shortcutTitle('pan')"
          @click="cad.runTool('pan')"
        >
          {{ t('toolbar.pan') }}
          <kbd>{{ buttonChord('pan') }}</kbd>
        </button>
        <button type="button" data-testid="zoom-out" :title="shortcutTitle('zoom-out')" @click="cad.zoomBy(1 / 1.25)">
          {{ t('toolbar.zoomOut') }}
          <kbd>{{ buttonChord('zoom-out') }}</kbd>
        </button>
        <button type="button" data-testid="zoom-in" :title="shortcutTitle('zoom-in')" @click="cad.zoomBy(1.25)">
          {{ t('toolbar.zoomIn') }}
          <kbd>{{ buttonChord('zoom-in') }}</kbd>
        </button>
        <button type="button" data-testid="zoom-extents" :title="shortcutTitle('zoom-extents')" @click="cad.zoomExtents()">
          {{ t('toolbar.zoomExtents') }}
          <kbd>{{ buttonChord('zoom-extents') }}</kbd>
        </button>
        <span class="sep" />
        <button
          type="button"
          data-testid="tool-distance"
          :class="{ on: cad.state.tool === 'distance' }"
          :title="shortcutTitle('distance')"
          @click="cad.runTool('distance')"
        >
          {{ t('toolbar.distance') }}
          <kbd>{{ buttonChord('distance') }}</kbd>
        </button>
        <button
          type="button"
          data-testid="tool-area"
          :class="{ on: cad.state.tool === 'area' }"
          :title="shortcutTitle('area')"
          @click="cad.runTool('area')"
        >
          {{ t('toolbar.area') }}
          <kbd>{{ buttonChord('area') }}</kbd>
        </button>
        <button
          type="button"
          data-testid="tool-angle"
          :class="{ on: cad.state.tool === 'angle' }"
          :title="shortcutTitle('angle')"
          @click="cad.runTool('angle')"
        >
          {{ t('toolbar.angle') }}
          <kbd>{{ buttonChord('angle') }}</kbd>
        </button>
        <button
          type="button"
          data-testid="tool-arc"
          :class="{ on: cad.state.tool === 'arc' }"
          :title="shortcutTitle('arc')"
          @click="cad.runTool('arc')"
        >
          {{ t('toolbar.arc') }}
          <kbd>{{ buttonChord('arc') }}</kbd>
        </button>
        <button
          type="button"
          data-testid="tool-point"
          :class="{ on: cad.state.tool === 'point' }"
          :title="shortcutTitle('point')"
          @click="cad.runTool('point')"
        >
          {{ t('toolbar.point') }}
          <kbd>{{ buttonChord('point') }}</kbd>
        </button>
        <button type="button" data-testid="clear-measures" :title="shortcutTitle('clear')" @click="cad.clearMeasurements()">
          {{ t('toolbar.clear') }}
        </button>
        <span class="sep" />
        <button type="button" data-testid="export-png" :title="shortcutTitle('png')" @click="cad.exportPng()">
          {{ t('toolbar.png') }}
        </button>
        <button
          type="button"
          data-testid="export-pdf"
          :class="{ on: cad.state.pdfSelecting }"
          :title="shortcutTitle('pdf')"
          @click="cad.exportPdf()"
        >
          {{ t('toolbar.pdf') }}
        </button>
        <label class="pdf-opt">
          {{ t('export.paper') }}
          <select
            data-testid="pdf-paper"
            :value="cad.state.pdfPaper"
            @change="cad.setPdfPaper(($event.target as HTMLSelectElement).value as 'a4' | 'a3' | 'a0')"
          >
            <option value="a4">A4</option>
            <option value="a3">A3</option>
            <option value="a0">A0</option>
          </select>
        </label>
        <label class="pdf-opt">
          {{ t('export.scale') }}
          <select
            data-testid="pdf-scale"
            :value="cad.state.pdfScale"
            @change="cad.setPdfScale(($event.target as HTMLSelectElement).value as 'fit' | '1:1' | '1:50' | '1:100')"
          >
            <option value="fit">{{ t('export.fit') }}</option>
            <option value="1:1">1:1</option>
            <option value="1:50">1:50</option>
            <option value="1:100">1:100</option>
          </select>
        </label>
      </div>

      <div class="locale">
        <button type="button" data-testid="open-shortcuts" @click="showShortcuts = true">{{ t('toolbar.shortcuts') }}</button>
        <button type="button" data-testid="about" @click="openAbout()">{{ t('toolbar.about') }}</button>
        <button type="button" :class="{ on: locale === 'zh-CN' }" @click="cad.setViewerLocale('zh-CN')">中文</button>
        <button type="button" :class="{ on: locale === 'en' }" @click="cad.setViewerLocale('en')">EN</button>
      </div>
    </header>

    <div class="workspace">
      <button
        v-if="compact && cad.state.showRecentPanel"
        type="button"
        class="drawer-backdrop"
        data-testid="recent-backdrop"
        :aria-label="t('recent.collapse')"
        @click="cad.state.showRecentPanel = false"
      />
      <aside
        class="panel recent"
        :class="{ open: cad.state.showRecentPanel, collapsed: !cad.state.showRecentPanel }"
        data-testid="recent-panel"
      >
        <div class="panel-head">
          <h2>{{ t('recent.title') }}</h2>
          <button
            type="button"
            class="text"
            data-testid="recent-collapse"
            @click="cad.state.showRecentPanel = false"
          >
            {{ t('recent.collapse') }}
          </button>
        </div>
        <p v-if="cad.state.recent.length === 0" class="muted">{{ t('recent.empty') }}</p>
        <ul v-else class="recent-list" data-testid="recent-list">
          <li v-for="entry in cad.state.recent" :key="entry.id" class="recent-row">
            <button
              type="button"
              data-testid="recent-item"
              @click="openRecentEntry(entry)"
            >
              {{ entry.name }}
              <small>{{ openedLabel(entry.openedAt) }} · {{ formatSize(entry.size) }}</small>
            </button>
            <button type="button" class="text" :aria-label="t('recent.remove')" @click="cad.removeRecent(entry.id)">
              {{ t('recent.remove') }}
            </button>
          </li>
        </ul>
      </aside>

      <section
        class="stage"
        data-testid="stage"
        :data-view-ready="cad.state.viewReady ? 'true' : 'false'"
      >
        <div ref="host" class="host" data-testid="viewer-host" :class="{ hidden: Boolean(cad.state.preview || cad.state.model || cad.state.drawing) }" />
        <div
          v-show="cad.state.model"
          class="preview-stage"
          data-testid="native-model"
        >
          <p class="preview-banner" data-testid="model-banner">{{ cad.state.model?.banner }}</p>
          <div class="model-toolbar" data-testid="model-toolbar">
            <button
              v-for="view in STANDARD_VIEW_ORDER"
              :key="view"
              type="button"
              :data-testid="`view-${view}`"
              @click="cad.setStandardView(view)"
            >
              {{ viewLabel(view) }}
            </button>
            <button
              v-if="cad.state.scheduleRows.length > 0 || cad.state.scheduleNote"
              type="button"
              data-testid="revit-plan"
              @click="cad.showRevitPlan(-1)"
            >
              {{ t('revit.plan') }}
            </button>
            <button
              v-if="cad.state.scheduleRows.length > 0 || cad.state.scheduleNote"
              type="button"
              data-testid="revit-schedule"
              :class="{ on: cad.state.showSchedule }"
              @click="cad.toggleSchedule()"
            >
              {{ t('revit.schedule') }}
            </button>
            <button
              type="button"
              data-testid="model-wireframe"
              :class="{ on: cad.state.model?.wireframe }"
              @click="cad.setModelWireframe(!cad.state.model?.wireframe)"
            >
              {{ t('model.wireframe') }}
            </button>
            <button
              type="button"
              data-testid="model-section"
              :class="{ on: cad.state.model?.sectionOn }"
              @click="cad.setModelSection(!cad.state.model?.sectionOn)"
            >
              {{ t('model.section') }}
            </button>
            <label v-if="cad.state.model?.sectionOn" class="section-controls">
              <select
                data-testid="section-axis"
                :value="cad.state.model.sectionAxis"
                @change="cad.setModelSection(true, ($event.target as HTMLSelectElement).value as 'x' | 'y' | 'z')"
              >
                <option value="x">X</option>
                <option value="y">Y</option>
                <option value="z">Z</option>
              </select>
              <input
                data-testid="section-slider"
                type="range"
                min="0"
                max="1"
                step="0.01"
                :value="cad.state.model.sectionT"
                @input="cad.setModelSection(true, cad.state.model.sectionAxis, Number(($event.target as HTMLInputElement).value))"
              />
              <button type="button" data-testid="section-off" @click="cad.setModelSection(false)">
                {{ t('model.sectionOff') }}
              </button>
            </label>
            <button
              v-if="cad.state.tool === 'area' && (cad.state.model?.areaPointCount ?? 0) >= 3"
              type="button"
              data-testid="finish-area"
              @click="cad.finishModelArea()"
            >
              {{ t('model.finishArea') }}
            </button>
            <div class="layer-menu">
              <button
                type="button"
                data-testid="model-groups"
                :aria-expanded="cad.state.showModelGroupMenu"
                @click.stop="cad.state.showModelGroupMenu = !cad.state.showModelGroupMenu"
              >
                {{ t('model.groups') }}
              </button>
              <div
                v-if="cad.state.showModelGroupMenu"
                class="layer-pop layer-panel model-group-pop"
                data-testid="model-group-pop"
                @click.stop
              >
                <p v-if="!cad.state.model?.canSplitParts" class="muted" data-testid="model-no-parts">
                  {{ cad.state.model?.partNote }}
                </p>
                <template v-else>
                  <label class="layer-search">
                    <span class="sr-only">{{ t('model.groupSearch') }}</span>
                    <input
                      v-model="cad.state.modelGroupQuery"
                      type="search"
                      data-testid="model-group-search"
                      :placeholder="t('model.groupSearch')"
                    />
                  </label>
                  <div class="panel-head">
                    <h2>{{ t('model.groups') }}</h2>
                    <button type="button" class="text" data-testid="model-group-show-all" @click="cad.showAllModelGroups()">
                      {{ t('layers.showAll') }}
                    </button>
                    <button type="button" class="text" data-testid="model-group-restore" @click="cad.restoreModelGroups()">
                      {{ t('layers.restore') }}
                    </button>
                  </div>
                  <div v-for="kind in modelGroupKinds" :key="kind">
                    <h3 class="group-kind">{{ t(`model.groupKinds.${kind}`) }}</h3>
                    <ul class="layer-list">
                      <li v-for="group in visibleModelGroups.filter((item) => item.kind === kind)" :key="group.id">
                        <label>
                          <input
                            type="checkbox"
                            :data-testid="`model-group-${group.id}`"
                            :checked="cad.modelGroupOn(group.id)"
                            @change="cad.toggleModelGroup(group.id, ($event.target as HTMLInputElement).checked)"
                          />
                          <span class="name">{{ group.name }}</span>
                        </label>
                        <span class="layer-actions">
                          <button
                            type="button"
                            :data-testid="`isolate-${group.id}`"
                            @click="cad.isolateModelGroup(group.id)"
                          >
                            {{ t('layers.isolate') }}
                          </button>
                        </span>
                      </li>
                    </ul>
                  </div>
                </template>
              </div>
            </div>
          </div>
          <div v-if="cad.state.planSvg || cad.state.planNote" class="plan-sheet" data-testid="revit-plan-view">
            <div class="plan-bar">
              <button type="button" data-testid="plan-all" :class="{ on: cad.state.planStorey < 0 }" @click="cad.showRevitPlan(-1)">
                {{ t('revit.allStoreys') }}
              </button>
              <button
                v-for="(storey, index) in cad.state.model?.storeys ?? []"
                :key="storey"
                type="button"
                :data-testid="`plan-storey-${index}`"
                :class="{ on: cad.state.planStorey === index }"
                @click="cad.showRevitPlan(index)"
              >
                {{ storey }}
              </button>
              <button type="button" data-testid="plan-close" @click="cad.closeRevitPlan()">{{ t('revit.closePlan') }}</button>
            </div>
            <p v-if="cad.state.planNote" class="muted" data-testid="plan-note">{{ cad.state.planNote }}</p>
            <div v-else class="plan-svg" data-testid="plan-svg" v-html="cad.state.planSvg" />
          </div>
          <div v-if="cad.state.showSchedule" class="schedule-sheet" data-testid="revit-schedule-view">
            <div class="plan-bar">
              <strong>{{ t('revit.schedule') }}</strong>
              <button type="button" data-testid="schedule-csv" :disabled="cad.state.scheduleRows.length === 0" @click="cad.exportScheduleCsv()">
                {{ t('revit.exportSchedule') }}
              </button>
            </div>
            <p v-if="cad.state.scheduleNote" class="muted">{{ cad.state.scheduleNote }}</p>
            <table v-else>
              <thead>
                <tr><th>{{ t('properties.elementName') }}</th><th>{{ t('properties.category') }}</th><th>{{ t('properties.storey') }}</th></tr>
              </thead>
              <tbody>
                <tr v-for="row in cad.state.scheduleRows" :key="row.entityIndex">
                  <td>{{ row.name }}</td><td>{{ row.category }}</td><td>{{ row.storey }}</td>
                </tr>
              </tbody>
            </table>
          </div>
          <div ref="modelHost" class="model-canvas" data-testid="model-canvas-host">
            <div class="view-cube" data-testid="view-cube" :style="{ transform: cad.state.model?.cubeCss }">
              <button type="button" class="cube-face front" data-testid="cube-front" @click="cad.setStandardView('front')">{{ t('model.views.front') }}</button>
              <button type="button" class="cube-face back" data-testid="cube-back" @click="cad.setStandardView('back')">{{ t('model.views.back') }}</button>
              <button type="button" class="cube-face left" data-testid="cube-left" @click="cad.setStandardView('left')">{{ t('model.views.left') }}</button>
              <button type="button" class="cube-face right" data-testid="cube-right" @click="cad.setStandardView('right')">{{ t('model.views.right') }}</button>
              <button type="button" class="cube-face top" data-testid="cube-top" @click="cad.setStandardView('top')">{{ t('model.views.top') }}</button>
              <button type="button" class="cube-face bottom" data-testid="cube-bottom" @click="cad.setStandardView('bottom')">{{ t('model.views.bottom') }}</button>
            </div>
          </div>
        </div>
        <div
          v-show="cad.state.drawing"
          class="preview-stage"
          data-testid="native-drawing"
        >
          <p class="preview-banner" data-testid="drawing-banner">{{ cad.state.drawing?.banner }}</p>
          <div ref="drawingHost" class="model-canvas" data-testid="drawing-canvas-host" />
        </div>
        <div
          v-if="cad.state.preview"
          class="preview-stage"
          data-testid="native-preview"
          @wheel="onPreviewWheel"
          @pointerdown="onPreviewPointerDown"
          @pointermove="onPreviewPointerMove"
          @pointerup="onPreviewPointerUp"
          @pointercancel="onPreviewPointerUp"
          @auxclick="onPreviewAuxClick"
        >
          <p class="preview-banner" data-testid="preview-banner">{{ cad.state.preview.banner }}</p>
          <div class="preview-canvas">
            <img
              v-if="cad.state.preview.url"
              data-testid="preview-image"
              :src="cad.state.preview.url"
              :alt="t('preview.imageAlt')"
              :style="{ transform: `translate(${previewOffset.x}px, ${previewOffset.y}px) scale(${previewScale})` }"
              draggable="false"
            />
            <p v-else class="muted" data-testid="preview-missing">{{ t('preview.missing') }}</p>
          </div>
        </div>
        <div v-if="!cad.state.hasDrawing && !cad.state.preview && !cad.state.model && !cad.state.drawing && !cad.state.opening" class="empty">
          <h1>{{ t('empty.title') }}</h1>
          <p>{{ t('empty.body') }}</p>
          <div class="empty-actions">
            <button type="button" class="primary" @click="requestOpen()">{{ t('empty.open') }}</button>
            <button type="button" @click="cad.state.showSamples = true">{{ t('empty.samples') }}</button>
          </div>
        </div>
        <div v-if="cad.state.opening" class="scrim">
          <p>{{ t('status.opening', { name: cad.state.fileName || '…' }) }}</p>
          <div class="bar"><span :style="{ width: `${Math.max(cad.state.progress, 8)}%` }" /></div>
        </div>
        <div v-if="cad.state.layouts.length" class="layouts" data-testid="layouts">
          <button
            v-for="layout in cad.state.layouts"
            :key="layout.btrId"
            type="button"
            :class="{ on: layout.btrId === cad.state.activeLayoutId }"
            @click="cad.activateLayout(layout.btrId)"
          >
            {{ layoutLabel(layout.name) }}
          </button>
        </div>
      </section>

      <aside class="panel inspect" :class="{ open: cad.state.showInspect }">
        <section>
          <h2>{{ t('properties.title') }}</h2>
          <p v-if="cad.state.properties.length === 0" class="muted">
            {{ cad.state.preview ? t('preview.missing') : t('properties.empty') }}
          </p>
          <p v-else-if="cad.state.selectionCount > 1" class="muted">
            {{ t('properties.multiple', { count: cad.state.selectionCount }) }}
          </p>
          <div v-if="cad.state.partRows.length" data-testid="part-list">
            <h3>{{ t('revit.parts') }}</h3>
            <button type="button" data-testid="parts-csv" @click="cad.exportPartListCsv()">{{ t('revit.exportParts') }}</button>
            <ul>
              <li v-for="row in cad.state.partRows" :key="row.name">{{ row.name }} × {{ row.count }}</li>
            </ul>
          </div>
          <dl v-if="cad.state.properties.length" data-testid="properties">
            <template v-for="row in cad.state.properties" :key="row.key + row.value">
              <dt>{{ propLabel(row) }}</dt>
              <dd>{{ propValue(row) }}</dd>
            </template>
          </dl>
        </section>
        <section>
          <h2>{{ t('measure.title') }}</h2>
          <div class="unit-row">
            <label>
              {{ t('units.label') }}
              <select :value="cad.state.unit" @change="cad.setUnit(Number(($event.target as HTMLSelectElement).value))">
                <option :value="-1">{{ t('units.follow') }}</option>
                <option :value="4">{{ t('units.mm') }}</option>
                <option :value="5">{{ t('units.cm') }}</option>
                <option :value="6">{{ t('units.m') }}</option>
                <option :value="1">{{ t('units.in') }}</option>
                <option :value="2">{{ t('units.ft') }}</option>
              </select>
            </label>
            <label>
              {{ t('units.precision') }}
              <select
                :value="cad.state.precision"
                @change="cad.setPrecision(Number(($event.target as HTMLSelectElement).value))"
              >
                <option v-for="n in 5" :key="n" :value="n - 1">{{ n - 1 }}</option>
              </select>
            </label>
          </div>
          <div class="scale-row">
            <span>{{ t('units.scale') }}</span>
            <button v-for="preset in [1, 10, 50, 100, 200]" :key="preset" type="button" :class="{ on: cad.state.scale === preset }" @click="applyPreset(preset)">
              1:{{ preset }}
            </button>
            <input v-model="scaleDraft" data-testid="scale-input" inputmode="decimal" @change="commitScale" />
          </div>
          <p class="muted scale-hint">{{ t('units.scaleHint') }}</p>
          <div class="measure-export">
            <button
              type="button"
              data-testid="export-csv"
              :disabled="cad.state.measurements.length === 0"
              @click="cad.exportMeasurementsCsv()"
            >
              {{ t('measure.exportCsv') }}
            </button>
          </div>
          <p v-if="cad.state.measurements.length === 0" class="muted">
            {{ cad.state.preview ? t('preview.cannotMeasure') : t('measure.empty') }}
          </p>
          <ul v-else class="measures" data-testid="measure-list">
            <li v-for="row in cad.state.measurements" :key="row.id">
              <div>
                <strong>{{ measureKind(row) }}</strong>
                <b>{{ row.scaled }}</b>
                <small v-if="cad.state.scale !== 1 && row.type !== 'angle' && row.type !== 'point'">
                  {{ t('measure.drawing') }} {{ row.drawing }}
                </small>
              </div>
              <div class="row-actions">
                <button type="button" @click="cad.copyMeasurement(row)">
                  {{ cad.state.copiedId === row.id ? t('measure.copied') : t('measure.copy') }}
                </button>
                <button type="button" @click="cad.deleteMeasurement(row.id)">{{ t('measure.remove') }}</button>
              </div>
            </li>
          </ul>
        </section>
      </aside>
    </div>

    <footer class="statusbar">
      <span data-testid="file-name">{{ cad.state.fileName || t('status.noFile') }}</span>
      <span class="hint-inline">{{ hint }}</span>
      <span>{{ t('status.coords') }} {{ coordText() }}</span>
      <span class="snap" data-testid="snap-status">{{ snapStatusText }}</span>
      <span class="mobile-toggles">
        <button type="button" data-testid="recent-drawer" @click="cad.state.showRecentPanel = !cad.state.showRecentPanel">
          {{ t('toolbar.recent') }}
        </button>
        <button type="button" @click="cad.state.showInspect = !cad.state.showInspect">{{ t('toolbar.inspect') }}</button>
      </span>
    </footer>

    <input
      ref="fileInput"
      class="sr-only"
      data-testid="file-input"
      type="file"
      :accept="fileAccept"
      @change="chooseFiles(($event.target as HTMLInputElement).files)"
    />

    <div v-if="dragging" class="dropmask">{{ t('empty.title') }}</div>

    <div v-if="cad.state.showSamples" class="modal" @click.self="cad.state.showSamples = false">
      <div class="sheet" role="dialog">
        <h2>{{ t('samples.title') }}</h2>
        <button
          v-for="sample in SAMPLE_FILES"
          :key="sample.id"
          type="button"
          :data-testid="`sample-${sample.id}`"
          @click="cad.openSample(sample.file)"
        >
          {{ t(sample.label) }}
        </button>
        <button type="button" class="text" @click="cad.state.showSamples = false">{{ t('common.close') }}</button>
      </div>
    </div>

    <div v-if="showShortcuts" class="modal" @click.self="showShortcuts = false">
      <div class="sheet shortcuts-sheet" role="dialog" aria-modal="true" data-testid="shortcuts-dialog" :aria-label="t('shortcuts.title')">
        <h2>{{ t('shortcuts.title') }}</h2>
        <ul class="shortcut-list">
          <li v-for="hint in SHORTCUT_HINTS" :key="hint.labelKey">
            <kbd>{{ formatChord(hint.keys, macShortcuts) }}</kbd>
            <span>{{ t(hint.labelKey) }}</span>
          </li>
        </ul>
        <p class="muted">{{ t('shortcuts.typing') }}</p>
        <button type="button" class="text" @click="showShortcuts = false">{{ t('common.close') }}</button>
      </div>
    </div>

    <div v-if="showAbout" class="modal" @click.self="showAbout = false">
      <div class="sheet" role="dialog" data-testid="about-dialog">
        <h2>{{ about?.name || t('app.name') }}</h2>
        <p>{{ t('about.version', { version: about?.version || appVersion }) }}</p>
        <p>{{ about?.notice || t('about.notice') }}</p>
        <p class="muted">{{ t('about.license', { license: about?.license || 'GPL-3.0-only' }) }}</p>
        <button type="button" class="text" @click="showAbout = false">{{ t('common.close') }}</button>
      </div>
    </div>

    <div v-if="cad.state.error || cad.state.notice" class="toast" role="status">
      <span>{{ cad.state.error || cad.state.notice }}</span>
      <button type="button" @click="cad.dismissError()">×</button>
    </div>
  </div>
</template>
