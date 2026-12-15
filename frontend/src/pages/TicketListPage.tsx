import { useEffect, useRef } from 'react'
import { Link, useSearchParams } from 'react-router'
import { useSessionState } from '../app/session/sessionContext'
import { ApiError } from '../lib/api/ApiError'
import type { CurrentUser } from '../lib/auth/types'
import { formatDate } from '../lib/dates'
import { isTicketPriority, isTicketStatus } from '../lib/ticket'
import {
  readTicketListParams,
  TICKET_PAGE_SIZE,
  writeTicketListParams,
  type TicketListParams,
} from '../lib/tickets/listParams'
import { ticketLink } from '../lib/tickets/paths'
import { showingRange, ticketCount } from '../lib/tickets/summary'
import type { PagedResponse, TicketListItem } from '../lib/tickets/types'
import { useDelayedFlag } from '../lib/useDelayedFlag'
import { Button } from '../ui/Button'
import { EmptyState } from '../ui/EmptyState'
import { PriorityIndicator } from '../ui/PriorityIndicator'
import { Skeleton } from '../ui/Skeleton'
import { StatusBadge } from '../ui/StatusBadge'
import { TicketFilters } from './TicketFilters'
import { useTicketList } from './useTicketList'

const SKELETON_ROWS = 5

// The address is the only state of the list, so a reload, a shared link and Back all show the same page.
export function TicketListPage() {
  // RequireAuth and RequireStaff only render this page for a signed-in user.
  const viewer = useSessionState((state) => state.user)!
  const [searchParams, setSearchParams] = useSearchParams()
  const params = forViewer(readTicketListParams(searchParams), viewer)
  const normalized = writeTicketListParams(params).toString()

  // A value the API would reject was already dropped from params; the address is rewritten to match, without
  // a new history entry, so Back does not return to the address that could not be used.
  useEffect(() => {
    if (normalized !== searchParams.toString()) {
      setSearchParams(normalized, { replace: true })
    }
  }, [normalized, searchParams, setSearchParams])

  const tickets = useTicketList(params)
  const showSkeleton = useDelayedFlag(tickets.isPending)

  // After a page change, focus goes to the results, so a keyboard user does not tab through the page again.
  const resultsHeading = useRef<HTMLHeadingElement>(null)
  const shownPage = useRef(params.page)
  useEffect(() => {
    if (shownPage.current !== params.page) {
      shownPage.current = params.page
      resultsHeading.current?.focus()
    }
  }, [params.page])

  return (
    <div className="flex flex-col gap-6">
      <h1 className="text-3xl text-ink">Tickets</h1>
      <TicketFilters
        params={params}
        viewer={viewer}
        onChange={(next) => setSearchParams(writeTicketListParams(next))}
      />
      <section aria-labelledby="ticket-results" className="flex flex-col gap-4">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h2 id="ticket-results" ref={resultsHeading} tabIndex={-1} className="text-lg text-ink focus:outline-none">
            Results
          </h2>
          {/* oxlint-disable-next-line jsx-a11y/prefer-tag-over-role -- <output> is not exposed as a live region as reliably as an explicit role="status" */}
          <p role="status" className="text-sm text-muted">
            {summaryOf(tickets.data, { pending: tickets.isPending, replacing: tickets.isPlaceholderData, failed: tickets.isError })}
          </p>
        </div>
        {tickets.isPending ? (
          showSkeleton && <TicketListSkeleton />
        ) : tickets.isError ? (
          <TicketListError error={tickets.error} retrying={tickets.isFetching} onRetry={() => void tickets.refetch()} />
        ) : (
          <TicketResults response={tickets.data} params={params} listSearch={normalized} busy={tickets.isPlaceholderData} />
        )}
      </section>
    </div>
  )
}

// An agent sees only the tickets assigned to them or to no one, so the API answers 0 results to an agent who
// filters by another agent (measured on the API). Dropping that id shows their list instead of an empty one.
function forViewer(params: TicketListParams, viewer: CurrentUser): TicketListParams {
  if (viewer.role === 'Agent' && params.assignedToId !== null && params.assignedToId !== viewer.id) {
    return { ...params, assignedToId: null }
  }
  return params
}

// What the list shows now, never the result before it: while the next page or filter loads, the rows on screen are
// the previous result's (marked busy), and after a failed reload the error takes their place and speaks for itself.
function summaryOf(
  response: PagedResponse<TicketListItem> | undefined,
  { pending, replacing, failed }: { pending: boolean; replacing: boolean; failed: boolean },
): string {
  if (pending || replacing) {
    return 'Loading tickets…'
  }
  if (failed || !response) {
    return ''
  }
  // With no rows to read, the region is the only place a screen reader hears that nothing matched.
  if (response.totalCount === 0) {
    return ticketCount(0)
  }
  if (response.items.length === 0) {
    return ''
  }
  const first = (response.page - 1) * response.pageSize + 1
  const last = first + response.items.length - 1
  return showingRange(first, last, response.totalCount)
}

