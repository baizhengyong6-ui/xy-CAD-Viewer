import type { RecentFile } from './recent'

export type RecentOpenPlan =
  | { kind: 'path'; path: string }
  | { kind: 'cache'; id: string }
  | { kind: 'reselect' }

/** Prefer a still-readable desktop path, then the IndexedDB cache, then ask again. */
export function planRecentOpen(entry: RecentFile, desktop: boolean): RecentOpenPlan {
  if (desktop && entry.path) return { kind: 'path', path: entry.path }
  if (entry.stored && entry.size > 0) return { kind: 'cache', id: entry.id }
  return { kind: 'reselect' }
}
