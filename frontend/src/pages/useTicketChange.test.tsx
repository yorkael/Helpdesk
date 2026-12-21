import { QueryClient, QueryClientProvider, useQuery } from '@tanstack/react-query'
import { act, fireEvent, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { useState } from 'react'
import { describe, expect, it, vi } from 'vitest'
import { SessionContext, useApiClient } from '../app/session/sessionContext'
import { ApiError } from '../lib/api/ApiError'
import { createFakeSession, userWithRole } from '../test/fakeSession'
import { ChangeFeedback } from './ChangeFeedback'
import { useTicketChange } from './useTicketChange'

const TICKET_ID = '00000000-0000-4000-8000-000000000001'

// The fake server, and the queries that stand in for the page's, speak the API's contract, written out. The change
// itself is the test's own: the hook sends whatever request it is given.
const TICKET_PATH = `/api/tickets/${TICKET_ID}`
const COMMENTS_PATH = `/api/tickets/${TICKET_ID}/comments`
const HISTORY_PATH = `/api/tickets/${TICKET_ID}/history`
const CHANGE_PATH = `/api/tickets/${TICKET_ID}/status`

const INVALID = 'Check it and try again.'
const SAID = 'Status changed to Resolved.'

type FakeRequest = ReturnType<typeof createFakeSession>['request']
type Answer<T> = T | Error | Promise<T>

interface Queues {
  // The ticket, as the first load and each reload get it.
  tickets: Array<Answer<unknown>>
  // The answers to the changes sent.
  changes?: Array<Answer<unknown>>
  comments?: Array<Answer<unknown[]>>
  history?: Array<Answer<unknown[]>>
}

// Answers each kind of request from its own queue, in order. A request past the end of its queue fails the test,
// like any request the fake session does not expect.
function serve(request: FakeRequest, { tickets, changes = [], comments = [], history = [] }: Queues) {
  request.mockImplementation(async (path, options) => {
    let queue: unknown[]
    if (options?.method === 'PUT') {
      queue = changes
    } else if (path === COMMENTS_PATH) {
      queue = comments
    } else if (path === HISTORY_PATH) {
      queue = history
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

// The ticket comes from its own query, as on the page, so a reload after a change is a real one. The comments' and
// the history's queries are there only when a test asks, to see what a change does to them.
function Harness({ withComments, withHistory }: { withComments: boolean; withHistory: boolean }) {
  const api = useApiClient()
  const loaded = useQuery({
    queryKey: ['ticket', TICKET_ID],
    queryFn: ({ signal }) => api.request<unknown>(TICKET_PATH, { signal }),
  })
  useQuery({
    queryKey: ['ticket', TICKET_ID, 'comments'],
    queryFn: ({ signal }) => api.request<unknown[]>(COMMENTS_PATH, { signal }),
    enabled: withComments,
  })
  useQuery({
    queryKey: ['ticket', TICKET_ID, 'history'],
    queryFn: ({ signal }) => api.request<unknown[]>(HISTORY_PATH, { signal }),
    enabled: withHistory,
  })
  return loaded.data ? <Changer /> : null
}

// What a form does with the hook: one button that sends a change, the section's region, and the feedback.
function Changer() {
  const api = useApiClient()
  const [announcement, setAnnouncement] = useState('')
  const [outcome, setOutcome] = useState('')
  const change = useTicketChange((status: string) => api.request(CHANGE_PATH, { method: 'PUT', body: { status } }), INVALID, {
    ticketId: TICKET_ID,
    onSending: () => setAnnouncement(''),
    onChanged: setAnnouncement,
  })
  return (
    <>
      {/* oxlint-disable-next-line jsx-a11y/prefer-tag-over-role -- the same region as the page's */}
      <p role="status">{announcement}</p>
      <p>{change.busy ? 'Busy' : 'Idle'}</p>
      <p>Outcome: {outcome}</p>
      <button type="button" onClick={() => void change.submit('Resolved', SAID).then((done) => setOutcome(done ? 'done' : 'not done'))}>
        Send
      </button>
      <ChangeFeedback change={change} />
    </>
  )
}

function renderChange(queues: Queues, { withComments = false, withHistory = false, queryClient = newQueryClient() } = {}) {
  const fake = createFakeSession('authenticated', userWithRole('Agent'))
  serve(fake.request, queues)
  render(
    <QueryClientProvider client={queryClient}>
      <SessionContext value={fake.session}>
        <Harness withComments={withComments} withHistory={withHistory} />
      </SessionContext>
    </QueryClientProvider>,
  )
  return { fake, queryClient }
}

// Nothing retries, so a failed reload fails at once.
const newQueryClient = () => new QueryClient({ defaultOptions: { queries: { retry: false } } })

const sendButton = () => screen.findByRole('button', { name: 'Send' })

async function send() {
  await userEvent.setup().click(await sendButton())
}

const announcer = () => screen.getByRole('status')

const sentChanges = (request: FakeRequest) =>
  request.mock.calls.filter(([, options]) => options?.method === 'PUT').map(([path, options]) => ({ path, body: options?.body }))

const ticketLoads = (request: FakeRequest) => request.mock.calls.filter(([path]) => path === TICKET_PATH).length

const historyLoads = (request: FakeRequest) => request.mock.calls.filter(([path]) => path === HISTORY_PATH).length

// A promise the test settles when it chooses, to look at the page while a request is in flight.
function deferred<T>() {
  let resolve!: (value: T) => void
  const promise = new Promise<T>((settle) => {
    resolve = settle
  })
  return { promise, resolve }
}

describe('useTicketChange', () => {
  // Two submits in the same tick: the button's busy state only blocks the second after a render.
  it('sends one change however fast it is submitted twice', async () => {
    const { fake } = renderChange({ tickets: [{}], changes: [new Promise(() => undefined)] })
    const button = await sendButton()

    fireEvent.click(button)
    fireEvent.click(button)

    await vi.waitFor(() => expect(sentChanges(fake.request)).toHaveLength(1))
    expect(sentChanges(fake.request)).toEqual([{ path: CHANGE_PATH, body: { status: 'Resolved' } }])
  })

  it('stays busy until the ticket is reloaded', async () => {
    const { fake } = renderChange({ tickets: [{}, new Promise(() => undefined)], changes: [{}] })

    await send()
    await vi.waitFor(() => expect(ticketLoads(fake.request)).toBe(2))

    expect(screen.getByText('Busy')).toBeInTheDocument()
  })

  it('says what changed once the ticket is reloaded, and not before', async () => {
    const reload = deferred<unknown>()
    const { fake } = renderChange({ tickets: [{}, reload.promise], changes: [{}] })
    await sendButton()

    await send()
    await vi.waitFor(() => expect(ticketLoads(fake.request)).toBe(2))
    const whileReloading = announcer().textContent
    await act(async () => {
      reload.resolve({})
    })

    expect(whileReloading).toBe('')
    await vi.waitFor(() => expect(announcer().textContent).toBe(SAID))
  })

  // A live region is read when its text changes: cleared while a change is sent, the next one is a change even
  // when its text is the same. What the first change says is the previous test's job, so only its end is awaited.
  it('clears what it said while the next change is sent', async () => {
    const { fake } = renderChange({ tickets: [{}, {}], changes: [{}, new Promise(() => undefined)] })
    await send()
    await screen.findByText('Outcome: done')

    await send()
    await vi.waitFor(() => expect(sentChanges(fake.request)).toHaveLength(2))

    expect(announcer().textContent).toBe('')
  })

  it('reloads the ticket but not its comments', async () => {
    const { fake } = renderChange({ tickets: [{}, {}], changes: [{}], comments: [[], []] }, { withComments: true })

    await send()
    await vi.waitFor(() => expect(ticketLoads(fake.request)).toBe(2))
    await act(() => new Promise((resolve) => setTimeout(resolve, 0)))

    expect(fake.request.mock.calls.filter(([path]) => path === COMMENTS_PATH)).toHaveLength(1)
  })

  // Again, not how many times: the history's own reload is the point, not whether another reload repeats it.
  it('fetches the history again with the ticket', async () => {
    const { fake } = renderChange({ tickets: [{}, {}], changes: [{}], history: [[], []] }, { withHistory: true })
    await sendButton()
    const before = historyLoads(fake.request)
    // Already asked for on the first render, so a first load that came late cannot pass for a reload.
    expect(before).toBeGreaterThan(0)

    await send()

    await vi.waitFor(() => expect(historyLoads(fake.request)).toBeGreaterThan(before))
  })

  it('marks the ticket list to be fetched again', async () => {
    const queryClient = newQueryClient()
    queryClient.setQueryData(['tickets', { page: 1 }], { items: [], page: 1, pageSize: 20, totalCount: 0 })
    renderChange({ tickets: [{}, {}], changes: [{}] }, { queryClient })

    await send()

    await vi.waitFor(() => expect(queryClient.getQueryState(['tickets', { page: 1 }])?.isInvalidated).toBe(true))
  })

  it.each([
    [400, INVALID],
    [403, "You can't make this change."],
  ])('says why a %i was refused', async (status, message) => {
    renderChange({ tickets: [{}], changes: [new ApiError(status, null)] })

    await send()

    expect(await screen.findByRole('alert')).toHaveTextContent(message)
  })

  it('says the ticket is gone after a 404, and reloads it', async () => {
    const { fake } = renderChange({ tickets: [{}, new Promise(() => undefined)], changes: [new ApiError(404, null)] })

    await send()

    expect(await screen.findByRole('alert')).toHaveTextContent('This ticket is no longer available to you.')
    await vi.waitFor(() => expect(ticketLoads(fake.request)).toBe(2))
  })

  it('says the ticket changed after a 409, and reloads it', async () => {
    const { fake } = renderChange({ tickets: [{}, new Promise(() => undefined)], changes: [new ApiError(409, null)] })

    await send()

    expect(await screen.findByRole('alert')).toHaveTextContent('This ticket changed since you opened it. Check it and try again.')
    await vi.waitFor(() => expect(ticketLoads(fake.request)).toBe(2))
  })

  it('offers to try again after a network failure or a server error', async () => {
    renderChange({ tickets: [{}], changes: [new TypeError('Failed to fetch'), new ApiError(500, null)] })
    const sendAndRead = async () => {
      await send()
      return (await screen.findByRole('alert')).textContent
    }

    expect({ network: await sendAndRead(), server: await sendAndRead() }).toEqual({
      network: "Couldn't save the change. Try again.",
      server: "Couldn't save the change. Try again.",
    })
  })

  it('reports a failed change as not done, so the form keeps what was chosen', async () => {
    renderChange({ tickets: [{}], changes: [new ApiError(500, null)] })

    await send()

    expect(await screen.findByText(/^Outcome: .+/)).toHaveTextContent('Outcome: not done')
  })

  // What is said once the reload works is the announcing test's job: this one turns on the alert and the reload.
  it("says the change was saved when the ticket can't be reloaded, and reloads it on request", async () => {
    const user = userEvent.setup()
    const { fake } = renderChange({ tickets: [{}, new ApiError(500, null), {}], changes: [{}] })

    await send()
    expect(await screen.findByRole('alert')).toHaveTextContent("Your change was saved, but the ticket couldn't be reloaded.")
    await user.click(screen.getByRole('button', { name: 'Reload ticket' }))

    await vi.waitFor(() => expect(screen.queryByRole('alert')).not.toBeInTheDocument())
    expect(ticketLoads(fake.request)).toBe(3)
  })
})
