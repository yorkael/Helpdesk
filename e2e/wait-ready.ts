// Waits until the API reports healthy and the web server serves the app, for at most 60 seconds, so the tests never
// start against a stack that is still coming up. Run by run.ps1 with Node alone.
import { baseUrl } from './src/baseUrl.ts'

const limitMs = 60_000
const checks = [
  { name: 'API /health', url: 'http://api:8080/health', ok: (body: string) => body.trim() === 'Healthy' },
  { name: 'web /', url: `${baseUrl}/`, ok: (body: string) => body.includes('id="root"') },
]

const started = Date.now()
const pending = new Set(checks)
const lastProblem = new Map<string, string>()

while (pending.size > 0 && Date.now() - started < limitMs) {
  for (const check of [...pending]) {
    try {
      const response = await fetch(check.url, { signal: AbortSignal.timeout(5_000) })
      const body = await response.text()
      if (response.status === 200 && check.ok(body)) {
        pending.delete(check)
        console.log(`${check.name} ready after ${((Date.now() - started) / 1000).toFixed(1)} s`)
      } else {
        lastProblem.set(check.name, `answered ${response.status}`)
      }
    } catch (error) {
      lastProblem.set(check.name, error instanceof Error ? error.message : String(error))
    }
  }
  if (pending.size > 0) {
    await new Promise((resolve) => setTimeout(resolve, 1_000))
  }
}

if (pending.size > 0) {
  const details = [...pending].map((check) => `${check.name} (${lastProblem.get(check.name) ?? 'no answer'})`)
  console.error(`The stack was not ready after ${limitMs / 1000} s: ${details.join(', ')}`)
  process.exit(1)
}
