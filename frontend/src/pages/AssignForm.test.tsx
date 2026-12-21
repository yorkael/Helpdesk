import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, cleanup, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { useRef, type ReactNode, type RefObject } from 'react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { SessionContext } from '../app/session/sessionContext'
import { ApiError } from '../lib/api/ApiError'
import type { CurrentUser } from '../lib/auth/types'
import { assigneePath } from '../lib/tickets/paths'
import { createFakeSession, userWithRole } from '../test/fakeSession'
import { SLOW_RENDER_WAIT_MS, SLOW_TEST_TIMEOUT_MS } from '../test/timeouts'
import { AssignForm, AssignToMe } from './AssignForm'
import { ChangeFeedback } from './ChangeFeedback'
import { useTicketChange, type ChangeOptions, type TicketChange } from './useTicketChange'

// The change itself (sending, reloading, announcing, failures) and its feedback are useTicketChange.test's:
// replaced here, this file checks only what the forms give them and do with what the change answers.
vi.mock('./useTicketChange', () => ({ useTicketChange: vi.fn<typeof useTicketChange>() }))
vi.mock('./ChangeFeedback', () => ({ ChangeFeedback: vi.fn<typeof ChangeFeedback>(() => null) }))

const TICKET_ID = '00000000-0000-4000-8000-000000000001'

// The fake server speaks the API's contract, written out. The tests that choose an agent all choose the first, so
// only the list's own test sees the rest.
const AGENTS_PATH = '/api/agents'
const AGENTS = [
  { id: '30000000-0000-4000-8000-000000000001', name: 'Ana Agent' },
  { id: '30000000-0000-4000-8000-000000000002', name: 'Bruno Agent' },
]

const admin = userWithRole('Admin')
const agent = userWithRole('Agent')

type Submit = TicketChange<unknown>['submit']
type FakeRequest = ReturnType<typeof createFakeSession>['request']

function fakeChange(overrides: Partial<TicketChange<unknown>> = {}): TicketChange<unknown> {
  return {
    submit: vi.fn<Submit>(async () => true),
    retryReload: vi.fn<TicketChange<unknown>['retryReload']>(async () => true),
    busy: false,
    message: null,
    unconfirmed: null,
    ...overrides,
  }
}

interface Queues {
  // The agents, as the first load and each reload get them.
  agents?: Array<unknown>
  // The answers to the changes sent.
  changes?: Array<unknown>
}

// Answers each kind of request from its own queue, in order; anything else fails the test.
function serve(request: FakeRequest, { agents = [], changes = [] }: Queues) {
  request.mockImplementation(async (path, options) => {
    let queue: unknown[] | null = null
    if (options?.method === 'PUT') {
      queue = changes
    } else if (path === AGENTS_PATH) {
      queue = agents
    }
    if (queue === null || queue.length === 0) {
      throw new Error(`Unexpected request to ${path}`)
    }
    const next = queue.shift()
    if (next instanceof Error) {
      throw next
    }
    return next
  })
}

interface Setup {
  viewer: CurrentUser
  queues?: Queues
  change?: TicketChange<unknown>
}

// Nothing retries, so a failed load fails at once.
function renderWith(
  { viewer, queues = {}, change = fakeChange() }: Setup,
  form: (heading: RefObject<HTMLHeadingElement | null>, changes: ChangeOptions) => ReactNode,
) {
  vi.mocked(useTicketChange).mockReturnValue(change)
  const fake = createFakeSession('authenticated', viewer)
  serve(fake.request, queues)
  const changes: ChangeOptions = {
    ticketId: TICKET_ID,
    onSending: vi.fn<ChangeOptions['onSending']>(),
    onChanged: vi.fn<ChangeOptions['onChanged']>(),
  }
  function Harness() {
    const heading = useRef<HTMLHeadingElement>(null)
    return (
      <>
        <h1 ref={heading} tabIndex={-1}>
          Ticket
        </h1>
        {form(heading, changes)}
      </>
    )
  }
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  render(
    <QueryClientProvider client={queryClient}>
      <SessionContext value={fake.session}>
        <Harness />
      </SessionContext>
    </QueryClientProvider>,
  )
  return { fake, change, changes, queryClient }
}

const renderAssign = (setup: Omit<Setup, 'viewer'> = {}) =>
  renderWith({ viewer: admin, queues: { agents: [AGENTS] }, ...setup }, (_heading, changes) => (
    <AssignForm viewer={admin} changes={changes} />
  ))

const renderTake = (setup: Omit<Setup, 'viewer'> = {}) =>
  renderWith({ viewer: agent, ...setup }, (heading, changes) => <AssignToMe viewer={agent} heading={heading} changes={changes} />)

