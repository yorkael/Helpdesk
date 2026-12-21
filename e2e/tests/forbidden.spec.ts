import { accounts } from '../src/accounts.ts'
import { ApiUser, uniqueToken } from '../src/api.ts'
import { signIn } from '../src/session.ts'
import { expect, test } from '../src/test.ts'

const FORBIDDEN = "You don't have access to this page"

test('a client who opens the ticket list gets the forbidden page, keeps the session and asks for no tickets', async ({ page }) => {
  await page.goto('/login')
  await signIn(page, accounts.client)
  // The home page asks for the client's own tickets; only what opening /tickets asks for counts here.
  await expect(page.getByText(/^(You have no tickets yet\.|Showing \d+ of \d+ tickets?)$/)).toBeVisible()
  const asked: string[] = []
  page.on('request', (sent) => {
    const path = new URL(sent.url()).pathname
    if (path.startsWith('/api/')) asked.push(path)
  })

  await page.goto('/tickets')

  await expect(page.getByRole('heading', { level: 1, name: FORBIDDEN })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Sign out' })).toBeVisible()
  await expect(page).toHaveTitle('Tickets - Helpdesk')
  // A full load restores the session (the refresh and /me) and nothing else: the guard stops the page first.
  expect(asked, 'API requests after opening /tickets').toEqual(['/api/auth/refresh', '/api/auth/me'])
})

for (const who of [accounts.agent, accounts.admin]) {
  test(`an ${who.role} who opens the new ticket form gets the forbidden page and keeps the session`, async ({ page }) => {
    await page.goto('/login')
    await signIn(page, who)

    await page.goto('/tickets/new')

    await expect(page.getByRole('heading', { level: 1, name: FORBIDDEN })).toBeVisible()
    await expect(page.getByRole('button', { name: 'Sign out' })).toBeVisible()
  })
}

test("a client cannot see another client's ticket, by the list or by its address", async ({ page }) => {
  const other = await ApiUser.signIn(accounts.otherClient)
  const ticket = await other.createTicket(`${uniqueToken()} someone else's ticket`)
  await other.dispose()
  await page.goto('/login')
  await signIn(page, accounts.client)

  // Once the list has loaded, whatever this client's other tests left in it.
  await expect(page.getByText(/^(You have no tickets yet\.|Showing \d+ of \d+ tickets?)$/)).toBeVisible()
  await expect(page.getByRole('link', { name: ticket.title })).toHaveCount(0)

  await page.goto(`/tickets/${ticket.id}`)

  await expect(page.getByRole('heading', { level: 1, name: 'Ticket not found' })).toBeVisible()
  await expect(page.getByText(ticket.title)).toHaveCount(0)
  await expect(page.getByRole('button', { name: 'Sign out' })).toBeVisible()
})
