/** Middle-button drag pans the drawing. Keep this mapping even when the pan tool remaps the left button. */

export const MIDDLE_BUTTON = 1
/** Same value as THREE.MOUSE.PAN. The app tsconfig does not include three's types. */
export const MOUSE_PAN = 2

export interface CameraControlsLike {
  mouseButtons: {
    LEFT?: number
    MIDDLE?: number
    RIGHT?: number
  }
  update(): void
}

export interface LayoutViewLike {
  mode?: number
  _cameraControls?: CameraControlsLike
}

export interface MiddlePanView {
  activeLayoutView?: unknown
}

const wrappedLayouts = new WeakSet<object>()

export function isMiddleButton(event: { button: number }): boolean {
  return event.button === MIDDLE_BUTTON
}

export function preventMiddleAutoscroll(event: {
  button: number
  cancelable: boolean
  preventDefault(): void
}): boolean {
  if (!isMiddleButton(event) || !event.cancelable) return false
  event.preventDefault()
  return true
}

export function applyMiddleButtonPan(controls: CameraControlsLike | null | undefined): boolean {
  if (!controls) return false
  if (controls.mouseButtons.MIDDLE === MOUSE_PAN) return false
  controls.mouseButtons = { ...controls.mouseButtons, MIDDLE: MOUSE_PAN }
  controls.update()
  return true
}

function wrapLayoutMode(layout: LayoutViewLike): void {
  if (wrappedLayouts.has(layout)) return
  wrappedLayouts.add(layout)
  const proto = Object.getPrototypeOf(layout) as object | null
  const desc = proto ? Object.getOwnPropertyDescriptor(proto, 'mode') : undefined
  if (!desc?.get || !desc.set) return
  Object.defineProperty(layout, 'mode', {
    configurable: true,
    enumerable: desc.enumerable ?? false,
    get() {
      return desc.get!.call(this)
    },
    set(value: number) {
      desc.set!.call(this, value)
      applyMiddleButtonPan(this._cameraControls)
    },
  })
}

export function keepMiddleButtonPan(view: MiddlePanView | null | undefined): void {
  const layout = view?.activeLayoutView as LayoutViewLike | null | undefined
  if (!layout) return
  wrapLayoutMode(layout)
  applyMiddleButtonPan(layout._cameraControls)
}

export function installMiddlePanGuard(
  target: HTMLElement,
  beforePan?: () => void,
): () => void {
  const onPointer = (event: PointerEvent | MouseEvent) => {
    if (!preventMiddleAutoscroll(event)) return
    beforePan?.()
  }
  const options: AddEventListenerOptions = { capture: true }
  target.addEventListener('pointerdown', onPointer, options)
  target.addEventListener('mousedown', onPointer, options)
  target.addEventListener('auxclick', onPointer, options)
  return () => {
    target.removeEventListener('pointerdown', onPointer, options)
    target.removeEventListener('mousedown', onPointer, options)
    target.removeEventListener('auxclick', onPointer, options)
  }
}
