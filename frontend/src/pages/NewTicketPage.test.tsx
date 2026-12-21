import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import userEvent, { type UserEvent } from '@testing-library/user-event'
import { createMemoryRouter } from 'react-router'
import { RouterProvider } from 'react-router/dom'
import { describe, expect, it, vi } from 'vitest'
import { SessionContext } from '../app/session/sessionContext'
import { ApiError } from '../lib/api/ApiError'
import { TICKET_PRIORITIES, TICKET_PRIORITY_LABELS } from '../lib/ticket'
import { createTicketPath, ticketLink } from '../lib/tickets/paths'
import { createFakeSession, userWithRole } from '../test/fakeSession'
import { SLOW_RENDER_WAIT_MS, SLOW_TEST_TIMEOUT_MS } from '../test/timeouts'
import { NewTicketPage } from './NewTicketPage'
import type { Category } from './useCategories'

const HARDWARE: Category = { id: '10000000-0000-4000-8000-000000000001', name: 'Hardware' }
const NETWORK: Category = { id: '10000000-0000-4000-8000-000000000002', name: 'Network' }
const CATEGORIES = [HARDWARE, NETWORK]
const NEW_TICKET_ID = '00000000-0000-4000-8000-000000000009'

type FakeRequest = ReturnType<typeof createFakeSession>['request']
type Answer<T> = T | Error | Promise<T>

interface Queues {
  // The categories, as the first load and each reload get them.
  categories: Array<Answer<Category[]>>
  // The answers to the tickets sent.
  creates?: Array<Answer<unknown>>
}

// The categories are answered at the API's path, written out. Anything else is the ticket being sent, whatever its
// path and method: which ones the page uses is checked once, in its own test. A request past the end of its queue
// fails the test, like any request the fake session does not expect.
function serve(request: FakeRequest, { categories, creates = [] }: Queues) {
  request.mockImplementation(async (path) => {
    const queue: unknown[] = path === '/api/categories' ? categories : creates
    if (queue.length === 0) {
      throw new Error(`Unexpected request to ${path}`)
    }
    const next = queue.shift()
    if (next instanceof Error) {
      throw next
    }
    return next
  })
}

// A component test: the API client is the fake session's, and nothing retries, so an error shows at once. The new
// ticket's page is a stand-in, so only the address the form leads to is checked. The catch-all lets a navigation to
// a wrong address complete, so it fails only the test of the address, not the one of the history.
function renderForm(queues: Queues) {
  const fake = createFakeSession('authenticated', userWithRole('Client'))
  serve(fake.request, queues)
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  const router = createMemoryRouter(
    [
      { path: '/tickets/new', Component: NewTicketPage },
      { path: '/tickets/:ticketId', Component: () => <h1>Ticket page</h1> },
      { path: '*', Component: () => <h1>Route not matched</h1> },
    ],
    { initialEntries: ['/tickets/new'] },
  )
  render(
    <QueryClientProvider client={queryClient}>
      <SessionContext value={fake.session}>
        <RouterProvider router={router} />
      </SessionContext>
    </QueryClientProvider>,
  )
  return { fake, queryClient, router }
}

const titleBox = () => screen.getByRole('textbox', { name: 'Title' })
const descriptionBox = () => screen.getByRole('textbox', { name: 'Description' })
const categoryBox = () => screen.getByRole('combobox', { name: 'Category' })
const priorityBox = () => screen.getByRole('combobox', { name: 'Priority' })
const createButton = () => screen.getByRole('button', { name: 'Create ticket' })

const optionsOf = (select: HTMLElement) => within(select).getAllByRole('option').map((option) => option.textContent)

// Once the categories from the API are in the select. Under load (a full mutation run) the first test of this
// file waited more than findBy's 1 s default for them, so every test that waits here gets the slow-render limits.
const categoryShown = (name: string) => within(categoryBox()).findByRole('option', { name }, { timeout: SLOW_RENDER_WAIT_MS })

const valueOf = (control: HTMLElement) => (control as HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement).value

interface Filled {
  title?: string
  description?: string
  category?: string
  priority?: string
}

