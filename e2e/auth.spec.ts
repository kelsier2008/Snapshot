import { expect, test } from '@playwright/test'
import { PASSWORD, failOnPageErrors, run, signUp } from './helpers'

failOnPageErrors()

test('stays signed in on this computer, remembers the email, and forgets both on a shared computer', async ({ page, context }) => {
  const email = `remember-${run}@example.com`
  await signUp(page, 'Remy', email) // "Keep me signed in" is ticked by default

  // a new tab (or coming back later) is still signed in
  const tab = await context.newPage()
  await tab.goto('/dashboard')
  await expect(tab).toHaveURL(/\/dashboard/)
  await tab.close()

  // after logging out, the email is already filled in and only the password is needed
  await page.goto('/settings')
  await page.getByRole('button', { name: 'Log out' }).first().click()
  await page.goto('/login')
  await expect(page.getByLabel('Email')).toHaveValue(email)
  await expect(page.getByLabel('Password')).toBeFocused()

  // "Not you?" clears it
  await page.getByRole('button', { name: /Not you/ }).click()
  await expect(page.getByLabel('Email')).toHaveValue('')

  // shared computer: untick, log in, and the session lives only in this tab
  await page.getByLabel('Email').fill(email)
  await page.getByLabel('Password').fill(PASSWORD)
  await page.getByLabel(/Keep me signed in/).uncheck()
  await page.getByRole('button', { name: 'Log in' }).click()
  await expect(page).toHaveURL(/\/dashboard/)
  await page.reload()
  await expect(page).toHaveURL(/\/dashboard/) // a reload keeps the tab's session

  const other = await context.newPage()
  await other.goto('/dashboard')
  await expect(other).toHaveURL(/\/login/) // another tab is signed out
  await expect(other.getByLabel('Email')).toHaveValue('') // and nothing was remembered
  await expect(other.getByLabel(/Keep me signed in/)).not.toBeChecked()
  const keys = await other.evaluate(() => Object.keys(localStorage))
  expect(keys.filter((k) => k.includes('auth-token') || k === 'snaproom.lastEmail')).toEqual([])
})
