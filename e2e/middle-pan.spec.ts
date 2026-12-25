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
        const origin = window.lantu.worldToClient(0, 0)
        const host = document.querySelector('[data-testid="viewer-host"]')?.getBoundingClientRect()
        if (!origin || !host) return false
        return (
          origin.x > host.left + 8 &&
          origin.y > host.top + 8 &&
          origin.x < host.right - 8 &&
          origin.y < host.bottom - 8
        )
      })
    })
    .toBe(true)
}

async function origin(page: Page): Promise<{ x: number; y: number }> {
  const point = await page.evaluate(() => window.lantu.worldToClient(0, 0))
  if (!point) throw new Error('origin is not on screen')
  return point
}

async function canvasPoint(
  page: Page,
  x: number,
  y: number,
): Promise<{ x: number; y: number }> {
  const point = await page.evaluate(
    ({ x, y }) => window.lantu.worldToClient(x, y),
    { x, y },
  )
  if (!point) throw new Error(`world point ${x},${y} is not on screen`)
  const hitsCanvas = await page.evaluate(({ x, y }) => {
    return document.elementFromPoint(x, y)?.tagName === 'CANVAS'
  }, point)
  if (!hitsCanvas) throw new Error(`world point ${x},${y} is not on the drawing canvas`)
  return point
}

async function middleDrag(page: Page, dx: number, dy: number): Promise<{ defaultPrevented: boolean }> {
  const host = await page.getByTestId('viewer-host').boundingBox()
  if (!host) throw new Error('viewer host is missing')
  const x = host.x + host.width / 2
  const y = host.y + host.height / 2
  await page.evaluate(() => {
    const canvas = document.querySelector('[data-testid="viewer-host"] canvas')
    if (!canvas) throw new Error('canvas is missing')
    const record = (event: Event) => {
      ;(window as Window & { __middlePrevented?: boolean }).__middlePrevented = event.defaultPrevented
    }
    canvas.addEventListener('pointerdown', record, { once: true })
  })
  await page.mouse.move(x, y)
  await page.mouse.down({ button: 'middle' })
  await page.mouse.move(x + dx, y + dy, { steps: 8 })
  await page.mouse.up({ button: 'middle' })
  const defaultPrevented = await page.evaluate(
    () => Boolean((window as Window & { __middlePrevented?: boolean }).__middlePrevented),
  )
  return { defaultPrevented }
}

test('middle-drag pans in select mode and does not start autoscroll', async ({ page }) => {
  await openMeasureFixture(page)
  const before = await origin(page)
  const result = await middleDrag(page, 80, -40)
  const after = await origin(page)
  expect(result.defaultPrevented).toBe(true)
  expect(after.x - before.x).toBeGreaterThan(60)
  expect(before.y - after.y).toBeGreaterThan(20)
  await expect(page.getByTestId('tool-pan')).not.toHaveClass(/on/)
})

test('middle-drag pans while the pan tool is active', async ({ page }) => {
  await openMeasureFixture(page)
  await page.getByTestId('tool-pan').click()
  await expect(page.getByTestId('tool-pan')).toHaveClass(/on/)
  const before = await origin(page)
  await middleDrag(page, 70, -35)
  const after = await origin(page)
  expect(after.x - before.x).toBeGreaterThan(50)
  expect(before.y - after.y).toBeGreaterThan(15)
  await expect(page.getByTestId('tool-pan')).toHaveClass(/on/)
})

test('middle-drag pans during measurement and left click still measures', async ({ page }) => {
  await openMeasureFixture(page)
  await page.getByTestId('tool-distance').click()
  await expect(page.getByTestId('tool-distance')).toHaveClass(/on/)
  const before = await origin(page)
  await middleDrag(page, 60, -30)
  const afterPan = await origin(page)
  expect(afterPan.x - before.x).toBeGreaterThan(40)

  const start = await canvasPoint(page, 0, 0)
  const end = await canvasPoint(page, 100, 0)
  await page.mouse.click(start.x, start.y)
  await page.mouse.click(end.x, end.y)
  await expect(page.getByTestId('measure-list')).toContainText(/100(\.0+)?/)
})

test('wheel zoom still works after a middle-drag pan', async ({ page }) => {
  await openMeasureFixture(page)
  await middleDrag(page, 40, -20)
  const before = await page.evaluate(() => {
    const start = window.lantu.worldToClient(0, 0)
    const end = window.lantu.worldToClient(100, 0)
    if (!start || !end) return 0
    return Math.hypot(end.x - start.x, end.y - start.y)
  })
  const host = await page.getByTestId('viewer-host').boundingBox()
  if (!host) throw new Error('viewer host is missing')
  await page.mouse.move(host.x + host.width / 2, host.y + host.height / 2)
  await page.mouse.wheel(0, -240)
  await expect
    .poll(async () => {
      return page.evaluate(() => {
        const start = window.lantu.worldToClient(0, 0)
        const end = window.lantu.worldToClient(100, 0)
        if (!start || !end) return 0
        return Math.hypot(end.x - start.x, end.y - start.y)
      })
    })
    .toBeGreaterThan(before + 5)
})

test('middle-drag pans a native preview image', async ({ page }) => {
  await page.goto('./')
  await page.getByTestId('open-samples').click()
  await page.getByTestId('sample-lego-slddrw').click()
  await expect(page.getByTestId('native-preview')).toBeVisible()
  const image = page.getByTestId('preview-image')
  await expect(image).toHaveAttribute('style', /translate\(0px, 0px\)/)
  const stage = await page.getByTestId('native-preview').boundingBox()
  if (!stage) throw new Error('preview stage is missing')
  const x = stage.x + stage.width / 2
  const y = stage.y + stage.height / 2
  await page.mouse.move(x, y)
  await page.mouse.down({ button: 'middle' })
  await page.mouse.move(x + 60, y + 30, { steps: 6 })
  await page.mouse.up({ button: 'middle' })
  await expect(image).toHaveAttribute('style', /translate\(60px, 30px\)/)
})
