import { isTicketStatus, TICKET_STATUS_LABELS } from './ticket'
import type { TicketHistoryEntry } from './tickets/types'

// The field names the API records (AuditFields in Helpdesk.Domain).
const STATUS_FIELD = 'Status'
const ASSIGNEE_FIELD = 'AssignedToId'

// A status this build does not know is shown as the API sent it.
function statusLabel(value: string | null): string {
  const status = value ?? ''
  return isTicketStatus(status) ? TICKET_STATUS_LABELS[status] : status
}

// The API sends null for an id that matches no user.
function userName(name: string | null): string {
  return name ?? 'an unknown user'
}

/** One history entry in words, starting with who made the change. */
export function describeHistoryEntry(entry: TicketHistoryEntry): string {
  const who = entry.changedByName
  if (entry.field === STATUS_FIELD) {
    // The API records a ticket's creation as its first status.
    if (entry.oldValue === null) {
      return `${who} created the ticket.`
    }
    return `${who} changed the status from ${statusLabel(entry.oldValue)} to ${statusLabel(entry.newValue)}.`
  }
  if (entry.field === ASSIGNEE_FIELD) {
    if (entry.oldValue === null) {
      return `${who} assigned the ticket to ${userName(entry.newValueName)}.`
    }
    return `${who} reassigned the ticket from ${userName(entry.oldValueName)} to ${userName(entry.newValueName)}.`
  }
  return `${who} changed ${entry.field}.`
}
