import type { Page } from '@playwright/test'
import { accounts } from '../src/accounts.ts'
import { ApiUser, uniqueToken, type Ticket } from '../src/api.ts'
import { signIn } from '../src/session.ts'
import { expect, test } from '../src/test.ts'

async function newTicket(): Promise<Ticket> {
  const client = await ApiUser.signIn(accounts.client)
  const ticket = await client.createTicket(`${uniqueToken()} webcam is not detected`)
  await client.dispose()
  return ticket
}

function comments(page: Page) {
  const section = page.getByRole('region', { name: /^Comments/ })
  return { section, items: section.getByRole('listitem') }
}

test('a client is asked for text first, then adds a comment that shows up in the list', async ({ page }) => {
  const ticket = await newTicket()
  await page.goto('/login')
  await signIn(page, accounts.client)
  await page.goto(`/tickets/${ticket.id}`)
  const { section, items } = comments(page)
  await expect(section.getByRole('heading', { level: 2, name: 'Comments (0)' })).toBeVisible()

  await section.getByRole('button', { name: 'Add comment' }).click()

  await expect(section.getByText('Write a comment.')).toBeVisible()
  await expect(section.getByLabel('Add a comment')).toBeFocused()

  await section.getByLabel('Add a comment').fill('I already tried another USB port.')
  const added = page.waitForResponse(
    (response) => response.request().method() === 'POST' && response.url().endsWith(`/api/tickets/${ticket.id}/comments`),
  )
  await section.getByRole('button', { name: 'Add comment' }).click()
  expect((await added).status(), 'answer to adding the comment').toBe(201)

  await expect(section.getByRole('heading', { level: 2, name: 'Comments (1)' })).toBeVisible()
  await expect(items).toHaveCount(1)
  await expect(items.first()).toContainText(accounts.client.name)
  await expect(items.first()).toContainText('I already tried another USB port.')
  await expect(section.getByLabel('Add a comment')).toHaveValue('')
  await expect(section.getByLabel('Internal note')).toHaveCount(0)
})

test('an agent adds an internal note, marked as such', async ({ page }) => {
  const ticket = await newTicket()
  await page.goto('/login')
  await signIn(page, accounts.agent)
  await page.goto(`/tickets/${ticket.id}`)
  const { section, items } = comments(page)

  await section.getByLabel('Add a comment').fill('Driver 31.0 is known to cause this.')
  await section.getByLabel('Internal note').check()
  await section.getByRole('button', { name: 'Add comment' }).click()

  await expect(section.getByRole('heading', { level: 2, name: 'Comments (1)' })).toBeVisible()
  await expect(items.first()).toContainText('Driver 31.0 is known to cause this.')
  await expect(items.first()).toContainText('Internal')
  await expect(items.first()).toContainText(accounts.agent.name)
})

test('a client sees the public comments of their ticket and none of the internal notes', async ({ page }) => {
  const ticket = await newTicket()
  const agent = await ApiUser.signIn(accounts.agent)
  await agent.comment(ticket, 'Can you send a photo of the settings?')
  await agent.comment(ticket, 'Staff only: check the driver first.', true)
  await agent.dispose()
  await page.goto('/login')
  await signIn(page, accounts.client)

  await page.goto(`/tickets/${ticket.id}`)

  const { section, items } = comments(page)
  await expect(section.getByRole('heading', { level: 2, name: 'Comments (1)' })).toBeVisible()
  await expect(items).toHaveCount(1)
  await expect(items.first()).toContainText('Can you send a photo of the settings?')
  await expect(section.getByText('Staff only: check the driver first.')).toHaveCount(0)
})
