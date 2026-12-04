import { useQuery } from '@tanstack/react-query'
import { useEffect, useState } from 'react'
import { useApiClient } from '../app/session/sessionContext'
import { cx } from '../lib/cx'
import { formatDateTime } from '../lib/dates'
import { commentsPath } from '../lib/tickets/paths'
import type { TicketComment } from '../lib/tickets/types'
import { useDelayedFlag } from '../lib/useDelayedFlag'
import { Badge } from '../ui/Badge'
import { Button } from '../ui/Button'
import { LoadingRegion, Skeleton } from '../ui/Skeleton'

// The comments come in the API's order, oldest first, and only those the user may see: the API leaves internal
// notes out for a client, so nothing is sorted or filtered here.
export function TicketComments({ ticketId }: { ticketId: string }) {
  const api = useApiClient()
  const comments = useQuery({
    queryKey: ['ticket', ticketId, 'comments'],
    queryFn: ({ signal }) => api.request<TicketComment[]>(commentsPath(ticketId), { signal }),
  })
  const showSkeleton = useDelayedFlag(comments.isPending)
  const count = comments.data?.length

  // Said once, for the first answer with data, whether it comes at once or after a Retry; a reload says nothing.
  // A live region is read when its text changes, not when it appears with text, so the region is always on the
  // page and its text is set after the answer, even one that came from the cache.
  const [announcement, setAnnouncement] = useState('')
  useEffect(() => {
    if (count !== undefined) {
      // oxlint-disable-next-line react/set-state-in-effect -- set during render, the text would be there before the region is on the page, and a screen reader would not read it
      setAnnouncement((said) => said || countLabel(count))
    }
  }, [count])

  return (
    <section aria-labelledby="ticket-comments" className="flex flex-col gap-4">
      <h2 id="ticket-comments" className="text-lg text-ink">
        Comments{count !== undefined && ` (${count})`}
      </h2>
      {/* With no comments, the announcement is also what the page shows: one element, so it is not read twice. */}
      {/* oxlint-disable-next-line jsx-a11y/prefer-tag-over-role -- <output> is not exposed as a live region as reliably as an explicit role="status" */}
      <p role="status" className={count === 0 ? 'text-sm text-muted' : 'sr-only'}>
        {announcement}
      </p>
      {comments.isPending ? (
        showSkeleton && <CommentsSkeleton />
      ) : comments.isError ? (
        <div className="flex flex-col items-start gap-3">
          <p role="alert" className="text-sm font-medium text-danger">
            Couldn't load the comments.
          </p>
          <Button variant="secondary" loading={comments.isFetching} loadingLabel="Retrying…" onClick={() => void comments.refetch()}>
            Retry
          </Button>
        </div>
      ) : (
        comments.data.length > 0 && (
          <ol className="flex flex-col gap-3">
            {comments.data.map((comment) => (
              <li key={comment.id}>
                <CommentView comment={comment} />
              </li>
            ))}
          </ol>
        )
      )}
    </section>
  )
}

function countLabel(count: number): string {
  if (count === 0) {
    return 'No comments yet.'
  }
  return count === 1 ? '1 comment' : `${count} comments`
}

function CommentView({ comment }: { comment: TicketComment }) {
  return (
    <article
      className={cx(
        'flex flex-col gap-2 rounded-card border p-4',
        comment.isInternal ? 'border-internal-line bg-internal-bg' : 'border-line bg-surface',
      )}
    >
      <header className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm">
        <span className="font-semibold text-ink">{comment.authorName}</span>
        <time dateTime={comment.createdAt} className="text-muted">
          {formatDateTime(comment.createdAt)}
        </time>
        {comment.isInternal && <Badge tone="internal">Internal</Badge>}
      </header>
      {/* Text, never markup: React escapes it. The line breaks the author typed are kept. */}
      <p className="break-words whitespace-pre-wrap text-ink">{comment.content}</p>
    </article>
  )
}

function CommentsSkeleton() {
  return (
    <LoadingRegion label="Loading comments…" className="flex flex-col gap-3">
      <Skeleton className="h-20 w-full" />
      <Skeleton className="h-20 w-full" />
    </LoadingRegion>
  )
}
