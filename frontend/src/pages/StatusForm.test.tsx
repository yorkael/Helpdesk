import { act, cleanup, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { useRef } from 'react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { SessionContext } from '../app/session/sessionContext'
import { nextStatuses, TICKET_STATUS_LABELS, type TicketStatus } from '../lib/ticket'
import { statusPath } from '../lib/tickets/paths'
import { createFakeSession, userWithRole } from '../test/fakeSession'
import { ChangeFeedback } from './ChangeFeedback'
import { StatusForm } from './StatusForm'
import { useTicketChange, type ChangeOptions, type TicketChange } from './useTicketChange'

// The change itself (sending, reloading, announcing, failures) and its feedback are useTicketChange.test's:
// replaced here, this file checks only what the form gives them and does with what the change answers.
vi.mock('./useTicketChange', () => ({ useTicketChange: vi.fn<typeof useTicketChange>() }))
vi.mock('./ChangeFeedback', () => ({ ChangeFeedback: vi.fn<typeof ChangeFeedback>(() => null) }))
// The moves are ticket.test's, written out there: replaced here, each test says which moves its ticket has and
// picks from them, so no test here depends on a row of the real table. The labels stay real.
vi.mock('../lib/ticket', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../lib/ticket')>()),
  nextStatuses: vi.fn<typeof nextStatuses>(),
}))

const TICKET_ID = '00000000-0000-4000-8000-000000000001'

type Submit = TicketChange<unknown>['submit']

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

interface FormSetup {
  status?: TicketStatus
  assigned?: boolean
  // What nextStatuses answers for this ticket.
  moves?: TicketStatus[]
  change?: TicketChange<unknown>
}

function renderForm({
  status = 'InProgress',
  assigned = true,
  moves = ['WaitingOnCustomer', 'Resolved'],
  change = fakeChange(),
}: FormSetup = {}) {
  // A ticket with no move would pass with a form that offers none.
  expect(moves, 'a scenario with moves to offer').not.toEqual([])
  vi.mocked(nextStatuses).mockReturnValue(moves)
  vi.mocked(useTicketChange).mockReturnValue(change)
  const fake = createFakeSession('authenticated', userWithRole('Agent'))
  const changes: ChangeOptions = {
    ticketId: TICKET_ID,
    onSending: vi.fn<ChangeOptions['onSending']>(),
    onChanged: vi.fn<ChangeOptions['onChanged']>(),
  }
  function Harness({ shown }: { shown: TicketStatus }) {
    const heading = useRef<HTMLHeadingElement>(null)
    return (
      <>
        <h1 ref={heading} tabIndex={-1}>
          Ticket
        </h1>
        <StatusForm status={shown} assigned={assigned} heading={heading} changes={changes} />
      </>
    )
  }
  const view = render(
    <SessionContext value={fake.session}>
      <Harness shown={status} />
    </SessionContext>,
  )
  // The ticket fetched again (after a 409, or any refetch) in another status, with these moves; the form stays.
  function reloadAs(reloaded: TicketStatus, reloadedMoves: TicketStatus[]) {
    expect(reloadedMoves, 'a reloaded ticket with moves to offer').not.toEqual([])
    vi.mocked(nextStatuses).mockReturnValue(reloadedMoves)
    view.rerender(
      <SessionContext value={fake.session}>
        <Harness shown={reloaded} />
      </SessionContext>,
    )
  }
  return { fake, change, changes, moves, reloadAs }
}

const statusBox = () => screen.getByRole('combobox', { name: 'Status' })

const changeButton = () => screen.getByRole('button', { name: 'Change status' })

const optionsOf = (select: HTMLElement) => within(select).getAllByRole('option').map((option) => option.textContent)

// What the form gave the hook on its last render: the request, what a 400 means, and the section's callbacks.
const hookArgs = () => vi.mocked(useTicketChange).mock.lastCall!

async function choose(move: TicketStatus) {
  await userEvent.setup().selectOptions(statusBox(), TICKET_STATUS_LABELS[move])
}

async function chooseAndSend(move: TicketStatus) {
  const user = userEvent.setup()
  await user.selectOptions(statusBox(), TICKET_STATUS_LABELS[move])
  await user.click(changeButton())
}

