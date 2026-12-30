import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { expect, test, type Page } from '@playwright/test'

const fixture = path.join(path.dirname(fileURLToPath(import.meta.url)), 'fixtures', 'spline-snap.dxf')

async function openSplineFixture(page: Page): Promise<void> {
  await page.goto('./')
  await page.getByTestId('file-input').setInputFiles(fixture)
  await expect(page.getByTestId('file-name')).toContainText('spline-snap.dxf')
  await expect(page.getByTestId('stage')).toHaveAttribute('data-view-ready', 'true')
  const collapse = page.getByTestId('recent-collapse')
  if (await collapse.count()) await collapse.click()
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

async function snapAt(page: Page, x: number, y: number): Promise<{ tip: string; coord: string }> {
  const point = await page.evaluate(([wx, wy]) => window.lantu.worldToClient(wx, wy), [x, y] as const)
  if (!point) throw new Error(`world point ${x},${y} is not on screen`)
  await page.mouse.move(point.x, point.y)
  const tip = page.getByTestId('snap-tip')
  await expect(tip).toBeVisible()
  const label = (await tip.textContent()) ?? ''
  await page.mouse.click(point.x, point.y)
  const items = page.getByTestId('measure-list').locator('li')
  const text = await items.nth((await items.count()) - 1).innerText()
  const match = text.match(/(-?\d+\.\d+), (-?\d+\.\d+) mm/)
  return { tip: label, coord: match ? `${match[1]}, ${match[2]}` : text }
}

test('snaps spline endpoints and spline intersections while measuring', async ({ page }) => {
  await openSplineFixture(page)
  await page.getByTestId('tool-point').click()

  const start = await snapAt(page, 0, 0)
  expect(start.tip).toBe('端点')
  expect(start.coord).toBe('0.00, 0.00')

  const lineHit = await snapAt(page, 20, 11.546)
  expect(lineHit.tip).toBe('交点')
  expect(lineHit.coord).toBe('20.00, 11.55')

  const arcHit = await snapAt(page, 6.685, 6.906)
  expect(arcHit.tip).toBe('交点')
  expect(arcHit.coord).toBe('6.68, 6.91')

  const splineHit = await snapAt(page, 8.919, 8.427)
  expect(splineHit.tip).toBe('交点')
  expect(splineHit.coord).toBe('8.92, 8.43')
})

test('keeps line intersection snap and honours the intersection switch', async ({ page }) => {
  await openSplineFixture(page)
  await page.getByTestId('tool-point').click()

  const lineHit = await snapAt(page, 0, -10)
  expect(lineHit.coord).toBe('0.00, -10.00')

  await page.getByTestId('snap-menu').click()
  await page.getByTestId('snap-intersection').uncheck()
  await page.getByTestId('snap-menu').click()
  await expect(page.getByTestId('tool-point')).toHaveClass(/on/)
  const point = await page.evaluate(() => window.lantu.worldToClient(20, 11.546))
  if (!point) throw new Error('spline-line intersection is not on screen')
  await page.mouse.move(point.x, point.y)
  await expect(page.getByTestId('snap-tip')).not.toHaveText('交点')

  await page.getByTestId('snap-toggle').click()
  await expect(page.getByTestId('snap-toggle')).not.toHaveClass(/on/)
  await page.mouse.move(point.x + 2, point.y + 2)
  await page.mouse.move(point.x, point.y)
  await expect(page.getByTestId('snap-tip')).toBeHidden()

  await page.getByTestId('snap-toggle').click()
  await expect(page.getByTestId('snap-toggle')).toHaveClass(/on/)
  await page.getByTestId('snap-menu').click()
  await page.getByTestId('snap-intersection').check()
  await page.getByTestId('snap-menu').click()
  await page.mouse.move(point.x + 3, point.y + 3)
  await page.mouse.move(point.x, point.y)
  await expect(page.getByTestId('snap-tip')).toHaveText('交点')

  await page.keyboard.down('Shift')
  await page.mouse.move(point.x + 3, point.y + 3)
  await page.mouse.move(point.x, point.y)
  await expect(page.getByTestId('snap-tip')).toBeHidden()
  await page.keyboard.up('Shift')
})
