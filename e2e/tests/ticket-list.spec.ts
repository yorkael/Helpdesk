import type { Page } from '@playwright/test'
import { accounts } from '../src/accounts.ts'
import { ApiUser, uniqueToken, type Ticket } from '../src/api.ts'
import { signIn } from '../src/session.ts'
import { expect, test } from '../src/test.ts'

// Each test makes its own tickets under its own token, so the counts below are those of the token, not of the stack.

function results(page: Page) {
  const region = page.getByRole('region', { name: 'Results' })
  return {
    summary: region.getByRole('status'),
    // The header row has no link; every ticket row has one, to the ticket.
    rows: region.getByRole('row').filter({ has: page.getByRole('link') }),
  }
}

async function search(page: Page, text: string) {
  await page.getByLabel('Search tickets').fill(text)
  await page.getByLabel('Search tickets').press('Enter')
}

async function createTickets(token: string, count: number): Promise<Ticket[]> {
  const client = await ApiUser.signIn(accounts.client)
  const tickets: Ticket[] = []
  for (let n = 1; n <= count; n++) {
    tickets.push(await client.createTicket(`${token} #${String(n).padStart(2, '0')}`))
  }
  await client.dispose()
  return tickets
}

test('an admin pages through a search of 21 tickets, and the address keeps the search and the page', async ({ page }) => {
  const token = uniqueToken()
  await createTickets(token, 21)
  await page.goto('/login')
  await signIn(page, accounts.admin)

  await search(page, token)

  const list = results(page)
  await expect(page).toHaveURL(`/tickets?search=${token}`)
  await expect(list.summary).toHaveText('Showing 1–20 of 21 tickets')
  await expect(list.rows).toHaveCount(20)
  await expect(list.rows.first()).toContainText(`${token} #21`)

  await page.getByRole('navigation', { name: 'Pages' }).getByRole('link', { name: 'Next page' }).click()

  await expect(page).toHaveURL(`/tickets?page=2&search=${token}`)
  await expect(list.summary).toHaveText('Showing 21 of 21 tickets')
  await expect(list.rows).toHaveCount(1)
  await expect(list.rows.first()).toContainText(`${token} #01`)

  await page.reload()

  await expect(list.summary).toHaveText('Showing 21 of 21 tickets')
  await expect(page.getByLabel('Search tickets')).toHaveValue(token)

  await page.getByRole('navigation', { name: 'Pages' }).getByRole('link', { name: 'Previous page' }).click()

  await expect(page).toHaveURL(`/tickets?search=${token}`)
  await expect(list.summary).toHaveText('Showing 1–20 of 21 tickets')
})

test('an admin filters a search by status, sees the filter named, and clears it', async ({ page }) => {
  const token = uniqueToken()
  const [first, second] = await createTickets(token, 3)
  const admin = await ApiUser.signIn(accounts.admin)
  const agent = await ApiUser.signIn(accounts.agent)
  for (const ticket of [first, second]) {
    await admin.assign(ticket, agent.id)
    await admin.setStatus(ticket, 'InProgress')
  }
  await admin.dispose()
  await agent.dispose()
  await page.goto('/login')
  await signIn(page, accounts.admin)
  await search(page, token)
  const list = results(page)
  await expect(list.summary).toHaveText('Showing 1–3 of 3 tickets')

  // The filters take their value from the address. Right after a change, the select shows its previous value for 1 to 3
  // frames while React Router applies the new address in a transition, so the test waits for the value it expects.
  await page.getByLabel('Status').selectOption({ label: 'In progress' })
  await expect(page.getByLabel('Status')).toHaveValue('InProgress')

  await expect(page).toHaveURL(`/tickets?status=InProgress&search=${token}`)
  await expect(list.summary).toHaveText('Showing 1–2 of 2 tickets')
  await expect(list.rows.filter({ hasText: first.title })).toHaveCount(1)
  await expect(list.rows.filter({ hasText: second.title })).toHaveCount(1)
  await expect(page.getByText(`Filtered by status In progress, search “${token}”`)).toBeVisible()

  await page.getByRole('button', { name: 'Clear filters' }).click()

  await expect(page).toHaveURL('/tickets')
  await expect(page.getByLabel('Status')).toHaveValue('')
  await expect(page.getByLabel('Search tickets')).toHaveValue('')
})

test('a search with a single result names it in the singular', async ({ page }) => {
  const token = uniqueToken()
  const [only] = await createTickets(token, 1)
  await page.goto('/login')
  await signIn(page, accounts.admin)

  await search(page, token)

  const list = results(page)
  await expect(list.summary).toHaveText('Showing 1 of 1 ticket')
  await expect(list.rows).toHaveCount(1)
  await expect(list.rows.first()).toContainText(only.title)
})

test('an agent sees their own and unassigned tickets, and "Assigned to me" keeps only their own', async ({ page }) => {
  const token = uniqueToken()
  const [mine, unassigned, someoneElses] = await createTickets(token, 3)
  const admin = await ApiUser.signIn(accounts.admin)
  const agent = await ApiUser.signIn(accounts.agent)
  const otherAgent = await ApiUser.signIn(accounts.otherAgent)
  await admin.assign(mine, agent.id)
  await admin.assign(someoneElses, otherAgent.id)
  for (const user of [admin, agent, otherAgent]) await user.dispose()
  await page.goto('/login')
  await signIn(page, accounts.agent)

  await search(page, token)

  const list = results(page)
  await expect(list.summary).toHaveText('Showing 1–2 of 2 tickets')
  await expect(list.rows.filter({ hasText: mine.title })).toHaveCount(1)
  await expect(list.rows.filter({ hasText: unassigned.title })).toHaveCount(1)
  await expect(list.rows.filter({ hasText: someoneElses.title })).toHaveCount(0)

  // Not check(): it reads the box right after the click, when this box, which takes its value from the address, still
  // shows the previous value for 1 to 3 frames while React Router applies the new address in a transition.
  await page.getByLabel('Assigned to me').click()
  await expect(page.getByLabel('Assigned to me')).toBeChecked()

  await expect(list.summary).toHaveText('Showing 1 of 1 ticket')
  await expect(list.rows.filter({ hasText: mine.title })).toHaveCount(1)
})
