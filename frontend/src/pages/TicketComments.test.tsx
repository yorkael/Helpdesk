import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, fireEvent, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { SessionContext } from '../app/session/sessionContext'
import { ApiError } from '../lib/api/ApiError'
import type { CurrentUser } from '../lib/auth/types'
import { formatDateTime } from '../lib/dates'
import { commentsPath } from '../lib/tickets/paths'
import type { TicketComment } from '../lib/tickets/types'
import { LOADING_INDICATOR_DELAY_MS } from '../lib/useDelayedFlag'
import { createFakeSession, userWithRole } from '../test/fakeSession'
import { ANNOUNCEMENT_LIFETIME_MS, TicketComments } from './TicketComments'

const TICKET_ID = '00000000-0000-4000-8000-000000000001'

// Oldest first, as the API sends them.
function comment(n: number, overrides: Partial<TicketComment> = {}): TicketComment {
  return {
    id: `40000000-0000-4000-8000-${String(n).padStart(12, '0')}`,
    ticketId: TICKET_ID,
    authorId: '20000000-0000-4000-8000-000000000001',
    authorName: 'Carla Client',
    content: `Comment ${n}`,
    isInternal: false,
    createdAt: `2026-11-1${n}T10:00:00Z`,
    ...overrides,
  }
}

type FakeRequest = ReturnType<typeof createFakeSession>['request']

interface RenderOptions {
  viewer?: CurrentUser
  closed?: boolean
  queryClient?: QueryClient
}

// A component test: the API client is the fake session's, and nothing retries, so an error shows at once.
function renderComments(
  answer: (request: FakeRequest) => void,
  {
    viewer = userWithRole('Agent'),
    closed = false,
    queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } }),
  }: RenderOptions = {},
) {
  const fake = createFakeSession('authenticated', viewer)
  // Set before the first render, which already sends the request.
  answer(fake.request)
  const tree = (ticketClosed: boolean) => (
    <QueryClientProvider client={queryClient}>
      <SessionContext value={fake.session}>
        <TicketComments ticketId={TICKET_ID} closed={ticketClosed} viewer={viewer} />
      </SessionContext>
    </QueryClientProvider>
  )
  const view = render(tree(closed))
  // As the page does once the ticket reloads closed.
  const close = () => view.rerender(tree(true))
  return { fake, queryClient, view, close }
}

type Answer<T> = T | Error | Promise<T>

