import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { createMemoryRouter, matchRoutes, type RouteObject } from 'react-router'
import { RouterProvider } from 'react-router/dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createApiClient } from '../lib/api/apiClient'
import { ANA_CREDENTIALS, createFakeAuthServer, type FakeAuthServer } from '../test/fakeAuthServer'
import { createFakeSession, userWithRole } from '../test/fakeSession'
import { renderWithSession } from '../test/renderWithSession'
import { REFRESH_TOKEN_KEY } from '../lib/auth/refreshTokenStorage'
import type { TicketDetail } from '../lib/tickets/types'
import { createRestoredTab, createTab } from '../test/sessionTab'
import { SLOW_RENDER_WAIT_MS, SLOW_TEST_TIMEOUT_MS } from '../test/timeouts'
import { routes } from './router'
import type { AppSession } from './session/createAppSession'
import { SessionContext } from './session/sessionContext'
import { SessionGate } from './session/SessionGate'

// The staff guard is replaced by a marked pass-through: which roles it lets in is RequireStaff.test's job, so a
// change in RequireRole cannot fail these routing tests too. This file only checks what sits behind it.
vi.mock('./guards/RequireStaff', async () => {
  const { Outlet } = await import('react-router')
  return {
    RequireStaff: () => (
      <div data-testid="staff-guard">
        <Outlet />
      </div>
    ),
  }
})
// The same for the client guard, which is RequireClient.test's.
vi.mock('./guards/RequireClient', async () => {
  const { Outlet } = await import('react-router')
  return {
    RequireClient: () => (
      <div data-testid="client-guard">
        <Outlet />
      </div>
    ),
  }
})

function renderAt(path: string, session: AppSession) {
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <SessionContext value={session}>
        <RouterProvider router={createMemoryRouter(routes, { initialEntries: [path] })} />
      </SessionContext>
    </QueryClientProvider>,
  )
}

// The real API client on top of a test tab, so the e2e tests run the whole session the app builds.
const withApiClient = (tab: ReturnType<typeof createTab>, server: FakeAuthServer): AppSession => ({
  ...tab,
  api: createApiClient(server.fetch, tab.manager),
})

const signedIn = () => createFakeSession('authenticated', userWithRole('Agent')).session

const TICKET_ID = '00000000-0000-4000-8000-000000000001'
const TICKET: TicketDetail = {
  id: TICKET_ID,
  title: 'Printer on floor 3 does not respond',
  description: 'It shows a paper jam.',
  status: 'Open',
  priority: 'Medium',
  categoryId: '10000000-0000-4000-8000-000000000001',
  categoryName: 'Hardware',
  createdById: 'user-client',
  createdByName: 'Client User',
  assignedToId: null,
  assignedToName: null,
  createdAt: '2026-11-16T22:00:54.037244+00:00',
}

function paths(list: RouteObject[]): string[] {
  return list.flatMap((route) => [...(route.path ? [route.path] : []), ...paths(route.children ?? [])])
}

// Matched without rendering: which page an address reaches, behind the guards, is the tests below.
describe('route titles', () => {
  it.each([
    ['/login', 'Sign in'],
    ['/', 'Home'],
    ['/tickets', 'Tickets'],
    ['/tickets/new', 'New ticket'],
    [`/tickets/${TICKET_ID}`, 'Ticket'],
    ['/no-such-page', 'Page not found'],
  ])('titles %s "%s"', (path, title) => {
    const titles = (matchRoutes(routes, path) ?? []).flatMap(({ route }) => {
      const handle = route.handle as { title?: string } | undefined
      return handle?.title === undefined ? [] : [handle.title]
    })

    expect(titles).toEqual([title])
  })
})

