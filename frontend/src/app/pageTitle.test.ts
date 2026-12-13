import { describe, expect, it } from 'vitest'
import { pageTitle } from './pageTitle'

describe('pageTitle', () => {
  it("names the page before the app's name", () => {
    expect(pageTitle([{ handle: undefined }, { handle: { title: 'Tickets' } }])).toBe('Tickets - Helpdesk')
  })

  it("takes the title of the deepest route that has one", () => {
    expect(pageTitle([{ handle: { title: 'Outer' } }, { handle: { title: 'Inner' } }, { handle: undefined }])).toBe(pageTitle([{ handle: { title: 'Inner' } }]))
  })

  it("falls back to the app's name when no route has a title", () => {
    expect(pageTitle([{ handle: undefined }, { handle: { other: 'value' } }])).toBe('Helpdesk')
  })
})