// Answers the list requests and the sent comments from their own queues, in order. A request past the end of its
// queue fails the test, like any request the fake session does not expect.
function serve(request: FakeRequest, lists: Array<Answer<TicketComment[]>>, sends: Array<Answer<TicketComment>> = []) {
  request.mockImplementation(async (path, options) => {
    const queue: unknown[] = options?.method === 'POST' ? sends : lists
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

const sentComments = (request: FakeRequest) =>
  request.mock.calls.filter(([, options]) => options?.method === 'POST').map(([path, options]) => ({ path, body: options?.body }))

const commentBox = () => screen.getByRole('textbox', { name: 'Add a comment' })

const ADDED = comment(9, { content: 'Printer fixed' })

// A promise the test settles when it chooses, to look at the page while a request is in flight.
function deferred<T>() {
  let resolve!: (value: T) => void
  const promise = new Promise<T>((settle) => {
    resolve = settle
  })
  return { promise, resolve }
}

const contentOf = (article: HTMLElement) => within(article).getByText(/^Comment \d$/).textContent

// The count's live region, found by its place right under the heading: the skeleton's loading region is a status
// too, so the role alone does not tell them apart. The role is still checked, so a region that is missing or has
// lost its role fails here, and an empty one does not.
function announcer(): HTMLElement {
  const region = screen.getByRole('heading', { level: 2 }).nextElementSibling as HTMLElement | null
  expect(region).toHaveAttribute('role', 'status')
  return region!
}

// The "No comments yet." on the page, not the one in the announcer.
const shownNoComments = () => screen.queryAllByText('No comments yet.').find((element) => element !== announcer()) ?? null

const unsentComment = () => screen.queryByRole('textbox', { name: 'Your unsent comment' })

describe('TicketComments', () => {
  afterEach(() => {
    vi.useRealTimers()
  })

  it('asks the API for the comments of its ticket', async () => {
    const { fake } = renderComments((request) => request.mockResolvedValueOnce([comment(1)]))

    await screen.findByRole('article')

    expect(fake.request.mock.calls.map(([path]) => path)).toEqual([commentsPath(TICKET_ID)])
  })

  it('lists the comments in the order the API sends them', async () => {
    renderComments((request) => request.mockResolvedValueOnce([comment(1), comment(2), comment(3)]))

    expect((await screen.findAllByRole('article')).map(contentOf)).toEqual(['Comment 1', 'Comment 2', 'Comment 3'])
  })

  it("shows each comment's author, date and time, and text with its line breaks", async () => {
    const createdAt = '2026-11-16T22:00:54.037244+00:00'
    renderComments((request) =>
      request.mockResolvedValueOnce([comment(1, { authorName: 'Ana Agent', content: 'First line\nSecond line', createdAt })]),
    )

    const article = await screen.findByRole('article')

    expect(within(article).getByText('Ana Agent')).toBeInTheDocument()
    // The text depends on the locale and the time zone, so it is built with the same function.
    expect(within(article).getByRole('time')).toHaveAttribute('dateTime', createdAt)
    expect(within(article).getByRole('time')).toHaveTextContent(formatDateTime(createdAt))
    expect(within(article).getByText(/^First line/).textContent).toBe('First line\nSecond line')
  })

  it("shows a comment's text as text, never as markup", async () => {
    const content = '<img src="x" alt="injected"> <b>bold</b>'
    renderComments((request) => request.mockResolvedValueOnce([comment(1, { content })]))

    const article = await screen.findByRole('article')

    expect(within(article).getByText(content)).toBeInTheDocument()
    expect(within(article).queryByRole('img')).not.toBeInTheDocument()
  })

  it('marks an internal note', async () => {
    renderComments((request) => request.mockResolvedValueOnce([comment(1), comment(2, { isInternal: true })]))

    const articles = await screen.findAllByRole('article')

    // By content, not position, so the order the comments come in plays no part here.
    expect(Object.fromEntries(articles.map((article) => [contentOf(article), within(article).queryByText('Internal') !== null]))).toEqual({
      'Comment 1': false,
      'Comment 2': true,
    })
  })

  it('counts the comments in its heading once they load', async () => {
    renderComments((request) => request.mockResolvedValueOnce([comment(1), comment(2)]))
    const before = screen.getByRole('heading', { level: 2 }).textContent

    await screen.findAllByRole('article')

    expect({ before, after: screen.getByRole('heading', { level: 2 }).textContent }).toEqual({
      before: 'Comments',
      after: 'Comments (2)',
    })
  })

  it('announces how many comments there are once they load', async () => {
    const announced = async (comments: TicketComment[]) => {
      const { view } = renderComments((request) => request.mockResolvedValueOnce(comments))
      // On the page before the answer: a live region is read when its text changes.
      const region = announcer()
      await screen.findAllByRole('article')
      await vi.waitFor(() => expect(region.textContent).toMatch(/^\d+ comments?$/))
      const text = region.textContent
      view.unmount()
      return text
    }

    expect({ one: await announced([comment(1)]), two: await announced([comment(1), comment(2)]) }).toEqual({
      one: '1 comment',
      two: '2 comments',
    })
  })

  it('announces the count of comments already in the cache only once its region is on the page', async () => {
    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } })
    const first = renderComments((request) => request.mockResolvedValueOnce([comment(1), comment(2)]), { queryClient })
    await screen.findAllByRole('article')
    first.view.unmount()
    // Every node whose children or text change from here on; one put on the page with its text already in it is
    // not among them.
    const changed = new Set<Node>()
    const observer = new MutationObserver((records) => records.forEach((record) => changed.add(record.target)))
    observer.observe(document.body, { childList: true, characterData: true, subtree: true })

    // Mounted again with the same cache: the comments show at once, and the query asks for them again behind.
    renderComments((request) => request.mockResolvedValueOnce([comment(1), comment(2)]), { queryClient })
    const region = announcer()
    await vi.waitFor(() => expect(region.textContent).toBe('2 comments'))
    observer.takeRecords().forEach((record) => changed.add(record.target))
    observer.disconnect()

    expect(changed.has(region) || changed.has(region.firstChild!)).toBe(true)
  })

  it('says when there are no comments yet, on the page and once to a screen reader', async () => {
    renderComments((request) => request.mockResolvedValueOnce([]))
    const region = announcer()

    await vi.waitFor(() => expect(region).toHaveTextContent('No comments yet.'))

    // The screen reader hears it from the region, so the text on the page is hidden from it.
    expect(shownNoComments()).toHaveAttribute('aria-hidden', 'true')
    expect(screen.queryByRole('list')).not.toBeInTheDocument()
  })

  it('stops saying there are no comments once a reload brings some', async () => {
    const { queryClient } = renderComments((request) => request.mockResolvedValueOnce([]).mockResolvedValueOnce([comment(1)]))
    await vi.waitFor(() => expect(shownNoComments()).not.toBeNull())

    await act(() => queryClient.invalidateQueries())
    await screen.findByRole('article')

    expect(shownNoComments()).toBeNull()
  })

  it('empties its region a while after it speaks, so browsing never finds a count out of date', async () => {
    vi.useFakeTimers()
    renderComments((request) => request.mockResolvedValueOnce([comment(1)]))
    const region = announcer()
    await vi.waitFor(() => expect(screen.getByRole('article')).toBeInTheDocument())
    await vi.waitFor(() => expect(region.textContent).not.toBe(''))

    await act(() => vi.advanceTimersByTimeAsync(ANNOUNCEMENT_LIFETIME_MS))

    expect(region.textContent).toBe('')
  })

  it('waits before showing a skeleton, so a fast answer never flashes one', () => {
    vi.useFakeTimers()
    renderComments((request) => request.mockReturnValueOnce(new Promise(() => undefined)))
    // The announcer is always on the page; the skeleton's loading region joins it.
    const before = screen.getAllByRole('status').length

    act(() => {
      vi.advanceTimersByTime(LOADING_INDICATOR_DELAY_MS)
    })

    expect({ before, after: screen.getAllByRole('status').length }).toEqual({ before: 1, after: 2 })
  })

  it('announces the loading only once, through the skeleton', () => {
    vi.useFakeTimers()
    renderComments((request) => request.mockReturnValueOnce(new Promise(() => undefined)))

    act(() => {
      vi.advanceTimersByTime(LOADING_INDICATOR_DELAY_MS)
    })

    expect(screen.getAllByRole('status').map((region) => region.textContent)).toEqual(['', 'Loading comments…'])
  })

  it('says the comments could not load, and lets the user try again', async () => {
    const user = userEvent.setup()
    renderComments((request) => request.mockRejectedValueOnce(new ApiError(500, null)).mockResolvedValueOnce([comment(1)]))

    expect(await screen.findByRole('alert')).toHaveTextContent("Couldn't load the comments.")
    await user.click(screen.getByRole('button', { name: 'Retry' }))

    expect(await screen.findByText('Comment 1')).toBeInTheDocument()
  })

  // Refetched through the query client, not the button: the button is the test above's, so a broken Retry fails
  // only that one.
  it('announces the count when the comments first load after an error', async () => {
    const { queryClient } = renderComments((request) =>
      request.mockRejectedValueOnce(new ApiError(500, null)).mockResolvedValueOnce([comment(1), comment(2), comment(3)]),
    )
    await screen.findByRole('alert')
    // Already on the page while the error shows, so the count is a change it announces.
    const region = announcer()

    await act(() => queryClient.refetchQueries())

    await vi.waitFor(() => expect(region.textContent).toBe('3 comments'))
  })

  it('does not announce the count again when the comments reload', async () => {
    const { queryClient } = renderComments((request) =>
      request.mockResolvedValueOnce([comment(1), comment(2)]).mockResolvedValueOnce([comment(1), comment(2), comment(3)]),
    )
    const region = announcer()
    await vi.waitFor(() => expect(region.textContent).toBe('2 comments'))

    await act(() => queryClient.invalidateQueries())
    await screen.findByText('Comment 3')

    expect(region.textContent).toBe('2 comments')
  })
})

