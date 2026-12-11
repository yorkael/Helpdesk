/** A number of tickets in words: "1 ticket", "26 tickets". */
export function ticketCount(count: number): string {
  return count === 1 ? '1 ticket' : `${count} tickets`
}

/** How many of the matching tickets a list shows: "Showing 20 of 29 tickets". */
export function showingCount(shown: number, total: number): string {
  return `Showing ${shown} of ${ticketCount(total)}`
}

/** Which of the matching tickets a page shows, by position: "Showing 21–26 of 26 tickets", or one by itself. */
export function showingRange(first: number, last: number, total: number): string {
  const rows = first === last ? String(first) : `${first}–${last}`
  return `Showing ${rows} of ${ticketCount(total)}`
}
