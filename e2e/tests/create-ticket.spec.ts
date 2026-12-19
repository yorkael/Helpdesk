import { accounts } from '../src/accounts.ts'
import { uniqueToken } from '../src/api.ts'
import { signIn } from '../src/session.ts'
import { expect, test } from '../src/test.ts'

test('a client creates a ticket from the home page, after the form points out what is missing', async ({ page }) => {
  const title = `${uniqueToken()} printer prints blank pages`
  await page.goto('/login')
  await signIn(page, accounts.client)

  await page.getByRole('link', { name: 'New ticket' }).click()
  await expect(page).toHaveURL('/tickets/new')
  await expect(page).toHaveTitle('New ticket - Helpdesk')

  await page.getByRole('button', { name: 'Create ticket' }).click()

  await expect(page.getByText('Enter a title.')).toBeVisible()
  await expect(page.getByText('Describe the problem.')).toBeVisible()
  await expect(page.getByText('Choose a category.')).toBeVisible()
  await expect(page.getByText('Choose a priority.')).toBeVisible()
  await expect(page.getByLabel('Title')).toBeFocused()

  await page.getByLabel('Title').fill(title)
  await page.getByLabel('Description').fill('Every page comes out blank since this morning.')
  await page.getByLabel('Category').selectOption({ label: 'Technical issue' })
  await page.getByLabel('Priority').selectOption({ label: 'High' })
  const created = page.waitForResponse(
    (response) => response.request().method() === 'POST' && new URL(response.url()).pathname === '/api/tickets',
  )
  await page.getByRole('button', { name: 'Create ticket' }).click()
  expect((await created).status(), 'answer to creating the ticket').toBe(201)

  await expect(page).toHaveURL(/\/tickets\/[0-9a-f-]{36}$/)
  await expect(page).toHaveTitle('Ticket - Helpdesk')
  const heading = page.getByRole('heading', { level: 1, name: title })
  await expect(heading).toBeVisible()
  await expect(heading).toBeFocused()
  await expect(page.getByRole('definition').filter({ hasText: /^Technical issue$/ })).toBeVisible()
  await expect(page.getByRole('definition').filter({ hasText: /^High$/ })).toBeVisible()

  await page.goBack()

  await expect(page).toHaveURL('/')
  await expect(page.getByRole('link', { name: title })).toBeVisible()
})
