import { afterAll } from 'vitest'

// Puck's canvas sets a 500ms loader timer on mount and never clears it. If it
// fires after happy-dom is torn down, React throws "window is not defined" and
// the run fails with every test passing. Let it fire while the window exists.
// Timers with equal delays fire in order, so this wait ends after Puck's.
const PUCK_LOADER_DELAY = 500

if (typeof window !== 'undefined') {
  const wait = globalThis.setTimeout
  afterAll(async () => {
    await new Promise((resolve) => wait(resolve, PUCK_LOADER_DELAY))
  })
}
