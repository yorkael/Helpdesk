import { useQuery } from '@tanstack/react-query'
import { useEffect, useRef, type ReactNode, type RefObject } from 'react'
import { Link, useLocation, useParams } from 'react-router'
import { useApiClient, useSessionState } from '../app/session/sessionContext'
import { ApiError } from '../lib/api/ApiError'
import type { CurrentUser } from '../lib/auth/types'
import { formatDate } from '../lib/dates'
import { isTicketPriority, isTicketStatus } from '../lib/ticket'
import { isGuid } from '../lib/tickets/guid'
import { listLinkFrom, ticketPath } from '../lib/tickets/paths'
import type { TicketDetail } from '../lib/tickets/types'
import { useDelayedFlag } from '../lib/useDelayedFlag'
import { Button } from '../ui/Button'
import { EmptyState } from '../ui/EmptyState'
import { PriorityIndicator } from '../ui/PriorityIndicator'
import { LoadingRegion, Skeleton } from '../ui/Skeleton'
import { StatusBadge } from '../ui/StatusBadge'
import { TicketActions } from './TicketActions'
import { TicketComments } from './TicketComments'
import { TicketHistory } from './TicketHistory'

// Open to every signed-in role: the API answers 404 for a ticket the user may not see, the same as for one that
// does not exist, so the page cannot tell the two apart and does not try.
export function TicketDetailPage() {
  const api = useApiClient()
  // RequireAuth only renders this page for a signed-in user.
  const viewer = useSessionState((state) => state.user)!
  const { ticketId = '' } = useParams()
  const location = useLocation()
  const back = listLinkFrom(location.state, viewer.role)

  // An id that is not a GUID could never be found, so it is not sent.
  const validId = isGuid(ticketId)
  const ticket = useQuery({
    queryKey: ['ticket', ticketId],
    queryFn: ({ signal }) => api.request<TicketDetail>(ticketPath(ticketId), { signal }),
    enabled: validId,
  })
  const notFound = !validId || (ticket.error instanceof ApiError && ticket.error.status === 404)
  const showSkeleton = useDelayedFlag(validId && ticket.isPending)

  // Focus goes to the heading once per ticket, found or not, so a keyboard user does not start from the top.
  const heading = useRef<HTMLHeadingElement>(null)
  const focusedFor = useRef<string | null>(null)
  const headingShown = notFound || ticket.data !== undefined
  useEffect(() => {
    if (headingShown && focusedFor.current !== ticketId) {
      focusedFor.current = ticketId
      heading.current?.focus()
    }
  }, [headingShown, ticketId])

  let content: ReactNode
  if (notFound) {
    content = (
      <>
        <h1 ref={heading} tabIndex={-1} className="text-3xl text-ink focus:outline-none">
          Ticket not found
        </h1>
        <p className="text-muted">It doesn't exist, or it isn't one you can see.</p>
      </>
    )
  } else if (ticket.data) {
    content = <TicketView ticket={ticket.data} viewer={viewer} heading={heading} />
  } else if (ticket.isError) {
    content = (
      <EmptyState
        title="Couldn't load this ticket."
        description="Check your connection and try again."
        action={
          <Button loading={ticket.isFetching} loadingLabel="Retrying…" onClick={() => void ticket.refetch()}>
            Retry
          </Button>
        }
      />
    )
  } else {
    content = showSkeleton && <TicketSkeleton />
  }

  return (
    <div className="flex flex-col items-start gap-6">
      <Link to={back.to} className="text-sm font-semibold text-primary underline underline-offset-4">
        {back.label}
      </Link>
      <div className="flex w-full flex-col gap-6">{content}</div>
    </div>
  )
}

function TicketView({
  ticket,
  viewer,
  heading,
}: {
  ticket: TicketDetail
  viewer: CurrentUser
  heading: RefObject<HTMLHeadingElement | null>
}) {
  return (
    <>
      <h1 ref={heading} tabIndex={-1} className="text-3xl break-words text-ink focus:outline-none">
        {ticket.title}
      </h1>
      <dl className="grid gap-x-6 gap-y-4 rounded-card border border-line bg-surface p-5 sm:grid-cols-2 lg:grid-cols-3">
        <Detail term="Status">{isTicketStatus(ticket.status) ? <StatusBadge status={ticket.status} /> : ticket.status}</Detail>
        <Detail term="Priority">
          {isTicketPriority(ticket.priority) ? <PriorityIndicator priority={ticket.priority} /> : ticket.priority}
        </Detail>
        <Detail term="Category">{ticket.categoryName}</Detail>
        <Detail term="Created by">{ticket.createdByName}</Detail>
        <Detail term="Assigned to">{ticket.assignedToName ?? 'Unassigned'}</Detail>
        <Detail term="Created">
          <time dateTime={ticket.createdAt}>{formatDate(ticket.createdAt)}</time>
        </Detail>
      </dl>
      <section aria-labelledby="ticket-description" className="flex flex-col gap-2">
        <h2 id="ticket-description" className="text-lg text-ink">
          Description
        </h2>
        {/* The API keeps the line breaks the author typed. */}
        <p className="break-words whitespace-pre-wrap text-ink">{ticket.description}</p>
      </section>
      {/* The roles the API lets change a ticket, named here and nowhere else. */}
      {(viewer.role === 'Admin' || viewer.role === 'Agent') && <TicketActions ticket={ticket} viewer={viewer} heading={heading} />}
      <TicketComments ticketId={ticket.id} closed={ticket.status === 'Closed'} viewer={viewer} />
      {/* The only role the API lets read the history. */}
      {viewer.role === 'Admin' && <TicketHistory ticketId={ticket.id} />}
    </>
  )
}

function Detail({ term, children }: { term: string; children: ReactNode }) {
  return (
    <div className="flex flex-col gap-1">
      <dt className="text-xs font-semibold tracking-wider text-muted uppercase">{term}</dt>
      <dd className="text-sm text-ink">{children}</dd>
    </div>
  )
}

function TicketSkeleton() {
  return (
    <LoadingRegion label="Loading ticket…" className="flex w-full flex-col gap-4">
      <Skeleton className="h-9 w-2/3" />
      <Skeleton className="h-28 w-full" />
      <Skeleton className="h-4 w-full" />
      <Skeleton className="h-4 w-5/6" />
    </LoadingRegion>
  )
}
