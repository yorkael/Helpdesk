import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { SessionContext } from '../app/session/sessionContext'
import { ApiError } from '../lib/api/ApiError'
import { formatDateTime } from '../lib/dates'
import { commentsPath } from '../lib/tickets/paths'
import type { TicketComment } from '../lib/tickets/types'
import { LOADING_INDICATOR_DELAY_MS } from '../lib/useDelayedFlag'
import { createFakeSession, userWithRole } from '../test/fakeSession'
import { TicketComments } from './TicketComments'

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

// A component test: the API client is the fake session's, and nothing retries, so an error shows at once.
function renderComments(
  answer: (request: FakeRequest) => void,
  queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } }),
) {
  const fake = createFakeSession('authenticated', userWithRole('Agent'))
  // Set before the first render, which already sends the request.
  answer(fake.request)
  const view = render(
    <QueryClientProvider client={queryClient}>
      <SessionContext value={fake.session}>
        <TicketComments ticketId={TICKET_ID} />
      </SessionContext>
    </QueryClientProvider>,
  )
  return { fake, queryClient, view }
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
    const first = renderComments((request) => request.mockResolvedValueOnce([comment(1), comment(2)]), queryClient)
    await screen.findAllByRole('article')
    first.view.unmount()
    // Every node whose children or text change from here on; one put on the page with its text already in it is
    // not among them.
    const changed = new Set<Node>()
    const observer = new MutationObserver((records) => records.forEach((record) => changed.add(record.target)))
    observer.observe(document.body, { childList: true, characterData: true, subtree: true })

    // Mounted again with the same cache: the comments show at once, and the query asks for them again behind.
    renderComments((request) => request.mockResolvedValueOnce([comment(1), comment(2)]), queryClient)
    const region = announcer()
    await vi.waitFor(() => expect(region.textContent).toBe('2 comments'))
    observer.takeRecords().forEach((record) => changed.add(record.target))
    observer.disconnect()

    expect(changed.has(region) || changed.has(region.firstChild!)).toBe(true)
  })

  it('says when there are no comments yet, on the page and to a screen reader', async () => {
    renderComments((request) => request.mockResolvedValueOnce([]))
    const region = announcer()

    await vi.waitFor(() => expect(region).toHaveTextContent('No comments yet.'))

    expect(region).not.toHaveClass('sr-only')
    expect(screen.queryByRole('list')).not.toBeInTheDocument()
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
