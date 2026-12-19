import { accounts } from '../src/accounts.ts'
import { ApiUser, uniqueToken } from '../src/api.ts'
import { signIn } from '../src/session.ts'
import { expect, test } from '../src/test.ts'

test('an admin assigns, reassigns and closes a ticket, and the history tells each step', async ({ page }) => {
  const client = await ApiUser.signIn(accounts.client)
  const ticket = await client.createTicket(`${uniqueToken()} shared drive is read-only`)
  await client.dispose()
  const admin = accounts.admin.name
  await page.goto('/login')
  await signIn(page, accounts.admin)
  await page.goto(`/tickets/${ticket.id}`)
  const actions = page.getByRole('region', { name: 'Manage ticket' })
  const history = page.getByRole('region', { name: 'History' }).getByRole('listitem')
  await expect(history).toHaveCount(1)
  await expect(history.nth(0)).toContainText(`${accounts.client.name} created the ticket.`)

  await actions.getByLabel('Assignee').selectOption({ label: accounts.agent.name })
  await actions.getByRole('button', { name: 'Assign', exact: true }).click()

  await expect(actions.getByRole('status')).toHaveText(`Ticket assigned to ${accounts.agent.name}.`)
  await expect(history).toHaveCount(2)
  await expect(history.nth(1)).toContainText(`${admin} assigned the ticket to ${accounts.agent.name}.`)

  await actions.getByLabel('Assignee').selectOption({ label: accounts.otherAgent.name })
  await actions.getByRole('button', { name: 'Assign', exact: true }).click()

  await expect(actions.getByRole('status')).toHaveText(`Ticket assigned to ${accounts.otherAgent.name}.`)
  await expect(page.getByRole('definition').filter({ hasText: new RegExp(`^${accounts.otherAgent.name}$`) })).toBeVisible()
  await expect(history).toHaveCount(3)
  await expect(history.nth(2)).toContainText(
    `${admin} reassigned the ticket from ${accounts.agent.name} to ${accounts.otherAgent.name}.`,
  )

  await actions.getByLabel('Status').selectOption({ label: 'Closed' })
  await expect(actions.getByText("A closed ticket can't be reopened, reassigned or commented on.")).toBeVisible()
  await actions.getByRole('button', { name: 'Change status' }).click()

  await expect(actions.getByRole('status')).toHaveText('Status changed to Closed.')
  await expect(actions.getByText("This ticket is closed, so it can't be changed.")).toBeVisible()
  await expect(actions.getByLabel('Status')).toHaveCount(0)
  await expect(actions.getByLabel('Assignee')).toHaveCount(0)
  await expect(page.getByText('This ticket is closed, so it takes no more comments.')).toBeVisible()
  await expect(page.getByLabel('Add a comment')).toHaveCount(0)
  await expect(history).toHaveCount(4)
  await expect(history.nth(3)).toContainText(`${admin} changed the status from Open to Closed.`)
})
