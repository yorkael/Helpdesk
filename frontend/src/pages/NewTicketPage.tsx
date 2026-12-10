import { useMutation, useQueryClient } from '@tanstack/react-query'
import { useRef, useState, type FormEvent } from 'react'
import { useNavigate } from 'react-router'
import { useApiClient } from '../app/session/sessionContext'
import { ApiError } from '../lib/api/ApiError'
import { TICKET_PRIORITIES, TICKET_PRIORITY_LABELS } from '../lib/ticket'
import { createTicketPath, ticketLink } from '../lib/tickets/paths'
import type { CreatedTicket, NewTicket } from '../lib/tickets/types'
import { Button } from '../ui/Button'
import { Field, Input, Select, Textarea } from '../ui/Field'
import { useCategories } from './useCategories'

// The API's limits, counted in UTF-16 units as .NET counts them, which is what maxLength counts too.
const TITLE_MAX_LENGTH = 200
const DESCRIPTION_MAX_LENGTH = 4000

// The API's names for the fields, in the order the form shows them: focus goes to the first one with an error.
const FIELDS = ['title', 'description', 'categoryId', 'priority'] as const
type FieldName = (typeof FIELDS)[number]
type FieldErrors = Partial<Record<FieldName, string>>

const MISSING: Record<FieldName, string> = {
  title: 'Enter a title.',
  description: 'Describe the problem.',
  categoryId: 'Choose a category.',
  priority: 'Choose a priority.',
}

// Our own wording: the API's validation messages are written for developers. The form stops an empty or too long
// text before sending, so a 400 on a text can only come from a rule it does not know; one on the category means it
// was deleted since the list loaded.
const REFUSED: Record<FieldName, string> = {
  title: `Enter a title of up to ${TITLE_MAX_LENGTH} characters.`,
  description: `Describe the problem in up to ${DESCRIPTION_MAX_LENGTH} characters.`,
  categoryId: 'That category is no longer available. Choose another.',
  priority: 'Choose a priority.',
}

const FAILURES = {
  invalid: 'Check the ticket and try again.',
  forbidden: "You can't create tickets.",
  unsent: "Couldn't create the ticket. Try again.",
}

interface Failure {
  fieldErrors: FieldErrors
  message: string | null
}

function isFieldName(key: string): key is FieldName {
  return (FIELDS as readonly string[]).includes(key)
}

// By status only, as in the comments: the problem's detail never decides what the user reads.
function describeFailure(error: unknown): Failure {
  if (error instanceof ApiError) {
    switch (error.status) {
      case 400: {
        const keys = Object.keys(error.problem?.errors ?? {})
        const fieldErrors: FieldErrors = {}
        for (const key of keys.filter(isFieldName)) {
          fieldErrors[key] = REFUSED[key]
        }
        const message = keys.length === 0 || !keys.every(isFieldName) ? FAILURES.invalid : null
        return { fieldErrors, message }
      }
      // Only a role changed elsewhere: the page is a client's.
      case 403:
        return { fieldErrors: {}, message: FAILURES.forbidden }
    }
  }
  // A network failure, a timeout, a server error. Sending again may create the ticket twice if the first one was
  // saved and only its answer lost: the API has no way to tell the two apart.
  return { fieldErrors: {}, message: FAILURES.unsent }
}

function focusFirst(form: HTMLFormElement, errors: FieldErrors) {
  const first = FIELDS.find((name) => errors[name] !== undefined)
  if (first !== undefined) {
    const control = form.elements.namedItem(first) as HTMLElement
    control.focus()
  }
}

