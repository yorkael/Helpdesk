import { cleanup, render, screen } from '@testing-library/react'
import { createMemoryRouter } from 'react-router'
import { RouterProvider } from 'react-router/dom'
import { describe, expect, it } from 'vitest'
import { SessionContext } from '../app/session/sessionContext'
import type { Role } from '../lib/auth/types'
import { newTicketLink } from '../lib/tickets/paths'
import { createFakeSession, userWithRole } from '../test/fakeSession'
import { HomePage } from './HomePage'

function renderHome(role: Role) {
  const fake = createFakeSession('authenticated', userWithRole(role))
  const router = createMemoryRouter([{ path: '/', Component: HomePage }], { initialEntries: ['/'] })
  render(
    <SessionContext value={fake.session}>
      <RouterProvider router={router} />
    </SessionContext>,
  )
}

const newTicket = () => screen.queryByRole('link', { name: 'New ticket' })

describe('HomePage', () => {
  it('shows who is signed in and with which role', () => {
    renderHome('Agent')

    expect(screen.getByText('Signed in as Agent User (Agent)')).toBeInTheDocument()
  })

  it('offers a client a link to the new ticket form', () => {
    renderHome('Client')

    expect(newTicket()).toHaveAttribute('href', newTicketLink())
  })

  // The API refuses a ticket from staff.
  it('offers the new ticket form to no one but a client', () => {
    renderHome('Agent')
    expect(newTicket(), 'agent').not.toBeInTheDocument()
    cleanup()

    renderHome('Admin')
    expect(newTicket(), 'admin').not.toBeInTheDocument()
  })
})
