import { describe, expect, it } from 'vitest'
import { showingCount, showingRange, ticketCount } from './summary'

// The wording is written out here only. The sentences below take the number of tickets from ticketCount, so a
// change of plural dies in the ticketCount tests alone.
describe('ticketCount', () => {
  it('writes one ticket in the singular', () => {
    expect(ticketCount(1)).toBe('1 ticket')
  })

  it('writes any other number in the plural', () => {
    for (const count of [0, 2, 26]) {
      expect({ count, words: ticketCount(count) }).toEqual({ count, words: `${count} tickets` })
    }
  })
})

describe('showingCount', () => {
  it('says how many of the matching tickets are shown', () => {
    expect(showingCount(20, 29)).toBe(`Showing 20 of ${ticketCount(29)}`)
  })
})

describe('showingRange', () => {
  it('gives the first and the last ticket of the page', () => {
    expect(showingRange(21, 26, 26)).toBe(`Showing 21–26 of ${ticketCount(26)}`)
  })

  it('names a page of one ticket by its position alone', () => {
    expect(showingRange(21, 21, 21)).toBe(`Showing 21 of ${ticketCount(21)}`)
  })
})
