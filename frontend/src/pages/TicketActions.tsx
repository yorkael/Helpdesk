import { useMutation, useQueryClient } from '@tanstack/react-query'
import { useRef, useState, type FormEvent, type RefObject } from 'react'
import { useApiClient } from '../app/session/sessionContext'
import { ApiError } from '../lib/api/ApiError'
import { isTicketStatus, nextStatuses, TICKET_STATUS_LABELS, type TicketStatus } from '../lib/ticket'
import { statusPath } from '../lib/tickets/paths'
import type { TicketDetail } from '../lib/tickets/types'
import { Button } from '../ui/Button'
import { Field, Select } from '../ui/Field'

const FAILURES = {
  forbidden: "You can't make this change.",
  gone: 'This ticket is no longer available to you.',
  changed: 'This ticket changed since you opened it. Check it and try again.',
  unsent: "Couldn't save the change. Try again.",
}

const NOT_RELOADED = "Your change was saved, but the ticket couldn't be reloaded."

interface Failure {
  message: string
  reloadTicket: boolean
}

// By status only, as in the comments: the problem's detail never decides what the user reads.
function describeFailure(error: unknown, invalid: string): Failure {
  if (error instanceof ApiError) {
    switch (error.status) {
      case 400:
        return { message: invalid, reloadTicket: false }
      // The form offers no change the API forbids; kept for a role changed elsewhere.
      case 403:
        return { message: FAILURES.forbidden, reloadTicket: false }
      // Gone, or no longer the user's to see: the reload shows "Ticket not found".
      case 404:
        return { message: FAILURES.gone, reloadTicket: true }
      // Closed, moved or taken by someone else: the reload shows what the ticket is now.
      case 409:
        return { message: FAILURES.changed, reloadTicket: true }
    }
  }
  // A network failure, a timeout, a server error: both changes are safe to send again, since sending the
  // current value changes nothing.
  return { message: FAILURES.unsent, reloadTicket: false }
}

type TicketActionsProps = {
  ticket: TicketDetail
  heading: RefObject<HTMLHeadingElement | null>
}

// Only for staff: the page decides who sees it, and the API authorizes each change on its own.
export function TicketActions({ ticket, heading }: TicketActionsProps) {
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
        status !== null && (
          <StatusForm status={status} assigned={ticket.assignedToId !== null} heading={heading} changes={changes} />
        )
      )}
    </section>
  )
}

interface ChangeOptions {
  ticketId: string
  // Called as a change is sent and once it is shown, so the same text twice in a row is a change too.
  onSending: () => void
  onChanged: (said: string) => void
}

// One change at a time, never sent again on its own. It is announced only once the ticket has been reloaded,
// so what is said matches what the page shows.
function useTicketChange<T>(request: (value: T) => Promise<unknown>, invalid: string, { ticketId, onSending, onChanged }: ChangeOptions) {
  const queryClient = useQueryClient()
  const change = useMutation({ mutationFn: request })
  // A ref, not state: two submits in the same tick both read the state from before either of them.
  const submitting = useRef(false)
  // Until the reload settles too: the button stays busy for as long as the change is not confirmed.
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState<string | null>(null)
  const [unconfirmed, setUnconfirmed] = useState<string | null>(null)

  function reloadTicket(options?: { throwOnError: boolean }) {
    // Exact: the comments share the key's start and have not changed.
    return queryClient.invalidateQueries({ queryKey: ['ticket', ticketId], exact: true }, options)
  }

  async function confirm(said: string): Promise<boolean> {
    try {
      await reloadTicket({ throwOnError: true })
    } catch {
      setUnconfirmed(said)
      setMessage(NOT_RELOADED)
      return false
    }
    setUnconfirmed(null)
    setMessage(null)
    onChanged(said)
    return true
  }

  async function run(work: () => Promise<boolean>): Promise<boolean> {
    if (submitting.current) return false
    submitting.current = true
    setBusy(true)
    try {
      return await work()
    } finally {
      submitting.current = false
      setBusy(false)
    }
  }

  function submit(value: T, said: string): Promise<boolean> {
    return run(async () => {
      // Cleared before each attempt, so the same failure twice is announced twice.
      setMessage(null)
      setUnconfirmed(null)
      onSending()
      try {
        await change.mutateAsync(value)
      } catch (error) {
        const failure = describeFailure(error, invalid)
        setMessage(failure.message)
        if (failure.reloadTicket) {
          void reloadTicket()
        }
        return false
      }
      // The list shows the status and the assignee too: it is fetched again when it is next shown.
      void queryClient.invalidateQueries({ queryKey: ['tickets'] })
      return confirm(said)
    })
  }

  function retryReload(): Promise<boolean> {
    const said = unconfirmed
    return said === null ? Promise.resolve(false) : run(() => confirm(said))
  }

  return { submit, retryReload, busy, message, unconfirmed }
}

const CLOSING_HINT = "A closed ticket can't be reopened, reassigned or commented on."
const ASSIGN_FIRST_HINT = 'Assign the ticket before starting work on it.'

function StatusForm({
  status,
  assigned,
  heading,
  changes,
}: {
  status: TicketStatus
  assigned: boolean
  heading: RefObject<HTMLHeadingElement | null>
  changes: ChangeOptions
}) {
  const api = useApiClient()
  const { submit, retryReload, busy, message, unconfirmed } = useTicketChange(
    (next: TicketStatus) => api.request(statusPath(changes.ticketId), { method: 'PUT', body: { status: next } }),
    'Check the status and try again.',
    changes,
  )
  const [choice, setChoice] = useState('')
  const [fieldError, setFieldError] = useState<string | null>(null)
  const options = nextStatuses(status, assigned)

  let hint: string | undefined
  if (choice === 'Closed') {
    hint = CLOSING_HINT
  } else if (!assigned && status === 'Open') {
    hint = ASSIGN_FIRST_HINT
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const select = event.currentTarget.elements.namedItem('status') as HTMLSelectElement
    if (!isTicketStatus(choice)) {
      setFieldError('Choose a status.')
      select.focus()
      return
    }
    setFieldError(null)
    if (await submit(choice, `Status changed to ${TICKET_STATUS_LABELS[choice]}.`)) {
      setChoice('')
      // A closed ticket loses this form: focus goes to the ticket's title rather than to the page's start.
      if (choice === 'Closed') {
        heading.current?.focus()
      }
    }
  }

  return (
    <form noValidate onSubmit={(event) => void handleSubmit(event)} className="flex flex-col gap-3">
      <Field label="Status" hint={hint} error={fieldError ?? undefined}>
        <Select name="status" value={choice} onChange={(event) => setChoice(event.target.value)}>
          <option value="">Choose a status</option>
          {options.map((next) => (
            <option key={next} value={next}>
              {TICKET_STATUS_LABELS[next]}
            </option>
          ))}
        </Select>
      </Field>
      {message && (
        <div className="flex flex-col items-start gap-2">
          <p role="alert" className="text-sm font-medium text-danger">
            {message}
          </p>
          {unconfirmed !== null && (
            <Button variant="secondary" loading={busy} loadingLabel="Reloading…" onClick={() => void retryReload()}>
              Reload ticket
            </Button>
          )}
        </div>
      )}
      <Button type="submit" loading={busy} loadingLabel="Changing…" className="self-start">
        Change status
      </Button>
    </form>
  )
}