const assigneeBox = () => screen.getByRole('combobox', { name: 'Assignee' })

// Once the agents from the API are in the select. Under load (a full mutation run) the same wait for the
// categories in NewTicketPage.test outran findBy's 1 s default, so every test that waits here gets the
// slow-render limits.
const agentsShown = () => within(assigneeBox()).findByRole('option', { name: AGENTS[0].name }, { timeout: SLOW_RENDER_WAIT_MS })

const optionsOf = (select: HTMLElement) => within(select).getAllByRole('option').map((option) => option.textContent)

const agentLoads = (request: FakeRequest) => request.mock.calls.filter(([path]) => path === AGENTS_PATH).length

// What the form gave the hook on its last render: the request, what a 400 means, and the section's callbacks.
const hookArgs = () => vi.mocked(useTicketChange).mock.lastCall!

async function chooseAndAssign(name: string) {
  const user = userEvent.setup()
  await user.selectOptions(assigneeBox(), name)
  await user.click(screen.getByRole('button', { name: 'Assign' }))
}

const settle = () => act(() => new Promise((resolve) => setTimeout(resolve, 0)))

describe('AssignForm', () => {
  beforeEach(() => {
    // So a test reads only its own render's calls.
    vi.mocked(useTicketChange).mockReset()
    vi.mocked(ChangeFeedback).mockClear()
  })

  it('offers the active agents, starting from none of them', { timeout: SLOW_TEST_TIMEOUT_MS }, async () => {
    renderAssign()

    await agentsShown()

    expect({ options: optionsOf(assigneeBox()), chosen: (assigneeBox() as HTMLSelectElement).value }).toEqual({
      options: ['Choose an agent', ...AGENTS.map(({ name }) => name)],
      chosen: '',
    })
  })

  it("says when the agents couldn't be loaded", async () => {
    renderAssign({ queues: { agents: [new ApiError(500, null)] } })

    await vi.waitFor(() => expect(assigneeBox()).toHaveAccessibleDescription("Couldn't load the agents."))
  })

  // The select can only show an agent it offers, so one gone from the list (no longer active) counts as none. Each
  // case gets a form of its own: in the same form, the first case's message would still be on screen for the second.
  it('asks for an agent before sending, with the focus on the select, also when the chosen one is no longer offered', { timeout: SLOW_TEST_TIMEOUT_MS }, async () => {
    const empty = renderAssign()
    await agentsShown()
    await userEvent.setup().click(screen.getByRole('button', { name: 'Assign' }))

    expect(assigneeBox(), 'nothing chosen: asks for an agent').toHaveAccessibleDescription(/Choose an agent\./)
    expect(assigneeBox(), 'nothing chosen: focus on the select').toHaveFocus()
    expect(empty.change.submit, 'nothing chosen: nothing sent').not.toHaveBeenCalled()
    cleanup()

    const stale = renderAssign({ queues: { agents: [AGENTS, AGENTS.slice(1)] } })
    await agentsShown()
    await userEvent.setup().selectOptions(assigneeBox(), AGENTS[0].name)
    await act(() => stale.queryClient.refetchQueries())
    await vi.waitFor(() =>
      expect(screen.queryByRole('option', { name: AGENTS[0].name }), 'no longer offered: gone from the list').toBeNull(),
    )
    expect(assigneeBox(), 'no longer offered: shown as none').toHaveValue('')
    await userEvent.setup().click(screen.getByRole('button', { name: 'Assign' }))

    expect(stale.change.submit, 'no longer offered: nothing sent').not.toHaveBeenCalled()
    expect(assigneeBox(), 'no longer offered: asks for an agent').toHaveAccessibleDescription(/Choose an agent\./)
    expect(assigneeBox(), 'no longer offered: focus on the select').toHaveFocus()
  })

  it("sends an agent to the API as the ticket's assignee", async () => {
    const { fake } = renderAssign({ queues: { agents: [AGENTS], changes: [{}] } })
    const [request] = hookArgs()

    await request(AGENTS[1].id)

    expect(fake.request).toHaveBeenCalledWith(assigneePath(TICKET_ID), { method: 'PUT', body: { assigneeId: AGENTS[1].id } })
  })

  it('asks to choose another agent after a 400', () => {
    renderAssign()

    expect(hookArgs()[1]).toBe("That agent can't take tickets now. Choose another.")
  })

  // The API takes only an active agent: a 400 means the list shown is out of date.
  it('fetches the agents again after a 400, and still reports the failure', { timeout: SLOW_TEST_TIMEOUT_MS }, async () => {
    const refused = new ApiError(400, null)
    const { fake } = renderAssign({ queues: { agents: [AGENTS, AGENTS], changes: [refused] } })
    await agentsShown()
    const [request] = hookArgs()

    const failure = await request(AGENTS[0].id).catch((error: unknown) => error)

    expect(failure).toBe(refused)
    await vi.waitFor(() => expect(agentLoads(fake.request)).toBe(2))
  })

  it('leaves the agents alone after any other failure', { timeout: SLOW_TEST_TIMEOUT_MS }, async () => {
    const { fake } = renderAssign({ queues: { agents: [AGENTS], changes: [new ApiError(409, null)] } })
    await agentsShown()
    const [request] = hookArgs()

    await request(AGENTS[0].id).catch(() => undefined)
    await settle()

    expect(agentLoads(fake.request)).toBe(1)
  })

  it('reports to the section it belongs to', () => {
    const { changes } = renderAssign()

    expect(hookArgs()[2]).toBe(changes)
  })

  it('submits the chosen agent, saying who the ticket is assigned to', { timeout: SLOW_TEST_TIMEOUT_MS }, async () => {
    const { change } = renderAssign()
    await agentsShown()

    await chooseAndAssign(AGENTS[0].name)

    expect(change.submit).toHaveBeenCalledWith(AGENTS[0].id, `Ticket assigned to ${AGENTS[0].name}.`)
  })

  it('keeps the button busy while the change is not confirmed', () => {
    renderAssign({ change: fakeChange({ busy: true }) })

    expect(screen.getByRole('button', { name: 'Assigning…' })).toHaveAttribute('aria-busy', 'true')
  })

  it('starts again from no agent once the change is done', { timeout: SLOW_TEST_TIMEOUT_MS }, async () => {
    renderAssign()
    await agentsShown()

    await chooseAndAssign(AGENTS[0].name)

    await vi.waitFor(() => expect(assigneeBox()).toHaveValue(''))
  })

  it('keeps the chosen agent when the change is not done, to send it again', { timeout: SLOW_TEST_TIMEOUT_MS }, async () => {
    const { change } = renderAssign({ change: fakeChange({ submit: vi.fn<Submit>(async () => false) }) })
    await agentsShown()

    await chooseAndAssign(AGENTS[0].name)
    await vi.waitFor(() => expect(change.submit).toHaveBeenCalled())
    await settle()

    expect(assigneeBox()).toHaveValue(AGENTS[0].id)
  })

  it('shows how the change went', () => {
    const { change } = renderAssign()

    expect(vi.mocked(ChangeFeedback).mock.lastCall![0].change).toBe(change)
  })
})

