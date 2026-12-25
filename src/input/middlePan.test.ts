import { describe, expect, it, vi } from 'vitest'
import {
  applyMiddleButtonPan,
  installMiddlePanGuard,
  isMiddleButton,
  keepMiddleButtonPan,
  MOUSE_PAN,
  preventMiddleAutoscroll,
  type CameraControlsLike,
  type LayoutViewLike,
} from './middlePan'

function fakeEvent(button: number, cancelable = true) {
  return {
    button,
    cancelable,
    preventDefault: vi.fn(),
  }
}

describe('middle button pan', () => {
  it('treats button 1 as the middle button', () => {
    expect(isMiddleButton({ button: 1 })).toBe(true)
    expect(isMiddleButton({ button: 0 })).toBe(false)
    expect(isMiddleButton({ button: 2 })).toBe(false)
  })

  it('prevents the browser default only for a cancelable middle-button event', () => {
    const middle = fakeEvent(1)
    expect(preventMiddleAutoscroll(middle)).toBe(true)
    expect(middle.preventDefault).toHaveBeenCalledOnce()

    const left = fakeEvent(0)
    expect(preventMiddleAutoscroll(left)).toBe(false)
    expect(left.preventDefault).not.toHaveBeenCalled()

    const locked = fakeEvent(1, false)
    expect(preventMiddleAutoscroll(locked)).toBe(false)
    expect(locked.preventDefault).not.toHaveBeenCalled()
  })

  it('maps the middle mouse button to pan without dropping the left-button mapping', () => {
    const controls: CameraControlsLike = {
      mouseButtons: { LEFT: MOUSE_PAN },
      update: vi.fn(),
    }
    expect(applyMiddleButtonPan(controls)).toBe(true)
    expect(controls.mouseButtons).toEqual({ LEFT: MOUSE_PAN, MIDDLE: MOUSE_PAN })
    expect(controls.update).toHaveBeenCalledOnce()
    expect(applyMiddleButtonPan(controls)).toBe(false)
  })

  it('restores middle-button pan after the pan tool remaps mouse buttons', () => {
    const controls: CameraControlsLike = {
      mouseButtons: { MIDDLE: MOUSE_PAN },
      update: vi.fn(),
    }
    class FakeLayout implements LayoutViewLike {
      _cameraControls = controls
      _mode = 0
      get mode() {
        return this._mode
      }
      set mode(value: number) {
        this._mode = value
        controls.mouseButtons = value === 1 ? { LEFT: MOUSE_PAN } : { MIDDLE: MOUSE_PAN }
        controls.update()
      }
    }
    const layout = new FakeLayout()

    keepMiddleButtonPan({ activeLayoutView: layout })
    layout.mode = 1
    expect(layout.mode).toBe(1)
    expect(controls.mouseButtons.LEFT).toBe(MOUSE_PAN)
    expect(controls.mouseButtons.MIDDLE).toBe(MOUSE_PAN)
  })

  it('installs a capture guard that stops middle-button autoscroll', () => {
    const target = new EventTarget() as unknown as HTMLElement
    const beforePan = vi.fn()
    const stop = installMiddlePanGuard(target, beforePan)

    const middle = new Event('pointerdown', { cancelable: true }) as PointerEvent
    Object.defineProperty(middle, 'button', { value: 1 })
    target.dispatchEvent(middle)
    expect(middle.defaultPrevented).toBe(true)
    expect(beforePan).toHaveBeenCalledOnce()

    const left = new Event('pointerdown', { cancelable: true }) as PointerEvent
    Object.defineProperty(left, 'button', { value: 0 })
    target.dispatchEvent(left)
    expect(left.defaultPrevented).toBe(false)
    expect(beforePan).toHaveBeenCalledOnce()

    stop()
    const after = new Event('mousedown', { cancelable: true }) as MouseEvent
    Object.defineProperty(after, 'button', { value: 1 })
    target.dispatchEvent(after)
    expect(after.defaultPrevented).toBe(false)
  })
})
