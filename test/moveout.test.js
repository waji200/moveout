import assert from 'node:assert/strict'
import { execFileSync, spawnSync } from 'node:child_process'
import fs from 'node:fs'
import http from 'node:http'
import os from 'node:os'
import path from 'node:path'
import test from 'node:test'
import { inspect, moveOut } from '../src/index.js'
import { removePlugins } from '../src/vite-config.js'

const BAKERY = path.join(import.meta.dirname, 'fixtures/corner-bakery')
const CLI = path.join(import.meta.dirname, '../bin/moveout.js')

function folder(t, files = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'moveout-'))
  t.after(() => fs.rmSync(dir, { recursive: true }))
  for (const [name, text] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(dir, name)), { recursive: true })
    fs.writeFileSync(path.join(dir, name), text)
  }
  return dir
}
function bakery(t) {
  const dir = folder(t)
  fs.cpSync(BAKERY, dir, { recursive: true })
  return dir
}
const read = (dir, file) => fs.readFileSync(path.join(dir, file), 'utf8')
const ids = (dir, options) => inspect(dir, options).findings.map((f) => f.id)

/** A stand-in for the live Lovable site. Unknown paths get index.html, like a real one. */
async function liveSite(t, files) {
  const server = http.createServer((req, res) => {
    const body = files[decodeURI(req.url)]
    res.setHeader('content-type', body ? 'image/jpeg' : 'text/html')
    res.end(body ?? '<!doctype html>')
  })
  await new Promise((done) => server.listen(0, done))
  t.after(() => server.close())
  return `http://localhost:${server.address().port}`
}

test('finds every tie in a typical app and changes nothing', () => {
  const before = fs.readdirSync(BAKERY)
  assert.deepEqual(ids(BAKERY), ['assets', 'ai', 'sign-in', 'hosting', 'cron', 'addresses', 'editor', 'branding'])
  assert.deepEqual(fs.readdirSync(BAKERY), before)
})

test('--fix leaves only the parts that need the owner', async (t) => {
  const dir = bakery(t)
  const site = await liveSite(t, {
    '/__l5e/assets-v1/3f0c6f0a-51f7-4a52-9d3c-0f6f6f9f1a11/storefront.jpg': 'one',
    '/__l5e/assets-v1/9b7a1c2d-0e4f-4c1b-8d55-7a9e2f3b4c5d/sourdough loaf.jpg': 'two',
  })
  await moveOut(dir, { liveUrl: site })
  assert.deepEqual(ids(dir), ['cron', 'addresses', 'branding'])
  assert.equal(read(dir, 'public/__l5e/assets-v1/9b7a1c2d-0e4f-4c1b-8d55-7a9e2f3b4c5d/sourdough loaf.jpg'), 'two')
  assert.match(read(dir, 'supabase/functions/ask-baker/index.ts'), /openrouter\.ai\/api\/v1\/chat\/completions/)
  assert.doesNotMatch(read(dir, 'supabase/functions/ask-baker/index.ts'), /LOVABLE_API_KEY/)
  assert.doesNotMatch(read(dir, 'package.json'), /lovable/)
  assert.doesNotMatch(read(dir, 'vite.config.ts'), /componentTagger/)
  assert.doesNotMatch(read(dir, 'index.html'), /gpteng|lovable\.dev/)
  assert.match(read(dir, 'src/integrations/lovable/index.ts'), /supabase\.auth\.signInWithOAuth/)
})

test('running --fix twice changes nothing the second time', async (t) => {
  const dir = bakery(t)
  await moveOut(dir)
  const { changes } = await moveOut(dir)
  assert.deepEqual(changes.map((c) => c.file), ['MOVING.md'])
})

test('a page that comes back instead of a picture is not saved', async (t) => {
  const dir = bakery(t)
  const { findings } = await moveOut(dir, { liveUrl: await liveSite(t, {}) })
  assert.equal(fs.existsSync(path.join(dir, 'public/__l5e')), false)
  assert.match(findings[0].todo.join(), /could not be downloaded/)
  assert.match(read(dir, 'MOVING.md'), /storefront\.jpg/)
})

test('MOVING.md names the real buckets, functions, secrets and jobs', async (t) => {
  const dir = bakery(t)
  await moveOut(dir)
  const guide = read(dir, 'MOVING.md')
  for (const name of ['cake-photos', 'ask-baker', 'order-email', 'daily-order-email', 'pg_cron', 'OPENROUTER_API_KEY', 'RESEND_API_KEY', '20260702101500_cron.sql:4']) {
    assert.ok(guide.includes(name), `${name} is missing`)
  }
  assert.match(read(dir, '.env.example'), /^VITE_SUPABASE_URL=$/m)
  assert.doesNotMatch(read(dir, '.env.example'), /sb_publishable/)
})