describe('AssignToMe', () => {
  beforeEach(() => {
    vi.mocked(useTicketChange).mockReset()
    vi.mocked(ChangeFeedback).mockClear()
  })

  const takeButton = () => screen.getByRole('button', { name: 'Assign to me' })

  it("sends the agent to the API as the ticket's assignee", async () => {
    const { fake } = renderTake({ queues: { changes: [{}] } })
    const [request] = hookArgs()

    await request(agent.id)

    expect(fake.request).toHaveBeenCalledWith(assigneePath(TICKET_ID), { method: 'PUT', body: { assigneeId: agent.id } })
  })

  it("says the agent can't take tickets after a 400", () => {
    renderTake()

    expect(hookArgs()[1]).toBe("You can't take tickets now.")
  })

  it('reports to the section it belongs to', () => {
    const { changes } = renderTake()

    expect(hookArgs()[2]).toBe(changes)
  })

  it('takes the ticket for the agent, saying it is assigned to them', async () => {
    const { change } = renderTake()

    await userEvent.setup().click(takeButton())

    expect(change.submit).toHaveBeenCalledWith(agent.id, 'Ticket assigned to you.')
  })

  it('keeps the button busy while the change is not confirmed', () => {
    renderTake({ change: fakeChange({ busy: true }) })

    expect(screen.getByRole('button', { name: 'Assigning…' })).toHaveAttribute('aria-busy', 'true')
  })

  it("moves focus to the ticket's title once the ticket is taken", async () => {
    renderTake()

    await userEvent.setup().click(takeButton())

    await vi.waitFor(() => expect(screen.getByRole('heading', { level: 1 })).toHaveFocus())
  })

  it('leaves the focus on the button when the ticket is not taken', async () => {
    const { change } = renderTake({ change: fakeChange({ submit: vi.fn<Submit>(async () => false) }) })

    await userEvent.setup().click(takeButton())
    await vi.waitFor(() => expect(change.submit).toHaveBeenCalled())
    await settle()

    expect(takeButton()).toHaveFocus()
  })

  it('shows how the change went', () => {
    const { change } = renderTake()

    expect(vi.mocked(ChangeFeedback).mock.lastCall![0].change).toBe(change)
  })
})
