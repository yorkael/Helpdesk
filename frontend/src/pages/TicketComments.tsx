import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useEffect, useRef, useState, type FormEvent } from 'react'
import { useApiClient } from '../app/session/sessionContext'
import { ApiError } from '../lib/api/ApiError'
import type { CurrentUser } from '../lib/auth/types'
import { cx } from '../lib/cx'
import { formatDateTime } from '../lib/dates'
import { commentsPath } from '../lib/tickets/paths'
import type { NewComment, TicketComment } from '../lib/tickets/types'
import { useDelayedFlag } from '../lib/useDelayedFlag'
import { Badge } from '../ui/Badge'
import { Button } from '../ui/Button'
import { Checkbox } from '../ui/Checkbox'
import { Field, Textarea } from '../ui/Field'
import { LoadingRegion, Skeleton } from '../ui/Skeleton'

// The API's limit, counted in UTF-16 units as .NET counts it, which is what maxLength counts too.
const COMMENT_MAX_LENGTH = 4000

const COMMENT_ADDED = 'Comment added.'

const NO_COMMENTS = 'No comments yet.'

// Long enough to be read out; after it the region is empty, so a screen reader browsing the page does not find a
// count or a "Comment added." that may no longer be true.
export const ANNOUNCEMENT_LIFETIME_MS = 5_000

// Our own wording: the API's validation messages are written for developers. A 400 on the content can only be an
// empty or too long text, and the form stops both before sending.
const CONTENT_ERROR_FROM_API = `Write a comment of up to ${COMMENT_MAX_LENGTH} characters.`

const FAILURES = {
  invalid: 'Check the comment and try again.',
  forbidden: "You can't add internal notes.",
  gone: 'This ticket is no longer available to you.',
  closed: "This ticket is closed and can't take comments.",
  unsent: "Couldn't send your comment. Try again.",
}

interface Failure {
  fieldError: string | null
  message: string | null
}

// By status only, as on the login page: the problem's detail never decides what the user reads.
function describeFailure(error: unknown): Failure {
  if (error instanceof ApiError) {
    switch (error.status) {
      case 400: {
        const keys = Object.keys(error.problem?.errors ?? {})
        const fieldError = keys.includes('content') ? CONTENT_ERROR_FROM_API : null
        const message = fieldError === null || keys.some((key) => key !== 'content') ? FAILURES.invalid : null
        return { fieldError, message }
      }
      // Only a client asking for an internal note, which the form does not offer them.
      case 403:
        return { fieldError: null, message: FAILURES.forbidden }
      // The ticket was deleted, or is no longer one the user may see.
      case 404:
        return { fieldError: null, message: FAILURES.gone }
      // Closed while the comment was being written.
      case 409:
        return { fieldError: null, message: FAILURES.closed }
    }
  }
  // A network failure, a timeout, a server error: sending again may work.
  return { fieldError: null, message: FAILURES.unsent }
}

// The comments come in the API's order, oldest first, and only those the user may see: the API leaves internal
// notes out for a client, so nothing is sorted or filtered here.
export function TicketComments({ ticketId, closed, viewer }: { ticketId: string; closed: boolean; viewer: CurrentUser }) {
  const api = useApiClient()
  const comments = useQuery({
    queryKey: ['ticket', ticketId, 'comments'],
    queryFn: ({ signal }) => api.request<TicketComment[]>(commentsPath(ticketId), { signal }),
  })
  const showSkeleton = useDelayedFlag(comments.isPending)
  const count = comments.data?.length

  // The count is said once, for the first answer with data, whether it comes at once or after a Retry; a reload
  // says nothing, including the one that follows a new comment, which says "Comment added." instead.
  // A live region is read when its text changes, not when it appears with text, so the region is always on the
  // page and its text is set after the answer, even one that came from the cache.
  const [announcement, setAnnouncement] = useState('')
  const countSaid = useRef(false)
  useEffect(() => {
    if (count === undefined || countSaid.current) {
      return
    }
    countSaid.current = true
    // oxlint-disable-next-line react/set-state-in-effect -- set during render, the text would be there before the region is on the page, and a screen reader would not read it
    setAnnouncement(countLabel(count))
  }, [count])
  useEffect(() => {
    if (announcement === '') {
      return
    }
    const timer = setTimeout(() => setAnnouncement(''), ANNOUNCEMENT_LIFETIME_MS)
    return () => clearTimeout(timer)
  }, [announcement])

  // What the user typed, kept here so it outlives the form when the ticket closes.
  const [draft, setDraft] = useState('')

  return (
    <section aria-labelledby="ticket-comments" className="flex flex-col gap-4">
      <h2 id="ticket-comments" className="text-lg text-ink">
        Comments{count !== undefined && ` (${count})`}
      </h2>
      {/* oxlint-disable-next-line jsx-a11y/prefer-tag-over-role -- <output> is not exposed as a live region as reliably as an explicit role="status" */}
      <p role="status" className="sr-only">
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
      ) : comments.data.length === 0 ? (
        // From the list on screen, so it goes once a reload brings comments. Hidden from screen readers, which hear
        // it from the region above and would otherwise find it twice.
        <p aria-hidden="true" className="text-sm text-muted">
          {NO_COMMENTS}
        </p>
      ) : (
        <ol className="flex flex-col gap-3">
          {comments.data.map((comment) => (
            <li key={comment.id}>
              <CommentView comment={comment} />
            </li>
          ))}
        </ol>
      )}
      {closed ? (
        <div className="flex flex-col gap-4">
          <p className="text-sm text-muted">This ticket is closed, so it takes no more comments.</p>
          {/* Closed while it was being written, here or elsewhere: the text stays, to be copied. */}
          {draft.trim() !== '' && (
            <Field label="Your unsent comment">
              <Textarea readOnly value={draft} />
            </Field>
          )}
        </div>
      ) : (
        <CommentForm
          ticketId={ticketId}
          // The API's own rule: a client may not write an internal note.
          canWriteInternal={viewer.role !== 'Client'}
          onDraftChange={setDraft}
          // The same text again is no change, so a second "Comment added." would go unread: it is cleared while
          // the next comment is sent, and set again once that one is added.
          onSending={() => setAnnouncement((said) => (said === COMMENT_ADDED ? '' : said))}
          onAdded={() => setAnnouncement(COMMENT_ADDED)}
        />
      )}
    </section>
  )
}

