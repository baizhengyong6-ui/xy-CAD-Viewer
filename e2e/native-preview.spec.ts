import { expect, test } from '@playwright/test'

test('opens a SolidWorks preview and keeps DWG/DXF measurement working', async ({ page }) => {
  await page.goto('./')
  await page.getByTestId('open-samples').click()
  await page.getByTestId('sample-nist-sldprt').click()
  await expect(page.getByTestId('file-name')).toContainText('nist_ftc_06.sldprt')
  await expect(page.getByTestId('stage')).toHaveAttribute('data-view-ready', 'true')
  await expect(page.getByTestId('native-preview')).toBeVisible()
  await expect(page.getByTestId('preview-banner')).toContainText('内嵌预览')
  await expect(page.getByTestId('preview-image')).toBeVisible()

  await page.getByTestId('tool-distance').click()
  await expect(page.getByRole('status')).toContainText('内嵌预览不能测量')
  await page.getByRole('status').getByRole('button').click()
  await page.getByTestId('tool-point').click()
  await expect(page.getByRole('status')).toContainText('内嵌预览不能测量')

  await page.getByTestId('open-samples').click()
  await page.getByTestId('sample-measure-fixture').click()
  await expect(page.getByTestId('file-name')).toContainText('measure-fixture.dxf')
  await expect(page.getByTestId('stage')).toHaveAttribute('data-view-ready', 'true')
  await expect(page.getByTestId('native-preview')).toHaveCount(0)
  await expect(page.getByTestId('tab-bar').getByRole('tab')).toHaveCount(2)

  await page.getByRole('tab', { name: /nist_ftc_06\.sldprt/ }).click()
  await expect(page.getByTestId('native-preview')).toBeVisible()
})

test('opens a Revit family preview and reports an unknown file', async ({ page }) => {
  await page.goto('./')
  await page.getByTestId('open-samples').click()
  await page.getByTestId('sample-empty-rfa').click()
  await expect(page.getByTestId('file-name')).toContainText('empty.rfa')
  await expect(page.getByTestId('preview-banner')).toBeVisible()
  await expect(page.getByTestId('properties')).toContainText('Revit')

  await page.getByTestId('file-input').setInputFiles({
    name: 'notes.txt',
    mimeType: 'text/plain',
    buffer: Buffer.from('not a drawing'),
  })
  await expect(page.getByRole('status')).toContainText('SolidWorks')
})

test('shows a clear error when a SolidWorks file cannot be recognized', async ({ page }) => {
  await page.goto('./')
  await page.getByTestId('file-input').setInputFiles({
    name: 'broken.sldprt',
    mimeType: 'application/octet-stream',
    buffer: Buffer.from('this is not a solidworks file'),
  })
  await expect(page.getByRole('status')).toContainText('无法识别')
})
