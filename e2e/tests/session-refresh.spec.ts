// Runs only on the "refresh" stack (see run.ps1), where the API gives out 1-minute access tokens.
import { accounts } from '../src/accounts.ts'
import { ApiUser, uniqueToken } from '../src/api.ts'
import { signIn } from '../src/session.ts'
import { expect, test } from '../src/test.ts'

// The API accepts a token for this long after it expires (ClockSkew in backend AuthenticationSetup.cs), plus a margin.
const ACCEPTED_AFTER_EXPIRY_MS = 30_000 + 3_000

interface Exchange {
  method: string
  path: string
  status: number
  authorization: string | undefined
}

test('a request made with an expired access token refreshes the session once and is sent again', async ({ page }) => {
  test.setTimeout(180_000)
  const client = await ApiUser.signIn(accounts.client)
  const ticket = await client.createTicket(`${uniqueToken()} laptop will not charge`)
  await client.dispose()

  await page.goto('/login')
  const login = page.waitForResponse((response) => new URL(response.url()).pathname === '/api/auth/login')
  await signIn(page, accounts.client)
  const { accessTokenExpiresAt } = (await (await login).json()) as { accessTokenExpiresAt: string }
  const usableUntil = Date.parse(accessTokenExpiresAt) + ACCEPTED_AFTER_EXPIRY_MS
  await expect(page.getByRole('link', { name: ticket.title })).toBeVisible()

  const exchanges: Exchange[] = []
  page.on('response', (response) => {
    const path = new URL(response.url()).pathname
    if (!path.startsWith('/api/')) return
    const request = response.request()
    exchanges.push({ method: request.method(), path, status: response.status(), authorization: request.headers().authorization })
  })

  // The page sits idle until the API no longer accepts the access token it holds.
  await expect
    .poll(() => Date.now(), { message: 'the access token has expired', timeout: 120_000, intervals: [1_000] })
    .toBeGreaterThan(usableUntil)

  await page.getByRole('link', { name: ticket.title }).click()

  await expect(page.getByRole('heading', { level: 1, name: ticket.title })).toBeVisible()
  await expect(page.getByRole('heading', { level: 2, name: /^Comments \(\d+\)$/ })).toBeVisible()
  const ticketCalls = exchanges.filter((call) => call.method === 'GET' && call.path === `/api/tickets/${ticket.id}`)
  const refreshes = exchanges.filter((call) => call.method === 'POST' && call.path === '/api/auth/refresh')
  expect(
    {
      ticket: ticketCalls.map((call) => call.status),
      refreshes: refreshes.map((call) => call.status),
      otherUnauthorized: exchanges.filter((call) => call.status === 401 && !ticketCalls.includes(call)).length,
    },
    'what the page asked the API',
  ).toEqual({ ticket: [401, 200], refreshes: [200], otherUnauthorized: 0 })
  // Compared, never printed: a failing expectation would write the tokens into the report.
  expect(ticketCalls[0].authorization !== ticketCalls[1].authorization, 'the retry carries a new access token').toBe(true)
  await expect(page.getByRole('button', { name: 'Sign out' })).toBeVisible()
})
