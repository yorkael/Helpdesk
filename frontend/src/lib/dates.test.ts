import { afterEach, describe, expect, it, vi } from 'vitest'
import { createDateFormat, createDateTimeFormat } from './dates'

// Late on the 16th in UTC: already the 17th in Tokyo, still the 16th in the Americas.
const LATE_ON_THE_16TH = '2026-11-16T23:30:00Z'

describe('createDateFormat', () => {
  it('writes a date in the language and time zone it is given', () => {
    expect(createDateFormat('en-US', 'UTC')('2026-11-16T22:00:54.037244+00:00')).toBe('Nov 16, 2026')
  })

  it('places an instant on its day in the time zone it is given', () => {
    const inTokyo = createDateFormat('en-US', 'Asia/Tokyo')

    // Compared with other instants, not with a literal, so the date style plays no part here.
    expect({
      sameDayAsThe17th: inTokyo(LATE_ON_THE_16TH) === inTokyo('2026-11-17T12:00:00Z'),
      sameDayAsThe16th: inTokyo(LATE_ON_THE_16TH) === inTokyo('2026-11-16T12:00:00Z'),
    }).toEqual({ sameDayAsThe17th: true, sameDayAsThe16th: false })
  })
})

// A browser that is neither in English nor in UTC, wherever the tests run: what Intl uses when it is given no
// language or no time zone. LATE_ON_THE_16TH is already the 17th there, but still the 16th in UTC.
const BROWSER = { locale: 'de-DE', timeZone: 'Asia/Tokyo' }

class BrowserDateTimeFormat extends Intl.DateTimeFormat {
  constructor(locale?: Intl.LocalesArgument, options?: Intl.DateTimeFormatOptions) {
    super(locale ?? BROWSER.locale, { ...options, timeZone: options?.timeZone ?? BROWSER.timeZone })
  }
}

async function datesInTheBrowser() {
  vi.stubGlobal('Intl', { DateTimeFormat: BrowserDateTimeFormat })
  vi.resetModules()
  return import('./dates')
}

afterEach(() => {
  vi.unstubAllGlobals()
  vi.resetModules()
})

describe('formatDate', () => {
  it("writes in English, in the browser's time zone, whatever the browser's language", async () => {
    const dates = await datesInTheBrowser()

    expect({
      browser: new Intl.DateTimeFormat().resolvedOptions().locale,
      date: dates.formatDate(LATE_ON_THE_16TH),
    }).toEqual({
      browser: BROWSER.locale,
      date: dates.createDateFormat('en-US', BROWSER.timeZone)(LATE_ON_THE_16TH),
    })
  })
})

describe('createDateTimeFormat', () => {
  it('writes a date and its time of day in the language and time zone it is given', () => {
    expect(createDateTimeFormat('en-US', 'UTC')('2026-11-16T22:00:54.037244+00:00')).toBe('Nov 16, 2026, 10:00 PM')
  })
})

describe('formatDateTime', () => {
  it("writes in English, in the browser's time zone, whatever the browser's language", async () => {
    const dates = await datesInTheBrowser()

    expect({
      browser: new Intl.DateTimeFormat().resolvedOptions().locale,
      date: dates.formatDateTime(LATE_ON_THE_16TH),
    }).toEqual({
      browser: BROWSER.locale,
      date: dates.createDateTimeFormat('en-US', BROWSER.timeZone)(LATE_ON_THE_16TH),
    })
  })
})
