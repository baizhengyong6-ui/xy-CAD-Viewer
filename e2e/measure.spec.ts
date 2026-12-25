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

async function clickWorld(page: Page, x: number, y: number): Promise<void> {
  const point = await page.evaluate(
    ([wx, wy]) => window.lantu.worldToClient(wx, wy),
    [x, y] as const,
  )
  if (!point) throw new Error(`world point ${x},${y} is not on screen`)
  await page.mouse.click(point.x, point.y)
}

async function measureHundred(page: Page): Promise<void> {
  await openMeasureFixture(page)
  await page.getByTestId('tool-distance').click()
  await clickWorld(page, 0, 0)
  await clickWorld(page, 100, 0)
  await expect(page.getByTestId('measure-list')).toContainText(/100(\.0+)?/)
}

test('opens a DXF sample and measures a 100-unit distance', async ({ page }) => {
  await measureHundred(page)
})

test('queries a snapped point coordinate and keeps it when the scale changes', async ({ page }) => {
  await openMeasureFixture(page)
  await page.getByTestId('tool-point').click()
  await expect(page.getByTestId('tool-point')).toHaveClass(/on/)
  await expect(page.getByText('指定点').first()).toBeVisible()
  const start = await page.evaluate(() => window.lantu.worldToClient(0, 0))
  if (!start) throw new Error('origin is not on screen')
  await page.mouse.click(start.x, start.y)
  const list = page.getByTestId('measure-list')
  await expect(list).toContainText('坐标')
  await expect(list).toContainText('0.00, 0.00 mm')
  await expect(page.getByTestId('tool-point')).toHaveClass(/on/)
  await expect(page.getByText('指定点').first()).toBeVisible()

  await page.getByRole('button', { name: '1:100' }).click()
  await expect(list).toContainText('0.00, 0.00 mm')
  await expect(list).not.toContainText('图面')

  await page.getByTestId('open-samples').click()
  await page.getByTestId('sample-entities').click()
  await expect(page.getByTestId('file-name')).toContainText('entities.dxf')
  await page.getByRole('tab', { name: /measure-fixture\.dxf/ }).click()
  await expect(page.getByTestId('file-name')).toContainText('measure-fixture.dxf')
  await expect(page.getByTestId('measure-list')).toContainText('0.00, 0.00 mm')

  const downloadPromise = page.waitForEvent('download')
  await page.getByTestId('export-csv').click()
  const download = await downloadPromise
  const saved = await download.path()
  if (!saved) throw new Error('download was not saved')
  const text = new TextDecoder('utf-8', { ignoreBOM: true }).decode(await readFile(saved))
  expect(text).toContain('1,坐标,"0.00, 0.00 mm","0.00, 0.00 mm",,1:100\r\n')

  await page.getByTestId('measure-list').getByRole('button', { name: '删除' }).click()
  await expect(page.getByTestId('measure-list')).toHaveCount(0)

  await page.getByTestId('tool-point').click()
  const again = await page.evaluate(() => window.lantu.worldToClient(0, 0))
  if (!again) throw new Error('origin is not on screen')
  await page.mouse.click(again.x, again.y)
  await expect(page.getByTestId('measure-list')).toContainText('坐标')
  await page.getByTestId('clear-measures').click()
  await expect(page.getByTestId('measure-list')).toHaveCount(0)
})

