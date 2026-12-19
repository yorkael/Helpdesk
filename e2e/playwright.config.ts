import { defineConfig, devices } from '@playwright/test'
import { baseUrl } from './src/baseUrl.ts'

// Runs only inside the e2e service of docker-compose.e2e.yml (through run.ps1), on the compose network. Reports and
// traces go to /out, a folder outside the repository: a trace keeps what was typed, the password included.
// session-refresh.spec.ts needs 1-minute access tokens, so run.ps1 gives it a stack of its own ("refresh"); every
// other file runs on the main stack.
const refreshStack = process.env.E2E_STACK === 'refresh'
const refreshSpec = 'session-refresh.spec.ts'

export default defineConfig({
  testDir: './tests',
  ...(refreshStack ? { testMatch: refreshSpec } : { testIgnore: refreshSpec }),
  outputDir: '/out/test-results',
  // One worker, in order: the stack is shared, and each test file makes its own data.
  workers: 1,
  fullyParallel: false,
  retries: 0,
  forbidOnly: true,
  reporter: [['list'], ['html', { outputFolder: '/out/report', open: 'never' }]],
  use: {
    baseURL: baseUrl,
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
  },
  projects: [
    {
      name: 'chromium',
      // Chromium runs without its own sandbox: Docker's default seccomp profile blocks the user namespaces the sandbox
      // needs, so it cannot start. That is acceptable only because the browser loads nothing but this app
      // (src/test.ts aborts any other origin), inside a container that runs as a non-root user, publishes no port
      // and gets no added capabilities.
      use: { ...devices['Desktop Chrome'], launchOptions: { chromiumSandbox: false } },
    },
  ],
})
