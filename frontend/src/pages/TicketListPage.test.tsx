import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { createMemoryRouter } from 'react-router'
import { RouterProvider } from 'react-router/dom'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { SessionContext } from '../app/session/sessionContext'
import { ApiError } from '../lib/api/ApiError'
import type { PagedResponse, TicketListItem } from '../lib/tickets/types'
import {
  readTicketListParams,
  ticketListPath,
  writeTicketListParams,
  type TicketListParams,
} from '../lib/tickets/listParams'
import { ticketLink } from '../lib/tickets/paths'
import { showingRange, ticketCount } from '../lib/tickets/summary'
import { createFakeSession, userWithRole } from '../test/fakeSession'
import { EmptyState } from '../ui/EmptyState'
import { TicketFilters } from './TicketFilters'
import { TicketListPage } from './TicketListPage'

// The controls have their own tests; here they are replaced so this file sees only what the page does with
// the params they hand back.
vi.mock('./TicketFilters', () => ({ TicketFilters: vi.fn<typeof TicketFilters>(() => <p>Filters</p>) }))
// Whether an empty or failed list is an alert is the page's; how EmptyState announces it is EmptyState.test's.
vi.mock('../ui/EmptyState', () => import('../test/emptyStateDouble'))

const lastFiltersProps = () => vi.mocked(TicketFilters).mock.lastCall![0]

// GUIDs, as the API's ids are: the address drops any other id before the page sees it.
const OWN_AGENT_ID = '30000000-0000-4000-8000-000000000001'
const OTHER_AGENT_ID = '30000000-0000-4000-8000-000000000002'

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

function pageOf(items: TicketListItem[], page = 1, totalCount = items.length): PagedResponse<TicketListItem> {
  return { items, page, pageSize: 20, totalCount }
}

const tickets = (from: number, to: number) => Array.from({ length: to - from + 1 }, (_, index) => ticket(from + index))

// Expected addresses and requests are built with the address functions: listParams.test checks how params are
// read and written, and this file checks only what the page does with them.
const paramsAt = (search: string) => readTicketListParams(new URLSearchParams(search))

function searchOf(params: TicketListParams): string {
  const query = writeTicketListParams(params).toString()
  return query === '' ? '' : `?${query}`
}

// A component test: the API client is the fake session's, and nothing retries, so an error shows at once.
function renderListAt(path: string, answer: (request: FakeRequest) => void, viewer = userWithRole('Agent')) {
  const fake = createFakeSession('authenticated', viewer)
  // Set before the first render, which already sends the request.
  answer(fake.request)
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  const router = createMemoryRouter(
    [
      { path: '/tickets', Component: TicketListPage },
      // Only where a title leads: the ticket page itself is TicketDetailPage.test's.
      { path: '/tickets/:ticketId', Component: () => <h1>Ticket page</h1> },
    ],
    { initialEntries: [path] },
  )
  render(
    <QueryClientProvider client={queryClient}>
      <SessionContext value={fake.session}>
        <RouterProvider router={router} />
      </SessionContext>
    </QueryClientProvider>,
  )
  return { fake, router, queryClient }
}

const summary = () => screen.getByRole('status').textContent
const lastEmptyStateProps = () => vi.mocked(EmptyState).mock.lastCall![0]

type FakeRequest = ReturnType<typeof createFakeSession>['request']

const cellsOf = (row: HTMLElement) => within(row).getAllByRole('cell').map((cell) => cell.textContent)

