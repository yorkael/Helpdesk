/** The interface is in English, so its dates are too, whatever the browser's language. */
const INTERFACE_LOCALE = 'en-US'

/**
 * A date in the given language and time zone. Both are parameters only so tests can fix them: the app passes its
 * own language and no time zone, which gives the browser's.
 */
export function createDateFormat(locale?: string, timeZone?: string): (iso: string) => string {
  const format = new Intl.DateTimeFormat(locale, { dateStyle: 'medium', timeZone })
  return (iso) => format.format(new Date(iso))
}

export const formatDate = createDateFormat(INTERFACE_LOCALE)

/** A date and its time of day, with the same parameters as createDateFormat. */
export function createDateTimeFormat(locale?: string, timeZone?: string): (iso: string) => string {
  const format = new Intl.DateTimeFormat(locale, { dateStyle: 'medium', timeStyle: 'short', timeZone })
  return (iso) => format.format(new Date(iso))
}

export const formatDateTime = createDateTimeFormat(INTERFACE_LOCALE)
