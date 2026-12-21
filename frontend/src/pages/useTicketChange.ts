import { useMutation, useQueryClient } from '@tanstack/react-query'
import { useRef, useState } from 'react'
import { ApiError } from '../lib/api/ApiError'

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
      // The forms offer no change the API forbids; kept for a role changed elsewhere.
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
  // A network failure, a timeout, a server error: every change is safe to send again, since sending the current
  // value changes nothing.
  return { message: FAILURES.unsent, reloadTicket: false }
}

export interface ChangeOptions {
  ticketId: string
  // Called as a change is sent and once it is shown, so the same text twice in a row is a change too.
  onSending: () => void
  onChanged: (said: string) => void
}

export interface TicketChange<T> {
  // Resolves true once the change is saved and the ticket reloaded; false if it failed or is not confirmed.
  submit: (value: T, said: string) => Promise<boolean>
  retryReload: () => Promise<boolean>
  busy: boolean
  message: string | null
  // What a saved change would have said, while the ticket that shows it could not be reloaded.
  unconfirmed: string | null
}

/**
 * One change to a ticket at a time, never sent again on its own. It is announced only once the ticket has been
 * reloaded, so what is said matches what the page shows. `invalid` is what a 400 means for this change.
 */
export function useTicketChange<T>(
  request: (value: T) => Promise<unknown>,
  invalid: string,
  { ticketId, onSending, onChanged }: ChangeOptions,
): TicketChange<T> {
  const queryClient = useQueryClient()
  const change = useMutation({ mutationFn: request })
  // A ref, not state: two submits in the same tick both read the state from before either of them.
  const submitting = useRef(false)
  // Until the reload settles too: the button stays busy for as long as the change is not confirmed.
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState<string | null>(null)
  const [unconfirmed, setUnconfirmed] = useState<string | null>(null)

  function reloadTicket(options?: { throwOnError: boolean }) {
    // The history records the status and the assignee too, so it is fetched again with the ticket (only an admin's
    // page has it). Not awaited: a history that fails to load must not make a saved change look unconfirmed.
    void queryClient.invalidateQueries({ queryKey: ['ticket', ticketId, 'history'], exact: true })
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
