import { execSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { expect, test, type Browser, type Page } from '@playwright/test'

/** Unique per run; set E2E_RUN to know the test accounts' emails in advance (e.g. to delete them after a live run). */
export const run = process.env.E2E_RUN || Date.now().toString(36)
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

/** A value from the environment, or from .env.local (the same file Vite reads). */
export function viteEnv(name: string) {
  if (process.env[name]) return process.env[name]!
  const file = readFileSync(new URL('../.env.local', import.meta.url), 'utf8')
  return file.match(new RegExp(`^${name}=(.*)$`, 'm'))?.[1].trim() ?? ''
}

/** Run SQL as the database owner on the local stack (only used to fast-forward clocks). */
export function sql(query: string) {
  return execSync(`docker exec -i supabase_db_snaproom psql -U postgres -d postgres -v ON_ERROR_STOP=1 -tA`, { input: query, encoding: 'utf8' })
}

/** A new person in their own browser context: signed up, with a username. */
export async function person(browser: Browser, name: string, tag: string) {
  const context = await browser.newContext({ permissions: ['camera', 'microphone', 'clipboard-read', 'clipboard-write'] })
  const page = await context.newPage()
  const errors: string[] = []
  page.on('pageerror', (e) => errors.push(e.message))
  const email = `${tag}-${run}@example.com`
  await signUp(page, name, email)
  const username = `${tag}_${run}`.slice(0, 24)
  await page.goto('/settings')
  await page.getByRole('textbox', { name: 'Username' }).fill(username)
  await page.getByRole('button', { name: 'Save profile' }).click()
  await expect(page.getByText('Profile saved')).toBeVisible()
  return { context, page, username, email, name, errors }
}
export type Person = Awaited<ReturnType<typeof person>>

/**
 * Call the API as whoever is signed in on `page` (or as an anonymous visitor), the way a
 * curious user could from the browser console. Returns the HTTP status and parsed body.
 */
export async function api(page: Page, path: string, body?: unknown) {
  return page.evaluate(async ({ url, anon, path, body }) => {
    const store = [localStorage, sessionStorage].find((s) => Object.keys(s).some((k) => k.startsWith('sb-') && k.endsWith('-auth-token')))
    const key = store && Object.keys(store).find((k) => k.startsWith('sb-') && k.endsWith('-auth-token'))
    const token = store && key ? JSON.parse(store.getItem(key)!).access_token as string : anon
    const r = await fetch(`${url}${path}`, {
      method: body === undefined ? 'GET' : 'POST',
      headers: { apikey: anon, Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body),
    })
    const text = await r.text()
    let data: unknown = text
    try { data = JSON.parse(text) } catch { /* plain text */ }
    return { status: r.status, data }
  }, { url: viteEnv('VITE_SUPABASE_URL'), anon: viteEnv('VITE_SUPABASE_ANON_KEY'), path, body })
}
export const rpc = (page: Page, fn: string, args: Record<string, unknown> = {}) => api(page, `/rest/v1/rpc/${fn}`, args)

/** `a` sends `b` a friend request from b's profile and `b` accepts it from Requests. */
export async function befriend(a: Person, b: Person) {
  await a.page.goto(`/u/${b.username}`)
  await a.page.getByRole('button', { name: 'Add friend' }).click()
  await expect(a.page.getByTestId('friend-action')).toContainText('Request sent')
  await b.page.goto('/friends/requests')
  await b.page.getByRole('button', { name: `Accept ${a.name}’s request` }).click()
  await expect(b.page.getByTestId('request-received').filter({ hasText: a.name })).toHaveCount(0)
}
