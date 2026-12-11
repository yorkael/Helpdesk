import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, cleanup, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { createMemoryRouter } from 'react-router'
import { RouterProvider } from 'react-router/dom'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { SessionContext } from '../app/session/sessionContext'
import { ApiError } from '../lib/api/ApiError'
import type { Role } from '../lib/auth/types'
import { TICKET_STATUS_LABELS } from '../lib/ticket'
import { readTicketListParams, ticketListPath } from '../lib/tickets/listParams'
import { newTicketLink, ticketLink } from '../lib/tickets/paths'
import { showingCount } from '../lib/tickets/summary'
import type { PagedResponse, TicketListItem } from '../lib/tickets/types'
import { LOADING_INDICATOR_DELAY_MS } from '../lib/useDelayedFlag'
import { createFakeSession, userWithRole } from '../test/fakeSession'
import { EmptyState } from '../ui/EmptyState'
import { HomePage } from './HomePage'

// Whether a failed list is an alert is the page's; how EmptyState announces it is EmptyState.test's.
vi.mock('../ui/EmptyState', () => import('../test/emptyStateDouble'))

type FakeRequest = ReturnType<typeof createFakeSession>['request']

function ticket(number: number, overrides: Partial<TicketListItem> = {}): TicketListItem {
  return {
    id: `00000000-0000-4000-8000-${String(number).padStart(12, '0')}`,
    title: `Ticket ${number}`,
    status: 'Open',
    priority: 'Medium',
    categoryId: '10000000-0000-4000-8000-000000000001',
    categoryName: 'Billing',
    createdById: '20000000-0000-4000-8000-000000000001',
    createdByName: 'Carla Client',
    assignedToId: null,
    assignedToName: null,
    createdAt: '2026-11-16T22:00:54.037244+00:00',
    ...overrides,
  }
}

function pageOf(items: TicketListItem[], totalCount = items.length): PagedResponse<TicketListItem> {
  return { items, page: 1, pageSize: 20, totalCount }
}

// A component test: the API client is the fake session's, and nothing retries, so an error shows at once. The
// only request the page sends is the client's tickets, so any path gets the answer; the request test checks it.
function renderHome(role: Role, answer: (request: FakeRequest) => void = (request) => request.mockResolvedValue(pageOf([]))) {
  const fake = createFakeSession('authenticated', userWithRole(role))
  // Set before the first render, which already sends the request.
  answer(fake.request)
  const router = createMemoryRouter([{ path: '/', Component: HomePage }], { initialEntries: ['/'] })
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <SessionContext value={fake.session}>
        <RouterProvider router={router} />
      </SessionContext>
    </QueryClientProvider>,
  )
  return { fake }
}

const newTicket = () => screen.queryByRole('link', { name: 'New ticket' })
const yourTickets = () => screen.queryByRole('region', { name: 'Your tickets' })
const ticketList = () => screen.findByRole('list')

