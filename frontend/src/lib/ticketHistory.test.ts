import { describe, expect, it } from 'vitest'
import { describeHistoryEntry } from './ticketHistory'
import type { TicketHistoryEntry } from './tickets/types'

const ANA_ID = '30000000-0000-4000-8000-000000000001'
const BRUNO_ID = '30000000-0000-4000-8000-000000000002'

function entry(overrides: Partial<TicketHistoryEntry>): TicketHistoryEntry {
  return {
    id: '50000000-0000-4000-8000-000000000001',
    field: 'Status',
    oldValue: null,
    newValue: 'Open',
    oldValueName: null,
    newValueName: null,
    changedById: '20000000-0000-4000-8000-000000000001',
    changedByName: 'Admin User',
    changedAt: '2026-11-16T22:00:54Z',
    ...overrides,
  }
}

// The entries as the API records them (AuditLog in Helpdesk.Domain, TicketHistoryService in Helpdesk.Application),
// and the words for each, written out here and nowhere else.
const CASES: Array<[string, TicketHistoryEntry, string]> = [
  [
    "a ticket's creation, which the API records as its first status",
    entry({ field: 'Status', oldValue: null, newValue: 'Open', changedByName: 'Carla Client' }),
    'Carla Client created the ticket.',
  ],
  [
    'a status change, by the labels of the statuses',
    entry({ field: 'Status', oldValue: 'InProgress', newValue: 'WaitingOnCustomer', changedByName: 'Ana Agent' }),
    'Ana Agent changed the status from In progress to Waiting on customer.',
  ],
  [
    'a status this build does not know, as the API sent it',
    entry({ field: 'Status', oldValue: 'Open', newValue: 'Escalated', changedByName: 'Ana Agent' }),
    'Ana Agent changed the status from Open to Escalated.',
  ],
  [
    'a first assignment',
    entry({ field: 'AssignedToId', oldValue: null, newValue: ANA_ID, newValueName: 'Ana Agent' }),
    'Admin User assigned the ticket to Ana Agent.',
  ],
  [
    'a reassignment',
    entry({ field: 'AssignedToId', oldValue: ANA_ID, newValue: BRUNO_ID, oldValueName: 'Ana Agent', newValueName: 'Bruno Agent' }),
    'Admin User reassigned the ticket from Ana Agent to Bruno Agent.',
  ],
  [
    'an assignee the API could not name',
    entry({ field: 'AssignedToId', oldValue: null, newValue: ANA_ID, newValueName: null }),
    'Admin User assigned the ticket to an unknown user.',
  ],
  [
    'a field this build does not know',
    entry({ field: 'Priority', oldValue: 'Low', newValue: 'High' }),
    'Admin User changed Priority.',
  ],
]

describe('describeHistoryEntry', () => {
  it.each(CASES)('describes %s', (_, recorded, words) => {
    expect(describeHistoryEntry(recorded)).toBe(words)
  })
})
