import { act, render, screen, within } from '@testing-library/react'
import { useRef } from 'react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { TicketDetail } from '../lib/tickets/types'
import { StatusForm } from './StatusForm'
import { TicketActions } from './TicketActions'

// The form is StatusForm.test's: replaced here, this file checks only the section around it.
vi.mock('./StatusForm', () => ({ StatusForm: vi.fn<typeof StatusForm>(() => <p>Status form</p>) }))

const TICKET_ID = '00000000-0000-4000-8000-000000000001'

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

function renderActions(shown: TicketDetail) {
  function Harness() {
    const heading = useRef<HTMLHeadingElement>(null)
    return (
      <>
        <h1 ref={heading} tabIndex={-1}>
          Ticket
        </h1>
        <TicketActions ticket={shown} heading={heading} />
      </>
    )
  }
  render(<Harness />)
}

const statusFormProps = () => vi.mocked(StatusForm).mock.lastCall![0]

// The section's live region, under its heading.
function announcer(): HTMLElement {
  return within(screen.getByRole('region', { name: 'Manage ticket' })).getByRole('status')
}

describe('TicketActions', () => {
  beforeEach(() => {
    // So a test reads only its own render's calls.
    vi.mocked(StatusForm).mockClear()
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
    renderActions(ticket({ status: 'Open', assignedToId: null, assignedToName: null }))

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
    renderActions(ticket({ status: 'Closed' }))

    expect(screen.getByText("This ticket is closed, so it can't be changed.")).toBeInTheDocument()
    expect(StatusForm).not.toHaveBeenCalled()
  })

  it('offers no form for a status this build does not know', () => {
    renderActions(ticket({ status: 'Escalated' }))

    expect(StatusForm).not.toHaveBeenCalled()
  })
})
