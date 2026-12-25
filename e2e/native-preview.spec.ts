import { expect, test } from '@playwright/test'

test('opens a SolidWorks part immediately, before the DWG viewer finishes starting', async ({ page }) => {
  await page.goto('./')
  await page.getByTestId('file-input').setInputFiles('public/samples/native/nist_ftc_06.sldprt')
  await expect(page.getByTestId('file-name')).toContainText('nist_ftc_06.sldprt')
  await expect(page.getByTestId('native-model')).toBeVisible()
  await expect(page.getByTestId('model3d-canvas')).toBeVisible()
  await expect(page.getByTestId('stage')).toHaveAttribute('data-view-ready', 'true')
})

test('opens a SolidWorks part as a rotatable 3D mesh and keeps DWG/DXF measurement working', async ({ page }) => {
  await page.goto('./')
  await page.getByTestId('open-samples').click()
  await page.getByTestId('sample-nist-sldprt').click()
  await expect(page.getByTestId('file-name')).toContainText('nist_ftc_06.sldprt')
  await expect(page.getByTestId('stage')).toHaveAttribute('data-view-ready', 'true')
  await expect(page.getByTestId('native-model')).toBeVisible()
  await expect(page.getByTestId('model-banner')).toContainText('显示网格')
  await expect(page.getByTestId('model3d-canvas')).toBeVisible()

  await page.getByTestId('tool-distance').click()
  await expect(page.getByTestId('model-banner')).toBeVisible()

  await page.getByTestId('open-samples').click()
  await page.getByTestId('sample-measure-fixture').click()
  await expect(page.getByTestId('file-name')).toContainText('measure-fixture.dxf')
  await expect(page.getByTestId('stage')).toHaveAttribute('data-view-ready', 'true')
  await expect(page.getByTestId('native-model')).toBeHidden()
  await expect(page.getByTestId('tab-bar').getByRole('tab')).toHaveCount(2)

  await page.getByRole('tab', { name: /nist_ftc_06\.sldprt/ }).click()
  await expect(page.getByTestId('native-model')).toBeVisible()
})

test('opens a Revit project as 3D geometry and falls back for a drawing', async ({ page }) => {
  await page.goto('./')
  await page.getByTestId('open-samples').click()
  await page.getByTestId('sample-office-rvt').click()
  await expect(page.getByTestId('file-name')).toContainText('office_layout_2024.rvt')
  await expect(page.getByTestId('native-model')).toBeVisible()
  await expect(page.getByTestId('model-banner')).toContainText('三维几何')
  await expect(page.getByTestId('properties')).toContainText('Revit')

  await page.getByTestId('open-samples').click()
  await page.getByTestId('sample-lego-slddrw').click()
  await expect(page.getByTestId('file-name')).toContainText('lego_brick.slddrw')
  await expect(page.getByTestId('native-drawing')).toBeVisible()
  await expect(page.getByTestId('drawing-banner')).toContainText('工程图')
  await expect(page.getByTestId('drawing2d-canvas')).toBeVisible()

  await page.getByTestId('file-input').setInputFiles({
    name: 'notes.txt',
    mimeType: 'text/plain',
    buffer: Buffer.from('not a drawing'),
  })
  await expect(page.getByRole('status')).toContainText('SolidWorks')
})

test('opens the remaining SolidWorks and Revit sample formats', async ({ page }) => {
  await page.goto('./')
  await page.getByTestId('open-samples').click()
  await page.getByTestId('sample-nist-sldasm').click()
  await expect(page.getByTestId('file-name')).toContainText('nist_mtc_box.sldasm')
  await expect(page.getByTestId('model3d-canvas')).toBeVisible()

  await page.getByTestId('open-samples').click()
  await page.getByTestId('sample-bimo-rfa').click()
  await expect(page.getByTestId('file-name')).toContainText('bimo_evaporator_2025.rfa')
  await expect(page.getByTestId('native-model')).toBeVisible()
  await expect(page.getByTestId('model3d-canvas')).toBeVisible()
  await expect(page.getByTestId('model-banner')).toContainText('三维几何')

  await page.getByTestId('open-samples').click()
  await page.getByTestId('sample-bimo-rte').click()
  await expect(page.getByTestId('file-name')).toContainText('bimo_hvac_2025.rte')
  await expect(page.getByTestId('model3d-canvas')).toBeVisible()
})

test('falls back to the embedded preview when a Revit family has no mesh', async ({ page }) => {
  await page.goto('./')
  await page.getByTestId('open-samples').click()
  await page.getByTestId('sample-empty-rfa').click()
  await expect(page.getByTestId('file-name')).toContainText('empty.rfa')
  await expect(page.getByTestId('preview-banner')).toBeVisible()
  await expect(page.getByTestId('preview-banner')).toContainText('预览')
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