test('the key stays where emails use it, and custom headers become a bearer token', async (t) => {
  const dir = folder(t, {
    'package.json': '{"name":"x"}',
    'src/ai.ts': "const key = process.env.LOVABLE_API_KEY\nexport const p = { baseURL: 'https://ai.gateway.lovable.dev/v1', headers: { 'Lovable-API-Key': key, 'x-a': '1' } }",
    'supabase/functions/mail/index.ts': "import { sendLovableEmail } from 'npm:@lovable.dev/email-js'\nconst k = Deno.env.get('LOVABLE_API_KEY')",
  })
  await moveOut(dir, { ai: 'vercel' })
  assert.match(read(dir, 'src/ai.ts'), /process\.env\.AI_GATEWAY_API_KEY/)
  assert.match(read(dir, 'src/ai.ts'), /Authorization: `Bearer \$\{key\}`, 'x-a'/)
  assert.match(read(dir, 'supabase/functions/mail/index.ts'), /LOVABLE_API_KEY/)
  assert.ok(ids(dir).includes('emails'))
})

test('TanStack Start apps get a newer build config and lose the wrong rewrite', async (t) => {
  const dir = folder(t, {
    'package.json': '{"name":"x","dependencies":{"@tanstack/react-start":"^1.130.0"},"devDependencies":{"@lovable.dev/vite-tanstack-config":"^2.3.1"}}',
    'vercel.json': '{"rewrites":[{"source":"/(.*)","destination":"/index.html"}]}',
  })
  await moveOut(dir)
  assert.match(read(dir, 'package.json'), /"\^2\.6\.2"/)
  assert.equal(fs.existsSync(path.join(dir, 'vercel.json')), false)
  assert.deepEqual(ids(dir), [])
})

test('Netlify gets a _redirects file and existing rules stay', async (t) => {
  const dir = folder(t, { 'package.json': '{"name":"x"}', 'public/_redirects': '/old /new 301\n' })
  await moveOut(dir, { host: 'netlify' })
  assert.equal(read(dir, 'public/_redirects'), '/old /new 301\n/* /index.html 200\n')
})

test('secret keys behind VITE_ are reported, public ones are not', (t) => {
  const dir = folder(t, {
    'package.json': '{"name":"x"}',
    'src/a.ts': 'import.meta.env.VITE_OPENAI_API_KEY; import.meta.env.VITE_STRIPE_PUBLISHABLE_KEY; import.meta.env.VITE_SUPABASE_ANON_KEY',
  })
  const finding = inspect(dir).findings.find((f) => f.id === 'secrets')
  assert.deepEqual(finding.hits.map((h) => h.match), ['VITE_OPENAI_API_KEY'])
})

test('plugins are cut cleanly out of any vite config', () => {
  const cut = (list) => removePlugins(`import { componentTagger } from "lovable-tagger";\nexport default { plugins: ${list} };\n`, (s) => s === 'lovable-tagger')
  assert.equal(cut('[react(), componentTagger()]'), 'export default { plugins: [react()] };\n')
  assert.equal(cut('[componentTagger(), react()]'), 'export default { plugins: [react()] };\n')
  assert.equal(cut('[componentTagger()]'), 'export default { plugins: [] };\n')
  assert.equal(cut('[\n  react(),\n  dev && componentTagger(),\n]'), 'export default { plugins: [\n  react()\n] };\n')
  assert.equal(cut('[react(), dev ? componentTagger() : null, pwa()]'), 'export default { plugins: [react(), pwa()] };\n')
  const untouched = 'export default { plugins: [react()] }'
  assert.equal(removePlugins(untouched, () => false), untouched)
})

test('--fix refuses to touch work that git could not bring back', (t) => {
  const dir = bakery(t)
  const run = (...args) => spawnSync(process.execPath, [CLI, dir, ...args], { encoding: 'utf8', env: { ...process.env, NO_COLOR: '1' } })
  const git = (...args) => execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@example.com', ...args], { cwd: dir, stdio: 'ignore' })
  assert.match(run('--fix').stderr, /not in git/)
  git('init')
  assert.match(run('--fix').stderr, /uncommitted changes/)
  git('add', '-A')
  git('commit', '-m', 'start')
  const done = run('--fix')
  assert.equal(done.status, 0, done.stderr)
  assert.match(done.stdout, /MOVING\.md/)
  assert.equal(run('--check').status, 1)
  assert.match(run('--host', 'mars').stderr, /--host can be/)
})
