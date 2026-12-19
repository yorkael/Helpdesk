import { test as base, type BrowserContext } from '@playwright/test'
import { baseUrl } from './baseUrl.ts'

const appOrigin = new URL(baseUrl).origin

/**
 * Aborts every request of the context to an origin other than the app's, before it leaves the browser, and returns
 * the list the stopped origins are added to. Chromium runs without its sandbox (see playwright.config.ts), so the
 * browser must never load anything but this app.
 */
export async function allowOnlyTheApp(context: BrowserContext): Promise<string[]> {
  const blocked: string[] = []
  await context.route('**/*', (route) => {
    const origin = new URL(route.request().url()).origin
    if (origin === appOrigin) {
      return route.continue()
    }
    blocked.push(origin)
    return route.abort('blockedbyclient')
  })
  return blocked
}

/** Fails with the origins the browser tried to reach, if any. */
export function assertOnlyTheApp(blocked: readonly string[]): void {
  if (blocked.length > 0) {
    const origins = [...new Set(blocked)].join(', ')
    throw new Error(`The browser tried to reach ${origins}; the tests may load only ${appOrigin}.`)
  }
}

/** Playwright's test, with every browser context limited to the app's origin. Every test file imports this one. */
export const test = base.extend({
  context: async ({ context }, use) => {
    const blocked = await allowOnlyTheApp(context)
    await use(context)
    assertOnlyTheApp(blocked)
  },
})

export { expect } from '@playwright/test'
