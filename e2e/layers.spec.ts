import { expect, test, type Locator, type Page } from '@playwright/test'

async function openPlan(page: Page): Promise<void> {
  await page.goto('./')
  await page.getByTestId('open-samples').click()
  await page.getByTestId('sample-plan-zh').click()
  await expect(page.getByTestId('file-name')).toContainText('plan-zh.dxf')
  await expect(page.getByTestId('stage')).toHaveAttribute('data-view-ready', 'true')
}

async function openLayerMenu(page: Page): Promise<Locator> {
  await page.getByTestId('layer-menu').click()
  const pop = page.getByTestId('layer-pop')
  await expect(pop).toBeVisible()
  return pop
}

test('searches, isolates, restores, and freezes layers', async ({ page }) => {
  await openPlan(page)
  const pop = await openLayerMenu(page)

  await expect(pop.getByTestId('layer-墙')).toBeChecked()
  await expect(pop.getByTestId('layer-隐藏')).not.toBeChecked()
  await expect(pop.getByTestId('layer-restore')).toBeDisabled()

  const search = pop.getByTestId('layer-search')
  await search.fill('门')
  await expect(pop.getByTestId('layer-门窗')).toBeVisible()
  await expect(pop.getByTestId('layer-墙')).toHaveCount(0)
  await search.fill('WALL')
  await expect(pop.getByText('没有名称匹配的图层。')).toBeVisible()
  await search.fill('')
  await expect(pop.getByTestId('layer-墙')).toBeVisible()

  await search.focus()
  await page.keyboard.press('d')
  await expect(page.getByTestId('tool-distance')).not.toHaveClass(/on/)
  await search.fill('')

  await pop.getByTestId('isolate-墙').click()
  await expect(pop.getByTestId('layer-墙')).toBeChecked()
  await expect(pop.getByTestId('layer-轴网')).not.toBeChecked()
  await expect(pop.getByTestId('layer-门窗')).not.toBeChecked()
  await expect(pop.getByTestId('layer-隐藏')).not.toBeChecked()
  await expect(pop.getByTestId('layer-restore')).toBeEnabled()

  await pop.getByTestId('layer-show-all').click()
  await expect(pop.getByTestId('layer-隐藏')).toBeChecked()
  await expect(pop.getByTestId('layer-轴网')).toBeChecked()
  await expect(pop.getByTestId('layer-restore')).toBeEnabled()

  await pop.getByTestId('layer-restore').click()
  await expect(pop.getByTestId('layer-墙')).toBeChecked()
  await expect(pop.getByTestId('layer-隐藏')).not.toBeChecked()
  await expect(pop.getByTestId('layer-轴网')).toBeChecked()
  await expect(pop.getByTestId('layer-restore')).toBeDisabled()

  await pop.getByTestId('isolate-墙').click()
  await pop.getByTestId('isolate-门窗').click()
  await expect(pop.getByTestId('layer-门窗')).toBeChecked()
  await expect(pop.getByTestId('layer-墙')).not.toBeChecked()
  await pop.getByTestId('layer-restore').click()
  await expect(pop.getByTestId('layer-墙')).toBeChecked()
  await expect(pop.getByTestId('layer-门窗')).not.toBeChecked()
  await expect(pop.getByTestId('layer-轴网')).not.toBeChecked()
  await expect(pop.getByTestId('layer-restore')).toBeDisabled()

  const freeze = pop.getByTestId('freeze-标注')
  await freeze.click()
  await expect(freeze).toHaveAttribute('aria-pressed', 'true')
  await expect(freeze).toHaveText('解冻')
  await freeze.click()
  await expect(freeze).toHaveAttribute('aria-pressed', 'false')
  await expect(freeze).toHaveText('冻结')
})

test('isolate restore follows the drawing tab', async ({ page }) => {
  await openPlan(page)
  let pop = await openLayerMenu(page)
  await pop.getByTestId('isolate-墙').click()
  await expect(pop.getByTestId('layer-restore')).toBeEnabled()

  await page.getByTestId('open-samples').click()
  await page.getByTestId('sample-entities').click()
  await expect(page.getByTestId('file-name')).toContainText('entities.dxf')
  await expect(page.getByTestId('stage')).toHaveAttribute('data-view-ready', 'true')
  pop = await openLayerMenu(page)
  await expect(pop.getByTestId('layer-restore')).toBeDisabled()

  await page.getByRole('tab', { name: /plan-zh\.dxf/ }).click()
  await expect(page.getByTestId('file-name')).toContainText('plan-zh.dxf')
  pop = await openLayerMenu(page)
  await expect(pop.getByTestId('layer-墙')).toBeChecked()
  await expect(pop.getByTestId('layer-轴网')).not.toBeChecked()
  await expect(pop.getByTestId('layer-restore')).toBeEnabled()

  await page.getByRole('tab', { name: /plan-zh\.dxf/ }).getByTestId('close-tab').click()
  await expect(page.getByTestId('file-name')).toContainText('entities.dxf')
  pop = await openLayerMenu(page)
  await expect(pop.getByTestId('layer-restore')).toBeDisabled()
})

test('layer menu stays on screen on a narrow toolbar', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await openPlan(page)
  const pop = await openLayerMenu(page)
  await expect(pop.getByTestId('layer-search')).toBeVisible()
  await expect(pop.getByTestId('isolate-墙')).toBeVisible()
  const box = await pop.boundingBox()
  expect(box).not.toBeNull()
  if (!box) return
  expect(box.x).toBeGreaterThanOrEqual(0)
  expect(box.y).toBeGreaterThanOrEqual(0)
  expect(box.x + box.width).toBeLessThanOrEqual(390)
  expect(box.y + box.height).toBeLessThanOrEqual(844)
})