function TicketListSkeleton() {
  return (
    <div data-testid="ticket-list-skeleton" className="flex flex-col gap-3">
      {Array.from({ length: SKELETON_ROWS }, (_, row) => (
        <Skeleton key={row} className="h-10 w-full" />
      ))}
    </div>
  )
}

function TicketListError({ error, retrying, onRetry }: { error: Error; retrying: boolean; onRetry: () => void }) {
  // Defensive: the API lets every signed-in role list tickets, so it does not answer 403 here today.
  // Alerts, like every other error in the app: the rows were replaced, and a screen reader would hear nothing.
  if (error instanceof ApiError && error.status === 403) {
    return <EmptyState alert title="You don't have permission to do this." />
  }
  const retry = (
    <Button loading={retrying} loadingLabel="Retrying…" onClick={onRetry}>
      Retry
    </Button>
  )
  return <EmptyState alert title="Couldn't load tickets." description="Check your connection and try again." action={retry} />
}

function TicketResults({
  response,
  params,
  listSearch,
  busy,
}: {
  response: PagedResponse<TicketListItem>
  params: TicketListParams
  listSearch: string
  busy: boolean
}) {
  if (response.items.length === 0) {
    return response.totalCount === 0 ? (
      <EmptyState title="No tickets to show." />
    ) : (
      <EmptyState
        title="This page has no tickets."
        action={
          <Link
            to={{ search: writeTicketListParams({ ...params, page: 1 }).toString() }}
            className="font-semibold text-primary underline underline-offset-4"
          >
            Go to the first page
          </Link>
        }
      />
    )
  }

  const pageCount = Math.ceil(response.totalCount / TICKET_PAGE_SIZE)
  return (
    <>
      {/* Its own horizontal scroll, so a narrow screen never scrolls the whole page sideways. */}
      <div aria-busy={busy || undefined} className="overflow-x-auto rounded-card border border-line bg-surface">
        <table className="w-full text-left text-sm">
          <thead className="border-b border-line text-xs tracking-wider whitespace-nowrap text-muted uppercase">
            <tr>
              <th scope="col" className="px-4 py-3 font-semibold">Title</th>
              <th scope="col" className="px-4 py-3 font-semibold">Status</th>
              <th scope="col" className="px-4 py-3 font-semibold">Priority</th>
              <th scope="col" className="hidden px-4 py-3 font-semibold md:table-cell">Category</th>
              <th scope="col" className="hidden px-4 py-3 font-semibold lg:table-cell">Created by</th>
              <th scope="col" className="hidden px-4 py-3 font-semibold md:table-cell">Assigned to</th>
              <th scope="col" className="hidden px-4 py-3 font-semibold sm:table-cell">Created</th>
            </tr>
          </thead>
          <tbody>
            {response.items.map((ticket) => (
              <tr key={ticket.id} className="border-b border-line last:border-b-0">
                {/* A minimum width, so a narrow screen scrolls the table instead of stacking the title a word per
                    line; wrap-anywhere, unlike break-words, also keeps a long word from widening the column. */}
                <td className="min-w-48 px-4 py-3 font-medium wrap-anywhere">
                  {/* The query the rows came from, so the ticket page links back to this same list. */}
                  <Link
                    to={ticketLink(ticket.id)}
                    state={{ listSearch }}
                    className="text-primary underline underline-offset-4"
                  >
                    {ticket.title}
                  </Link>
                </td>
                <td className="px-4 py-3">
                  {isTicketStatus(ticket.status) ? <StatusBadge status={ticket.status} /> : ticket.status}
                </td>
                <td className="px-4 py-3">
                  {isTicketPriority(ticket.priority) ? <PriorityIndicator priority={ticket.priority} /> : ticket.priority}
                </td>
                <td className="hidden px-4 py-3 text-ink md:table-cell">{ticket.categoryName}</td>
                <td className="hidden px-4 py-3 text-ink lg:table-cell">{ticket.createdByName}</td>
                <td className="hidden px-4 py-3 text-ink md:table-cell">{ticket.assignedToName ?? 'Unassigned'}</td>
                <td className="hidden px-4 py-3 whitespace-nowrap text-muted sm:table-cell">
                  <time dateTime={ticket.createdAt}>{formatDate(ticket.createdAt)}</time>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <Pagination page={params.page} pageCount={pageCount} params={params} />
    </>
  )
}

function Pagination({ page, pageCount, params }: { page: number; pageCount: number; params: TicketListParams }) {
  if (pageCount <= 1) {
    return null
  }
  const linkTo = (target: number) => ({ search: writeTicketListParams({ ...params, page: target }).toString() })

  return (
    <nav aria-label="Pages" className="flex items-center justify-between gap-4 text-sm">
      {page > 1 ? (
        <Link to={linkTo(page - 1)} className="font-semibold text-primary">
          Previous page
        </Link>
      ) : (
        <span />
      )}
      <span className="text-muted">
        Page {page} of {pageCount}
      </span>
      {page < pageCount ? (
        <Link to={linkTo(page + 1)} className="font-semibold text-primary">
          Next page
        </Link>
      ) : (
        <span />
      )}
    </nav>
  )
}
