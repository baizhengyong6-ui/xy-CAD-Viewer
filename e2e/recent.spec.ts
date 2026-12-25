import { expect, test } from '@playwright/test'

test('reopens a DWG from recent files after the parser consumes the original bytes', async ({ page }) => {
  await page.goto('./')
  await page.getByTestId('file-input').setInputFiles('public/samples/dwg/measure-fixture.dwg')
  await expect(page.getByTestId('file-name')).toContainText('measure-fixture.dwg')
  await expect(page.getByTestId('stage')).toHaveAttribute('data-view-ready', 'true')

  const recent = page.getByTestId('recent-item').filter({ hasText: 'measure-fixture.dwg' })
  await expect(recent).toContainText('19 KB')

  await page.reload()
  await expect(page.getByTestId('recent-item').filter({ hasText: 'measure-fixture.dwg' })).toBeVisible()
  await page.getByTestId('recent-item').filter({ hasText: 'measure-fixture.dwg' }).click()
  await expect(page.getByTestId('file-name')).toContainText('measure-fixture.dwg')
  await expect(page.getByTestId('stage')).toHaveAttribute('data-view-ready', 'true')
  await expect(page.locator('.toast')).toHaveCount(0)
})

test('reopens SolidWorks and Revit files from recent files', async ({ page }) => {
  await page.goto('./')
  await page.getByTestId('file-input').setInputFiles('public/samples/native/nist_ftc_06.sldprt')
  await expect(page.getByTestId('model3d-canvas')).toBeVisible()
  await page.getByTestId('file-input').setInputFiles('public/samples/native/office_layout_2024.rvt')
  await expect(page.getByTestId('file-name')).toContainText('office_layout_2024.rvt')
  await expect(page.getByTestId('model3d-canvas')).toBeVisible()
  await page.getByTestId('file-input').setInputFiles('public/samples/native/lego_brick.slddrw')
  await expect(page.getByTestId('drawing2d-canvas')).toBeVisible()

  await page.reload()
  await page.getByTestId('recent-item').filter({ hasText: 'nist_ftc_06.sldprt' }).click()
  await expect(page.getByTestId('file-name')).toContainText('nist_ftc_06.sldprt')
  await expect(page.getByTestId('model3d-canvas')).toBeVisible()
  await expect(page.locator('.toast')).toHaveCount(0)

  await page.getByTestId('recent-item').filter({ hasText: 'office_layout_2024.rvt' }).click()
  await expect(page.getByTestId('file-name')).toContainText('office_layout_2024.rvt')
  await expect(page.getByTestId('model3d-canvas')).toBeVisible()
  await expect(page.locator('.toast')).toHaveCount(0)

  await page.getByTestId('recent-item').filter({ hasText: 'lego_brick.slddrw' }).click()
  await expect(page.getByTestId('file-name')).toContainText('lego_brick.slddrw')
  await expect(page.getByTestId('drawing2d-canvas')).toBeVisible()
  await expect(page.locator('.toast')).toHaveCount(0)
})

test('asks the user to choose the file again when a recent entry has no cache', async ({ page }) => {
  await page.goto('./')
  await page.getByTestId('file-input').setInputFiles('public/samples/dxf/measure-fixture.dxf')
  await expect(page.getByTestId('stage')).toHaveAttribute('data-view-ready', 'true')

  await page.evaluate(async () => {
    const db = await new Promise<IDBDatabase>((resolve, reject) => {
      const request = indexedDB.open('lantu', 1)
      request.onsuccess = () => resolve(request.result)
      request.onerror = () => reject(request.error)
    })
    const rows = await new Promise<Array<{ id: string; stored: boolean; size: number }>>((resolve, reject) => {
      const request = db.transaction('meta').objectStore('meta').getAll()
      request.onsuccess = () => resolve(request.result)
      request.onerror = () => reject(request.error)
    })
    const tx = db.transaction(['meta', 'blobs'], 'readwrite')
    for (const row of rows) {
      tx.objectStore('meta').put({ ...row, stored: true, size: 0, id: row.id })
      tx.objectStore('blobs').delete(row.id)
    }
    await new Promise<void>((resolve, reject) => {
      tx.oncomplete = () => resolve()
      tx.onerror = () => reject(tx.error)
    })
    db.close()
  })

  await page.reload()
  const chooser = page.waitForEvent('filechooser')
  await page.getByTestId('recent-item').first().click()
  await chooser
  await expect(page.locator('.toast')).toContainText('请重新选择文件')
})
