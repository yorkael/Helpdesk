import { Link } from 'react-router'
import { useSessionState } from '../app/session/sessionContext'
import { isTicketStatus } from '../lib/ticket'
import { readTicketListParams } from '../lib/tickets/listParams'
import { newTicketLink, ticketLink } from '../lib/tickets/paths'
import { useDelayedFlag } from '../lib/useDelayedFlag'
import { Button } from '../ui/Button'
import { EmptyState } from '../ui/EmptyState'
import { LoadingRegion, Skeleton } from '../ui/Skeleton'
import { StatusBadge } from '../ui/StatusBadge'
import { useTicketList } from './useTicketList'

// The list's first page with no filters: the same params, and so the same cache entry, as the plain ticket list.
const FIRST_PAGE = readTicketListParams(new URLSearchParams())

export function HomePage() {
  const user = useSessionState((state) => state.user)

  return (
    <div className="py-16 text-center">
      <h1 className="text-4xl text-ink">Helpdesk</h1>
      <p className="mt-2 text-muted">Support ticket system</p>
      {user && (
        <p className="mt-6 text-ink">
          Signed in as {user.name} ({user.role})
        </p>
      )}
      {/* The API lets only a client create a ticket, and staff have the ticket list. */}
      {user?.role === 'Client' && <ClientHome />}
    </div>
  )
}

// Only the first page, newest first: a client with more tickets than that cannot reach the older ones here. No
// live region: the list changes only when the page loads.
function ClientHome() {
  const tickets = useTicketList(FIRST_PAGE)
  const showSkeleton = useDelayedFlag(tickets.isPending)

  return (
    <>
      {/* A link, not a button: it leads to a page. */}
      <Link
        to={newTicketLink()}
        className="mt-6 inline-grid h-10 place-items-center rounded-control bg-primary px-4 text-sm font-semibold text-on-primary hover:bg-primary-hover"
      >
        New ticket
      </Link>
      <section aria-labelledby="your-tickets" className="mx-auto mt-12 flex max-w-2xl flex-col gap-4 text-left">
        <h2 id="your-tickets" className="text-lg text-ink">
          Your tickets
        </h2>
        {tickets.isPending ? (
          showSkeleton && (
            <LoadingRegion label="Loading your tickets…" className="flex flex-col gap-3">
              <Skeleton className="h-10 w-full" />
              <Skeleton className="h-10 w-full" />
            </LoadingRegion>
          )
        ) : tickets.isError ? (
          <EmptyState
            headingLevel={3}
            title="Couldn't load your tickets."
            description="Check your connection and try again."
            action={
              <Button loading={tickets.isFetching} loadingLabel="Retrying…" onClick={() => void tickets.refetch()}>
                Retry
              </Button>
            }
          />
        ) : tickets.data.items.length === 0 ? (
          <EmptyState headingLevel={3} title="You have no tickets yet." />
        ) : (
          <>
            <p className="text-sm text-muted">
              Showing {tickets.data.items.length} of {tickets.data.totalCount} tickets
            </p>
            <ul className="flex flex-col rounded-card border border-line bg-surface">
              {tickets.data.items.map((ticket) => (
                <li
                  key={ticket.id}
                  className="flex flex-wrap items-center justify-between gap-2 border-b border-line px-4 py-3 last:border-b-0"
                >
                  <Link to={ticketLink(ticket.id)} className="min-w-0 font-medium break-words text-primary underline underline-offset-4">
                    {ticket.title}
                  </Link>
                  {isTicketStatus(ticket.status) ? (
                    <StatusBadge status={ticket.status} />
                  ) : (
                    <span className="text-sm text-ink">{ticket.status}</span>
                  )}
                </li>
              ))}
            </ul>
          </>
        )}
      </section>
    </>
  )
}
