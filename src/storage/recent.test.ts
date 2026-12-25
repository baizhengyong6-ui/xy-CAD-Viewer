import 'fake-indexeddb/auto'
import { afterEach, describe, expect, it } from 'vitest'
import {
  canStoreRecentBlob,
  cloneDrawingBytes,
  forgetRecent,
  listRecent,
  loadRecent,
  MAX_RECENT_BLOB_BYTES,
  rememberFile,
  rememberOpenedFile,
  storedBytesToArrayBuffer,
} from './recent'
import { planRecentOpen } from './recentOpen'

function bytes(text: string): ArrayBuffer {
  return new TextEncoder().encode(text).buffer
}

afterEach(async () => {
  const rows = await listRecent()
  for (const row of rows) await forgetRecent(row.id)
})

describe('recent drawing cache', () => {
  it('copies bytes so a later worker transfer cannot empty the cache', async () => {
    const original = bytes('DWG-BYTES')
    const copy = cloneDrawingBytes(original)
    expect(copy).not.toBeNull()
    const channel = new MessageChannel()
    channel.port1.postMessage(original, [original])
    expect(original.byteLength).toBe(0)
    expect(copy?.byteLength).toBe(9)

    await rememberFile('plan.dwg', copy!)
    const [entry] = await listRecent()
    expect(entry?.stored).toBe(true)
    expect(entry?.size).toBe(9)
    const loaded = await loadRecent(entry!.id)
    expect(loaded?.byteLength).toBe(9)
    expect(new TextDecoder().decode(loaded!)).toBe('DWG-BYTES')
  })

  it('does not record a detached buffer as a cached file', async () => {
    const detached = bytes('GONE')
    const channel = new MessageChannel()
    channel.port1.postMessage(detached, [detached])
    expect(detached.byteLength).toBe(0)

    await rememberFile('plan.dwg', detached)
    expect(await listRecent()).toEqual([])
  })

  it('caches a 32 MB Revit project that used to exceed the old 30 MB limit', async () => {
    const data = new ArrayBuffer(32 * 1024 * 1024)
    await rememberOpenedFile({
      name: 'tower.rvt',
      size: data.byteLength,
      data,
    })
    const [entry] = await listRecent()
    expect(entry).toMatchObject({ name: 'tower.rvt', stored: true, size: data.byteLength })
    expect((await loadRecent(entry!.id))?.byteLength).toBe(data.byteLength)
    expect(canStoreRecentBlob(32 * 1024 * 1024)).toBe(true)
  })

  it('keeps a desktop path even when the drawing is too large to cache', async () => {
    await rememberOpenedFile({
      name: 'site.dwg',
      size: MAX_RECENT_BLOB_BYTES + 1,
      data: null,
      path: '/drawings/site.dwg',
    })
    const [entry] = await listRecent()
    expect(entry).toMatchObject({
      name: 'site.dwg',
      size: MAX_RECENT_BLOB_BYTES + 1,
      stored: false,
      path: '/drawings/site.dwg',
    })
    expect(await loadRecent(entry!.id)).toBeNull()
    expect(planRecentOpen(entry!, true)).toEqual({ kind: 'path', path: '/drawings/site.dwg' })
  })

  it('asks the user to pick the file again when neither path nor cache is usable', () => {
    expect(
      planRecentOpen(
        { id: 'plan.dwg:0', name: 'plan.dwg', size: 0, openedAt: 1, stored: true },
        false,
      ),
    ).toEqual({ kind: 'reselect' })
    expect(
      planRecentOpen(
        { id: 'plan.dwg:12', name: 'plan.dwg', size: 12, openedAt: 1, stored: false },
        false,
      ),
    ).toEqual({ kind: 'reselect' })
  })

  it('reads ArrayBuffer, typed arrays, and blobs back as drawing bytes', async () => {
    const raw = bytes('DXF')
    expect(await storedBytesToArrayBuffer(raw)).toBe(raw)
    const view = new Uint8Array(raw)
    const fromView = await storedBytesToArrayBuffer(view)
    expect(new TextDecoder().decode(fromView!)).toBe('DXF')
    const fromBlob = await storedBytesToArrayBuffer(new Blob([raw]))
    expect(new TextDecoder().decode(fromBlob!)).toBe('DXF')
    expect(await storedBytesToArrayBuffer(new ArrayBuffer(0))).toBeNull()
    expect(canStoreRecentBlob(0)).toBe(false)
  })
})