function CommentForm({
  ticketId,
  canWriteInternal,
  onDraftChange,
  onSending,
  onAdded,
}: {
  ticketId: string
  canWriteInternal: boolean
  onDraftChange: (draft: string) => void
  onSending: () => void
  onAdded: () => void
}) {
  const api = useApiClient()
  const queryClient = useQueryClient()
  // No retries, the default for a mutation: a POST is not idempotent, and a 401 already had its one refresh and
  // retry in the API client.
  const addComment = useMutation({
    mutationFn: (comment: NewComment) => api.request<TicketComment>(commentsPath(ticketId), { method: 'POST', body: comment }),
  })
  // A ref, not state: two submits in the same tick both read the state from before either of them.
  const submitting = useRef(false)
  const [fieldError, setFieldError] = useState<string | null>(null)
  const [message, setMessage] = useState<string | null>(null)

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (submitting.current) return
    const form = event.currentTarget
    const box = form.elements.namedItem('content') as HTMLTextAreaElement
    const data = new FormData(form)
    const content = String(data.get('content') ?? '').trim()

    if (content === '') {
      setFieldError('Write a comment.')
      setMessage(null)
      box.focus()
      return
    }

    submitting.current = true
    // Cleared before each attempt, so the same failure twice is announced twice.
    setFieldError(null)
    setMessage(null)
    onSending()
    try {
      await addComment.mutateAsync({ content, isInternal: data.get('isInternal') === 'on' })
      form.reset()
      onDraftChange('')
      onAdded()
      void queryClient.invalidateQueries({ queryKey: ['ticket', ticketId, 'comments'] })
      box.focus()
    } catch (error) {
      // The ticket closed meanwhile: reloaded, the page shows it closed, with the text kept below.
      if (error instanceof ApiError && error.status === 409) {
        void queryClient.invalidateQueries({ queryKey: ['ticket', ticketId], exact: true })
      }
      // The text stays as written, so the user can send it again or fix it.
      const failure = describeFailure(error)
      setFieldError(failure.fieldError)
      setMessage(failure.message)
      if (failure.fieldError !== null) {
        box.focus()
      }
    } finally {
      submitting.current = false
    }
  }

  return (
    <form noValidate onSubmit={(event) => void handleSubmit(event)} className="flex flex-col gap-4">
      <Field label="Add a comment" hint={`Up to ${COMMENT_MAX_LENGTH} characters.`} error={fieldError ?? undefined}>
        <Textarea name="content" maxLength={COMMENT_MAX_LENGTH} onChange={(event) => onDraftChange(event.target.value)} />
      </Field>
      {canWriteInternal && <Checkbox name="isInternal" label="Internal note" hint="Only staff can see it." />}
      {message && (
        <p role="alert" className="text-sm font-medium text-danger">
          {message}
        </p>
      )}
      <Button type="submit" loading={addComment.isPending} loadingLabel="Adding…" className="self-start">
        Add comment
      </Button>
    </form>
  )
}

function countLabel(count: number): string {
  if (count === 0) {
    return NO_COMMENTS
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
