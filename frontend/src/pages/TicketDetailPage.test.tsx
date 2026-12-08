import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { createMemoryRouter, type InitialEntry } from 'react-router'
import { RouterProvider } from 'react-router/dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { SessionContext } from '../app/session/sessionContext'
import { ApiError } from '../lib/api/ApiError'
import type { CurrentUser } from '../lib/auth/types'
import { listLinkFrom, ticketPath } from '../lib/tickets/paths'
import type { TicketDetail } from '../lib/tickets/types'
import { LOADING_INDICATOR_DELAY_MS } from '../lib/useDelayedFlag'
import { createFakeSession, userWithRole } from '../test/fakeSession'
import { TicketActions } from './TicketActions'
import { TicketComments } from './TicketComments'
import { TicketDetailPage } from './TicketDetailPage'
import { TicketHistory } from './TicketHistory'

// The comments are TicketComments.test's: replaced here, they send no request of their own, and this file only
// checks that the page mounts them for its ticket.
vi.mock('./TicketComments', () => ({ TicketComments: vi.fn<typeof TicketComments>(() => <p>Comments</p>) }))
// The same for the actions, which are TicketActions.test's.
vi.mock('./TicketActions', () => ({ TicketActions: vi.fn<typeof TicketActions>(() => <p>Actions</p>) }))
// And for the history, which is TicketHistory.test's.
vi.mock('./TicketHistory', () => ({ TicketHistory: vi.fn<typeof TicketHistory>(() => <p>History</p>) }))

const TICKET_ID = '00000000-0000-4000-8000-000000000001'

function ticket(overrides: Partial<TicketDetail> = {}): TicketDetail {
  return {
    id: TICKET_ID,
    title: 'Printer on floor 3 does not respond',
    description: 'It shows a paper jam.\nThe tray is empty.',
    status: 'InProgress',
    priority: 'Urgent',
    categoryId: '10000000-0000-4000-8000-000000000001',
    categoryName: 'Hardware',
    createdById: '20000000-0000-4000-8000-000000000001',
    createdByName: 'Carla Client',
    assignedToId: '30000000-0000-4000-8000-000000000001',
    assignedToName: 'Ana Agent',
    createdAt: '2026-11-16T22:00:54.037244+00:00',
    ...overrides,
  }
}

type FakeRequest = ReturnType<typeof createFakeSession>['request']

// A component test: the API client is the fake session's, and nothing retries, so an error shows at once.
function renderDetailAt(entry: InitialEntry, answer: (request: FakeRequest) => void, viewer: CurrentUser = userWithRole('Agent')) {
  const fake = createFakeSession('authenticated', viewer)
  // Set before the first render, which already sends the request.
  answer(fake.request)
  const router = createMemoryRouter([{ path: '/tickets/:ticketId', Component: TicketDetailPage }], { initialEntries: [entry] })
  const view = render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <SessionContext value={fake.session}>
        <RouterProvider router={router} />
      </SessionContext>
    </QueryClientProvider>,
  )
  return { fake, view }
}

const ticketHeading = () => screen.findByRole('heading', { level: 1, name: 'Printer on floor 3 does not respond' })

const detailList = () => screen.getAllByRole('term')[0].closest('dl')!

function detailsOf(list: HTMLElement): Record<string, string | null> {
  return Object.fromEntries(within(list).getAllByRole('term').map((term) => [term.textContent, term.nextElementSibling!.textContent]))
}

