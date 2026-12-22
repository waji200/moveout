#!/usr/bin/env node
import fs from 'node:fs'
import path from 'node:path'
import { parseArgs } from 'node:util'
import { AI_PROVIDERS } from '../src/checks.js'
import { UsageError, inspect, moveOut } from '../src/index.js'
import { renderChanges, renderInspection } from '../src/report.js'

const HELP = `
  moveout [folder]          list what ties the app to Lovable. Changes nothing.
  moveout [folder] --fix    fix what can be fixed and write MOVING.md

  --from <url>              copy your uploaded files from the live Lovable site
  --host <name>             vercel (default), netlify, cloudflare or other
  --ai <name>               openrouter (default) or vercel, for AI features
  --force                   run --fix even with uncommitted changes
  --check                   exit with 1 if anything still depends on Lovable
  --json                    print the findings as JSON
  --help, --version
`

try {
  process.exitCode = await main()
} catch (error) {
  const known = error instanceof UsageError || /** @type {any} */ (error)?.code?.startsWith?.('ERR_PARSE_ARGS')
  if (!known) throw error
  console.error(`\n  ${/** @type {Error} */ (error).message}\n`)
  process.exitCode = 2
}

async function main() {
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: {
      fix: { type: 'boolean', default: false },
      from: { type: 'string' },
      host: { type: 'string', default: 'vercel' },
      ai: { type: 'string', default: 'openrouter' },
      force: { type: 'boolean', default: false },
      check: { type: 'boolean', default: false },
      json: { type: 'boolean', default: false },
      help: { type: 'boolean', short: 'h', default: false },
      version: { type: 'boolean', short: 'v', default: false },
    },
  })
  if (values.help) return print(HELP)
  if (values.version) return print(JSON.parse(fs.readFileSync(path.join(import.meta.dirname, '../package.json'), 'utf8')).version)

  const root = positionals[0] ?? '.'
  const options = { host: oneOf('--host', values.host, ['vercel', 'netlify', 'cloudflare', 'other']), ai: oneOf('--ai', values.ai, Object.keys(AI_PROVIDERS)), liveUrl: siteUrl(values.from) }
  const color = process.env.NO_COLOR ? false : Boolean(process.env.FORCE_COLOR) || (process.stdout.isTTY ?? false)
  const width = Math.min(process.stdout.columns ?? 88, 100)

  if (!values.fix) {
    if (values.from) throw new UsageError('--from only works together with --fix.')
    const result = inspect(root, /** @type {any} */ (options))
    print(values.json ? JSON.stringify(result.findings.map(({ id, level, title, breaks, hits, todo }) => ({ id, level, title, breaks, places: hits.map((h) => `${h.file}:${h.line}`), todo: todo ?? [] })), null, 2) : renderInspection(result, { color, width }))
    return values.check && result.findings.some((f) => f.level === 'breaks') ? 1 : 0
  }

  const clean = inspect(root).app.isClean()
  if (clean !== true && !values.force) {
    throw new UsageError(clean === null ? 'This folder is not in git, so the edits could not be undone. Run git init and commit first, or add --force.' : 'You have uncommitted changes. Commit them first, so that you can see and undo the edits, or add --force.')
  }
  print(renderChanges(await moveOut(root, /** @type {any} */ (options)), { color, undoable: clean === true }))
  return 0
}

/** @param {string} flag @param {string} value @param {string[]} allowed */
function oneOf(flag, value, allowed) {
  if (!allowed.includes(value)) throw new UsageError(`${flag} can be ${allowed.join(', ')}.`)
  return value
}

/** @param {string | undefined} value */
function siteUrl(value) {
  if (!value) return null
  try {
    return new URL(/^https?:\/\//.test(value) ? value : `https://${value}`).origin
  } catch {
    throw new UsageError(`${value} is not a web address.`)
  }
}

/** @param {string} text */
function print(text) {
  console.log(text)
  return 0
}