describe('routes', () => {
  beforeEach(() => {
    localStorage.clear()
  })

  afterEach(() => {
    vi.unstubAllEnvs()
    vi.resetModules()
  })

  it('shows the home page at / to a signed-in user', async () => {
    renderAt('/', signedIn())

    expect(await screen.findByRole('heading', { level: 1, name: 'Helpdesk' })).toBeInTheDocument()
  })

  it('shows the not found page for an unknown path to a signed-in user', async () => {
    renderAt('/no-such-page', signedIn())

    expect(await screen.findByRole('heading', { level: 1, name: 'Page not found' })).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Back to home' })).toHaveAttribute('href', '/')
  })

  it('puts the ticket list behind the staff guard', async () => {
    const fake = createFakeSession('authenticated', userWithRole('Agent'))
    // The page's filters ask for the categories too.
    fake.request.mockImplementation(async (path) =>
      path === '/api/categories' ? [] : { items: [], page: 1, pageSize: 20, totalCount: 0 },
    )
    renderAt('/tickets', fake.session)

    const guard = await screen.findByTestId('staff-guard')

    expect(within(guard).getByRole('heading', { level: 1, name: 'Tickets' })).toBeInTheDocument()
  })

  // /tickets/new would also match tickets/:ticketId, which shows "Ticket not found" for an id that is not a GUID.
  it('puts the new ticket form behind the client guard', async () => {
    const fake = createFakeSession('authenticated', userWithRole('Client'))
    // The form asks for the categories.
    fake.request.mockImplementation(async (path) => {
      if (path !== '/api/categories') throw new Error(`Unexpected request to ${path}`)
      return []
    })
    renderAt('/tickets/new', fake.session)

    const guard = await screen.findByTestId('client-guard')

    expect(within(guard).getByRole('heading', { level: 1, name: 'New ticket' })).toBeInTheDocument()
  })

  it('lets any signed-in user open a ticket, outside the staff guard', async () => {
    const fake = createFakeSession('authenticated', userWithRole('Client'))
    // The first request gets the ticket and the second, sent once it shows, the comments, whatever their paths:
    // which paths the page asks for is TicketDetailPage.test's and TicketComments.test's, and this test only checks
    // where the route sits.
    fake.request.mockResolvedValueOnce(TICKET).mockResolvedValueOnce([])
    renderAt(`/tickets/${TICKET_ID}`, fake.session)

    expect(await screen.findByRole('heading', { level: 1, name: TICKET.title })).toBeInTheDocument()
    expect(screen.queryByTestId('staff-guard')).not.toBeInTheDocument()
  })

  // The ticket page reads the user without a null check: RequireAuth must take it off screen when the session ends.
  it('ends the session on a ticket page and sends the user to sign in', async () => {
    const fake = createFakeSession('authenticated', userWithRole('Agent'))
    // The ticket, then its comments, as in the test above.
    fake.request.mockResolvedValueOnce(TICKET).mockResolvedValueOnce([])
    renderAt(`/tickets/${TICKET_ID}`, fake.session)
    await screen.findByRole('heading', { level: 1, name: TICKET.title })

    // How the real manager ends a session: one change that takes the user with it.
    act(() => {
      fake.store.setState({ status: 'anonymous', user: null, endReason: 'expired' })
    })

    expect(await screen.findByRole('heading', { level: 1, name: 'Sign in' })).toBeInTheDocument()
  })

  it('keeps deeper paths under a ticket as not found', async () => {
    renderAt(`/tickets/${TICKET_ID}/comments`, signedIn())

    expect(await screen.findByRole('heading', { level: 1, name: 'Page not found' })).toBeInTheDocument()
  })

  it('serves the component gallery at /dev/gallery in development, even when signed out', { timeout: SLOW_TEST_TIMEOUT_MS }, async () => {
    renderAt('/dev/gallery', createFakeSession('anonymous').session)

    expect(
      await screen.findByRole(
        'heading',
        { level: 1, name: 'Fieldnote component gallery' },
        { timeout: SLOW_RENDER_WAIT_MS },
      ),
    ).toBeInTheDocument()
  })

  it('does not register the gallery when DEV is false', async () => {
    vi.stubEnv('DEV', false)
    vi.resetModules()
    const { routes: productionRoutes } = await import('./router')

    expect(paths(productionRoutes)).toContain('/')
    expect(paths(productionRoutes)).not.toContain('dev/gallery')
  })

  // Integration on purpose: the real session manager against the fake API, through every guard.
  it('brings a signed-out visitor back to the exact address after signing in', { timeout: SLOW_TEST_TIMEOUT_MS }, async () => {
    const user = userEvent.setup()
    const server = createFakeAuthServer()
    const router = createMemoryRouter(routes, { initialEntries: ['/no-such-page/42?x=1#c'] })
    renderWithSession(
      <SessionGate>
        <RouterProvider router={router} />
      </SessionGate>,
      withApiClient(createTab(server), server),
    )

    await user.type(await screen.findByLabelText('Email', {}, { timeout: SLOW_RENDER_WAIT_MS }), ANA_CREDENTIALS.email)
    await user.type(screen.getByLabelText('Password'), ANA_CREDENTIALS.password)
    await user.click(screen.getByRole('button', { name: 'Sign in' }))

    expect(await screen.findByRole('heading', { level: 1, name: 'Page not found' })).toBeInTheDocument()
    expect(router.state.location).toMatchObject({ pathname: '/no-such-page/42', search: '?x=1', hash: '#c' })
  })

  // Integration on purpose, like the one above: an expiry seen by the real manager, through every guard.
  it('sends a user whose session expired to sign in again and back to the same page', { timeout: SLOW_TEST_TIMEOUT_MS }, async () => {
    const user = userEvent.setup()
    const server = createFakeAuthServer()
    const tab = await createRestoredTab(server)
    const router = createMemoryRouter(routes, { initialEntries: ['/no-such-page/9'] })
    renderWithSession(
      <SessionGate>
        <RouterProvider router={router} />
      </SessionGate>,
      withApiClient(tab, server),
    )
    await screen.findByRole('heading', { level: 1, name: 'Page not found' }, { timeout: SLOW_RENDER_WAIT_MS })

    // What the API client does after a 401: one refresh, which the server now rejects.
    server.expireRefreshToken(localStorage.getItem(REFRESH_TOKEN_KEY)!)
    await act(() => tab.manager.refresh())

    expect(await screen.findByRole('status')).toHaveTextContent('Your session expired. Please sign in again.')
    await user.type(screen.getByLabelText('Email'), ANA_CREDENTIALS.email)
    await user.type(screen.getByLabelText('Password'), ANA_CREDENTIALS.password)
    await user.click(screen.getByRole('button', { name: 'Sign in' }))

    expect(await screen.findByRole('heading', { level: 1, name: 'Page not found' })).toBeInTheDocument()
    expect(router.state.location.pathname).toBe('/no-such-page/9')
  })
})
