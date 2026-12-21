import { accounts } from '../src/accounts.ts'
import { ApiUser, uniqueToken } from '../src/api.ts'
import { signIn } from '../src/session.ts'
import { expect, test } from '../src/test.ts'

test('a comment sent after someone else closed the ticket gets a 409, and its text stays, read only', async ({ page }) => {
  const client = await ApiUser.signIn(accounts.client)
  const ticket = await client.createTicket(`${uniqueToken()} projector has no signal`)
  await client.dispose()
  const draft = 'We have a client meeting there at 3.'
  await page.goto('/login')
  await signIn(page, accounts.client)
  await page.goto(`/tickets/${ticket.id}`)
  const comments = page.getByRole('region', { name: /^Comments/ })
  await comments.getByLabel('Add a comment').fill(draft)

  const admin = await ApiUser.signIn(accounts.admin)
  await admin.setStatus(ticket, 'Closed')
  await admin.dispose()

  const refused = page.waitForResponse(
    (response) => response.request().method() === 'POST' && response.url().endsWith(`/api/tickets/${ticket.id}/comments`),
  )
  await comments.getByRole('button', { name: 'Add comment' }).click()
  expect((await refused).status(), 'answer to the comment on a closed ticket').toBe(409)

  await expect(comments.getByText('This ticket is closed, so it takes no more comments.')).toBeVisible()
  await expect(page.getByRole('definition').filter({ hasText: /^Closed$/ })).toBeVisible()
  const unsent = comments.getByLabel('Your unsent comment')
  await expect(unsent).toHaveValue(draft)
  await expect(unsent).not.toBeEditable()
  await expect(comments.getByLabel('Add a comment')).toHaveCount(0)
})