describe('TicketComments, adding a comment', () => {
  it('sends the text without its outer spaces, as a public comment when the box is not ticked', async () => {
    const user = userEvent.setup()
    const { fake } = renderComments((request) => serve(request, [[comment(1)], [comment(1), ADDED]], [ADDED]))

    await user.type(commentBox(), '  Printer fixed  ')
    await user.click(screen.getByRole('button', { name: 'Add comment' }))

    await vi.waitFor(() => expect(sentComments(fake.request)).toHaveLength(1))
    expect(sentComments(fake.request)).toEqual([
      { path: commentsPath(TICKET_ID), body: { content: 'Printer fixed', isInternal: false } },
    ])
  })

  it('asks for a comment before sending an empty one, with focus on the box', async () => {
    const user = userEvent.setup()
    const { fake } = renderComments((request) => serve(request, [[comment(1)]]))

    await user.type(commentBox(), '   ')
    await user.click(screen.getByRole('button', { name: 'Add comment' }))

    expect(commentBox()).toHaveAccessibleDescription(/Write a comment\./)
    expect(commentBox()).toHaveFocus()
    expect(sentComments(fake.request)).toEqual([])
  })

  it('says how long a comment can be', () => {
    renderComments((request) => serve(request, [[]]))

    expect(commentBox()).toHaveAccessibleDescription('Up to 4000 characters.')
    expect(commentBox()).toHaveAttribute('maxLength', '4000')
  })

  it('sends an internal note when staff tick the box', async () => {
    const user = userEvent.setup()
    const { fake } = renderComments((request) => serve(request, [[comment(1)], [comment(1), ADDED]], [ADDED]))

    await user.type(commentBox(), 'Printer fixed')
    await user.click(screen.getByRole('checkbox', { name: 'Internal note' }))
    await user.click(screen.getByRole('button', { name: 'Add comment' }))

    await vi.waitFor(() => expect(sentComments(fake.request)).toHaveLength(1))
    expect(sentComments(fake.request).map(({ body }) => body)).toEqual([expect.objectContaining({ isInternal: true })])
  })

  it('offers no internal note to a client', () => {
    renderComments((request) => serve(request, [[]]), { viewer: userWithRole('Client') })

    expect(commentBox()).toBeInTheDocument()
    expect(screen.queryByRole('checkbox')).not.toBeInTheDocument()
  })

  // Two submits in the same tick, as a double press can send: the button's busy state only blocks the second
  // after a render, so the handler has to block it itself.
  it('sends one comment however fast the form is submitted twice', async () => {
    const user = userEvent.setup()
    const { fake } = renderComments((request) => serve(request, [[comment(1)]], [new Promise(() => undefined)]))
    await user.type(commentBox(), 'Printer fixed')
    const form = commentBox().closest('form')!

    fireEvent.submit(form)
    fireEvent.submit(form)

    await vi.waitFor(() => expect(sentComments(fake.request)).toHaveLength(1))
  })

  it('shows the button busy while the comment is sent', async () => {
    const user = userEvent.setup()
    renderComments((request) => serve(request, [[comment(1)]], [new Promise(() => undefined)]))

    await user.type(commentBox(), 'Printer fixed')
    await user.click(screen.getByRole('button', { name: 'Add comment' }))

    expect(await screen.findByRole('button', { name: 'Adding…' })).toHaveAttribute('aria-busy', 'true')
  })

  it('shows the new comment once it is added', async () => {
    const user = userEvent.setup()
    renderComments((request) => serve(request, [[comment(1)], [comment(1), ADDED]], [ADDED]))

    await user.type(commentBox(), 'Printer fixed')
    await user.click(screen.getByRole('button', { name: 'Add comment' }))

    expect(await screen.findByText('Printer fixed')).toBeInTheDocument()
  })

  it('empties the form once the comment is added, with focus back on the box', async () => {
    const user = userEvent.setup()
    // The list asked for again after the comment never answers: this test is about the form.
    renderComments((request) => serve(request, [[comment(1)], new Promise(() => undefined)], [ADDED]))

    await user.type(commentBox(), 'Printer fixed')
    await user.click(screen.getByRole('checkbox', { name: 'Internal note' }))
    await user.click(screen.getByRole('button', { name: 'Add comment' }))

    await vi.waitFor(() => expect(commentBox()).toHaveValue(''))
    expect(screen.getByRole('checkbox', { name: 'Internal note' })).not.toBeChecked()
    expect(commentBox()).toHaveFocus()
  })

  // The same text set twice is no change, and a live region is read only when its text changes. The lists asked
  // for after each comment never answer: what a reload does to the text is the next test's job.
  it('says each comment was added, the second one in a row too', async () => {
    const user = userEvent.setup()
    const second = deferred<TicketComment>()
    const secondComment = comment(8, { content: 'Toner replaced' })
    const { fake } = renderComments((request) =>
      serve(request, [[comment(1)], new Promise(() => undefined), new Promise(() => undefined)], [ADDED, second.promise]),
    )
    const region = announcer()

    await user.type(commentBox(), 'Printer fixed')
    await user.click(screen.getByRole('button', { name: 'Add comment' }))
    await vi.waitFor(() => expect(region.textContent).toBe('Comment added.'))
    await user.type(commentBox(), 'Toner replaced')
    await user.click(screen.getByRole('button', { name: 'Add comment' }))
    await vi.waitFor(() => expect(sentComments(fake.request)).toHaveLength(2))
    const whileSending = region.textContent
    await act(async () => {
      second.resolve(secondComment)
    })

    // Cleared while the second one was sent, so saying it again is a change.
    expect(whileSending).toBe('')
    await vi.waitFor(() => expect(region.textContent).toBe('Comment added.'))
  })

  // The reload is the test's own, set straight into the cache: the one the form asks for never answers, so the test
  // turns neither on that request nor on what the region says after the comment, only on the reload changing it.
  it('keeps saying the comment was added when the comments reload', async () => {
    const user = userEvent.setup()
    const { queryClient } = renderComments((request) => serve(request, [[comment(1)], new Promise(() => undefined)], [ADDED]))
    const region = announcer()
    await screen.findByText('Comment 1')

    await user.type(commentBox(), 'Printer fixed')
    await user.click(screen.getByRole('button', { name: 'Add comment' }))
    await vi.waitFor(() =>
      expect(queryClient.getMutationCache().getAll().map((mutation) => mutation.state.status)).toEqual(['success']),
    )
    // What is left of the submit handler after the mutation settles runs in microtasks, all done by the next task.
    await act(() => new Promise((resolve) => setTimeout(resolve, 0)))
    const said = region.textContent
    const before = screen.getAllByRole('listitem').length
    // The query tells its observers in a task of its own, so the page sees the new list only after one.
    await act(async () => {
      queryClient.setQueryData(['ticket', TICKET_ID, 'comments'], [comment(1), ADDED])
      await new Promise((resolve) => setTimeout(resolve, 0))
    })

    // The reload did bring one more comment, so the region had a new count it could have said.
    expect({ before, after: screen.getAllByRole('listitem').length }).toEqual({ before: 1, after: 2 })
    expect(region.textContent).toBe(said)
  })

  // Any failure keeps the text; which message it shows is the error tests' job, so only an alert is waited for.
  it('keeps the text after a failure, to send it again', async () => {
    const user = userEvent.setup()
    renderComments((request) => serve(request, [[comment(1)]], [new ApiError(409, null)]))

    await user.type(commentBox(), 'Printer fixed')
    await user.click(screen.getByRole('button', { name: 'Add comment' }))

    await screen.findByRole('alert')
    expect(commentBox()).toHaveValue('Printer fixed')
  })

  it("shows the API's complaint about the text on the field, with focus on it", async () => {
    const user = userEvent.setup()
    renderComments((request) =>
      serve(request, [[comment(1)]], [new ApiError(400, { errors: { content: ['The length must be 4000 characters or fewer.'] } })]),
    )

    await user.type(commentBox(), 'Printer fixed')
    await user.click(screen.getByRole('button', { name: 'Add comment' }))

    await vi.waitFor(() => expect(commentBox()).toHaveAttribute('aria-invalid', 'true'))
    expect(commentBox()).toHaveAccessibleDescription(/Write a comment of up to 4000 characters\./)
    expect(commentBox()).toHaveFocus()
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  })

  it('asks to check the comment after a 400 that names no field', async () => {
    const user = userEvent.setup()
    renderComments((request) => serve(request, [[comment(1)]], [new ApiError(400, null)]))

    await user.type(commentBox(), 'Printer fixed')
    await user.click(screen.getByRole('button', { name: 'Add comment' }))

    expect(await screen.findByRole('alert')).toHaveTextContent('Check the comment and try again.')
  })

  it.each([
    [403, "You can't add internal notes."],
    [404, 'This ticket is no longer available to you.'],
  ])('says why a %i was refused, and keeps the session', async (status, message) => {
    const user = userEvent.setup()
    const { fake } = renderComments((request) => serve(request, [[comment(1)]], [new ApiError(status, null)]))

    await user.type(commentBox(), 'Printer fixed')
    await user.click(screen.getByRole('button', { name: 'Add comment' }))

    expect(await screen.findByRole('alert')).toHaveTextContent(message)
    expect(fake.manager.expire).not.toHaveBeenCalled()
    expect(fake.manager.logout).not.toHaveBeenCalled()
  })

  it('says the ticket closed while the comment was written', async () => {
    const user = userEvent.setup()
    renderComments((request) => serve(request, [[comment(1)]], [new ApiError(409, null)]))

    await user.type(commentBox(), 'Printer fixed')
    await user.click(screen.getByRole('button', { name: 'Add comment' }))

    expect(await screen.findByRole('alert')).toHaveTextContent("This ticket is closed and can't take comments.")
  })

  it('asks for the ticket again after a 409, so the page shows it closed', async () => {
    const user = userEvent.setup()
    const { queryClient } = renderComments((request) => serve(request, [[comment(1)]], [new ApiError(409, null)]))
    const invalidate = vi.spyOn(queryClient, 'invalidateQueries')

    await user.type(commentBox(), 'Printer fixed')
    await user.click(screen.getByRole('button', { name: 'Add comment' }))
    await screen.findByRole('alert')

    expect(invalidate.mock.calls).toEqual([[{ queryKey: ['ticket', TICKET_ID], exact: true }]])
  })

  // Closed from "Manage ticket" while the text was written, or refused with a 409 and reloaded closed.
  it('keeps the unsent comment, read only, when the ticket closes, sent or not', async () => {
    const user = userEvent.setup()
    const keptOnClose = async (send: boolean) => {
      const { close, view } = renderComments((request) => serve(request, [[comment(1)]], [new ApiError(409, null)]))
      await user.type(commentBox(), 'Printer fixed')
      if (send) {
        await user.click(screen.getByRole('button', { name: 'Add comment' }))
        await screen.findByRole('alert')
      }
      close()
      const box = unsentComment() as HTMLTextAreaElement | null
      const kept = { text: box?.value ?? null, readOnly: box?.hasAttribute('readonly') ?? null }
      view.unmount()
      return kept
    }

    const written = await keptOnClose(false)
    const refused = await keptOnClose(true)

    expect([written.text, refused.text], 'kept').toEqual(['Printer fixed', 'Printer fixed'])
    expect([written.readOnly, refused.readOnly], 'read only').toEqual([true, true])
  })

  // Waits for the send to succeed, not for the box to empty or for "Comment added.": those are other tests' jobs.
  it('keeps nothing as unsent once the comment was added', async () => {
    const user = userEvent.setup()
    const { queryClient, close } = renderComments((request) => serve(request, [[comment(1)], new Promise(() => undefined)], [ADDED]))

    await user.type(commentBox(), 'Printer fixed')
    await user.click(screen.getByRole('button', { name: 'Add comment' }))
    await vi.waitFor(() =>
      expect(queryClient.getMutationCache().getAll().map((mutation) => mutation.state.status)).toEqual(['success']),
    )
    // What is left of the submit handler after the mutation settles runs in microtasks, all done by the next task.
    await act(() => new Promise((resolve) => setTimeout(resolve, 0)))
    close()

    expect(screen.getByText('This ticket is closed, so it takes no more comments.')).toBeInTheDocument()
    expect(unsentComment()).not.toBeInTheDocument()
  })

  it('offers to try again after a network failure or a server error', async () => {
    const user = userEvent.setup()
    renderComments((request) => serve(request, [[comment(1)]], [new TypeError('Failed to fetch'), new ApiError(500, null)]))
    // The text is written again for each send: keeping it after a failure is another test's job.
    const send = async () => {
      await user.clear(commentBox())
      await user.type(commentBox(), 'Printer fixed')
      await user.click(screen.getByRole('button', { name: 'Add comment' }))
      const alert = await screen.findByRole('alert')
      return alert.textContent
    }

    expect({ network: await send(), server: await send() }).toEqual({
      network: "Couldn't send your comment. Try again.",
      server: "Couldn't send your comment. Try again.",
    })
  })

  it('offers no form on a closed ticket, and says why', () => {
    renderComments((request) => serve(request, [[comment(1)]]), { closed: true })

    expect(screen.getByText('This ticket is closed, so it takes no more comments.')).toBeInTheDocument()
    expect(screen.queryByRole('textbox')).not.toBeInTheDocument()
  })
})
