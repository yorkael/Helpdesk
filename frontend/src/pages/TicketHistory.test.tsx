import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { SessionContext } from '../app/session/sessionContext'
import { ApiError } from '../lib/api/ApiError'
import { formatDateTime } from '../lib/dates'
import { describeHistoryEntry } from '../lib/ticketHistory'
import { historyPath } from '../lib/tickets/paths'
import type { TicketHistoryEntry } from '../lib/tickets/types'
import { LOADING_INDICATOR_DELAY_MS } from '../lib/useDelayedFlag'
import { createFakeSession, userWithRole } from '../test/fakeSession'
import { TicketHistory } from './TicketHistory'

// The sentences are ticketHistory.test's, written out there: replaced here, so a change of wording fails only that
// file. Each entry is described by its id, which is never empty.
vi.mock('../lib/ticketHistory', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../lib/ticketHistory')>()),
  describeHistoryEntry: vi.fn<typeof describeHistoryEntry>((entry) => `Described ${entry.id}`),
}))

const TICKET_ID = '00000000-0000-4000-8000-000000000001'

// Oldest first, as the API sends them.
function entry(n: number, overrides: Partial<TicketHistoryEntry> = {}): TicketHistoryEntry {
  return {
    id: `50000000-0000-4000-8000-${String(n).padStart(12, '0')}`,
    field: 'Status',
    oldValue: 'Open',
    newValue: 'InProgress',
    oldValueName: null,
    newValueName: null,
    changedById: '20000000-0000-4000-8000-000000000001',
    changedByName: 'Admin User',
    changedAt: `2026-11-1${n}T10:00:00Z`,
    ...overrides,
  }
}

type FakeRequest = ReturnType<typeof createFakeSession>['request']

// A component test: the API client is the fake session's, and nothing retries, so an error shows at once.
function renderHistory(answer: (request: FakeRequest) => void) {
  const fake = createFakeSession('authenticated', userWithRole('Admin'))
  // Set before the first render, which already sends the request.
  answer(fake.request)
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <SessionContext value={fake.session}>
        <TicketHistory ticketId={TICKET_ID} />
      </SessionContext>
    </QueryClientProvider>,
  )
  return { fake }
}

const historyList = () => screen.findByRole('list')

describe('TicketHistory', () => {
  beforeEach(() => {
    // So a test reads only its own render's calls; the implementation stays.
    vi.mocked(describeHistoryEntry).mockClear()
  })

  afterEach(() => {
    vi.useRealTimers()
  })

  it('asks the API for the history of its ticket', async () => {
    const { fake } = renderHistory((request) => request.mockResolvedValueOnce([entry(1)]))

    await historyList()

    expect(fake.request.mock.calls.map(([path]) => path)).toEqual([historyPath(TICKET_ID)])
  })

  // By the instants, not the words: the words are the test below's.
  it('lists the entries in the order the API sends them', async () => {
    renderHistory((request) => request.mockResolvedValueOnce([entry(1), entry(2), entry(3)]))

    await historyList()

    expect(screen.getAllByRole('time').map((time) => time.getAttribute('dateTime'))).toEqual([
      '2026-11-11T10:00:00Z',
      '2026-11-12T10:00:00Z',
      '2026-11-13T10:00:00Z',
    ])
  })

  it('describes each change in words', async () => {
    const recorded = entry(1)
    renderHistory((request) => request.mockResolvedValueOnce([recorded]))

    const item = (await screen.findAllByRole('listitem'))[0]

    expect(describeHistoryEntry).toHaveBeenCalledWith(recorded)
    expect(item).toHaveTextContent(`Described ${recorded.id}`)
  })

  it('shows when each change was made', async () => {
    const changedAt = '2026-11-16T22:00:54.037244+00:00'
    renderHistory((request) => request.mockResolvedValueOnce([entry(1, { changedAt })]))

    await historyList()

    // The text depends on the locale and the time zone, so it is built with the same function.
    expect(screen.getByRole('time')).toHaveAttribute('dateTime', changedAt)
    expect(screen.getByRole('time')).toHaveTextContent(formatDateTime(changedAt))
  })

  it('says when there is no history yet', async () => {
    renderHistory((request) => request.mockResolvedValueOnce([]))

    expect(await screen.findByText('No history yet.')).toBeInTheDocument()
  })

  it('waits before showing a skeleton, so a fast answer never flashes one', () => {
    vi.useFakeTimers()
    renderHistory((request) => request.mockReturnValueOnce(new Promise(() => undefined)))
    const before = screen.queryByRole('status')

    act(() => {
      vi.advanceTimersByTime(LOADING_INDICATOR_DELAY_MS)
    })

    expect({ before, after: screen.getByRole('status').textContent }).toEqual({ before: null, after: 'Loading history…' })
  })

  it('says the history could not load', async () => {
    renderHistory((request) => request.mockRejectedValueOnce(new ApiError(500, null)))

    expect(await screen.findByRole('alert')).toHaveTextContent("Couldn't load the history.")
  })

  // The button is found by its name, not after the alert's text, which is the test above's.
  it('lets the user try again after an error', async () => {
    const user = userEvent.setup()
    renderHistory((request) => request.mockRejectedValueOnce(new ApiError(500, null)).mockResolvedValueOnce([entry(1)]))

    await user.click(await screen.findByRole('button', { name: 'Retry' }))

    expect(await historyList()).toBeInTheDocument()
  })
})
