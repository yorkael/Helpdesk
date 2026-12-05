/**
 * A date as the user's browser writes it. The language and time zone are parameters only so tests can fix them:
 * the app passes neither and gets the browser's own.
 */
export function createDateFormat(locale?: string, timeZone?: string): (iso: string) => string {
  const format = new Intl.DateTimeFormat(locale, { dateStyle: 'medium', timeZone })
  return (iso) => format.format(new Date(iso))
}

export const formatDate = createDateFormat()

/** A date and its time of day, with the same parameters as createDateFormat. */
export function createDateTimeFormat(locale?: string, timeZone?: string): (iso: string) => string {
  const format = new Intl.DateTimeFormat(locale, { dateStyle: 'medium', timeStyle: 'short', timeZone })
  return (iso) => format.format(new Date(iso))
}

export const formatDateTime = createDateTimeFormat()
