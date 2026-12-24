import { describe, expect, it } from 'vitest'
import indexHtml from '../index.html?raw'

const page = () => new DOMParser().parseFromString(indexHtml, 'text/html')

// The Content Security Policy of the deployed app allows no inline styles or scripts, so the page shell has none.
describe('index.html', () => {
  it('says the app is loading until its first render replaces the text', () => {
    expect(page().getElementById('root')?.textContent).toBe('Loading Helpdesk…')
  })

  it('has no style attributes', () => {
    expect([...page().querySelectorAll('[style]')].map((element) => element.outerHTML)).toEqual([])
  })

  it('has no style blocks', () => {
    expect([...page().querySelectorAll('style')].map((element) => element.outerHTML)).toEqual([])
  })

  it('loads every script from a file', () => {
    expect([...page().querySelectorAll('script:not([src])')].map((element) => element.outerHTML)).toEqual([])
  })

  it('has no inline event handlers', () => {
    const handlers = [...page().querySelectorAll('*')].flatMap((element) =>
      element.getAttributeNames().filter((name) => name.startsWith('on')).map((name) => `${element.tagName.toLowerCase()} ${name}`),
    )

    expect(handlers).toEqual([])
  })
})
