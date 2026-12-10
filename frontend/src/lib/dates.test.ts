import { describe, expect, it } from 'vitest'
import { createDateFormat, createDateTimeFormat, formatDate, formatDateTime } from './dates'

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

describe('formatDate', () => {
  it("uses the browser's language and time zone", () => {
    const { locale, timeZone } = new Intl.DateTimeFormat().resolvedOptions()

    expect(formatDate(LATE_ON_THE_16TH)).toBe(createDateFormat(locale, timeZone)(LATE_ON_THE_16TH))
  })
})

describe('createDateTimeFormat', () => {
  it('writes a date and its time of day in the language and time zone it is given', () => {
    expect(createDateTimeFormat('en-US', 'UTC')('2026-11-16T22:00:54.037244+00:00')).toBe('Nov 16, 2026, 10:00 PM')
  })
})

describe('formatDateTime', () => {
  it("uses the browser's language and time zone", () => {
    const { locale, timeZone } = new Intl.DateTimeFormat().resolvedOptions()

    expect(formatDateTime(LATE_ON_THE_16TH)).toBe(createDateTimeFormat(locale, timeZone)(LATE_ON_THE_16TH))
  })
})
