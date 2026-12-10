import { useQuery } from '@tanstack/react-query'
import { useApiClient } from '../app/session/sessionContext'
import { formatDateTime } from '../lib/dates'
import { describeHistoryEntry } from '../lib/ticketHistory'
import { historyPath } from '../lib/tickets/paths'
import type { TicketHistoryEntry } from '../lib/tickets/types'
import { useDelayedFlag } from '../lib/useDelayedFlag'
import { Button } from '../ui/Button'
import { LoadingRegion, Skeleton } from '../ui/Skeleton'

// Only an admin may read a ticket's history: the API answers 403 to anyone else, so the page mounts this for an
// admin only. The entries come in the API's order, oldest first. No live region: the list changes after a change
// made in "Manage ticket", which already says what changed.
export function TicketHistory({ ticketId }: { ticketId: string }) {
  const api = useApiClient()
  const entries = useQuery({
    queryKey: ['ticket', ticketId, 'history'],
    queryFn: ({ signal }) => api.request<TicketHistoryEntry[]>(historyPath(ticketId), { signal }),
  })
  const showSkeleton = useDelayedFlag(entries.isPending)

  return (
    <section aria-labelledby="ticket-history" className="flex flex-col gap-4">
      <h2 id="ticket-history" className="text-lg text-ink">
        History
      </h2>
      {entries.isPending ? (
        showSkeleton && <HistorySkeleton />
      ) : entries.isError ? (
        <div className="flex flex-col items-start gap-3">
          <p role="alert" className="text-sm font-medium text-danger">
            Couldn't load the history.
          </p>
          <Button variant="secondary" loading={entries.isFetching} loadingLabel="Retrying…" onClick={() => void entries.refetch()}>
            Retry
          </Button>
        </div>
      ) : entries.data.length === 0 ? (
        <p className="text-sm text-muted">No history yet.</p>
      ) : (
        <ol className="flex flex-col gap-3">
          {entries.data.map((entry) => (
            <li key={entry.id} className="flex flex-col gap-1 text-sm sm:flex-row sm:gap-4">
              <time dateTime={entry.changedAt} className="shrink-0 text-muted">
                {formatDateTime(entry.changedAt)}
              </time>
              <span className="break-words text-ink">{describeHistoryEntry(entry)}</span>
            </li>
          ))}
        </ol>
      )}
    </section>
  )
}

function HistorySkeleton() {
  return (
    <LoadingRegion label="Loading history…" className="flex flex-col gap-3">
      <Skeleton className="h-5 w-full" />
      <Skeleton className="h-5 w-5/6" />
    </LoadingRegion>
  )
}
