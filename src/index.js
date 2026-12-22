import { App } from './app.js'
import { CHECKS } from './checks.js'
import { movingGuide, envExample } from './guide.js'

export { App, UsageError } from './app.js'

/** @typedef {import('./checks.js').Finding} Finding @typedef {import('./checks.js').Options} Options */

/** Looks at the app without changing it. @param {string} root @param {Partial<Options>} [options] */
export function inspect(root, options = {}) {
  const app = new App(root)
  const all = withDefaults(options)
  const findings = CHECKS.map((check) => check(app, all)).filter((f) => f !== null)
  return { app, findings, options: all }
}

/** Applies every fix, writes MOVING.md and .env.example, and says what changed.
 * @param {string} root @param {Partial<Options>} [options] */
export async function moveOut(root, options = {}) {
  const result = inspect(root, options)
  const { app, findings } = result
  for (const finding of findings) await finding.fix?.()
  if (!app.exists('.env.example')) {
    const example = envExample(app, result.options)
    if (example) app.edit('.env.example', example)
  }
  app.edit('MOVING.md', movingGuide(app, findings, result.options))
  return { ...result, changes: app.write() }
}

/** @param {Partial<Options>} options @returns {Options} */
function withDefaults(options) {
  return { ai: options.ai ?? 'openrouter', host: options.host ?? 'vercel', liveUrl: options.liveUrl ?? null }
}
