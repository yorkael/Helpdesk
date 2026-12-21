// Values exactly as the API sends and accepts them (TicketStatus and TicketPriority in Helpdesk.Domain).
export const TICKET_STATUSES = ['Open', 'InProgress', 'WaitingOnCustomer', 'Resolved', 'Closed'] as const

export type TicketStatus = (typeof TICKET_STATUSES)[number]

export const TICKET_STATUS_LABELS: Record<TicketStatus, string> = {
  Open: 'Open',
  InProgress: 'In progress',
  WaitingOnCustomer: 'Waiting on customer',
  Resolved: 'Resolved',
  Closed: 'Closed',
}

// The moves the API allows (TicketStatusTransitions in Helpdesk.Domain); it answers 409 to any other. A copy, so
// the form offers only moves that can work: the API still decides.
const NEXT_STATUSES: Record<TicketStatus, readonly TicketStatus[]> = {
  Open: ['InProgress', 'Closed'],
  InProgress: ['WaitingOnCustomer', 'Resolved'],
  WaitingOnCustomer: ['InProgress', 'Resolved'],
  Resolved: ['InProgress', 'Closed'],
  Closed: [],
}

// Statuses that mean someone is working on the ticket: the API refuses them for an unassigned one.
const NEEDS_ASSIGNEE: readonly TicketStatus[] = ['InProgress', 'WaitingOnCustomer', 'Resolved']

/** The statuses a ticket can move to from this one, leaving out those that need an assignee when it has none. */
export function nextStatuses(status: TicketStatus, assigned: boolean): TicketStatus[] {
  return NEXT_STATUSES[status].filter((next) => assigned || !NEEDS_ASSIGNEE.includes(next))
}

export const TICKET_PRIORITIES = ['Low', 'Medium', 'High', 'Urgent'] as const

export type TicketPriority = (typeof TICKET_PRIORITIES)[number]

export const TICKET_PRIORITY_LABELS: Record<TicketPriority, string> = {
  Low: 'Low',
  Medium: 'Medium',
  High: 'High',
  Urgent: 'Urgent',
}

// A newer API may send a value this build does not know; these let a screen show it as text instead of failing.
export function isTicketStatus(value: string): value is TicketStatus {
  return (TICKET_STATUSES as readonly string[]).includes(value)
}

export function isTicketPriority(value: string): value is TicketPriority {
  return (TICKET_PRIORITIES as readonly string[]).includes(value)
}
