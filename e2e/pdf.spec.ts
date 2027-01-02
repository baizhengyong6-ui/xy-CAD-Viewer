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

test('PDF export asks for drawing corners and downloads a PDF', async ({ page }) => {
  await openMeasureFixture(page)
  await page.getByTestId('zoom-in').click()
  await page.getByTestId('zoom-in').click()
  await page.getByTestId('pdf-paper').selectOption('a3')
  await page.getByTestId('pdf-scale').selectOption('1:50')
  await page.getByTestId('export-pdf').click()
  await expect(page.getByText('指定图纸左上角').first()).toBeVisible()
  await expect(page.getByTestId('export-pdf')).toHaveClass(/on/)
  await page.getByTestId('zoom-extents').click()
  await expect
    .poll(async () => {
      return page.evaluate(() => {
        const topLeft = window.lantu.worldToClient(0, 62)
        const bottomRight = window.lantu.worldToClient(100, 0)
        return Boolean(topLeft && bottomRight)
      })
    })
    .toBe(true)

  const corners = await page.evaluate(() => ({
    topLeft: window.lantu.worldToClient(0, 62),
    bottomRight: window.lantu.worldToClient(100, 0),
  }))
  if (!corners.topLeft || !corners.bottomRight) throw new Error('plot corners are not on screen')
  await page.mouse.click(corners.topLeft.x, corners.topLeft.y)
  await expect(page.getByText('指定图纸右下角').first()).toBeVisible()

  const downloadPromise = page.waitForEvent('download')
  await page.mouse.click(corners.bottomRight.x, corners.bottomRight.y)
  const download = await downloadPromise
  expect(download.suggestedFilename()).toBe('measure-fixture.pdf')
  const saved = await download.path()
  if (!saved) throw new Error('download was not saved')
  const bytes = await readFile(saved)
  expect(bytes.subarray(0, 4).toString('utf8')).toBe('%PDF')
  expect(bytes.byteLength).toBeGreaterThan(400)
  const pdfText = bytes.toString('latin1')
  expect(pdfText).toContain('MediaBox')
  expect(pdfText).toMatch(/1190\.|841\./)
  expect(pdfText).toMatch(/\sm\n|\sl\n|\sS\n/)
  expect(pdfText.includes('/Subtype /Image')).toBe(false)
  await expect(page.getByTestId('export-pdf')).not.toHaveClass(/on/)
})

test('SolidWorks drawing PDF stays a white vector page', async ({ page }) => {
  await page.goto('./')
  await page.getByTestId('open-samples').click()
  await page.getByTestId('sample-lego-slddrw').click()
  await expect(page.getByTestId('file-name')).toContainText('lego_brick.slddrw')
  await expect(page.getByTestId('stage')).toHaveAttribute('data-view-ready', 'true')
  await expect(page.getByTestId('native-drawing')).toBeVisible()
  await page.getByTestId('pdf-paper').selectOption('a3')
  const downloadPromise = page.waitForEvent('download')
  await page.getByTestId('export-pdf').click()
  const download = await downloadPromise
  expect(download.suggestedFilename()).toBe('lego_brick.pdf')
  const saved = await download.path()
  if (!saved) throw new Error('download was not saved')
  const bytes = await readFile(saved)
  expect(bytes.subarray(0, 4).toString('utf8')).toBe('%PDF')
  const pdfText = bytes.toString('latin1')
  expect(pdfText).toContain('MediaBox')
  expect(pdfText).toMatch(/1190\.|841\./)
  expect(pdfText).toMatch(/\sm\n|\sl\n|\sS\n/)
  expect(pdfText.includes('/Subtype /Image')).toBe(false)
  expect(pdfText).toContain('NotoSansSC')
  expect(pdfText.includes('%EVp')).toBe(false)
})

test('3D model PDF exports visible vector edges instead of the triangle mesh', async ({ page }) => {
  await page.goto('./')
  await page.getByTestId('open-samples').click()
  await page.getByTestId('sample-nist-sldprt').click()
  await expect(page.getByTestId('file-name')).toContainText('nist_ftc_06.sldprt')
  await expect(page.getByTestId('stage')).toHaveAttribute('data-view-ready', 'true')
  await expect(page.getByTestId('model3d-canvas')).toBeVisible()
  await page.getByTestId('pdf-paper').selectOption('a4')
  const downloadPromise = page.waitForEvent('download')
  await page.getByTestId('export-pdf').click()
  const download = await downloadPromise
  expect(download.suggestedFilename()).toBe('nist_ftc_06.pdf')
  const saved = await download.path()
  if (!saved) throw new Error('download was not saved')
  const bytes = await readFile(saved)
  expect(bytes.subarray(0, 4).toString('utf8')).toBe('%PDF')
  const pdfText = bytes.toString('latin1')
  expect(pdfText).toContain('MediaBox')
  expect(pdfText).toMatch(/\sm\n|\sl\n|\sS\n/)
  expect(pdfText.includes('/Subtype /Image')).toBe(false)
  expect(pdfText).toContain('NotoSansSC')
  expect(pdfText.includes('%EVp')).toBe(false)
  const lineCount = (pdfText.match(/\sl\n/g) ?? []).length
  expect(lineCount).toBeGreaterThan(80)
  expect(lineCount).toBeLessThan(9000)
})

test('Escape cancels PDF corner selection', async ({ page }) => {
  await openMeasureFixture(page)
  await page.getByTestId('export-pdf').click()
  await expect(page.getByText('指定图纸左上角').first()).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(page.getByTestId('export-pdf')).not.toHaveClass(/on/)
  await expect(page.getByText('单击图元查看特性')).toBeVisible()
})
