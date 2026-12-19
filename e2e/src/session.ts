import { expect, type Page } from '@playwright/test'
import { password, type Account } from './accounts.ts'

/** Signs in from the sign-in page and waits until the app shows the signed-in header. */
export async function signIn(page: Page, who: Account): Promise<void> {
  await page.getByLabel('Email').fill(who.email)
  await page.getByLabel('Password').fill(password)
  await page.getByRole('button', { name: 'Sign in', exact: true }).click()
  await expect(page.getByRole('button', { name: 'Sign out' })).toBeVisible()
}

/** The refresh token the app keeps for the next visit, or null once the session has ended. */
export function savedRefreshToken(page: Page): Promise<string | null> {
  return page.evaluate(() => window.localStorage.getItem('helpdesk.refreshToken'))
}
