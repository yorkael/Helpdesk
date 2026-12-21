import { useState, type RefObject } from 'react'
import type { CurrentUser } from '../lib/auth/types'
import { isTicketStatus } from '../lib/ticket'
import type { TicketDetail } from '../lib/tickets/types'
import { AssignForm, AssignToMe } from './AssignForm'
import { StatusForm } from './StatusForm'

type TicketActionsProps = {
  ticket: TicketDetail
  viewer: CurrentUser
  heading: RefObject<HTMLHeadingElement | null>
}

// Only for staff: the page decides who sees it, and the API authorizes each change on its own.
export function TicketActions({ ticket, viewer, heading }: TicketActionsProps) {
  // One region for the section, on the page from the start, so a change is read even when it closes the ticket.
  const [announcement, setAnnouncement] = useState('')
  const status = isTicketStatus(ticket.status) ? ticket.status : null
  const changes = { ticketId: ticket.id, onSending: () => setAnnouncement(''), onChanged: setAnnouncement }

  return (
    <section aria-labelledby="ticket-actions" className="flex flex-col gap-4">
      <h2 id="ticket-actions" className="text-lg text-ink">
        Manage ticket
      </h2>
      {/* oxlint-disable-next-line jsx-a11y/prefer-tag-over-role -- <output> is not exposed as a live region as reliably as an explicit role="status" */}
      <p role="status" className="sr-only">
        {announcement}
      </p>
      {status === 'Closed' ? (
        <p className="text-sm text-muted">This ticket is closed, so it can't be changed.</p>
      ) : (
        <>
          {viewer.role === 'Admin' && <AssignForm viewer={viewer} changes={changes} />}
          {viewer.role === 'Agent' && ticket.assignedToId === null && (
            <AssignToMe viewer={viewer} heading={heading} changes={changes} />
          )}
          {/* A status this build does not know has no moves it can offer; the assignee can still change. */}
          {status !== null && (
            <StatusForm status={status} assigned={ticket.assignedToId !== null} heading={heading} changes={changes} />
          )}
        </>
      )}
    </section>
  )
}
