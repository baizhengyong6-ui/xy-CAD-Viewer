import { expect, test, type Page } from '@playwright/test'

async function openSample(page: Page, id: string, fileName: string): Promise<void> {
  await page.goto('./')
  await page.getByTestId('open-samples').click()
  await page.getByTestId(`sample-${id}`).click()
  await expect(page.getByTestId('file-name')).toContainText(fileName)
  await expect(page.getByTestId('native-model')).toBeVisible()
  await expect(page.getByTestId('stage')).toHaveAttribute('data-view-ready', 'true')
  await expect(page.getByTestId('model3d-canvas')).toBeVisible()
}

async function clickModelVertex(page: Page): Promise<{ x: number; y: number; z: number }> {
  const vertex = await page.evaluate(() => window.lantu.modelSampleVertex?.() ?? null)
  if (!vertex) throw new Error('model has no snap vertex')
  const screen = await page.evaluate(
    ([x, y, z]) => window.lantu.modelToClient?.(x, y, z) ?? null,
    [vertex.x, vertex.y, vertex.z] as const,
  )
  if (!screen) throw new Error('sample vertex is not on screen')
  await page.mouse.click(screen.x, screen.y)
  return vertex
}

test('SolidWorks part has standard views, wireframe, section and snapped measure', async ({ page }) => {
  await openSample(page, 'nist-sldprt', 'nist_ftc_06.sldprt')
  await expect(page.getByTestId('view-front')).toBeVisible()
  await expect(page.getByTestId('view-cube')).toBeVisible()
  await page.getByTestId('view-front').click()
  await page.getByTestId('view-top').click()
  await page.getByTestId('view-iso').click()
  await page.getByTestId('cube-right').click()

  await page.getByTestId('model-wireframe').click()
  await expect(page.getByTestId('model-wireframe')).toHaveClass(/on/)

  await page.getByTestId('model-section').click()
  await expect(page.getByTestId('section-slider')).toBeVisible()
  await page.getByTestId('section-slider').fill('0.35')
  await page.getByTestId('section-off').click()
  await expect(page.getByTestId('section-slider')).toHaveCount(0)

  await page.getByTestId('model-groups').click()
  await expect(page.getByTestId('model-no-parts')).toContainText('不能按零件拆开')
  await page.getByTestId('model-groups').click()

  await page.getByTestId('view-iso').click()
  await page.getByTestId('tool-point').click()
  const vertex = await clickModelVertex(page)
  const list = page.getByTestId('measure-list')
  await expect(list).toContainText('坐标')
  await expect(list).toContainText(vertex.x.toFixed(2))
  await expect(list).toContainText(vertex.y.toFixed(2))
  await expect(list).toContainText(vertex.z.toFixed(2))
  await expect(page.getByTestId('tool-point')).toHaveClass(/on/)
})

test('3D area uses a polygon and stays active after finishing', async ({ page }) => {
  await openSample(page, 'nist-sldprt', 'nist_ftc_06.sldprt')
  await page.getByTestId('view-iso').click()
  await page.getByTestId('tool-area').click()
  const canvas = page.getByTestId('model3d-canvas')
  const box = await canvas.boundingBox()
  if (!box) throw new Error('3D canvas has no box')
  const points = [
    { x: box.x + box.width * 0.42, y: box.y + box.height * 0.42 },
    { x: box.x + box.width * 0.58, y: box.y + box.height * 0.42 },
    { x: box.x + box.width * 0.58, y: box.y + box.height * 0.58 },
    { x: box.x + box.width * 0.42, y: box.y + box.height * 0.58 },
  ]
  for (const point of points) await page.mouse.click(point.x, point.y)
  await expect(page.getByTestId('finish-area')).toBeVisible()
  await page.getByTestId('finish-area').click()
  await expect(page.getByTestId('measure-list')).toContainText('面积')
  await expect(page.getByTestId('tool-area')).toHaveClass(/on/)
})

test('SolidWorks assembly can hide and isolate a named part', async ({ page }) => {
  await openSample(page, 'nist-sldasm', 'nist_mtc_box.sldasm')
  await page.getByTestId('model-groups').click()
  await expect(page.getByTestId('model-group-pop')).toContainText('零件')
  await expect(page.getByTestId('model-group-pop')).toContainText('nist_mtc_crada_box')
  const box = page.locator('[data-testid^="model-group-part:"]').first()
  await box.uncheck()
  await page.locator('[data-testid^="isolate-part:"]').first().click()
  await page.getByTestId('model-group-restore').click()
})

test('Revit project can hide a category and keep 2D snap working afterwards', async ({ page }) => {
  await openSample(page, 'office-rvt', 'office_layout_2024.rvt')
  await page.getByTestId('view-top').click()
  await page.getByTestId('model-groups').click()
  await expect(page.getByTestId('model-group-pop')).toBeVisible()
  await expect(page.getByTestId('model-group-pop')).toContainText('墙')
  await expect(page.getByTestId('model-group-pop')).toContainText('Level 0')
  const wall = page.locator('[data-testid^="model-group-category:IFCWALL"]')
  await expect(wall).toBeVisible()
  await wall.uncheck()
  await page.getByTestId('isolate-storey:Level 0').click()
  await page.getByTestId('model-group-restore').click()
  await page.getByTestId('model-groups').click()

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
  await page.getByTestId('tool-distance').click()
  const ends = await page.evaluate(() => ({
    start: window.lantu.worldToClient(0, 0),
    end: window.lantu.worldToClient(100, 0),
  }))
  if (!ends.start || !ends.end) throw new Error('2D snap points are not on screen')
  await page.mouse.click(ends.start.x, ends.start.y)
  await page.mouse.click(ends.end.x, ends.end.y)
  await expect(page.getByTestId('measure-list')).toContainText(/100(\.0+)?/)
})