describe('HomePage', () => {
  afterEach(() => {
    vi.useRealTimers()
    vi.mocked(EmptyState).mockClear()
  })

  it('shows who is signed in and with which role', () => {
    renderHome('Agent')

    expect(screen.getByText('Signed in as Agent User (Agent)')).toBeInTheDocument()
  })

  it('offers a client a link to the new ticket form', () => {
    renderHome('Client')

    expect(newTicket()).toHaveAttribute('href', newTicketLink())
  })

  // The API refuses a ticket from staff, and staff have the ticket list.
  it("offers the new ticket form and the client's tickets to no one but a client", () => {
    const agent = renderHome('Agent')
    expect(newTicket(), 'agent: no link').not.toBeInTheDocument()
    expect(yourTickets(), 'agent: no tickets').not.toBeInTheDocument()
    expect(agent.fake.request, 'agent: nothing asked for').not.toHaveBeenCalled()
    cleanup()

    const admin = renderHome('Admin')
    expect(newTicket(), 'admin: no link').not.toBeInTheDocument()
    expect(yourTickets(), 'admin: no tickets').not.toBeInTheDocument()
    expect(admin.fake.request, 'admin: nothing asked for').not.toHaveBeenCalled()
  })

  // Built with the list's own functions: listParams.test checks how params are read and written.
  it("asks the API for the first page of the client's tickets, with no filters", async () => {
    const { fake } = renderHome('Client', (request) => request.mockResolvedValue(pageOf([ticket(1)])))

    await ticketList()

    expect(fake.request.mock.calls.map(([path]) => path)).toEqual([ticketListPath(readTicketListParams(new URLSearchParams()))])
  })

  it('lists the tickets in the order the API sends them', async () => {
    renderHome('Client', (request) => request.mockResolvedValue(pageOf([ticket(3), ticket(1), ticket(2)])))

    const items = within(await ticketList()).getAllByRole('listitem')

    expect(items.map((item) => within(item).getByRole('link').textContent)).toEqual(['Ticket 3', 'Ticket 1', 'Ticket 2'])
  })

  it('links each title to its ticket', async () => {
    const shown = [ticket(1), ticket(2)]
    renderHome('Client', (request) => request.mockResolvedValue(pageOf(shown)))

    await ticketList()

    expect(shown.map((item) => screen.getByRole('link', { name: item.title }).getAttribute('href'))).toEqual(
      shown.map((item) => ticketLink(item.id)),
    )
  })

  it("shows each ticket's status", async () => {
    renderHome('Client', (request) => request.mockResolvedValue(pageOf([ticket(1, { status: 'WaitingOnCustomer' })])))

    const item = within(await ticketList()).getByRole('listitem')

    expect(item).toHaveTextContent(TICKET_STATUS_LABELS.WaitingOnCustomer)
  })

  it('shows a status this build does not know as the API sent it', async () => {
    renderHome('Client', (request) => request.mockResolvedValue(pageOf([ticket(1, { status: 'Escalated' })])))

    const item = within(await ticketList()).getByRole('listitem')

    expect(item).toHaveTextContent('Escalated')
  })

  it('says how many of the tickets it shows', async () => {
    renderHome('Client', (request) => request.mockResolvedValue(pageOf([ticket(1), ticket(2)], 35)))

    await ticketList()

    // Built with the summary's own function: summary.test checks the wording.
    const expected = showingCount(2, 35)
    expect(expected, 'a summary to look for').not.toBe('')
    expect(screen.getByText(expected)).toBeInTheDocument()
  })

  it('says when the client has no tickets', async () => {
    renderHome('Client', (request) => request.mockResolvedValue(pageOf([])))

    expect(await screen.findByRole('heading', { name: 'You have no tickets yet.' })).toBeInTheDocument()
  })

  it('waits before showing a skeleton, so a fast answer never flashes one', () => {
    vi.useFakeTimers()
    renderHome('Client', (request) => request.mockReturnValue(new Promise(() => undefined)))
    const before = screen.queryByText('Loading your tickets…')

    act(() => {
      vi.advanceTimersByTime(LOADING_INDICATOR_DELAY_MS)
    })

    expect({ before, after: screen.queryByText('Loading your tickets…') !== null }).toEqual({ before: null, after: true })
  })

  // A live region that appears with its text already in it is not reliably read, so the text is plain.
  it('says the tickets are loading in plain text, not in a live region', () => {
    vi.useFakeTimers()
    renderHome('Client', (request) => request.mockReturnValue(new Promise(() => undefined)))

    act(() => {
      vi.advanceTimersByTime(LOADING_INDICATOR_DELAY_MS)
    })

    expect(screen.queryByRole('status')).not.toBeInTheDocument()
  })

  it('says the tickets could not load', async () => {
    renderHome('Client', (request) => request.mockRejectedValue(new ApiError(500, null)))

    expect(await screen.findByRole('heading', { name: "Couldn't load your tickets." })).toBeInTheDocument()
  })

  it('makes the failed list an alert', async () => {
    renderHome('Client', (request) => request.mockRejectedValue(new ApiError(500, null)))

    await screen.findByRole('button', { name: 'Retry' })

    expect(vi.mocked(EmptyState).mock.lastCall![0].alert).toBe(true)
  })

  // The button is found by its name, not after the heading, which is the test above's.
  it('lets the client try again after an error', async () => {
    const user = userEvent.setup()
    renderHome('Client', (request) => request.mockRejectedValueOnce(new ApiError(500, null)).mockResolvedValueOnce(pageOf([ticket(1)])))

    await user.click(await screen.findByRole('button', { name: 'Retry' }))

    expect(await ticketList()).toBeInTheDocument()
  })
})
