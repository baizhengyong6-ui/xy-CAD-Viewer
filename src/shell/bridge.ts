export interface WorldPoint {
  x: number
  y: number
}

export interface MeasurementDrawStyleSnapshot {
  source: string
  styleName: string
  color: { r: number; g: number; b: number }
  textHeight: number
  arrowSize: number
}

export interface LantuBridge {
  /** Shells (Tauri, Capacitor, ArkWeb) push a local file without a browser picker. */
  openCadFile(name: string, data: ArrayBuffer, path?: string): Promise<boolean>
  worldToClient(x: number, y: number): WorldPoint | null
  modelToClient?(x: number, y: number, z: number): WorldPoint | null
  modelSampleVertex?: () => { x: number; y: number; z: number } | null
  measurementDrawStyle?: () => MeasurementDrawStyleSnapshot
}

export interface HarmonyHost {
  pick(): void
  share(name: string, mime: string, dataBase64: string): void
}

declare global {
  interface Window {
    openCadFile: LantuBridge['openCadFile']
    lantu: LantuBridge
    XinyaoHarmony?: HarmonyHost
    __xinyaoOpenInbox?: (id: string, name: string) => void
  }
}

export function installBridge(bridge: LantuBridge): void {
  window.openCadFile = (name, data, path) => bridge.openCadFile(name, data, path)
  window.lantu = bridge
}
