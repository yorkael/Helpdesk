import { Button } from '../ui/Button'
import type { TicketChange } from './useTicketChange'

/** What went wrong with a change, and a way to reload the ticket when the change was saved but not confirmed. */
export function ChangeFeedback({ change }: { change: Omit<TicketChange<unknown>, 'submit'> }) {
  if (!change.message) return null
  return (
    <div className="flex flex-col items-start gap-2">
      <p role="alert" className="text-sm font-medium text-danger">
        {change.message}
      </p>
      {change.unconfirmed !== null && (
        <Button variant="secondary" loading={change.busy} loadingLabel="Reloading…" onClick={() => void change.retryReload()}>
          Reload ticket
        </Button>
      )}
    </div>
  )
}
