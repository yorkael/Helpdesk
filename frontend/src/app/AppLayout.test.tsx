import { act, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { useEffect, useRef } from 'react'
import { createMemoryRouter } from 'react-router'
import { RouterProvider } from 'react-router/dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { createFakeSession, userWithRole } from '../test/fakeSession'
import { AppLayout } from './AppLayout'
import { pageTitle } from './pageTitle'
import { SessionContext } from './session/sessionContext'

// A stand-in at the layer boundary: which roles are staff is RequireStaff's rule, tested there; here only that
// the header follows the list, whatever it holds.
vi.mock('../lib/auth/staff', () => ({ STAFF_ROLES: ['Admin'] }))

// Puts focus on its own heading once it is on the page, as the ticket page does.
function SelfFocusingPage() {
  const heading = useRef<HTMLHeadingElement>(null)
  useEffect(() => {
    heading.current?.focus()
  }, [])
  return (
    <h1 ref={heading} tabIndex={-1}>
      Own heading
    </h1>
  )
}

function renderLayout(fake = createFakeSession('anonymous'), path = '/') {
  const router = createMemoryRouter(
    [
      {
        path: '/',
        Component: AppLayout,
        children: [
          { index: true, Component: () => <p>Page content</p> },
          { path: 'tickets', Component: () => <p>Ticket list</p> },
          { path: 'titled', Component: () => <h1>Titled page</h1>, handle: { title: 'Titled page' } },
          { path: 'headless', Component: () => <p>No heading here</p> },
          {
            path: 'filters',
            Component: () => (
              <>
                <h1>Filters page</h1>
                <input aria-label="Search" />
              </>
            ),
          },
          { path: 'self-focusing', Component: SelfFocusingPage },
        ],
      },
    ],
    { initialEntries: [path] },
  )
  render(
    <SessionContext value={fake.session}>
      <RouterProvider router={router} />
    </SessionContext>,
  )
  return { ...fake, router }
}

describe('AppLayout', () => {
  it('starts with the skip link, so it is the first tab stop', async () => {
    renderLayout()

    expect((await screen.findAllByRole('link'))[0]).toHaveTextContent('Skip to content')
  })

  it('points the skip link at the main landmark', async () => {
    renderLayout()

    expect(await screen.findByRole('link', { name: 'Skip to content' })).toHaveAttribute('href', '#main')
    expect(screen.getByRole('main')).toHaveAttribute('id', 'main')
  })

  // focus:not-sr-only resets padding to 0 and outranks px-4 and py-2, so the link is hidden only while unfocused.
  it('hides the skip link only while it is not focused', async () => {
    renderLayout()
    const link = await screen.findByRole('link', { name: 'Skip to content' })

    expect(link).toHaveClass('not-focus:sr-only', 'px-4', 'py-2')
    expect(link).not.toHaveClass('focus:not-sr-only')
  })

  it('renders the current page inside the main landmark', async () => {
    renderLayout()

    expect(await screen.findByRole('main')).toHaveTextContent('Page content')
  })

  it('signs the user out from the header', async () => {
    const user = userEvent.setup()
    const { manager } = renderLayout(createFakeSession('authenticated', userWithRole('Agent')))

    await user.click(await screen.findByRole('button', { name: 'Sign out' }))

    expect(manager.logout).toHaveBeenCalledOnce()
  })

  // One assertion on both, so a wrong target and a missing current-page mark fail on different labels.
  it('links a staff member to the ticket list and marks it on that page', async () => {
    renderLayout(createFakeSession('authenticated', userWithRole('Admin')), '/tickets')

    await screen.findByText('Ticket list')
    const link = within(screen.getByRole('navigation', { name: 'Main' })).getByRole('link', { name: 'Tickets' })

    expect({ href: link.getAttribute('href'), current: link.getAttribute('aria-current') }).toEqual({
      href: '/tickets',
      current: 'page',
    })
  })

  it('shows no ticket link to someone who is not staff', async () => {
    renderLayout(createFakeSession('authenticated', userWithRole('Agent')))

    await screen.findByRole('button', { name: 'Sign out' })
    expect(screen.queryByRole('link', { name: 'Tickets' })).not.toBeInTheDocument()
  })

  it('offers no sign-out to a visitor who is not signed in', async () => {
    renderLayout()

    await screen.findByRole('main')
    expect(screen.queryByRole('button', { name: 'Sign out' })).not.toBeInTheDocument()
  })
})

describe('AppLayout, the page title and focus', () => {
  beforeEach(() => {
    document.title = ''
  })

  it("puts the page's title in the browser tab", async () => {
    // The wording is pageTitle's, tested there; here only that the tab gets it.
    const expected = pageTitle([{ handle: { title: 'Titled page' } }])
    expect(expected).not.toBe('')
    renderLayout(undefined, '/titled')

    await vi.waitFor(() => expect(document.title).toBe(expected))
  })

  it('moves focus to the heading of the page it opens', async () => {
    const { router } = renderLayout()
    await screen.findByText('Page content')

    await act(() => router.navigate('/titled'))

    expect(screen.getByRole('heading', { name: 'Titled page' })).toHaveFocus()
  })

  it('moves focus to the main landmark when the page has no heading', async () => {
    const { router } = renderLayout()
    await screen.findByText('Page content')

    await act(() => router.navigate('/headless'))

    expect(screen.getByRole('main')).toHaveFocus()
  })

  it('leaves focus alone on the first page', async () => {
    renderLayout(undefined, '/titled')

    await screen.findByRole('heading', { name: 'Titled page' })

    expect(document.body).toHaveFocus()
  })

  it('leaves focus where it is when only the query changes, as filters and list pages do', async () => {
    const { router } = renderLayout(undefined, '/filters')
    const search = await screen.findByRole('textbox', { name: 'Search' })
    act(() => search.focus())

    await act(() => router.navigate('/filters?search=printer'))

    expect(search).toHaveFocus()
  })

  it('leaves focus on a heading the page moved it to itself, as the ticket page does', async () => {
    const { router } = renderLayout()
    await screen.findByText('Page content')

    await act(() => router.navigate('/self-focusing'))

    expect(screen.getByRole('heading', { name: 'Own heading' })).toHaveFocus()
  })
})
