import type { Page } from '@playwright/test'
import { accounts } from '../src/accounts.ts'
import { ApiUser, uniqueToken, type Ticket } from '../src/api.ts'
import { signIn } from '../src/session.ts'
import { expect, test } from '../src/test.ts'

async function newTicket(): Promise<Ticket> {
  const client = await ApiUser.signIn(accounts.client)
  const ticket = await client.createTicket(`${uniqueToken()} laptop fan is very loud`)
  await client.dispose()
  return ticket
}

function detail(page: Page, value: string | RegExp) {
  return page.getByRole('definition').filter({ hasText: value })
}

test('an agent takes an unassigned ticket and moves it to In progress and then to Resolved', async ({ page }) => {
  const ticket = await newTicket()
  await page.goto('/login')
  await signIn(page, accounts.agent)
  await page.goto(`/tickets/${ticket.id}`)
  const actions = page.getByRole('region', { name: 'Manage ticket' })
  await expect(detail(page, /^Unassigned$/)).toBeVisible()
  await expect(actions.getByText('Assign the ticket before starting work on it.')).toBeVisible()

  await actions.getByRole('button', { name: 'Assign to me' }).click()

  await expect(actions.getByRole('status')).toHaveText('Ticket assigned to you.')
  await expect(detail(page, new RegExp(`^${accounts.agent.name}$`))).toBeVisible()
  await expect(actions.getByRole('button', { name: 'Assign to me' })).toHaveCount(0)
  await expect(page.getByRole('heading', { level: 1, name: ticket.title })).toBeFocused()

  await actions.getByLabel('Status').selectOption({ label: 'In progress' })
  await actions.getByRole('button', { name: 'Change status' }).click()

  await expect(actions.getByRole('status')).toHaveText('Status changed to In progress.')
  await expect(detail(page, /^In progress$/)).toBeVisible()

  await actions.getByLabel('Status').selectOption({ label: 'Resolved' })
  await actions.getByRole('button', { name: 'Change status' }).click()

  await expect(actions.getByRole('status')).toHaveText('Status changed to Resolved.')
  await expect(detail(page, /^Resolved$/)).toBeVisible()
})

test('neither a client nor an agent gets the history, and a client gets no "Manage ticket"', async ({ page }) => {
  const ticket = await newTicket()

  await page.goto('/login')
  await signIn(page, accounts.client)
  await page.goto(`/tickets/${ticket.id}`)
  await expect(page.getByRole('heading', { level: 1, name: ticket.title })).toBeVisible()
  await expect(page.getByRole('heading', { level: 2, name: /^Comments/ })).toBeVisible()
  await expect(page.getByRole('heading', { name: 'Manage ticket' })).toHaveCount(0)
  await expect(page.getByRole('heading', { name: 'History' })).toHaveCount(0)

  await page.getByRole('button', { name: 'Sign out' }).click()
  await signIn(page, accounts.agent)
  await page.goto(`/tickets/${ticket.id}`)
  await expect(page.getByRole('heading', { level: 2, name: 'Manage ticket' })).toBeVisible()
  await expect(page.getByRole('heading', { level: 2, name: /^Comments/ })).toBeVisible()
  await expect(page.getByRole('heading', { name: 'History' })).toHaveCount(0)
})