describe('TicketDetailPage', () => {
  beforeEach(() => {
    // So a test reads only its own render's calls.
    vi.mocked(TicketComments).mockClear()
    vi.mocked(TicketActions).mockClear()
    vi.mocked(TicketHistory).mockClear()
  })

  afterEach(() => {
    vi.useRealTimers()
  })

  it('asks the API for the ticket in the address', async () => {
    const { fake } = renderDetailAt(`/tickets/${TICKET_ID}`, (request) => request.mockResolvedValueOnce(ticket()))

    await ticketHeading()

    expect(fake.request.mock.calls.map(([path]) => path)).toEqual([ticketPath(TICKET_ID)])
  })

  it("shows the ticket's title, details and description", async () => {
    renderDetailAt(`/tickets/${TICKET_ID}`, (request) => request.mockResolvedValueOnce(ticket()))

    await ticketHeading()

    expect(detailsOf(detailList())).toEqual({
      Status: 'In progress',
      Priority: 'Urgent',
      Category: 'Hardware',
      'Created by': 'Carla Client',
      'Assigned to': 'Ana Agent',
      Created: expect.any(String),
    })
    // The date is checked by its machine-readable value; the text depends on the locale and the time zone.
    expect(screen.getByRole('time')).toHaveAttribute('dateTime', '2026-11-16T22:00:54.037244+00:00')
    expect(screen.getByRole('region', { name: 'Description' })).toHaveTextContent('It shows a paper jam. The tray is empty.')
  })

  it("shows the ticket's comments, for this ticket and this user", async () => {
    const viewer = userWithRole('Client')
    renderDetailAt(`/tickets/${TICKET_ID}`, (request) => request.mockResolvedValueOnce(ticket()), viewer)

    await ticketHeading()

    expect(vi.mocked(TicketComments).mock.lastCall![0]).toEqual({ ticketId: TICKET_ID, closed: false, viewer })
  })

  it('tells the comments when the ticket is closed', async () => {
    renderDetailAt(`/tickets/${TICKET_ID}`, (request) => request.mockResolvedValueOnce(ticket({ status: 'Closed' })))

    await ticketHeading()

    expect(vi.mocked(TicketComments).mock.lastCall![0].closed).toBe(true)
  })

  it('offers an agent the ticket actions, as this agent, for this ticket and its title, between the description and the comments', async () => {
    const agent = userWithRole('Agent')
    renderDetailAt(`/tickets/${TICKET_ID}`, (request) => request.mockResolvedValueOnce(ticket()), agent)

    const title = await ticketHeading()

    expect(vi.mocked(TicketActions).mock.lastCall![0]).toEqual({ ticket: ticket(), viewer: agent, heading: { current: title } })
    const [description, actions, comments] = [
      screen.getByRole('region', { name: 'Description' }),
      screen.getByText('Actions'),
      screen.getByText('Comments'),
    ]
    expect([
      description.compareDocumentPosition(actions) & Node.DOCUMENT_POSITION_FOLLOWING,
      actions.compareDocumentPosition(comments) & Node.DOCUMENT_POSITION_FOLLOWING,
    ]).toEqual([Node.DOCUMENT_POSITION_FOLLOWING, Node.DOCUMENT_POSITION_FOLLOWING])
  })

  it('offers an admin the ticket actions', async () => {
    renderDetailAt(`/tickets/${TICKET_ID}`, (request) => request.mockResolvedValueOnce(ticket()), userWithRole('Admin'))

    await ticketHeading()

    expect(TicketActions).toHaveBeenCalled()
  })

  it('offers a client no ticket actions', async () => {
    renderDetailAt(`/tickets/${TICKET_ID}`, (request) => request.mockResolvedValueOnce(ticket()), userWithRole('Client'))

    await ticketHeading()

    expect(TicketActions).not.toHaveBeenCalled()
  })

  it("shows an admin this ticket's history", async () => {
    renderDetailAt(`/tickets/${TICKET_ID}`, (request) => request.mockResolvedValueOnce(ticket()), userWithRole('Admin'))

    await ticketHeading()

    expect(vi.mocked(TicketHistory).mock.lastCall![0]).toEqual({ ticketId: TICKET_ID })
  })

  it('shows the history after the comments', async () => {
    renderDetailAt(`/tickets/${TICKET_ID}`, (request) => request.mockResolvedValueOnce(ticket()), userWithRole('Admin'))

    await ticketHeading()

    expect(screen.getByText('Comments').compareDocumentPosition(screen.getByText('History')) & Node.DOCUMENT_POSITION_FOLLOWING).toBe(
      Node.DOCUMENT_POSITION_FOLLOWING,
    )
  })

  it('shows the history to no one but an admin', async () => {
    for (const role of ['Agent', 'Client'] as const) {
      const { view } = renderDetailAt(`/tickets/${TICKET_ID}`, (request) => request.mockResolvedValueOnce(ticket()), userWithRole(role))
      await ticketHeading()
      view.unmount()
    }

    expect(TicketHistory).not.toHaveBeenCalled()
  })

  it('shows an unassigned ticket, and a status and priority this build does not know, as the API sent them', async () => {
    renderDetailAt(`/tickets/${TICKET_ID}`, (request) =>
      request.mockResolvedValueOnce(ticket({ status: 'Escalated', priority: 'Critical', assignedToId: null, assignedToName: null })),
    )

    await ticketHeading()

    expect(detailsOf(detailList())).toMatchObject({
      Status: 'Escalated',
      Priority: 'Critical',
      'Assigned to': 'Unassigned',
    })
  })

  it('says the ticket was not found when the API answers 404, and keeps the session', async () => {
    const { fake } = renderDetailAt(`/tickets/${TICKET_ID}`, (request) => request.mockRejectedValueOnce(new ApiError(404, null)))

    expect(await screen.findByRole('heading', { level: 1, name: 'Ticket not found' })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Retry' })).not.toBeInTheDocument()
    expect(fake.manager.expire).not.toHaveBeenCalled()
    expect(fake.manager.logout).not.toHaveBeenCalled()
  })

  it('says the ticket was not found for an id that is not a GUID, without asking the API', async () => {
    const { fake } = renderDetailAt('/tickets/42', () => undefined)

    expect(await screen.findByRole('heading', { level: 1, name: 'Ticket not found' })).toBeInTheDocument()
    expect(fake.request).not.toHaveBeenCalled()
  })

  it("moves focus to the ticket's heading once it loads", async () => {
    renderDetailAt(`/tickets/${TICKET_ID}`, (request) => request.mockResolvedValueOnce(ticket()))

    expect(await ticketHeading()).toHaveFocus()
  })

  // An id that is not a GUID: "not found" comes without a request, so this test turns only on the focus. The 404
  // covers a broken GUID check that sends the id anyway.
  it('moves focus to the heading of a ticket that was not found', async () => {
    renderDetailAt('/tickets/42', (request) => request.mockRejectedValueOnce(new ApiError(404, null)))

    expect(await screen.findByRole('heading', { level: 1, name: 'Ticket not found' })).toHaveFocus()
  })

  it('links staff back to the list it was opened from, with its filters', async () => {
    const state = { listSearch: 'page=2&status=Open' }
    renderDetailAt({ pathname: `/tickets/${TICKET_ID}`, state }, (request) => request.mockResolvedValueOnce(ticket()))
    await ticketHeading()
    const expected = listLinkFrom(state, 'Agent')

    expect(screen.getByRole('link', { name: expected.label })).toHaveAttribute('href', expected.to)
  })

  it('links a client back to home', async () => {
    renderDetailAt(`/tickets/${TICKET_ID}`, (request) => request.mockResolvedValueOnce(ticket()), userWithRole('Client'))
    await ticketHeading()
    const expected = listLinkFrom(null, 'Client')

    expect(screen.getByRole('link', { name: expected.label })).toHaveAttribute('href', expected.to)
  })

  it('waits before showing a skeleton, so a fast answer never flashes one', () => {
    vi.useFakeTimers()
    renderDetailAt(`/tickets/${TICKET_ID}`, (request) => request.mockReturnValueOnce(new Promise(() => undefined)))
    const before = screen.queryByRole('status')

    act(() => {
      vi.advanceTimersByTime(LOADING_INDICATOR_DELAY_MS)
    })

    expect({ before, after: screen.getByRole('status').textContent }).toEqual({ before: null, after: 'Loading ticket…' })
  })

  it('lets the user try again after an error', async () => {
    const user = userEvent.setup()
    renderDetailAt(`/tickets/${TICKET_ID}`, (request) =>
      request.mockRejectedValueOnce(new ApiError(500, null)).mockResolvedValueOnce(ticket()),
    )

    await user.click(await screen.findByRole('button', { name: 'Retry' }))

    expect(await ticketHeading()).toBeInTheDocument()
  })
})
