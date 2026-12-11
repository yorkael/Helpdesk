import { vi } from 'vitest'
import type { EmptyState as RealEmptyState } from '../ui/EmptyState'

// Stands in for EmptyState in a page's tests: what the page asks of it (the texts, the action, whether it is an
// alert) is the page's, and how EmptyState shows that is EmptyState.test's. It keeps the heading, the description
// and the action, so the page is still found the way a user finds it.
//   vi.mock('../ui/EmptyState', () => import('../test/emptyStateDouble'))
export const EmptyState = vi.fn<typeof RealEmptyState>(({ title, description, action, headingLevel = 2 }) => {
  const Heading = headingLevel === 3 ? 'h3' : 'h2'
  return (
    <div>
      <Heading>{title}</Heading>
      {description && <p>{description}</p>}
      {action}
    </div>
  )
})
