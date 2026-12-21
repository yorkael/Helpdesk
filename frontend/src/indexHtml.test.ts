import { describe, expect, it } from 'vitest'
import indexHtml from '../index.html?raw'

describe('index.html', () => {
  it('says the app is loading until its first render replaces the text', () => {
    const page = new DOMParser().parseFromString(indexHtml, 'text/html')

    expect(page.getElementById('root')?.textContent).toBe('Loading Helpdesk…')
  })
})
