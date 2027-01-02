import { describe, expect, it } from 'vitest'
import { dwgParseTimeoutMs } from './parseTimeout'

describe('dwgParseTimeoutMs', () => {
  it('gives R2007 drawings at least two minutes', () => {
    expect(dwgParseTimeoutMs(940_768)).toBe(120_000)
  })

  it('scales with file size and stays within five minutes', () => {
    expect(dwgParseTimeoutMs(3 * 1024 * 1024)).toBe(240_000)
    expect(dwgParseTimeoutMs(20 * 1024 * 1024)).toBe(300_000)
  })
})
