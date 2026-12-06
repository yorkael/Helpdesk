import { QueryClient, QueryClientProvider, useQuery } from '@tanstack/react-query'
import { act, fireEvent, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { useRef } from 'react'
import { describe, expect, it, vi } from 'vitest'
import { SessionContext, useApiClient } from '../app/session/sessionContext'
import { ApiError } from '../lib/api/ApiError'
import { nextStatuses, TICKET_STATUS_LABELS, type TicketStatus } from '../lib/ticket'
import { statusPath, ticketPath } from '../lib/tickets/paths'
import type { TicketDetail } from '../lib/tickets/types'
import { createFakeSession, userWithRole } from '../test/fakeSession'
import { TicketActions } from './TicketActions'

const TICKET_ID = '00000000-0000-4000-8000-000000000001'

// The fake server, and the comments that stand in for the page's, speak the API's contract, written out: built with
// commentsPath, a broken commentsPath would send the ticket's loads to the comments' queue and fail every test here.
// What the actions send is checked with the path functions, whose own tests are in paths.test.
const COMMENTS_PATH = `/api/tickets/${TICKET_ID}/comments`

function ticket(overrides: Partial<TicketDetail> = {}): TicketDetail {
  return {
    id: TICKET_ID,
    title: 'Printer on floor 3 does not respond',
    description: 'It shows a paper jam.',
    status: 'InProgress',
    priority: 'High',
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
type Answer<T> = T | Error | Promise<T>

interface Queues {
  // The ticket, as the first load and each reload get it.
  tickets: Array<Answer<TicketDetail>>
  // The answers to the changes sent.
  changes?: Array<Answer<unknown>>
  comments?: Array<Answer<unknown[]>>
}

// Answers each kind of request from its own queue, in order. A request past the end of its queue fails the test,
// like any request the fake session does not expect.
function serve(request: FakeRequest, { tickets, changes = [], comments = [] }: Queues) {
  request.mockImplementation(async (path, options) => {
    let queue: unknown[]
    if (options?.method === 'PUT') {
      queue = changes
    } else if (path === COMMENTS_PATH) {
      queue = comments
    } else {
      queue = tickets
    }
    if (queue.length === 0) {
      throw new Error(`Unexpected request to ${path}`)
    }
    const next = queue.shift()
    if (next instanceof Error) {
      throw next
    }
    return next
  })
}

// The ticket comes from its own query, as on the page, so a reload after a change is a real one. The comments'
// query is there only when a test asks, to see that a change leaves it alone.
function Harness({ withComments }: { withComments: boolean }) {
  const api = useApiClient()
  const heading = useRef<HTMLHeadingElement>(null)
  const loaded = useQuery({
    queryKey: ['ticket', TICKET_ID],
    queryFn: ({ signal }) => api.request<TicketDetail>(ticketPath(TICKET_ID), { signal }),
  })
  useQuery({
    queryKey: ['ticket', TICKET_ID, 'comments'],
    queryFn: ({ signal }) => api.request<unknown[]>(COMMENTS_PATH, { signal }),
    enabled: withComments,
  })
  return (
    <>
      <h1 ref={heading} tabIndex={-1}>
        Ticket
      </h1>
      {loaded.data && <TicketActions ticket={loaded.data} heading={heading} />}
    </>
  )
}

function renderActions(queues: Queues, { withComments = false, queryClient = newQueryClient() } = {}) {
  const fake = createFakeSession('authenticated', userWithRole('Agent'))
  serve(fake.request, queues)
  render(
    <QueryClientProvider client={queryClient}>
      <SessionContext value={fake.session}>
        <Harness withComments={withComments} />
      </SessionContext>
    </QueryClientProvider>,
  )
  return { fake, queryClient }
}

// Nothing retries, so a failed reload fails at once.
const newQueryClient = () => new QueryClient({ defaultOptions: { queries: { retry: false } } })

const statusBox = () => screen.findByRole('combobox', { name: 'Status' })

const changeButton = () => screen.getByRole('button', { name: 'Change status' })

const optionsOf = (select: HTMLElement) => within(select).getAllByRole('option').map((option) => option.textContent)

// The moves are ticket.test's, written out there; here they are only the form's, whatever they are. A scenario with
// no move would pass with a form that offers none, so each one used here must have some.
function offeredFor(status: TicketStatus, assigned: boolean): string[] {
  const moves = nextStatuses(status, assigned)
  expect(moves, 'a scenario with moves to offer').not.toEqual([])
  return ['Choose a status', ...moves.map((move) => TICKET_STATUS_LABELS[move])]
}

// The section's live region, under its heading.
function announcer(): HTMLElement {
  return within(screen.getByRole('region', { name: 'Manage ticket' })).getByRole('status')
}

const sentChanges = (request: FakeRequest) =>
  request.mock.calls.filter(([, options]) => options?.method === 'PUT').map(([path, options]) => ({ path, body: options?.body }))

const ticketLoads = (request: FakeRequest) => request.mock.calls.filter(([path]) => path === ticketPath(TICKET_ID)).length

// A promise the test settles when it chooses, to look at the page while a request is in flight.
function deferred<T>() {
  let resolve!: (value: T) => void
  const promise = new Promise<T>((settle) => {
    resolve = settle
  })
  return { promise, resolve }
}

async function chooseAndSend(status: string) {
  const user = userEvent.setup()
  await user.selectOptions(await statusBox(), status)
  await user.click(changeButton())
}

describe('TicketActions, changing the status', () => {
  it("offers only the moves the API allows from the ticket's status", async () => {
    renderActions({ tickets: [ticket({ status: 'InProgress' })] })

    expect(optionsOf(await statusBox())).toEqual(offeredFor('InProgress', true))
  })

  it('offers an unassigned open ticket only the moves that need no assignee, and says to assign it first', async () => {
    renderActions({ tickets: [ticket({ status: 'Open', assignedToId: null, assignedToName: null })] })
    const select = await statusBox()

    expect(optionsOf(select)).toEqual(offeredFor('Open', false))
    expect(select).toHaveAccessibleDescription('Assign the ticket before starting work on it.')
  })

  it("warns that closing can't be undone", async () => {
    const user = userEvent.setup()
    renderActions({ tickets: [ticket({ status: 'Resolved' })] })

    await user.selectOptions(await statusBox(), 'Closed')

    expect(await statusBox()).toHaveAccessibleDescription("A closed ticket can't be reopened, reassigned or commented on.")
  })

  it('asks for a status before sending, with focus on the select', async () => {
    const user = userEvent.setup()
    const { fake } = renderActions({ tickets: [ticket()] })
    await statusBox()

    await user.click(changeButton())

    expect(await statusBox()).toHaveAccessibleDescription(/Choose a status\./)
    expect(await statusBox()).toHaveFocus()
    expect(sentChanges(fake.request)).toEqual([])
  })

  it('sends the chosen status to the API', async () => {
    const { fake } = renderActions({ tickets: [ticket(), new Promise(() => undefined)], changes: [{}] })

    await chooseAndSend('Resolved')

    await vi.waitFor(() => expect(sentChanges(fake.request)).toHaveLength(1))
    expect(sentChanges(fake.request)).toEqual([{ path: statusPath(TICKET_ID), body: { status: 'Resolved' } }])
  })

  // Two submits in the same tick: the button's busy state only blocks the second after a render.
  it('sends one change however fast the form is submitted twice', async () => {
    const user = userEvent.setup()
    const { fake } = renderActions({ tickets: [ticket()], changes: [new Promise(() => undefined)] })
    await user.selectOptions(await statusBox(), 'Resolved')
    const form = changeButton().closest('form')!

    fireEvent.submit(form)
    fireEvent.submit(form)

    await vi.waitFor(() => expect(sentChanges(fake.request)).toHaveLength(1))
  })

  it('keeps the button busy until the ticket is reloaded', async () => {
    const { fake } = renderActions({ tickets: [ticket(), new Promise(() => undefined)], changes: [{}] })

    await chooseAndSend('Resolved')
    await vi.waitFor(() => expect(ticketLoads(fake.request)).toBe(2))

    expect(screen.getByRole('button', { name: 'Changing…' })).toHaveAttribute('aria-busy', 'true')
  })

  it('says the status changed once the ticket is reloaded, and not before', async () => {
    const reload = deferred<TicketDetail>()
    const { fake } = renderActions({ tickets: [ticket(), reload.promise], changes: [{}] })
    const region = await vi.waitFor(() => announcer())

    await chooseAndSend('Resolved')
    await vi.waitFor(() => expect(ticketLoads(fake.request)).toBe(2))
    const whileReloading = region.textContent
    await act(async () => {
      reload.resolve(ticket({ status: 'Resolved' }))
    })

    expect(whileReloading).toBe('')
    await vi.waitFor(() => expect(region.textContent).toBe('Status changed to Resolved.'))
  })

  it('reloads the ticket but not its comments', async () => {
    const { fake } = renderActions(
      { tickets: [ticket(), ticket({ status: 'Resolved' })], changes: [{}], comments: [[], []] },
      { withComments: true },
    )

    await chooseAndSend('Resolved')
    await vi.waitFor(() => expect(ticketLoads(fake.request)).toBe(2))
    await act(() => new Promise((resolve) => setTimeout(resolve, 0)))

    expect(fake.request.mock.calls.filter(([path]) => path === COMMENTS_PATH)).toHaveLength(1)
  })

  it('marks the ticket list to be fetched again', async () => {
    const queryClient = newQueryClient()
    queryClient.setQueryData(['tickets', { page: 1 }], { items: [], page: 1, pageSize: 20, totalCount: 0 })
    renderActions({ tickets: [ticket(), ticket({ status: 'Resolved' })], changes: [{}] }, { queryClient })

    await chooseAndSend('Resolved')

    await vi.waitFor(() => expect(queryClient.getQueryState(['tickets', { page: 1 }])?.isInvalidated).toBe(true))
  })

  // A live region is read when its text changes: cleared while a change is sent, the next one is a change even
  // when its text is the same. What the first change says is the previous test's job, so only its end is awaited.
  it('clears what it said while the next change is sent', async () => {
    const { fake } = renderActions({
      tickets: [ticket(), ticket({ status: 'Resolved' })],
      changes: [{}, new Promise(() => undefined)],
    })
    const region = await vi.waitFor(() => announcer())
    await chooseAndSend('Resolved')
    await vi.waitFor(() => expect(optionsOf(screen.getByRole('combobox', { name: 'Status' }))).toContain('In progress'))
    await vi.waitFor(() => expect(screen.getByRole('combobox', { name: 'Status' })).toHaveValue(''))

    await chooseAndSend('In progress')
    await vi.waitFor(() => expect(sentChanges(fake.request)).toHaveLength(2))

    expect(region.textContent).toBe('')
  })

  it("moves focus to the ticket's title when closing it removes the form", async () => {
    renderActions({ tickets: [ticket({ status: 'Resolved' }), ticket({ status: 'Closed' })], changes: [{}] })

    await chooseAndSend('Closed')

    await vi.waitFor(() => expect(screen.getByRole('heading', { level: 1 })).toHaveFocus())
  })

  it("says a closed ticket can't be changed", async () => {
    renderActions({ tickets: [ticket({ status: 'Closed' })] })

    expect(await screen.findByText("This ticket is closed, so it can't be changed.")).toBeInTheDocument()
    expect(screen.queryByRole('combobox')).not.toBeInTheDocument()
  })

  it.each([
    [400, 'Check the status and try again.'],
    [403, "You can't make this change."],
  ])('says why a %i was refused', async (status, message) => {
    renderActions({ tickets: [ticket()], changes: [new ApiError(status, null)] })

    await chooseAndSend('Resolved')

    expect(await screen.findByRole('alert')).toHaveTextContent(message)
  })

  it('says the ticket is gone after a 404, and reloads it', async () => {
    const { fake } = renderActions({ tickets: [ticket(), new Promise(() => undefined)], changes: [new ApiError(404, null)] })

    await chooseAndSend('Resolved')

    expect(await screen.findByRole('alert')).toHaveTextContent('This ticket is no longer available to you.')
    await vi.waitFor(() => expect(ticketLoads(fake.request)).toBe(2))
  })

  it('says the ticket changed after a 409, and reloads it', async () => {
    const { fake } = renderActions({ tickets: [ticket(), new Promise(() => undefined)], changes: [new ApiError(409, null)] })

    await chooseAndSend('Resolved')

    expect(await screen.findByRole('alert')).toHaveTextContent('This ticket changed since you opened it. Check it and try again.')
    await vi.waitFor(() => expect(ticketLoads(fake.request)).toBe(2))
  })

  it('offers to try again after a network failure or a server error', async () => {
    renderActions({ tickets: [ticket()], changes: [new TypeError('Failed to fetch'), new ApiError(500, null)] })
    const send = async () => {
      await userEvent.setup().click(changeButton())
      return (await screen.findByRole('alert')).textContent
    }
    await userEvent.setup().selectOptions(await statusBox(), 'Resolved')

    expect({ network: await send(), server: await send() }).toEqual({
      network: "Couldn't save the change. Try again.",
      server: "Couldn't save the change. Try again.",
    })
  })

  it('keeps the chosen status after a failure, to send it again', async () => {
    renderActions({ tickets: [ticket()], changes: [new ApiError(500, null)] })

    await chooseAndSend('Resolved')
    await screen.findByRole('alert')

    expect(await statusBox()).toHaveValue('Resolved')
  })

  // What is said once the reload works is the announcing test's job: this one turns on the alert and the reload.
  it("says the change was saved when the ticket can't be reloaded, and reloads it on request", async () => {
    const user = userEvent.setup()
    const { fake } = renderActions({ tickets: [ticket(), new ApiError(500, null), ticket({ status: 'Resolved' })], changes: [{}] })

    await chooseAndSend('Resolved')
    expect(await screen.findByRole('alert')).toHaveTextContent("Your change was saved, but the ticket couldn't be reloaded.")
    await user.click(screen.getByRole('button', { name: 'Reload ticket' }))

    await vi.waitFor(() => expect(screen.queryByRole('alert')).not.toBeInTheDocument())
    expect(ticketLoads(fake.request)).toBe(3)
  })
})