describe('StatusForm', () => {
  beforeEach(() => {
    // So a test reads only its own render's calls.
    vi.mocked(useTicketChange).mockReset()
    vi.mocked(nextStatuses).mockReset()
    vi.mocked(ChangeFeedback).mockClear()
  })

  it("offers only the moves the API allows from the ticket's status", () => {
    const { moves } = renderForm({ status: 'InProgress', assigned: true, moves: ['WaitingOnCustomer', 'Resolved'] })

    expect(nextStatuses).toHaveBeenLastCalledWith('InProgress', true)
    expect(optionsOf(statusBox())).toEqual(['Choose a status', ...moves.map((move) => TICKET_STATUS_LABELS[move])])
  })

  it('offers an unassigned open ticket only the moves that need no assignee, and says to assign it first', () => {
    renderForm({ status: 'Open', assigned: false, moves: ['Closed'] })

    expect(nextStatuses).toHaveBeenLastCalledWith('Open', false)
    expect(statusBox()).toHaveAccessibleDescription('Assign the ticket before starting work on it.')
  })

  it("warns that closing can't be undone", async () => {
    renderForm({ status: 'Resolved', moves: ['Closed'] })

    await choose('Closed')

    expect(statusBox()).toHaveAccessibleDescription("A closed ticket can't be reopened, reassigned or commented on.")
  })

  // The select can only show a choice it offers, so one that is no longer offered counts as none. Each case gets a
  // form of its own: in the same form, the first case's message would still be on screen for the second.
  it('asks for a status before sending, with the focus on the select, also when the chosen one is no longer offered', async () => {
    const empty = renderForm()
    await userEvent.setup().click(changeButton())

    expect(statusBox(), 'nothing chosen: asks for a status').toHaveAccessibleDescription(/Choose a status\./)
    expect(statusBox(), 'nothing chosen: focus on the select').toHaveFocus()
    expect(empty.change.submit, 'nothing chosen: nothing sent').not.toHaveBeenCalled()
    cleanup()

    const stale = renderForm({ status: 'InProgress', moves: ['WaitingOnCustomer', 'Resolved'] })
    await choose('Resolved')
    stale.reloadAs('Resolved', ['InProgress', 'Closed'])
    expect(statusBox(), 'no longer offered: shown as none').toHaveValue('')
    await userEvent.setup().click(changeButton())

    expect(stale.change.submit, 'no longer offered: nothing sent').not.toHaveBeenCalled()
    expect(statusBox(), 'no longer offered: asks for a status').toHaveAccessibleDescription(/Choose a status\./)
    expect(statusBox(), 'no longer offered: focus on the select').toHaveFocus()
  })

  it("sends a status to the API as a change to the ticket's status", async () => {
    const { fake } = renderForm()
    fake.request.mockResolvedValueOnce({})
    const [request] = hookArgs()

    await request('Resolved')

    expect(fake.request).toHaveBeenCalledWith(statusPath(TICKET_ID), { method: 'PUT', body: { status: 'Resolved' } })
  })

  it('asks to check the status after a 400', () => {
    renderForm()

    expect(hookArgs()[1]).toBe('Check the status and try again.')
  })

  it('reports to the section it belongs to', () => {
    const { changes } = renderForm()

    expect(hookArgs()[2]).toBe(changes)
  })

  // With a move whose label is not its name, saying the name instead of the label would show.
  it('submits the chosen status, saying it changed to it', async () => {
    const {
      change,
      moves: [move],
    } = renderForm({ moves: ['WaitingOnCustomer'] })
    expect(TICKET_STATUS_LABELS[move], 'a move whose label is not its name').not.toBe(move)

    await chooseAndSend(move)

    expect(change.submit).toHaveBeenCalledWith(move, `Status changed to ${TICKET_STATUS_LABELS[move]}.`)
  })

  it('keeps the button busy while the change is not confirmed', () => {
    renderForm({ change: fakeChange({ busy: true }) })

    expect(screen.getByRole('button', { name: 'Changing…' })).toHaveAttribute('aria-busy', 'true')
  })

  it("moves focus to the ticket's title when closing the ticket", async () => {
    renderForm({ status: 'Resolved', moves: ['Closed'] })

    await chooseAndSend('Closed')

    await vi.waitFor(() => expect(screen.getByRole('heading', { level: 1 })).toHaveFocus())
  })

  it('starts again from no status once the change is done', async () => {
    const {
      moves: [move],
    } = renderForm()

    await chooseAndSend(move)

    await vi.waitFor(() => expect(statusBox()).toHaveValue(''))
  })

  it('keeps the chosen status when the change is not done, to send it again', async () => {
    const {
      change,
      moves: [move],
    } = renderForm({ change: fakeChange({ submit: vi.fn<Submit>(async () => false) }) })

    await chooseAndSend(move)
    await vi.waitFor(() => expect(change.submit).toHaveBeenCalled())
    await act(() => new Promise((resolve) => setTimeout(resolve, 0)))

    expect(statusBox()).toHaveValue(move)
  })

  it('shows how the change went', () => {
    const { change } = renderForm()

    expect(vi.mocked(ChangeFeedback).mock.lastCall![0].change).toBe(change)
  })
})
