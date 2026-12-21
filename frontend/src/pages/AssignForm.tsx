import { useQueryClient } from '@tanstack/react-query'
import { useState, type FormEvent, type RefObject } from 'react'
import { useApiClient } from '../app/session/sessionContext'
import { ApiError } from '../lib/api/ApiError'
import type { CurrentUser } from '../lib/auth/types'
import { assigneePath } from '../lib/tickets/paths'
import { Button } from '../ui/Button'
import { Field, Select } from '../ui/Field'
import { ChangeFeedback } from './ChangeFeedback'
import { useAgents } from './useAgents'
import { useTicketChange, type ChangeOptions } from './useTicketChange'

type AssignFormProps = {
  viewer: CurrentUser
  changes: ChangeOptions
}

// An admin's: any active agent. The select never starts on the current assignee, so sending it unchanged is a choice.
export function AssignForm({ viewer, changes }: AssignFormProps) {
  const api = useApiClient()
  const queryClient = useQueryClient()
  const agents = useAgents(viewer)
  const change = useTicketChange(
    async (assigneeId: string) => {
      try {
        return await api.request(assigneePath(changes.ticketId), { method: 'PUT', body: { assigneeId } })
      } catch (error) {
        // The API takes only an active agent: one shown here is no longer one, so the list is out of date.
        if (error instanceof ApiError && error.status === 400) {
          void queryClient.invalidateQueries({ queryKey: ['agents'] })
        }
        throw error
      }
    },
    "That agent can't take tickets now. Choose another.",
    changes,
  )
  const [choice, setChoice] = useState('')
  const [fieldError, setFieldError] = useState<string | null>(null)
  const options = agents.data ?? []

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const select = event.currentTarget.elements.namedItem('assignee') as HTMLSelectElement
    const agent = options.find((option) => option.id === choice)
    if (agent === undefined) {
      setFieldError('Choose an agent.')
      select.focus()
      return
    }
    setFieldError(null)
    if (await change.submit(agent.id, `Ticket assigned to ${agent.name}.`)) {
      setChoice('')
    }
  }

  return (
    <form noValidate onSubmit={(event) => void handleSubmit(event)} className="flex flex-col gap-3">
      <Field
        label="Assignee"
        hint={agents.isError ? "Couldn't load the agents." : undefined}
        error={fieldError ?? undefined}
      >
        <Select name="assignee" value={choice} onChange={(event) => setChoice(event.target.value)}>
          <option value="">Choose an agent</option>
          {options.map((agent) => (
            <option key={agent.id} value={agent.id}>
              {agent.name}
            </option>
          ))}
        </Select>
      </Field>
      <ChangeFeedback change={change} />
      <Button type="submit" loading={change.busy} loadingLabel="Assigning…" className="self-start">
        Assign
      </Button>
    </form>
  )
}

type AssignToMeProps = {
  viewer: CurrentUser
  heading: RefObject<HTMLHeadingElement | null>
  changes: ChangeOptions
}

// An agent's: only themself, and only on a ticket nobody has taken. The API lets an agent do nothing else here.
export function AssignToMe({ viewer, heading, changes }: AssignToMeProps) {
  const api = useApiClient()
  const change = useTicketChange(
    (me: string) => api.request(assigneePath(changes.ticketId), { method: 'PUT', body: { assigneeId: me } }),
    "You can't take tickets now.",
    changes,
  )

  async function take() {
    // Once taken, the ticket has an assignee and this button goes: focus moves to the ticket's title.
    if (await change.submit(viewer.id, 'Ticket assigned to you.')) {
      heading.current?.focus()
    }
  }

  return (
    <div className="flex flex-col items-start gap-3">
      <ChangeFeedback change={change} />
      <Button loading={change.busy} loadingLabel="Assigning…" onClick={() => void take()}>
        Assign to me
      </Button>
    </div>
  )
}
