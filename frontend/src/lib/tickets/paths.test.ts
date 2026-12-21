import { describe, expect, it } from 'vitest'
import { readTicketListParams, writeTicketListParams } from './listParams'
import {
  assigneePath,
  commentsPath,
  createTicketPath,
  historyPath,
  listLinkFrom,
  newTicketLink,
  statusPath,
  ticketLink,
  ticketPath,
} from './paths'

// The list's own rules decide what the link keeps, so a change in them (listParams.test's job) cannot fail these
// tests too.
function listAt(search: string): string {
  const query = writeTicketListParams(readTicketListParams(new URLSearchParams(search))).toString()
  return query === '' ? '/tickets' : `/tickets?${query}`
}

describe('createTicketPath', () => {
  it("gives the API's address for creating a ticket", () => {
    expect(createTicketPath()).toBe('/api/tickets')
  })
})

describe('ticketPath', () => {
  it("gives the API's address for one ticket", () => {
    expect(ticketPath('00000000-0000-4000-8000-000000000001')).toBe('/api/tickets/00000000-0000-4000-8000-000000000001')
  })
})

describe('commentsPath', () => {
  it("gives the API's address for one ticket's comments", () => {
    expect(commentsPath('00000000-0000-4000-8000-000000000001')).toBe('/api/tickets/00000000-0000-4000-8000-000000000001/comments')
  })
})

describe('assigneePath', () => {
  it("gives the API's address for changing one ticket's assignee", () => {
    expect(assigneePath('00000000-0000-4000-8000-000000000001')).toBe('/api/tickets/00000000-0000-4000-8000-000000000001/assignee')
  })
})

describe('statusPath', () => {
  it("gives the API's address for changing one ticket's status", () => {
    expect(statusPath('00000000-0000-4000-8000-000000000001')).toBe('/api/tickets/00000000-0000-4000-8000-000000000001/status')
  })
})

describe('historyPath', () => {
  it("gives the API's address for one ticket's history", () => {
    expect(historyPath('00000000-0000-4000-8000-000000000001')).toBe('/api/tickets/00000000-0000-4000-8000-000000000001/history')
  })
})

describe('newTicketLink', () => {
  it("gives the app's address for the form that creates a ticket", () => {
    expect(newTicketLink()).toBe('/tickets/new')
  })
})

describe('ticketLink', () => {
  it("gives the app's address for one ticket's page", () => {
    expect(ticketLink('00000000-0000-4000-8000-000000000001')).toBe('/tickets/00000000-0000-4000-8000-000000000001')
  })
})

describe('listLinkFrom', () => {
  it('sends a client home, whatever the history state holds', () => {
    expect(listLinkFrom({ listSearch: 'status=Open' }, 'Client')).toEqual({ to: '/', label: 'Back to home' })
  })

  it('takes staff back to the list with the filters and the page it was opened from', () => {
    expect([listLinkFrom({ listSearch: 'page=2&status=Open' }, 'Agent'), listLinkFrom({ listSearch: 'priority=High' }, 'Admin')]).toEqual([
      { to: listAt('page=2&status=Open'), label: 'Back to tickets' },
      { to: listAt('priority=High'), label: 'Back to tickets' },
    ])
  })

  it('drops from the state what the list itself would not accept', () => {
    const search = 'status=Bogus&page=abc&assignedToId=42'
    expect(listAt(search)).not.toBe(`/tickets?${search}`)

    expect(listLinkFrom({ listSearch: search }, 'Agent').to).toBe(listAt(search))
  })

  // A string is the only state the list writes; anything else is ignored, even an object URLSearchParams would read.
  it('takes staff to the plain list when the history state is not one the list wrote', () => {
    const states = [null, undefined, 'status=Open', {}, { listSearch: 42 }, { listSearch: { status: 'Open' } }]

    expect(states.map((state) => listLinkFrom(state, 'Agent').to)).toEqual(states.map(() => listAt('')))
  })
})
