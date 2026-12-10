import { test, expect, type Browser } from '@playwright/test'
import { MAILPIT, PASSWORD, failOnPageErrors, logIn, makeJpeg, run, shootStrip, signUp } from './helpers'

const alice = { name: 'Alice E2E', email: `alice-${run}@example.test` }
const bob = { name: 'Bob E2E', email: `bob-${run}@example.test` }

async function imageLoaded(page: import('@playwright/test').Page, selector: string) {
  await expect.poll(() => page.locator(selector).first().evaluate((img: HTMLImageElement) => img.complete && img.naturalWidth > 0), { timeout: 20_000 }).toBe(true)
}

failOnPageErrors()

test.describe.serial('SNAPROOM end to end', () => {
  let shareUrl = ''
  let inviteUrl = ''
  let communityUrl = ''

  test('landing page and guest booth', async ({ page }) => {
    await page.goto('/')
    await expect(page.getByRole('heading', { name: /Step inside/ })).toBeVisible()
    await page.getByRole('link', { name: 'Start the booth' }).first().click()
    await expect(page).toHaveURL(/\/booth/)
    // camera is NOT started until the user asks
    await page.getByRole('button', { name: 'Choose layout' }).click()
    await page.getByRole('button', { name: 'Choose theme' }).click()
    await page.getByRole('button', { name: 'Enter the booth' }).click()
    await expect(page.getByRole('button', { name: 'Turn on camera' })).toBeVisible()
    expect(await page.evaluate(() => document.querySelector('video')?.srcObject ?? null)).toBeNull()
  })

  test('sign up, shoot a 3-photo strip with the camera, save, share by QR, revoke', async ({ page, browser }) => {
    await signUp(page, alice.name, alice.email)
    await shootStrip(page, 3)

    await page.getByRole('button', { name: 'Save', exact: true }).click()
    await expect(page).toHaveURL(/\/edit\/[0-9a-f-]{36}/, { timeout: 30_000 })

    await page.getByRole('button', { name: 'Share' }).click()
    await page.getByRole('button', { name: 'Create share link' }).click()
    const linkText = page.locator('text=/\\/s\\/[A-Za-z0-9_-]+/').first()
    await expect(linkText).toBeVisible()
    shareUrl = (await linkText.textContent())!.trim().match(/https?:\/\/\S+\/s\/[A-Za-z0-9_-]+/)![0]
    await expect(page.locator('img[alt*="QR"]').first()).toBeVisible()

    // an anonymous visitor sees the strip, streamed through the share function
    const anon = await browser.newContext()
    const v = await anon.newPage()
    await v.goto(shareUrl)
    await imageLoaded(v, 'main img')
    const src = await v.locator('main img').first().getAttribute('src')
    expect(src).toMatch(/\/(functions\/v1|api)\/share\?/)
    expect(src).not.toContain('/storage/')

    // revoke → the visitor loses access on reload
    await page.getByRole('button', { name: 'Turn off' }).first().click()
    await v.reload()
    await expect(v.getByRole('heading', { name: 'Link turned off' })).toBeVisible()
    await anon.close()

    // it is in the gallery
    await page.goto('/gallery')
    await expect(page.locator('main img').first()).toBeVisible()
  })

  test('shared room: invite, join from another account, realtime photo sync', async ({ page, browser }) => {
    await logIn(page, alice.email)
    await page.goto('/rooms')
    await page.getByPlaceholder(/Name it/).fill(`Room ${run}`)
    await page.getByRole('button', { name: 'Create' }).click()
    await expect(page).toHaveURL(/\/rooms\/[0-9a-f-]{36}/)
    await page.getByRole('button', { name: /Invite & members/ }).click()
    const invite = page.locator('text=/\\/join\\/[A-Za-z0-9_-]+/').first()
    inviteUrl = (await invite.textContent())!.match(/https?:\/\/\S+\/join\/[A-Za-z0-9_-]+/)![0]
    await page.keyboard.press('Escape')

    const ctxB = await browser.newContext({ permissions: ['camera'] })
    const b = await ctxB.newPage()
    await signUp(b, bob.name, bob.email)
    await b.goto(inviteUrl)
    await b.getByRole('button', { name: 'Join the booth' }).click()
    await expect(b).toHaveURL(/\/rooms\/[0-9a-f-]{36}/)

    // Bob uploads; Alice sees it appear without reloading
    const roomImgs = page.locator('main img[src*="room-photos"]')
    const before = await roomImgs.count()
    await b.locator('input[type=file]').first().setInputFiles({ name: 'b.jpg', mimeType: 'image/jpeg', buffer: await makeJpeg(b, '#2b6cd9') })
    await expect.poll(() => roomImgs.count(), { timeout: 20_000 }).toBe(before + 1)
    await imageLoaded(page, 'main img[src*="room-photos"]')
    await ctxB.close()
  })

  test('community: publish a template, another user uses a copy', async ({ page, browser }) => {
    await logIn(page, alice.email)
    await shootStrip(page, 2)
    await page.getByRole('button', { name: 'More save options' }).click()
    await page.getByRole('menuitem', { name: /Publish to community/ }).click()
    const dlg = page.getByRole('dialog')
    await dlg.locator('input.field').first().fill(`E2E booth ${run}`)
    await dlg.locator('input[type=checkbox]').check()
    await dlg.getByRole('button', { name: 'Publish' }).click()
    await expect(page).toHaveURL(/\/community\/[0-9a-f-]{36}/, { timeout: 30_000 })
    communityUrl = page.url()
    await imageLoaded(page, 'main img')

    const ctxB = await browser.newContext()
    const b = await ctxB.newPage()
    await logIn(b, bob.email)
    await b.goto(communityUrl)
    await b.getByRole('button', { name: /Use this template/ }).click()
    await expect(b).toHaveURL(/\/booth\?template=/)
    await b.goto('/gallery?tab=templates')
    await expect(b.getByText(`E2E booth ${run}`).first()).toBeVisible()
    await ctxB.close()
  })

  test('password reset through the emailed link', async ({ page }) => {
    await page.goto('/forgot-password')
    await page.getByLabel('Email').fill(alice.email)
    await page.getByRole('button', { name: 'Send reset link' }).click()
    let link = ''
    await expect.poll(async () => {
      const res = await fetch(`${MAILPIT}/api/v1/search?query=${encodeURIComponent(`to:"${alice.email}"`)}`)
      const list = await res.json()
      const msg = list.messages?.find((m: { Subject: string }) => /reset/i.test(m.Subject))
      if (!msg) return ''
      const full = await (await fetch(`${MAILPIT}/api/v1/message/${msg.ID}`)).json()
      link = (full.HTML as string).match(/href="([^"]+)"/)?.[1]?.replace(/&amp;/g, '&') ?? ''
      return link
    }, { timeout: 20_000 }).not.toBe('')
    await page.goto(link)
    await expect(page).toHaveURL(/\/reset-password/)
    await page.getByLabel('New password').fill('new-booth-pass-456')
    await page.getByLabel('Confirm password').fill('new-booth-pass-456')
    await page.getByRole('button', { name: 'Update password' }).click()
    await expect(page).toHaveURL(/\/dashboard/)
    await page.context().clearCookies()
    await page.evaluate(() => localStorage.clear())
    await logIn(page, alice.email, 'new-booth-pass-456')
    void PASSWORD
  })
})