export function NewTicketPage() {
  const api = useApiClient()
  const queryClient = useQueryClient()
  const navigate = useNavigate()
  const categories = useCategories()
  // No retries, the default for a mutation: a POST is not idempotent, and a 401 already had its one refresh and
  // retry in the API client.
  const create = useMutation({
    mutationFn: (ticket: NewTicket) => api.request<CreatedTicket>(createTicketPath(), { method: 'POST', body: ticket }),
  })
  // A ref, not state: two submits in the same tick both read the state from before either of them.
  const submitting = useRef(false)
  const [pickedCategory, setPickedCategory] = useState('')
  const [pickedPriority, setPickedPriority] = useState('')
  const [fieldErrors, setFieldErrors] = useState<FieldErrors>({})
  const [message, setMessage] = useState<string | null>(null)
  // A pick the list no longer offers (deleted since, and gone after a reload) counts as none: the select can't show
  // it, so it is neither checked nor sent.
  const categoryChoice = categories.data?.find((category) => category.id === pickedCategory)?.id
  const priorityChoice = TICKET_PRIORITIES.find((priority) => priority === pickedPriority)

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (submitting.current) return
    const form = event.currentTarget
    const data = new FormData(form)
    const title = String(data.get('title') ?? '').trim()
    const description = String(data.get('description') ?? '').trim()

    const missing: FieldErrors = {}
    if (title === '') missing.title = MISSING.title
    if (description === '') missing.description = MISSING.description
    if (categoryChoice === undefined) missing.categoryId = MISSING.categoryId
    if (priorityChoice === undefined) missing.priority = MISSING.priority
    // Cleared before each attempt, so the same failure twice is announced twice.
    setMessage(null)
    // The two choices are in missing already when absent; checked again here so the ticket below has them.
    if (Object.keys(missing).length > 0 || categoryChoice === undefined || priorityChoice === undefined) {
      setFieldErrors(missing)
      focusFirst(form, missing)
      return
    }

    submitting.current = true
    setFieldErrors({})
    try {
      const created = await create.mutateAsync({ title, description, categoryId: categoryChoice, priority: priorityChoice })
      // The client's home lists the first page of their tickets, which now starts with this one.
      void queryClient.invalidateQueries({ queryKey: ['tickets'] })
      // In place of the form, so Back does not return to it. The ticket's page moves focus to its title, which is
      // what says the ticket was created.
      void navigate(ticketLink(created.id), { replace: true })
    } catch (error) {
      // What was written stays, so the user can send it again or fix it.
      const failure = describeFailure(error)
      setFieldErrors(failure.fieldErrors)
      setMessage(failure.message)
      if (failure.fieldErrors.categoryId !== undefined) {
        // The list loads again without the deleted category, and the pick above then counts as none.
        void queryClient.invalidateQueries({ queryKey: ['categories'] })
      }
      focusFirst(form, failure.fieldErrors)
    } finally {
      submitting.current = false
    }
  }

  return (
    <div className="flex w-full max-w-2xl flex-col gap-6">
      <h1 className="text-3xl text-ink">New ticket</h1>
      <form noValidate onSubmit={(event) => void handleSubmit(event)} className="flex flex-col gap-5">
        <Field label="Title" hint={`Up to ${TITLE_MAX_LENGTH} characters.`} error={fieldErrors.title}>
          <Input name="title" maxLength={TITLE_MAX_LENGTH} />
        </Field>
        <Field label="Description" hint={`Up to ${DESCRIPTION_MAX_LENGTH} characters.`} error={fieldErrors.description}>
          <Textarea name="description" maxLength={DESCRIPTION_MAX_LENGTH} />
        </Field>
        <div className="flex flex-col items-start gap-2">
          <Field
            label="Category"
            hint={categories.isError ? "Couldn't load the categories." : undefined}
            error={fieldErrors.categoryId}
            className="w-full"
          >
            <Select name="categoryId" value={categoryChoice ?? ''} onChange={(event) => setPickedCategory(event.target.value)}>
              <option value="">Choose a category</option>
              {categories.data?.map((category) => (
                <option key={category.id} value={category.id}>
                  {category.name}
                </option>
              ))}
            </Select>
          </Field>
          {categories.isError && (
            <Button variant="secondary" loading={categories.isFetching} loadingLabel="Retrying…" onClick={() => void categories.refetch()}>
              Retry
            </Button>
          )}
        </div>
        <Field label="Priority" error={fieldErrors.priority}>
          <Select name="priority" value={priorityChoice ?? ''} onChange={(event) => setPickedPriority(event.target.value)}>
            <option value="">Choose a priority</option>
            {TICKET_PRIORITIES.map((priority) => (
              <option key={priority} value={priority}>
                {TICKET_PRIORITY_LABELS[priority]}
              </option>
            ))}
          </Select>
        </Field>
        {message && (
          <p role="alert" className="text-sm font-medium text-danger">
            {message}
          </p>
        )}
        <Button type="submit" loading={create.isPending} loadingLabel="Creating…" className="self-start">
          Create ticket
        </Button>
      </form>
    </div>
  )
}
