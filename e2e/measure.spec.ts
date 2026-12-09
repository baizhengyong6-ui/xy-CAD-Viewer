import { readFile } from 'node:fs/promises'
import { expect, test, type Page } from '@playwright/test'

async function openMeasureFixture(page: Page): Promise<void> {
  await page.goto('./')
  await page.getByTestId('open-samples').click()
  await page.getByTestId('sample-measure-fixture').click()
  await expect(page.getByTestId('file-name')).toContainText('measure-fixture.dxf')
  await expect(page.getByTestId('stage')).toHaveAttribute('data-view-ready', 'true')
  await page.getByTestId('recent-collapse').click()
  await page.getByTestId('zoom-extents').click()

  await expect
    .poll(async () => {
      return page.evaluate(() => {
        const start = window.lantu.worldToClient(0, 0)
        const end = window.lantu.worldToClient(100, 0)
        const host = document.querySelector('[data-testid="viewer-host"]')?.getBoundingClientRect()
        if (!start || !end || !host) return false
        const inside = (point: { x: number; y: number }) =>
          point.x > host.left + 8 &&
          point.y > host.top + 8 &&
          point.x < host.right - 8 &&
          point.y < host.bottom - 8
        return inside(start) && inside(end)
      })
    })
    .toBe(true)
}

async function measureHundred(page: Page): Promise<void> {
  await openMeasureFixture(page)
  await page.getByTestId('tool-distance').click()
  const points = await page.evaluate(() => ({
    start: window.lantu.worldToClient(0, 0),
    end: window.lantu.worldToClient(100, 0),
  }))
  if (!points.start || !points.end) throw new Error('measurement points are not on screen')
  await page.mouse.click(points.start.x, points.start.y)
  await page.mouse.click(points.end.x, points.end.y)
  await expect(page.getByTestId('measure-list')).toContainText(/100(\.0+)?/)
}

test('opens a DXF sample and measures a 100-unit distance', async ({ page }) => {
  await measureHundred(page)
})

test('exports the measurement list as a CSV download', async ({ page }) => {
  await page.goto('./')
  await expect(page.getByTestId('export-csv')).toBeDisabled()

  await measureHundred(page)
  await expect(page.getByTestId('export-csv')).toBeEnabled()

  const downloadPromise = page.waitForEvent('download')
  await page.getByTestId('export-csv').click()
  const download = await downloadPromise
  expect(download.suggestedFilename()).toBe('measure-fixture-measurements.csv')
  const saved = await download.path()
  if (!saved) throw new Error('download was not saved')
  const bytes = await readFile(saved)
  expect([...bytes.subarray(0, 3)]).toEqual([0xef, 0xbb, 0xbf])
  const text = new TextDecoder('utf-8', { ignoreBOM: true }).decode(bytes)
  expect(text.startsWith('\uFEFF序号,类型,结果,图面值,单位,比例\r\n')).toBe(true)
  expect(text).toContain('1,距离,100.00 mm,100.00 mm,mm,1:1\r\n')
  const withoutBreaks = text.replace(/\r\n/g, '')
  expect(withoutBreaks.includes('\n')).toBe(false)
  expect(withoutBreaks.includes('\r')).toBe(false)
  expect(text.endsWith('\r\n')).toBe(true)
})