describe('TicketListPage', () => {
  afterEach(() => {
    vi.useRealTimers()
    vi.mocked(EmptyState).mockClear()
  })

  it('asks the API for the page and the filters in the address', async () => {
    const { fake } = renderListAt('/tickets?page=2&status=Open', (request) => request.mockResolvedValue(pageOf([], 2, 26)))

    await vi.waitFor(() => expect(fake.request).toHaveBeenCalled())

    expect(fake.request.mock.calls.map(([path]) => path)).toEqual([ticketListPath(paramsAt('?page=2&status=Open'))])
  })

  it("shows each ticket's title, status, priority, category, creator, assignee and creation date", async () => {
    renderListAt('/tickets', (request) =>
      request.mockResolvedValue(
        pageOf([ticket(1, { status: 'InProgress', priority: 'Urgent', assignedToId: 'a', assignedToName: 'Ana Agent' })]),
      ),
    )

    const row = (await screen.findByText('Ticket 1')).closest('tr')!

    expect(cellsOf(row).slice(0, 6)).toEqual(['Ticket 1', 'In progress', 'Urgent', 'Billing', 'Carla Client', 'Ana Agent'])
    // The date is checked by its machine-readable value; the text depends on the locale and the time zone.
    expect(within(row).getByRole('time')).toHaveAttribute('dateTime', '2026-11-16T22:00:54.037244+00:00')
  })

  it('says a ticket nobody has taken is unassigned', async () => {
    renderListAt('/tickets', (request) => request.mockResolvedValue(pageOf([ticket(1)])))

    const row = (await screen.findByText('Ticket 1')).closest('tr')!

    expect(cellsOf(row)[5]).toBe('Unassigned')
  })

  it('shows a status this build does not know as the API sent it', async () => {
    renderListAt('/tickets', (request) => request.mockResolvedValue(pageOf([ticket(1, { status: 'Escalated' })])))

    const row = (await screen.findByText('Ticket 1')).closest('tr')!

    expect(cellsOf(row)[1]).toBe('Escalated')
  })

  it('shows a priority this build does not know as the API sent it', async () => {
    renderListAt('/tickets', (request) => request.mockResolvedValue(pageOf([ticket(1, { priority: 'Critical' })])))

    const row = (await screen.findByText('Ticket 1')).closest('tr')!

    expect(cellsOf(row)[2]).toBe('Critical')
  })

  it('waits before showing a skeleton, so a fast answer never flashes one', () => {
    vi.useFakeTimers()
    renderListAt('/tickets', (request) => request.mockReturnValue(new Promise(() => undefined)))

    expect({
      status: screen.getByRole('status').textContent,
      skeleton: screen.queryByTestId('ticket-list-skeleton'),
    }).toEqual({ status: 'Loading tickets…', skeleton: null })
  })

  it('shows a skeleton once the first page has taken 250 ms', () => {
    vi.useFakeTimers()
    renderListAt('/tickets', (request) => request.mockReturnValue(new Promise(() => undefined)))

    act(() => {
      vi.advanceTimersByTime(250)
    })

    expect(screen.getByTestId('ticket-list-skeleton')).toBeInTheDocument()
  })

  it('announces which tickets it shows', async () => {
    renderListAt('/tickets?page=2', (request) => request.mockResolvedValue(pageOf(tickets(21, 26), 2, 26)))

    await screen.findByText('Ticket 21')

    // Built with the summary's own function: summary.test checks the wording.
    const expected = showingRange(21, 26, 26)
    expect(expected, 'a summary to look for').not.toBe('')
    expect(summary()).toBe(expected)
  })

  it('says when there are no tickets', async () => {
    renderListAt('/tickets', (request) => request.mockResolvedValue(pageOf([])))

    expect(await screen.findByRole('heading', { name: 'No tickets to show.' })).toBeInTheDocument()
  })

  it('announces an empty result in its status region', async () => {
    renderListAt('/tickets', (request) => request.mockResolvedValue(pageOf([])))

    const expected = ticketCount(0)
    expect(expected, 'a count to look for').not.toBe('')
    await vi.waitFor(() => expect(summary()).toBe(expected))
  })

  it('stops describing the page it leaves while the next one loads', async () => {
    const user = userEvent.setup()
    renderListAt('/tickets', (request) => request.mockResolvedValueOnce(pageOf(tickets(1, 20), 1, 26)).mockReturnValueOnce(new Promise(() => undefined)))
    await screen.findByText('Ticket 1')
    const before = summary()
    expect(before, 'a summary before').not.toBe('')

    await user.click(screen.getByRole('link', { name: 'Next page' }))

    expect(summary(), 'while the next page loads').not.toBe(before)
  })

  it('drops the summary of the last good result when a reload fails', async () => {
    const { queryClient } = renderListAt('/tickets', (request) =>
      request.mockResolvedValueOnce(pageOf([ticket(1)])).mockRejectedValueOnce(new ApiError(500, null)),
    )
    await screen.findByText('Ticket 1')
    expect(summary(), 'a summary before').not.toBe('')

    await act(() => queryClient.invalidateQueries())
    await screen.findByRole('button', { name: 'Retry' })

    expect(summary(), 'after the failed reload').toBe('')
  })

  it('makes a failed list an alert', async () => {
    renderListAt('/tickets', (request) => request.mockRejectedValue(new ApiError(500, null)))

    await screen.findByRole('button', { name: 'Retry' })

    expect(lastEmptyStateProps().alert).toBe(true)
  })

  it('makes a 403 an alert', async () => {
    renderListAt('/tickets', (request) => request.mockRejectedValue(new ApiError(403, null)))

    // Not its text, which is the test above's.
    await vi.waitFor(() => expect(EmptyState).toHaveBeenCalled())

    expect(lastEmptyStateProps().alert).toBe(true)
  })

  it('offers the first page, with the same filters, past the last page', async () => {
    const address = '?page=99&priority=High'
    renderListAt(`/tickets${address}`, (request) => request.mockResolvedValue(pageOf([], 99, 26)))

    expect(await screen.findByRole('link', { name: 'Go to the first page' })).toHaveAttribute(
      'href',
      `/tickets${searchOf({ ...paramsAt(address), page: 1 })}`,
    )
  })

  it('lets the user try again after an error', async () => {
    const user = userEvent.setup()
    renderListAt('/tickets', (request) => request.mockRejectedValueOnce(new ApiError(500, null)).mockResolvedValueOnce(pageOf([ticket(1)])))

    await user.click(await screen.findByRole('button', { name: 'Retry' }))

    expect(await screen.findByText('Ticket 1')).toBeInTheDocument()
  })

  it('says a 403 is not allowed, without a retry and keeping the session', async () => {
    const { fake } = renderListAt('/tickets', (request) => request.mockRejectedValue(new ApiError(403, null)))

    expect(await screen.findByRole('heading', { name: "You don't have permission to do this." })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Retry' })).not.toBeInTheDocument()
    expect(fake.manager.expire).not.toHaveBeenCalled()
    expect(fake.manager.logout).not.toHaveBeenCalled()
  })

  it('links to the previous and the next page, keeping the filters', async () => {
    const address = '?page=2&status=Open'
    renderListAt(`/tickets${address}`, (request) => request.mockResolvedValue(pageOf(tickets(21, 40), 2, 50)))

    const pages = await screen.findByRole('navigation', { name: 'Pages' })

    expect({
      previous: within(pages).getByRole('link', { name: 'Previous page' }).getAttribute('href'),
      next: within(pages).getByRole('link', { name: 'Next page' }).getAttribute('href'),
      position: within(pages).getByText(/^Page /).textContent,
    }).toEqual({
      previous: `/tickets${searchOf({ ...paramsAt(address), page: 1 })}`,
      next: `/tickets${searchOf({ ...paramsAt(address), page: 3 })}`,
      position: 'Page 2 of 3',
    })
  })

  it("links each title to its ticket, with the list's query in state", async () => {
    const user = userEvent.setup()
    const address = '?page=2&status=Open'
    const { router } = renderListAt(`/tickets${address}`, (request) => request.mockResolvedValueOnce(pageOf(tickets(21, 22), 2, 26)))

    await user.click(await screen.findByRole('link', { name: 'Ticket 21' }))

    expect({ pathname: router.state.location.pathname, state: router.state.location.state }).toEqual({
      pathname: ticketLink(ticket(21).id),
      state: { listSearch: writeTicketListParams(paramsAt(address)).toString() },
    })
  })

  it('keeps the rows of the page it leaves, marked busy, until the next one arrives', async () => {
    const user = userEvent.setup()
    renderListAt('/tickets', (request) => request.mockResolvedValueOnce(pageOf(tickets(1, 20), 1, 26)).mockReturnValueOnce(new Promise(() => undefined)))

    await user.click(await screen.findByRole('link', { name: 'Next page' }))

    expect(screen.getByText('Ticket 1')).toBeInTheDocument()
    expect(screen.getByRole('table').parentElement).toHaveAttribute('aria-busy', 'true')
  })

  it('moves focus to the results after a page change', async () => {
    const user = userEvent.setup()
    renderListAt('/tickets', (request) => request.mockResolvedValueOnce(pageOf(tickets(1, 20), 1, 26)).mockResolvedValueOnce(pageOf(tickets(21, 26), 2, 26)))

    await user.click(await screen.findByRole('link', { name: 'Next page' }))
    await screen.findByText('Ticket 21')

    expect(screen.getByRole('heading', { name: 'Results' })).toHaveFocus()
  })

  it('rewrites an address it cannot use, without a new history entry', async () => {
    const address = '?page=abc&status=open&search=%20jam%20'
    const normalized = searchOf(paramsAt(address))
    // Without this, an address already normalized would pass even if the page never rewrote it.
    expect(normalized).not.toBe(address)
    const { router } = renderListAt(`/tickets${address}`, (request) => request.mockResolvedValue(pageOf([ticket(1)])))

    await screen.findByText('Ticket 1')

    expect({ search: router.state.location.search, action: router.state.historyAction }).toEqual({
      search: normalized,
      action: 'REPLACE',
    })
  })

  it('puts the filters the controls choose in the address, as a new history entry', async () => {
    const { router } = renderListAt('/tickets', (request) => request.mockResolvedValue(pageOf([ticket(1)])))
    await screen.findByText('Ticket 1')
    const chosen: TicketListParams = { ...lastFiltersProps().params, status: 'Open', search: 'jam' }

    act(() => lastFiltersProps().onChange(chosen))

    expect(router.state.location.search).toBe(searchOf(chosen))
    expect(router.state.historyAction).toBe('PUSH')
  })

  // What reaches the API, not the address: the address is rewritten to match by the general rewrite (TL16/TL17).
  it("asks for an agent's own tickets, not another agent's", async () => {
    const agent = { ...userWithRole('Agent'), id: OWN_AGENT_ID }
    const { fake, router } = renderListAt(
      `/tickets?assignedToId=${OTHER_AGENT_ID}`,
      (request) => request.mockResolvedValue(pageOf([ticket(1)])),
      agent,
    )
    await screen.findByText('Ticket 1')
    await act(() => router.navigate(`/tickets?assignedToId=${agent.id}`))

    await vi.waitFor(() => expect(fake.request).toHaveBeenCalledTimes(2))
    expect(fake.request.mock.calls.map(([path]) => path)).toEqual([
      ticketListPath({ ...paramsAt(`?assignedToId=${OTHER_AGENT_ID}`), assignedToId: null }),
      ticketListPath(paramsAt(`?assignedToId=${agent.id}`)),
    ])
  })

  it('lets an admin filter by any agent', async () => {
    const admin = { ...userWithRole('Admin'), id: '30000000-0000-4000-8000-000000000003' }
    const { fake } = renderListAt(
      `/tickets?assignedToId=${OTHER_AGENT_ID}`,
      (request) => request.mockResolvedValue(pageOf([ticket(1)])),
      admin,
    )

    await screen.findByText('Ticket 1')

    expect(fake.request.mock.calls.map(([path]) => path)).toEqual([ticketListPath(paramsAt(`?assignedToId=${OTHER_AGENT_ID}`))])
  })
})
