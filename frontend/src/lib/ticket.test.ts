import { describe, expect, it } from 'vitest'
import { nextStatuses } from './ticket'

// The expected values are copied by hand from the API, never computed with nextStatuses: the moves from
// backend/src/Helpdesk.Domain/Entities/TicketStatusTransitions.cs:11-15, and the statuses that need an assignee
// from :22-23 (InProgress, WaitingOnCustomer and Resolved).
describe('nextStatuses', () => {
  it('offers an assigned ticket every move the API allows from its status', () => {
    expect({
      Open: nextStatuses('Open', true),
      InProgress: nextStatuses('InProgress', true),
      WaitingOnCustomer: nextStatuses('WaitingOnCustomer', true),
      Resolved: nextStatuses('Resolved', true),
    }).toEqual({
      Open: ['InProgress', 'Closed'],
      InProgress: ['WaitingOnCustomer', 'Resolved'],
      WaitingOnCustomer: ['InProgress', 'Resolved'],
      Resolved: ['InProgress', 'Closed'],
    })
  })

  it('offers an unassigned ticket only the moves that need no assignee', () => {
    expect({
      Open: nextStatuses('Open', false),
      InProgress: nextStatuses('InProgress', false),
      WaitingOnCustomer: nextStatuses('WaitingOnCustomer', false),
      Resolved: nextStatuses('Resolved', false),
    }).toEqual({
      Open: ['Closed'],
      InProgress: [],
      WaitingOnCustomer: [],
      Resolved: ['Closed'],
    })
  })

  it('offers a closed ticket nothing, assigned or not', () => {
    expect([nextStatuses('Closed', true), nextStatuses('Closed', false)]).toEqual([[], []])
  })
})
