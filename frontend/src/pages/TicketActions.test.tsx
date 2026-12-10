import { act, render, screen, within } from '@testing-library/react'
import { useRef } from 'react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { CurrentUser } from '../lib/auth/types'
import type { TicketDetail } from '../lib/tickets/types'
import { userWithRole } from '../test/fakeSession'
import { AssignForm, AssignToMe } from './AssignForm'
import { StatusForm } from './StatusForm'
import { TicketActions } from './TicketActions'

// The forms are StatusForm.test's and AssignForm.test's: replaced here, this file checks only the section around them.
vi.mock('./StatusForm', () => ({ StatusForm: vi.fn<typeof StatusForm>(() => <p>Status form</p>) }))
vi.mock('./AssignForm', () => ({
  AssignForm: vi.fn<typeof AssignForm>(() => <p>Assign form</p>),
  AssignToMe: vi.fn<typeof AssignToMe>(() => <p>Assign to me</p>),
}))

const TICKET_ID = '00000000-0000-4000-8000-000000000001'

const admin = userWithRole('Admin')
const agent = userWithRole('Agent')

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

const unassigned = { status: 'Open', assignedToId: null, assignedToName: null } satisfies Partial<TicketDetail>

function renderActions(shown: TicketDetail, viewer: CurrentUser = agent) {
  function Harness() {
    const heading = useRef<HTMLHeadingElement>(null)
    return (
      <>
        <h1 ref={heading} tabIndex={-1}>
          Ticket
        </h1>
        <TicketActions ticket={shown} viewer={viewer} heading={heading} />
      </>
    )
  }
  render(<Harness />)
}

const statusFormProps = () => vi.mocked(StatusForm).mock.lastCall![0]

const assignFormProps = () => vi.mocked(AssignForm).mock.lastCall![0]

const assignToMeProps = () => vi.mocked(AssignToMe).mock.lastCall![0]

// The section's live region, under its heading.
function announcer(): HTMLElement {
  return within(screen.getByRole('region', { name: 'Manage ticket' })).getByRole('status')
}

describe('TicketActions', () => {
  beforeEach(() => {
    // So a test reads only its own render's calls.
    vi.mocked(StatusForm).mockClear()
    vi.mocked(AssignForm).mockClear()
    vi.mocked(AssignToMe).mockClear()
  })

  it("offers the status form for the ticket's status, with the ticket's title to focus", () => {
    renderActions(ticket({ status: 'InProgress' }))

    expect(statusFormProps()).toEqual({
      status: 'InProgress',
      assigned: true,
      heading: { current: screen.getByRole('heading', { level: 1 }) },
      changes: { ticketId: TICKET_ID, onSending: expect.any(Function), onChanged: expect.any(Function) },
    })
  })

  it('tells the status form when the ticket has no assignee', () => {
    renderActions(ticket(unassigned))

    expect(statusFormProps().assigned).toBe(false)
  })

  it('announces what a form says changed, and clears it while the next change is sent', () => {
    renderActions(ticket())
    const { changes } = statusFormProps()

    act(() => changes.onChanged('Status changed to Resolved.'))
    const said = announcer().textContent
    act(() => changes.onSending())

    expect({ said, whileSending: announcer().textContent }).toEqual({ said: 'Status changed to Resolved.', whileSending: '' })
  })

  it("says a closed ticket can't be changed, and offers no form", () => {
    renderActions(ticket({ status: 'Closed' }), admin)

    expect(screen.getByText("This ticket is closed, so it can't be changed.")).toBeInTheDocument()
    expect({ status: vi.mocked(StatusForm).mock.calls.length, assign: vi.mocked(AssignForm).mock.calls.length }).toEqual({
      status: 0,
      assign: 0,
    })
  })

  it('offers no form for a status this build does not know', () => {
    renderActions(ticket({ status: 'Escalated' }))

    expect(StatusForm).not.toHaveBeenCalled()
  })

  // Both forms report to the section's one live region.
  it('offers an admin the agents to choose from, reporting to the same section as the status form', () => {
    renderActions(ticket(unassigned), admin)

    const { viewer, changes } = assignFormProps()
    expect({ viewer, sameSection: changes === statusFormProps().changes }).toEqual({ viewer: admin, sameSection: true })
  })

  // Only the status form needs to know the status: the assignee can change from any status but Closed.
  it("offers an admin the agents to choose from whatever the ticket's status", () => {
    renderActions(ticket({ status: 'Escalated' }), admin)

    expect(AssignForm).toHaveBeenCalled()
  })

  it('offers an admin no button to take a ticket', () => {
    renderActions(ticket(unassigned), admin)

    expect(AssignToMe).not.toHaveBeenCalled()
  })

  it("offers an agent to take an unassigned ticket, reporting to the same section, with the ticket's title to focus", () => {
    renderActions(ticket(unassigned), agent)

    const { viewer, heading, changes } = assignToMeProps()
    expect({ viewer, heading, sameSection: changes === statusFormProps().changes }).toEqual({
      viewer: agent,
      heading: { current: screen.getByRole('heading', { level: 1 }) },
      sameSection: true,
    })
  })

  it('offers an agent to take an unassigned ticket whatever its status', () => {
    renderActions(ticket({ ...unassigned, status: 'Escalated' }), agent)

    expect(AssignToMe).toHaveBeenCalled()
  })

  it('offers an agent nothing to take a ticket that is already assigned', () => {
    renderActions(ticket({ status: 'InProgress' }), agent)

    expect(AssignToMe).not.toHaveBeenCalled()
  })

  it('offers an agent no list of agents', () => {
    renderActions(ticket(unassigned), agent)

    expect(AssignForm).not.toHaveBeenCalled()
  })
})
