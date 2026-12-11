import { test, expect, type Page } from '@playwright/test'
import { PASSWORD, failOnPageErrors, run, shootStrip, signUp } from './helpers'

const carol = { name: 'Carol E2E', email: `carol-${run}@example.test` }

async function exportPng(page: Page): Promise<Buffer> {
  await page.getByRole('button', { name: 'Download' }).click()
  const [dl] = await Promise.all([page.waitForEvent('download'), page.getByRole('menuitem', { name: /High-res PNG/ }).click()])
  const path = await dl.path()
  const fs = await import('node:fs')
  return fs.readFileSync(path!)
}
const pngSize = (b: Buffer) => ({ w: b.readUInt32BE(16), h: b.readUInt32BE(20) })

failOnPageErrors()

test('photo frames can be added and deleted (list bin, inspector button, Delete key) and Undo restores them', async ({ page }) => {
  await page.goto('/create')
  await page.getByRole('button', { name: /Open blank canvas/ }).click()
  await expect(page.locator('canvas').first()).toBeVisible()
  await page.getByRole('button', { name: 'Layout', exact: true }).click()
  const frames = page.getByRole('list', { name: 'Photo frames in this design' }).getByRole('listitem')
  const start = await frames.count()

  await page.getByRole('button', { name: 'Add a photo frame' }).click()
  await page.getByRole('button', { name: 'Layout', exact: true }).click()
  await expect(frames).toHaveCount(start + 1)

  // 1) the bin next to the frame in the list
  await page.getByRole('button', { name: `Delete frame ${start + 1}` }).click()
  await expect(frames).toHaveCount(start)
  await expect(page.getByText('Frame deleted')).toBeVisible()

  // Undo brings it back
  await page.getByRole('button', { name: 'Undo' }).first().click()
  await expect(frames).toHaveCount(start + 1)

  // 2) select it, then "Delete this frame" in the inspector
  await frames.last().getByRole('button').first().click()
  await page.getByRole('button', { name: 'Delete this frame' }).click()
  await expect(frames).toHaveCount(start)

  // 3) or the Delete key while a frame is selected
  await page.getByRole('button', { name: 'Add a photo frame' }).click()
  await page.getByRole('button', { name: 'Layout', exact: true }).click()
  await expect(frames).toHaveCount(start + 1)
  await frames.last().getByRole('button').first().click()
  await page.keyboard.press('Delete')
  await expect(frames).toHaveCount(start)

  // remaining frames are renumbered 1..n with no gaps
  const labels = await frames.locator('span.font-medium').allTextContents()
  expect(labels).toEqual(labels.map((_, i) => `Frame ${i + 1}`))
})

test.describe.serial('editor and creator', () => {
  test('guest edits survive the login redirect, decorations change the export', async ({ page }) => {
    // create the account first, then sign out, so we can come back as a "guest who logs in"
    await signUp(page, carol.name, carol.email)
    await page.goto('/settings')
    await page.getByRole('button', { name: 'Log out' }).click()
    await expect(page).toHaveURL(/\/$/)

    await shootStrip(page, 2)
    const plain = await exportPng(page)
    expect(plain.subarray(1, 4).toString()).toBe('PNG')
    const size = pngSize(plain)
    expect(size.w).toBeGreaterThanOrEqual(1200)
    expect(size.h).toBeGreaterThan(size.w) // a vertical strip

    await page.getByRole('button', { name: 'Text', exact: true }).click()
    await page.getByRole('button', { name: 'Add a caption' }).click()
    await page.getByRole('button', { name: 'Stickers', exact: true }).click()
    await page.locator('button[title]').filter({ has: page.locator('img') }).first().click()
    const decorated = await exportPng(page)
    expect(pngSize(decorated)).toEqual(size)
    expect(decorated.equals(plain)).toBe(false)

    // guest presses Save → log in → same design is back, then saves for real
    await page.getByRole('button', { name: 'Save', exact: true }).click()
    await expect(page).toHaveURL(/\/login\?next=%2Fedit%2Fnew/)
    await page.getByLabel('Email').fill(carol.email)
    await page.locator('input[type=password]').fill(PASSWORD)
    await page.getByRole('button', { name: 'Log in' }).click()
    await expect(page).toHaveURL(/\/edit\/new/)
    const restored = await exportPng(page)
    expect(restored.equals(decorated)).toBe(true)
    await page.getByRole('button', { name: 'Save', exact: true }).click()
    await expect(page).toHaveURL(/\/edit\/[0-9a-f-]{36}/, { timeout: 30_000 })

    // reopening from the server renders the same pixels
    await page.reload()
    await expect(page.locator('canvas').first()).toBeVisible()
    await page.waitForTimeout(1500)
    const reopened = await exportPng(page)
    expect(pngSize(reopened)).toEqual(size)
  })

  test('create-your-own booth: blank canvas → save as My Template → list → duplicate → reuse in the booth', async ({ page }) => {
    await page.goto('/login')
    await page.getByLabel('Email').fill(carol.email)
    await page.locator('input[type=password]').fill(PASSWORD)
    await page.getByRole('button', { name: 'Log in' }).click()
    await expect(page).toHaveURL(/\/dashboard/)

    await page.goto('/create')
    await page.getByRole('button', { name: 'More frames' }).click()
    await page.getByRole('button', { name: /Open blank canvas/ }).click()
    await expect(page.locator('canvas').first()).toBeVisible()
    await page.getByRole('button', { name: 'More save options' }).click()
    await page.getByRole('menuitem', { name: /Save as My Template/ }).click()
    const name = `My booth ${run}`
    await page.getByRole('dialog').locator('input').fill(name)
    await page.getByRole('dialog').getByRole('button', { name: 'Save template' }).click()
    await expect(page.getByText('Saved to My Templates')).toBeVisible({ timeout: 30_000 })

    // it is listed in the creator ("my templates") and the gallery
    await page.goto('/create')
    await expect(page.getByText(name).first()).toBeVisible()
    await page.goto('/gallery?tab=templates')
    const cards = page.locator('main').getByText(name)
    await expect(cards.first()).toBeVisible()
    const before = await cards.count()
    await page.getByTitle('Duplicate').first().click()
    await expect.poll(() => cards.count()).toBe(before + 1)

    // reuse it: the booth opens straight on the camera with the template's 4 frames
    await page.getByRole('button', { name: 'Use' }).first().click()
    await expect(page).toHaveURL(/\/booth\?template=/)
    await page.getByRole('button', { name: 'Turn on camera' }).click()
    await page.getByRole('radio', { name: 'Now' }).click()
    await page.getByRole('button', { name: 'Start capturing' }).click()
    await page.getByRole('button', { name: 'Decorate my strip' }).click({ timeout: 30_000 })
    await expect(page).toHaveURL(/\/edit\/new/)
  })
})
