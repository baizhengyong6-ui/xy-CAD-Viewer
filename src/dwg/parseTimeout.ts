/** LibreDWG can spend tens of seconds reading some R2007 drawings. */
export function dwgParseTimeoutMs(byteLength: number): number {
  const mib = Math.max(1, Math.ceil(Math.max(0, byteLength) / (1024 * 1024)))
  return Math.min(300_000, Math.max(120_000, 60_000 + mib * 60_000))
}
