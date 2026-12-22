// Writes MOVING.md: only the steps this app needs, in the order to do them.
import { count, database, environment, unique } from './checks.js'

/** @typedef {import('./app.js').App} App @typedef {import('./checks.js').Finding} Finding @typedef {import('./checks.js').Options} Options */

const HOSTS = {
  vercel: { name: 'Vercel', env: 'Project settings, Environment Variables' },
  netlify: { name: 'Netlify', env: 'Site configuration, Environment variables' },
  cloudflare: { name: 'Cloudflare', env: 'Settings, Variables and secrets' },
  other: { name: 'your host', env: "your host's settings" },
}

/** @param {App} app @param {Finding[]} findings @param {Options} options */
export function movingGuide(app, findings, options) {
  const host = HOSTS[options.host]
  const env = environment(app, options)
  const db = database(app)
  /** @type {string[]} */
  const out = []
  const section = (/** @type {string} */ title, /** @type {string[]} */ steps, intro = '') => {
    if (steps.length) out.push(`## ${out.filter((l) => l.startsWith('## ')).length + 1}. ${title}`, '', ...(intro ? [intro, ''] : []), ...steps.map((s) => `- [ ] ${s}`), '')
  }

  out.push(`# Moving ${app.pkg.name ?? 'this app'} out of Lovable`, '')
  out.push('Written by [moveout](https://github.com/waji200/moveout) from your code. It lists what is left to do by hand. Tick the boxes as you go, and keep the Lovable project until everything here is done.', '')

  const fixed = findings.filter((f) => f.fixed)
  if (fixed.length) out.push('Already done in the code:', '', ...fixed.map((f) => `- ${f.fixed}`), '')

  section('Before you start', [
    'Connect the project to GitHub in Lovable, so you have the full code and its history.',
    'Run `npm install`, then `npm run dev`, and click through the app on your own computer.',
    ...(db ? ['Export the data in Lovable: More, Database, Manage, Settings, Export data. It allows one export a day.'] : []),
  ])

  const todo = findings.filter((f) => f.todo?.length)
  for (const finding of todo) {
    section(finding.title, finding.todo ?? [], `${finding.breaks}${where(finding)}`)
  }

  if (db) {
    const pinned = app.projectRef ? app.find(new RegExp(app.projectRef), (f) => /\.(?:[cm]?[jt]sx?|sql|toml|html)$/.test(f)).map((h) => `\`${h.file}:${h.line}\``) : []
    section('Move the database', [
      'Create a project on supabase.com, in the region closest to your users.',
      'Connect the code to it: `npx supabase login`, then `npx supabase link --project-ref <new project id>`.',
      `Create the tables and access rules from your ${count(db.migrations, 'migration file')}: \`npx supabase db push\``,
      ...(db.extensions.length ? [`Check that these extensions are on: ${code(db.extensions)}`] : []),
      'Restore the exported data with `pg_restore`. User accounts and passwords are part of the export. Everyone has to sign in again once.',
      db.buckets.length
        ? `Copy the files in your storage buckets (${code(db.buckets)}). The export leaves them out.`
        : 'If the app stores uploaded files, copy those too. The export leaves them out.',
      ...(db.functions.length ? [`Deploy your ${count(db.functions.length, 'Edge Function')}: \`npx supabase functions deploy\` (${code(db.functions)})`] : []),
      ...(pinned.length ? [`Replace the old project id \`${app.projectRef}\` in ${unique(pinned).slice(0, 8).join(', ')}`] : []),
    ], 'Skip this part if the app already uses your own Supabase project.')
  }

  section('Set the environment variables', [
    ...(env.browser.length ? [`On ${host.name} (${host.env}): ${code(env.browser)}. They are built into the site, so deploy again after changing one.`] : []),
    ...(env.server.length ? [`On ${host.name}, for the server only: ${code(env.server)}`] : []),
    ...(env.secrets.length ? [`In Supabase, for Edge Functions: \`npx supabase secrets set ${env.secrets.map((s) => `${s}=...`).join(' ')}\``] : []),
  ])

  section('Go live', [
    `Import the GitHub repository on ${host.name}. Build command: \`npm run build\`.${app.stack === 'vite' ? ' Output folder: `dist`.' : ''}`,
    'Test on the temporary address first: open an inner page and refresh it, sign up, sign in, upload a file, and try every form.',
    'Disconnect your domain in Lovable, then add it on the new host.',
    'Unpublish the old site, so that search engines and customers only find the new one.',
  ])
  return out.join('\n')
}

/** @param {App} app @param {Options} options */
export function envExample(app, options) {
  const env = environment(app, options)
  const names = [...env.browser, ...env.server]
  if (names.length + env.secrets.length === 0) return null
  const lines = names.map((n) => `${n}=`)
  if (env.secrets.length) lines.push('', '# Edge Functions read these. Set them with: npx supabase secrets set NAME=value', ...env.secrets.map((n) => `# ${n}=`))
  return lines.join('\n').trimStart() + '\n'
}

/** @param {Finding} finding */
function where({ hits }) {
  const places = unique(hits.map((h) => `\`${h.file}:${h.line}\``))
  if (places.length === 0) return ''
  return ` Found in ${places.slice(0, 5).join(', ')}${places.length > 5 ? ` and ${places.length - 5} more` : ''}.`
}

/** @param {string[]} names */
const code = (names) => names.map((n) => `\`${n}\``).join(', ')
