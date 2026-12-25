export interface RecentFile {
  id: string
  name: string
  size: number
  openedAt: number
  stored: boolean
  path?: string
}

const DB_NAME = 'lantu'
const DB_VERSION = 1
const META = 'meta'
const BLOBS = 'blobs'
const MAX_ITEMS = 8
export const MAX_RECENT_BLOB_BYTES = 96 * 1024 * 1024

export interface RememberRecentInput {
  name: string
  size: number
  data?: ArrayBuffer | null
  path?: string
}

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, DB_VERSION)
    request.onupgradeneeded = () => {
      const db = request.result
      if (!db.objectStoreNames.contains(META)) db.createObjectStore(META, { keyPath: 'id' })
      if (!db.objectStoreNames.contains(BLOBS)) db.createObjectStore(BLOBS)
    }
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(request.error)
  })
}

function requestToPromise<T>(request: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(request.error)
  })
}

/** Copy drawing bytes before a DWG worker transfer detaches the original buffer. */
export function cloneDrawingBytes(data: ArrayBuffer): ArrayBuffer | null {
  if (data.byteLength <= 0) return null
  return data.slice(0)
}

export function canStoreRecentBlob(size: number): boolean {
  return size > 0 && size <= MAX_RECENT_BLOB_BYTES
}

export function recentId(name: string, size: number, path?: string): string {
  if (path) return `path:${path}`
  return `${name}:${size}`
}

export async function storedBytesToArrayBuffer(value: unknown): Promise<ArrayBuffer | null> {
  if (value == null) return null
  if (value instanceof ArrayBuffer) return value.byteLength > 0 ? value : null
  if (ArrayBuffer.isView(value)) {
    const view = value as ArrayBufferView
    if (view.byteLength <= 0) return null
    const copy = new Uint8Array(view.byteLength)
    copy.set(new Uint8Array(view.buffer, view.byteOffset, view.byteLength))
    return copy.buffer
  }
  if (typeof Blob !== 'undefined' && value instanceof Blob) {
    if (value.size <= 0) return null
    return value.arrayBuffer()
  }
  return null
}

export async function listRecent(): Promise<RecentFile[]> {
  const db = await openDb()
  const rows = await requestToPromise(db.transaction(META).objectStore(META).getAll() as IDBRequest<RecentFile[]>)
  db.close()
  return rows.sort((a, b) => b.openedAt - a.openedAt)
}

export async function rememberOpenedFile(input: RememberRecentInput): Promise<void> {
  const size = input.size
  if (size <= 0 && !input.path) return
  const intact = input.data && input.data.byteLength > 0 ? input.data : null
  const stored = Boolean(intact && canStoreRecentBlob(intact.byteLength) && intact.byteLength === size)
  const db = await openDb()
  const id = recentId(input.name, size, input.path)
  const previous = await requestToPromise(
    db.transaction(META).objectStore(META).get(id) as IDBRequest<RecentFile | undefined>,
  )
  const record: RecentFile = {
    id,
    name: input.name,
    size,
    openedAt: Date.now(),
    stored,
    path: input.path || previous?.path,
  }
  const tx = db.transaction([META, BLOBS], 'readwrite')
  tx.objectStore(META).put(record)
  if (stored && intact) tx.objectStore(BLOBS).put(intact, id)
  else tx.objectStore(BLOBS).delete(id)
  await new Promise<void>((resolve, reject) => {
    tx.oncomplete = () => resolve()
    tx.onerror = () => reject(tx.error)
  })
  const all = await requestToPromise(
    db.transaction(META).objectStore(META).getAll() as IDBRequest<RecentFile[]>,
  )
  const extras = all.sort((a, b) => b.openedAt - a.openedAt).slice(MAX_ITEMS)
  if (extras.length > 0) {
    const cleanup = db.transaction([META, BLOBS], 'readwrite')
    for (const extra of extras) {
      cleanup.objectStore(META).delete(extra.id)
      cleanup.objectStore(BLOBS).delete(extra.id)
    }
    await new Promise<void>((resolve) => {
      cleanup.oncomplete = () => resolve()
      cleanup.onerror = () => resolve()
    })
  }
  db.close()
}

export async function rememberFile(name: string, data: ArrayBuffer, path?: string): Promise<void> {
  const copy = cloneDrawingBytes(data)
  await rememberOpenedFile({
    name,
    size: copy?.byteLength ?? data.byteLength,
    data: copy,
    path,
  })
}

export async function loadRecent(id: string): Promise<ArrayBuffer | null> {
  const db = await openDb()
  const data = await requestToPromise(db.transaction(BLOBS).objectStore(BLOBS).get(id) as IDBRequest<unknown>)
  db.close()
  return storedBytesToArrayBuffer(data)
}

export async function forgetRecent(id: string): Promise<void> {
  const db = await openDb()
  const tx = db.transaction([META, BLOBS], 'readwrite')
  tx.objectStore(META).delete(id)
  tx.objectStore(BLOBS).delete(id)
  await new Promise<void>((resolve) => {
    tx.oncomplete = () => resolve()
    tx.onerror = () => resolve()
  })
  db.close()
}
