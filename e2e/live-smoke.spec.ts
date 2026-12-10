import { expect, test } from '@playwright/test'
import { failOnPageErrors, shootStrip } from './helpers'

/**
 * Guest-only smoke test for a deployed site. It creates no account and stores nothing.
 *   E2E_BASE_URL=https://your-app.vercel.app npx playwright test e2e/live-smoke.spec.ts --trace off
 */
failOnPageErrors()

test('landing, community and an invalid share link load against the real backend', async ({ page }) => {
  await page.goto('/')
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible()
  await expect(page.getByText(/isn.t connected yet/i)).toHaveCount(0)

  // Community reads published templates straight from Supabase as an anonymous visitor
  const list = page.waitForResponse((r) => r.url().includes('/rest/v1/community_feed'))
  await page.goto('/community')
  expect((await list).status()).toBe(200)

  // Share links go through the server function (Vercel /api or Supabase /functions/v1), which looks the token up in the database
  const lookup = page.waitForResponse((r) => /\/(api|functions\/v1)\/share$/.test(new URL(r.url()).pathname) && r.request().method() === 'POST')
  await page.goto('/s/not-a-real-token-000000')
  expect((await lookup).status()).toBe(404)
  await expect(page.getByText(/not valid/i)).toBeVisible()
})

test('a guest can shoot, decorate and download a strip without an account', async ({ page }) => {
  await shootStrip(page, 2)
  await page.getByRole('button', { name: 'Download' }).click()
  const dl = page.waitForEvent('download')
  await page.getByRole('menuitem', { name: /High-res PNG/ }).click()
  const file = await dl
  expect(file.suggestedFilename()).toMatch(/\.png$/)
})
