import { useState, type FormEvent, type RefObject } from 'react'
import { useApiClient } from '../app/session/sessionContext'
import { nextStatuses, TICKET_STATUS_LABELS, type TicketStatus } from '../lib/ticket'
import { statusPath } from '../lib/tickets/paths'
import { Button } from '../ui/Button'
import { Field, Select } from '../ui/Field'
import { ChangeFeedback } from './ChangeFeedback'
import { useTicketChange, type ChangeOptions } from './useTicketChange'

const CLOSING_HINT = "A closed ticket can't be reopened, reassigned or commented on."
const ASSIGN_FIRST_HINT = 'Assign the ticket before starting work on it.'

type StatusFormProps = {
  status: TicketStatus
  assigned: boolean
  heading: RefObject<HTMLHeadingElement | null>
  changes: ChangeOptions
}

export function StatusForm({ status, assigned, heading, changes }: StatusFormProps) {
  const api = useApiClient()
  const change = useTicketChange(
    (next: TicketStatus) => api.request(statusPath(changes.ticketId), { method: 'PUT', body: { status: next } }),
    'Check the status and try again.',
    changes,
  )
  const [picked, setPicked] = useState('')
  const [fieldError, setFieldError] = useState<string | null>(null)
  const options = nextStatuses(status, assigned)
  // A pick the ticket no longer offers (it changed since, after a 409 or any refetch) counts as none: the select
  // can't show it, so it is neither checked nor sent.
  const choice = options.find((next) => next === picked)

  let hint: string | undefined
  if (choice === 'Closed') {
    hint = CLOSING_HINT
  } else if (!assigned && status === 'Open') {
    hint = ASSIGN_FIRST_HINT
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const select = event.currentTarget.elements.namedItem('status') as HTMLSelectElement
    if (choice === undefined) {
      setFieldError('Choose a status.')
      select.focus()
      return
    }
    setFieldError(null)
    if (await change.submit(choice, `Status changed to ${TICKET_STATUS_LABELS[choice]}.`)) {
      setPicked('')
      // A closed ticket loses this form: focus goes to the ticket's title rather than to the page's start.
      if (choice === 'Closed') {
        heading.current?.focus()
      }
    }
  }

  return (
    <form noValidate onSubmit={(event) => void handleSubmit(event)} className="flex flex-col gap-3">
      <Field label="Status" hint={hint} error={fieldError ?? undefined}>
        <Select name="status" value={choice ?? ''} onChange={(event) => setPicked(event.target.value)}>
          <option value="">Choose a status</option>
          {options.map((next) => (
            <option key={next} value={next}>
              {TICKET_STATUS_LABELS[next]}
            </option>
          ))}
        </Select>
      </Field>
      <ChangeFeedback change={change} />
      <Button type="submit" loading={change.busy} loadingLabel="Changing…" className="self-start">
        Change status
      </Button>
    </form>
  )
}
