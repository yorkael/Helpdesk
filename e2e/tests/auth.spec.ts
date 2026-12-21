import { accounts } from '../src/accounts.ts'
import { expect, test } from '../src/test.ts'
import { savedRefreshToken, signIn } from '../src/session.ts'

const ENDED_ELSEWHERE = 'Your session ended in another tab. Please sign in again.'

const landings = [
  { who: accounts.admin, path: '/tickets', heading: 'Tickets' },
  { who: accounts.agent, path: '/tickets', heading: 'Tickets' },
  { who: accounts.client, path: '/', heading: 'Helpdesk' },
]

for (const { who, path, heading } of landings) {
  test(`signing in as ${who.role} lands on ${path}`, async ({ page }) => {
    await page.goto('/login')
    await signIn(page, who)

    await expect(page).toHaveURL(path)
    await expect(page.getByRole('heading', { level: 1, name: heading })).toBeVisible()
    await expect(page.getByRole('banner').getByText(who.name)).toBeVisible()
  })
}

test('a reload keeps the user signed in', async ({ page }) => {
  await page.goto('/login')
  await signIn(page, accounts.client)

  await page.reload()

  await expect(page).toHaveURL('/')
  await expect(page.getByText(`Signed in as ${accounts.client.name} (Client)`)).toBeVisible()
})

test('signing out returns to the sign-in page, without a notice, and forgets the session', async ({ page }) => {
  await page.goto('/login')
  await signIn(page, accounts.agent)

  await page.getByRole('button', { name: 'Sign out' }).click()

  await expect(page).toHaveURL('/login')
  await expect(page.getByRole('heading', { level: 1, name: 'Sign in' })).toBeVisible()
  await expect(page.getByText(/Please sign in again/)).toHaveCount(0)
  expect(await savedRefreshToken(page), 'saved refresh token').toBeNull()
})

test('a page asked for before signing in opens once the user signs in', async ({ page }) => {
  await page.goto('/tickets?status=Open')
  await expect(page).toHaveURL('/login')

  await signIn(page, accounts.admin)

  await expect(page).toHaveURL('/tickets?status=Open')
  await expect(page.getByRole('heading', { level: 1, name: 'Tickets' })).toBeVisible()
})

test('signing out in one tab ends the session in the other, with a notice', async ({ page, context }) => {
  await page.goto('/login')
  await signIn(page, accounts.client)
  const otherTab = await context.newPage()
  await otherTab.goto('/')
  await expect(otherTab.getByText(`Signed in as ${accounts.client.name} (Client)`)).toBeVisible()

  await page.getByRole('button', { name: 'Sign out' }).click()

  await expect(otherTab).toHaveURL('/login')
  await expect(otherTab.getByRole('status')).toHaveText(ENDED_ELSEWHERE)
  await expect(page.getByText(ENDED_ELSEWHERE)).toHaveCount(0)
})
