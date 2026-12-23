/**
 * The demo accounts' password, or undefined when the variable is missing or blank. Surrounding spaces are dropped,
 * so the backend's Demo__Password must not have any either.
 */
export function demoPasswordFrom(env: Pick<ImportMetaEnv, 'VITE_DEMO_PASSWORD'>): string | undefined {
  const value = env.VITE_DEMO_PASSWORD?.trim()
  return value ? value : undefined
}

// The only read of VITE_DEMO_PASSWORD. Vite writes its value into the bundle at build time: a build without the
// variable has no password in it, and the sign-in page shows no demo accounts.
export const demoPassword = demoPasswordFrom(import.meta.env)