test('defaults new measurements to the drawing dimension style', async ({ page }) => {
  await page.goto('./')
  await page.getByTestId('open-samples').click()
  await page.getByTestId('sample-plan-zh').click()
  await expect(page.getByTestId('file-name')).toContainText('plan-zh.dxf')
  await expect(page.getByTestId('stage')).toHaveAttribute('data-view-ready', 'true')

  const planStyle = await page.evaluate(() => window.lantu.measurementDrawStyle?.())
  expect(planStyle?.source).toBe('most-used')
  expect(planStyle?.styleName).toBe('Standard')
  expect(planStyle?.textHeight).toBe(1)
  expect(planStyle?.arrowSize).toBe(0.25)
  expect(planStyle?.color).toEqual({ r: 255, g: 255, b: 0 })

  await page.getByTestId('tool-distance').click()
  const ends = await page.evaluate(() => ({
    start: window.lantu.worldToClient(0, 0),
    end: window.lantu.worldToClient(12000, 0),
  }))
  if (!ends.start || !ends.end) throw new Error('plan dimension points are not on screen')
  await page.mouse.click(ends.start.x, ends.start.y)
  await page.mouse.click(ends.end.x, ends.end.y)
  await expect(page.getByTestId('measure-list')).toContainText(/12000/)

  await page.getByTestId('open-samples').click()
  await page.getByTestId('sample-measure-fixture').click()
  await expect(page.getByTestId('file-name')).toContainText('measure-fixture.dxf')
  await expect(page.getByTestId('stage')).toHaveAttribute('data-view-ready', 'true')
  const fallback = await page.evaluate(() => window.lantu.measurementDrawStyle?.())
  expect(fallback?.source).toBe('fallback')
  expect(fallback?.color).toEqual({ r: 96, g: 165, b: 250 })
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

test('keeps each measure tool active after one annotation until the user leaves', async ({ page }) => {
  await openMeasureFixture(page)
  const list = page.getByTestId('measure-list')

  await page.getByTestId('tool-distance').click()
  await clickWorld(page, 0, 0)
  await clickWorld(page, 100, 0)
  await expect(list.locator('li')).toHaveCount(1)
  await expect(page.getByTestId('tool-distance')).toHaveClass(/on/)
  await expect(page.getByText('指定第一个点').first()).toBeVisible()
  await clickWorld(page, 100, 0)
  await clickWorld(page, 100, 50)
  await expect(list.locator('li')).toHaveCount(2)
  await expect(list).toContainText(/50(\.0+)?/)
  await expect(page.getByTestId('tool-distance')).toHaveClass(/on/)

  await page.keyboard.press('Escape')
  await expect(page.getByTestId('tool-distance')).not.toHaveClass(/on/)
  await expect(list.locator('li')).toHaveCount(2)

  await page.getByTestId('tool-distance').click()
  await expect(page.getByTestId('tool-distance')).toHaveClass(/on/)
  await page.getByTestId('tool-distance').click()
  await expect(page.getByTestId('tool-distance')).not.toHaveClass(/on/)
  await expect(list.locator('li')).toHaveCount(2)

  await page.getByTestId('tool-angle').click()
  await clickWorld(page, 100, 0)
  await clickWorld(page, 0, 0)
  await clickWorld(page, 100, 50)
  await expect(list).toContainText('角度')
  await expect(list).toContainText(/90/)
  await expect(page.getByTestId('tool-angle')).toHaveClass(/on/)
  await expect(page.getByText('指定顶点').first()).toBeVisible()
  await page.getByTestId('tool-area').click()
  await expect(page.getByTestId('tool-angle')).not.toHaveClass(/on/)
  await expect(page.getByTestId('tool-area')).toHaveClass(/on/)
  await expect(list.locator('li')).toHaveCount(3)

  await clickWorld(page, 0, 0)
  await clickWorld(page, 100, 0)
  await clickWorld(page, 100, 50)
  await page.keyboard.press('Enter')
  await expect(list).toContainText('面积')
  await expect(page.getByTestId('tool-area')).toHaveClass(/on/)
  await expect(page.getByText('指定第一个点').first()).toBeVisible()
  await expect(list.locator('li')).toHaveCount(4)

  await page.getByTestId('tool-arc').click()
  await expect(page.getByTestId('tool-area')).not.toHaveClass(/on/)
  await clickWorld(page, 32, 20)
  await clickWorld(page, 20, 32)
  await expect(list).toContainText('弧长')
  await expect(page.getByTestId('tool-arc')).toHaveClass(/on/)
  await expect(list.locator('li')).toHaveCount(5)

  await page.getByTestId('tool-point').click()
  await expect(page.getByTestId('tool-arc')).not.toHaveClass(/on/)
  await clickWorld(page, 0, 0)
  await expect(list.locator('li')).toHaveCount(6)
  await expect(page.getByTestId('tool-point')).toHaveClass(/on/)
  await clickWorld(page, 100, 0)
  await expect(list.locator('li')).toHaveCount(7)
  await expect(list).toContainText('100.00, 0.00 mm')
  await page.keyboard.press('Escape')
  await expect(page.getByTestId('tool-point')).not.toHaveClass(/on/)
  await expect(list.locator('li')).toHaveCount(7)
})