// Fills in every field, once the categories have loaded.
async function fillIn(
  user: UserEvent,
  { title = 'Printer jam', description = 'It shows a paper jam.', category = 'Network', priority = 'High' }: Filled = {},
) {
  await categoryShown(category)
  await user.type(titleBox(), title)
  await user.type(descriptionBox(), description)
  await user.selectOptions(categoryBox(), category)
  await user.selectOptions(priorityBox(), priority)
}

async function fillInAndSend(user: UserEvent, filled?: Filled) {
  await fillIn(user, filled)
  await user.click(createButton())
}

// The tickets sent, whatever the path and method: the request test checks those.
const sentTickets = (request: FakeRequest) =>
  request.mock.calls.filter(([path]) => path !== '/api/categories').map(([path, options]) => ({ path, options }))

const refused = (...keys: string[]) =>
  new ApiError(400, { errors: Object.fromEntries(keys.map((key) => [key, ['Rejected by the API.']])) })

describe('NewTicketPage', () => {
  it('offers the categories the API sends', { timeout: SLOW_TEST_TIMEOUT_MS }, async () => {
    renderForm({ categories: [CATEGORIES] })
    expect(CATEGORIES.length, 'at least two, so the order shows').toBeGreaterThanOrEqual(2)

    await categoryShown('Network')

    expect(optionsOf(categoryBox())).toEqual(['Choose a category', 'Hardware', 'Network'])
  })

  it('offers every priority, by its label', () => {
    renderForm({ categories: [CATEGORIES] })
    expect(TICKET_PRIORITIES.length).toBeGreaterThan(0)

    expect(optionsOf(priorityBox())).toEqual(['Choose a priority', ...TICKET_PRIORITIES.map((priority) => TICKET_PRIORITY_LABELS[priority])])
  })

  it('limits the title to the length the API accepts', () => {
    renderForm({ categories: [CATEGORIES] })

    expect(titleBox()).toHaveAttribute('maxlength', '200')
  })

  it('limits the description to the length the API accepts', () => {
    renderForm({ categories: [CATEGORIES] })

    expect(descriptionBox()).toHaveAttribute('maxlength', '4000')
  })

  // A select can only show a choice it offers, so a category no longer offered counts as none. Each case gets a
  // form of its own: in the same form, the first case's messages would still be on screen for the second.
  it('asks for every field before sending, with the focus on the first, also for a category no longer offered', { timeout: SLOW_TEST_TIMEOUT_MS }, async () => {
    const user = userEvent.setup()
    const empty = renderForm({ categories: [CATEGORIES] })
    await categoryShown('Network')
    await user.click(createButton())

    expect(titleBox(), 'empty: asks for a title').toHaveAccessibleDescription(/Enter a title\./)
    expect(descriptionBox(), 'empty: asks for a description').toHaveAccessibleDescription(/Describe the problem\./)
    expect(categoryBox(), 'empty: asks for a category').toHaveAccessibleDescription(/Choose a category\./)
    expect(priorityBox(), 'empty: asks for a priority').toHaveAccessibleDescription(/Choose a priority\./)
    expect(titleBox(), 'empty: focus on the title').toHaveFocus()
    expect(sentTickets(empty.fake.request), 'empty: nothing sent').toEqual([])
    cleanup()

    const stale = renderForm({ categories: [CATEGORIES, [HARDWARE]] })
    await fillIn(user, { category: 'Network' })
    await act(() => stale.queryClient.refetchQueries())
    // The query tells the page after a timer, not at once.
    await vi.waitFor(() => expect(optionsOf(categoryBox())).toEqual(['Choose a category', 'Hardware']))
    expect(categoryBox(), 'no longer offered: shown as none').toHaveValue('')
    await user.click(createButton())

    expect(sentTickets(stale.fake.request), 'no longer offered: nothing sent').toEqual([])
    expect(categoryBox(), 'no longer offered: asks for a category').toHaveAccessibleDescription(/Choose a category\./)
    expect(categoryBox(), 'no longer offered: focus on the category').toHaveFocus()
  })

  it('sends the ticket to the API as a new ticket', { timeout: SLOW_TEST_TIMEOUT_MS }, async () => {
    const user = userEvent.setup()
    const { fake } = renderForm({ categories: [CATEGORIES], creates: [{ id: NEW_TICKET_ID }] })

    await fillInAndSend(user, { category: 'Network', priority: 'High' })

    await vi.waitFor(() => expect(sentTickets(fake.request)).toHaveLength(1))
    expect(sentTickets(fake.request)).toEqual([
      {
        path: createTicketPath(),
        options: {
          method: 'POST',
          body: { title: 'Printer jam', description: 'It shows a paper jam.', categoryId: NETWORK.id, priority: 'High' },
        },
      },
    ])
  })

  it('sends the title and the description without the spaces around them', { timeout: SLOW_TEST_TIMEOUT_MS }, async () => {
    const user = userEvent.setup()
    const { fake } = renderForm({ categories: [CATEGORIES], creates: [{ id: NEW_TICKET_ID }] })

    await fillInAndSend(user, { title: '  Printer jam  ', description: '  It shows a paper jam.  ' })

    await vi.waitFor(() => expect(sentTickets(fake.request)).toHaveLength(1))
    const body = sentTickets(fake.request)[0].options?.body as Record<string, unknown>
    expect(body.title, 'title').toBe('Printer jam')
    expect(body.description, 'description').toBe('It shows a paper jam.')
  })

  it('opens the new ticket once it is created', { timeout: SLOW_TEST_TIMEOUT_MS }, async () => {
    const user = userEvent.setup()
    const { router } = renderForm({ categories: [CATEGORIES], creates: [{ id: NEW_TICKET_ID }] })

    await fillInAndSend(user)

    await vi.waitFor(() => expect(router.state.location.pathname).toBe(ticketLink(NEW_TICKET_ID)))
  })

  // So Back does not return to the form.
  it('puts the new ticket in place of the form in the history', { timeout: SLOW_TEST_TIMEOUT_MS }, async () => {
    const user = userEvent.setup()
    const { router } = renderForm({ categories: [CATEGORIES], creates: [{ id: NEW_TICKET_ID }] })

    await fillInAndSend(user)

    await vi.waitFor(() => expect(router.state.historyAction).toBe('REPLACE'))
  })

  it('marks the ticket lists to be fetched again once the ticket is created', { timeout: SLOW_TEST_TIMEOUT_MS }, async () => {
    const user = userEvent.setup()
    const { queryClient } = renderForm({ categories: [CATEGORIES], creates: [{ id: NEW_TICKET_ID }] })
    queryClient.setQueryData(['tickets', { page: 1 }], { items: [], page: 1, pageSize: 20, totalCount: 0 })

    await fillInAndSend(user)

    await vi.waitFor(() => expect(queryClient.getQueryState(['tickets', { page: 1 }])?.isInvalidated).toBe(true))
  })

  it('sends one ticket however fast it is submitted twice', { timeout: SLOW_TEST_TIMEOUT_MS }, async () => {
    const user = userEvent.setup()
    const { fake } = renderForm({ categories: [CATEGORIES], creates: [new Promise(() => undefined)] })
    await fillIn(user)
    const form = titleBox().closest('form')!

    fireEvent.submit(form)
    fireEvent.submit(form)

    await vi.waitFor(() => expect(sentTickets(fake.request)).toHaveLength(1))
    await act(() => new Promise((resolve) => setTimeout(resolve, 0)))
    expect(sentTickets(fake.request)).toHaveLength(1)
  })

  it('shows the button busy while the ticket is sent', { timeout: SLOW_TEST_TIMEOUT_MS }, async () => {
    const user = userEvent.setup()
    renderForm({ categories: [CATEGORIES], creates: [new Promise(() => undefined)] })

    await fillInAndSend(user)

    expect(await screen.findByRole('button', { name: 'Creating…' })).toBeInTheDocument()
  })

  it.each([
    { field: 'the title', key: 'title', label: 'Title', message: 'Enter a title of up to 200 characters.' },
    { field: 'the description', key: 'description', label: 'Description', message: 'Describe the problem in up to 4000 characters.' },
    { field: 'the category', key: 'categoryId', label: 'Category', message: 'That category is no longer available. Choose another.' },
    { field: 'the priority', key: 'priority', label: 'Priority', message: 'Choose a priority.' },
  ])('says why the API refused $field', { timeout: SLOW_TEST_TIMEOUT_MS }, async ({ key, label, message }) => {
    const user = userEvent.setup()
    renderForm({ categories: [CATEGORIES, CATEGORIES], creates: [refused(key)] })

    await fillInAndSend(user)

    await vi.waitFor(() => expect(screen.getByLabelText(label)).toHaveAccessibleDescription(expect.stringContaining(message)))
  })

  it('moves the focus to the first field the API refused', { timeout: SLOW_TEST_TIMEOUT_MS }, async () => {
    const user = userEvent.setup()
    renderForm({ categories: [CATEGORIES], creates: [refused('priority', 'description')] })

    await fillInAndSend(user)

    await vi.waitFor(() => expect(descriptionBox()).toHaveFocus())
  })

  it('loads the categories again after the API refused one, without it', { timeout: SLOW_TEST_TIMEOUT_MS }, async () => {
    const user = userEvent.setup()
    renderForm({ categories: [CATEGORIES, [HARDWARE]], creates: [refused('categoryId')] })

    await fillInAndSend(user, { category: 'Network' })

    await vi.waitFor(() => expect(optionsOf(categoryBox())).toEqual(['Choose a category', 'Hardware']))
  })

  it('asks to check the ticket after a 400 it cannot place on a field', { timeout: SLOW_TEST_TIMEOUT_MS }, async () => {
    const user = userEvent.setup()
    renderForm({ categories: [CATEGORIES], creates: [refused('$.priority')] })

    await fillInAndSend(user)

    expect(await screen.findByRole('alert')).toHaveTextContent('Check the ticket and try again.')
  })

  it('says a 403 means the user cannot create tickets', { timeout: SLOW_TEST_TIMEOUT_MS }, async () => {
    const user = userEvent.setup()
    renderForm({ categories: [CATEGORIES], creates: [new ApiError(403, null)] })

    await fillInAndSend(user)

    expect(await screen.findByRole('alert')).toHaveTextContent("You can't create tickets.")
  })

  it('offers to try again after a network failure or a server error', { timeout: SLOW_TEST_TIMEOUT_MS }, async () => {
    const user = userEvent.setup()
    const sendAndRead = async (failure: Error) => {
      renderForm({ categories: [CATEGORIES], creates: [failure] })
      await fillInAndSend(user)
      const text = (await screen.findByRole('alert')).textContent
      cleanup()
      return text
    }

    expect({ network: await sendAndRead(new TypeError('Failed to fetch')), server: await sendAndRead(new ApiError(500, null)) }).toEqual({
      network: "Couldn't create the ticket. Try again.",
      server: "Couldn't create the ticket. Try again.",
    })
  })

  it('keeps what was written after a failure', { timeout: SLOW_TEST_TIMEOUT_MS }, async () => {
    const user = userEvent.setup()
    renderForm({ categories: [CATEGORIES], creates: [new ApiError(500, null)] })

    await fillInAndSend(user, { title: 'Printer jam', description: 'It shows a paper jam.', category: 'Network', priority: 'High' })
    await screen.findByRole('alert')

    expect({
      title: valueOf(titleBox()),
      description: valueOf(descriptionBox()),
      category: valueOf(categoryBox()),
      priority: valueOf(priorityBox()),
    }).toEqual({ title: 'Printer jam', description: 'It shows a paper jam.', category: NETWORK.id, priority: 'High' })
  })

  it('says when the categories could not load', async () => {
    renderForm({ categories: [new ApiError(500, null)] })

    await vi.waitFor(() => expect(categoryBox()).toHaveAccessibleDescription("Couldn't load the categories."))
  })

  it('loads the categories again on request', { timeout: SLOW_TEST_TIMEOUT_MS }, async () => {
    const user = userEvent.setup()
    renderForm({ categories: [new ApiError(500, null), CATEGORIES] })

    await user.click(await screen.findByRole('button', { name: 'Retry' }))

    expect(await categoryShown('Network')).toBeInTheDocument()
  })
})
