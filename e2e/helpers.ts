import { expect, test, type Page } from '@playwright/test'

export const run = Date.now().toString(36)
export const PASSWORD = 'booth-pass-123'
export const MAILPIT = process.env.MAILPIT_URL ?? 'http://127.0.0.1:54324'

export async function signUp(page: Page, name: string, email: string) {
  await page.goto('/signup')
  await page.getByLabel('Your name').fill(name)
  await page.getByLabel('Email').fill(email)
  await page.getByLabel('Password').fill(PASSWORD)
  await page.getByRole('button', { name: 'Create account' }).click()
  await expect(page).toHaveURL(/\/dashboard/)
}

export async function logIn(page: Page, email: string, password = PASSWORD) {
  await page.goto('/login')
  await page.getByLabel('Email').fill(email)
  await page.locator('input[type=password]').fill(password)
  await page.getByRole('button', { name: 'Log in' }).click()
  await expect(page).toHaveURL(/\/dashboard/)
}

/** A small valid JPEG generated in the browser, for upload inputs. */
export async function makeJpeg(page: Page, color = '#d9402b'): Promise<Buffer> {
  const b64 = await page.evaluate(async (c) => {
    const cv = document.createElement('canvas'); cv.width = 640; cv.height = 480
    const ctx = cv.getContext('2d')!; ctx.fillStyle = c; ctx.fillRect(0, 0, 640, 480)
    ctx.fillStyle = '#fff'; ctx.font = '80px sans-serif'; ctx.fillText('SNAP', 180, 280)
    return cv.toDataURL('image/jpeg', 0.9).split(',')[1]
  }, color)
  return Buffer.from(b64, 'base64')
}

/** Shoot `n` photos with the (fake) camera in the booth and land in the editor. */
export async function shootStrip(page: Page, n: number) {
  await page.goto('/booth')
  // count step: start from whatever is selected, adjust with +/- to reach n
  for (let i = 0; i < 12; i++) await page.getByRole('button', { name: 'Fewer' }).click()
  for (let i = 1; i < n; i++) await page.getByRole('button', { name: 'More' }).click()
  await page.getByRole('button', { name: 'Choose layout' }).click()
  await page.getByRole('button', { name: 'Choose theme' }).click()
  await page.getByRole('button', { name: 'Enter the booth' }).click()
  await page.getByRole('button', { name: 'Turn on camera' }).click()
  await page.getByRole('radio', { name: 'Now' }).click()
  await page.getByRole('button', { name: 'Start capturing' }).click()
  // the booth moves to the review step by itself once every frame is filled
  await page.getByRole('button', { name: 'Decorate my strip' }).click({ timeout: 30_000 })
  await expect(page).toHaveURL(/\/edit\/new/)
  await expect(page.locator('canvas').first()).toBeVisible()
}

/** Fail a test if any page (including popups and extra contexts' pages opened from it) throws. */
export function failOnPageErrors() {
  const errors: string[] = []
  test.beforeEach(({ page, context }) => {
    const hook = (p: Page) => p.on('pageerror', (e) => errors.push(`${p.url()}: ${e.message}`))
    hook(page); context.on('page', hook)
  })
  test.afterEach(() => { expect(errors.splice(0), 'uncaught errors in the page').toEqual([]) })
}
