import { expect, test } from '@playwright/test'
import { baseUrl } from '../src/baseUrl.ts'
import { allowOnlyTheApp, assertOnlyTheApp } from '../src/test.ts'

// Plain Playwright test on purpose: it installs the guard on a context of its own, so it can look at what the guard
// stopped instead of failing at the end like every other test would.
test('the browser reaches the app but no other origin', async ({ browser }) => {
  const context = await browser.newContext()
  const blocked = await allowOnlyTheApp(context)
  const page = await context.newPage()

  await page.goto(`${baseUrl}/login`)
  await expect(page.getByRole('heading', { level: 1, name: 'Sign in' })).toBeVisible()
  expect(blocked, 'origins stopped while loading the app').toEqual([])

  const fetched = await page.evaluate(() =>
    fetch('http://example.test/').then(
      () => 'reached',
      () => 'stopped',
    ),
  )
  await expect(page.goto('http://example.test/')).rejects.toThrow()

  expect(fetched, 'a fetch to another origin').toBe('stopped')
  expect([...new Set(blocked)], 'origins stopped').toEqual(['http://example.test'])
  expect(() => assertOnlyTheApp(blocked), 'the failure every other test would get').toThrow(
    'The browser tried to reach http://example.test; the tests may load only http://web:8080.',
  )
  await context.close()
})
