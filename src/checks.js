// Each check looks for one way an app depends on Lovable. A check can carry a
// fix; whatever has none ends up in MOVING.md for the owner.
import { isFunction, isMigration, isSource } from './app.js'
import { removePlugins } from './vite-config.js'

/**
 * @typedef {import('./app.js').App} App
 * @typedef {import('./app.js').Hit} Hit
 * @typedef {{ ai: keyof typeof AI_PROVIDERS, host: 'vercel' | 'netlify' | 'cloudflare' | 'other', liveUrl: string | null }} Options
 * @typedef {{
 *   id: string,
 *   title: string,          // what is tied to Lovable
 *   breaks: string,         // what happens if it is left as it is
 *   hits: Hit[],
 *   fixed?: string,         // what --fix does about it
 *   fix?: () => void | Promise<void>,
 *   todo?: string[],        // steps only the owner can do, as Markdown
 *   level: 'breaks' | 'cleanup',
 * }} Finding
 * @typedef {(app: App, options: Options) => Finding | null} Check
 */

export const AI_PROVIDERS = {
  openrouter: { name: 'OpenRouter', base: 'https://openrouter.ai/api/v1', key: 'OPENROUTER_API_KEY', keys: 'https://openrouter.ai/keys', models: 'https://openrouter.ai/models' },
  vercel: { name: 'Vercel AI Gateway', base: 'https://ai-gateway.vercel.sh/v1', key: 'AI_GATEWAY_API_KEY', keys: 'https://vercel.com/docs/ai-gateway', models: 'https://vercel.com/ai-gateway/models' },
}

const GATEWAY = /https:\/\/ai\.gateway\.lovable\.dev\/v1/
/** Helpers for Lovable's own editor. The built app does not need them. */
const EDITOR_PACKAGES = ['lovable-tagger', '@lovable.dev/vite-plugin-hmr-gate', '@lovable.dev/vite-plugin-dev-server-bridge']
/** Supabase puts these in every Edge Function for you. */
const BUILT_IN_SECRETS = /^(?:SUPABASE_|DENO_|SB_)/

/** @type {Check} */
const uploadedAssets = (app, { liveUrl }) => {
  const hits = app.find(/\/__l5e\/assets-v1\/[^\s"'`)\\<>?#]+/, (f) => isSource(f) || isMigration(f) || f.endsWith('.md'))
  const missing = unique(hits.map((h) => h.match)).filter((p) => !app.exists(`public${decodeURI(p)}`))
  if (missing.length === 0) return null
  /** @type {Finding} */
  const finding = {
    id: 'assets',
    title: `${count(missing.length, 'uploaded file')} only on Lovable's servers`,
    breaks: 'Images and videos you uploaded in the editor show as broken on any other host.',
    hits: hits.filter((h) => missing.includes(h.match)),
    level: 'breaks',
  }
  if (!liveUrl) {
    finding.todo = ['Run `moveout --fix --from https://your-app.lovable.app` while the Lovable site is still online. It copies the files into `public/` under the same path, so no code has to change.']
    return finding
  }
  finding.fixed = `Copied them from ${liveUrl} into public/. Their addresses stay the same`
  finding.fix = async () => {
    /** @type {string[]} */
    const failed = []
    for (const asset of missing) {
      const response = await fetch(new URL(asset, liveUrl)).catch(() => null)
      const type = response?.headers.get('content-type') ?? ''
      // A single-page host answers unknown paths with index.html and status 200.
      if (!response?.ok || (type.includes('text/html') && !asset.endsWith('.html'))) failed.push(asset)
      else app.edit(`public${decodeURI(asset)}`, Buffer.from(await response.arrayBuffer()))
    }
    if (failed.length) {
      finding.fixed = failed.length === missing.length ? undefined : `Copied ${missing.length - failed.length} of ${missing.length} files into public/`
      finding.todo = [`These could not be downloaded from ${liveUrl}. Save them by hand into \`public/\` under the same path:`, ...failed.map((f) => `\`${f}\``)]
    }
  }
  return finding
}

/** @type {Check} */
const aiGateway = (app, options) => {
  const hits = app.find(GATEWAY, (f) => isSource(f))
  const adapter = '@tanstack/ai-lovable' in app.deps
  if (hits.length === 0 && !adapter) return null
  const provider = AI_PROVIDERS[options.ai]
  const functions = unique(hits.map((h) => functionName(h.file))).filter(Boolean)
  const models = unique(app.find(/["'`]((?:google|openai|anthropic)\/[\w.:-]+)["'`]/, isSource).map((h) => h.match))
  /** @type {string[]} */
  const todo = []
  if (hits.length) {
    todo.push(`Get a key at ${provider.keys} and store it: \`npx supabase secrets set ${provider.key}=...\``)
    if (functions.length) todo.push(`Deploy the functions that use it: \`npx supabase functions deploy ${functions.join(' ')}\``)
  }
  if (models.length) todo.push(`Check that ${provider.name} offers the models you use (${models.map((m) => `\`${m}\``).join(', ')}): ${provider.models}`)
  if (adapter) todo.push('Replace `@tanstack/ai-lovable` with the TanStack AI adapter of your own provider. The rest of your TanStack AI code stays as it is.')
  return {
    id: 'ai',
    title: 'AI features go through the Lovable AI gateway',
    breaks: 'Chat, summaries and other AI features fail as soon as the app leaves Lovable, because LOVABLE_API_KEY only exists there.',
    hits: hits.length ? hits : app.find(/["']@tanstack\/ai-lovable["']/),
    level: 'breaks',
    todo,
    ...(hits.length && {
      fixed: `AI calls now go to ${provider.name}, which takes the same requests and model names`,
      fix: () => {
        for (const file of app.files.keys()) {
          const text = app.text(file)
          if (!text || !isSource(file) || !/LOVABLE_API_KEY|ai\.gateway\.lovable\.dev/.test(text)) continue
          // Emails and connectors use the same key for something else.
          const sharedKey = /@lovable\.dev\/|connector-gateway\.lovable\.dev/.test(text)
          let next = text.replace(new RegExp(GATEWAY, 'g'), provider.base)
          if (!sharedKey) {
            next = next
              .replace(/["']Lovable-API-Key["'](\s*:\s*)([^,}\n]+)/g, (_, colon, value) => `Authorization${colon}\`Bearer \${${value.trim()}}\``)
              .replace(/\bLOVABLE_API_KEY\b/g, provider.key)
          }
          app.edit(file, next)
        }
      },
    }),
  }
}

/** @type {Check} */
const signIn = (app) => {
  const hits = app.find(/["']@lovable\.dev\/cloud-auth-js["']/)
  if (hits.length === 0) return null
  const file = hits.find((h) => /createLovableAuth/.test(app.files.get(h.file) ?? ''))?.file
  const providers = unique(app.find(/signInWithOAuth\(\s*["'](\w+)["']/).map((h) => h.match))
  const names = providers.length ? providers.map(title).join(' and ') : 'Google or Apple'
  const wrapper = file && file.endsWith('integrations/lovable/index.ts')
  /** @type {Finding} */
  const finding = {
    id: 'sign-in',
    title: `${names} sign-in goes through Lovable's login service`,
    breaks: 'The sign-in button does nothing or shows an error on your own domain.',
    hits,
    level: 'breaks',
    todo: [
      `Create your own ${names} sign-in credentials and enter them in Supabase under Authentication, Sign In / Providers.`,
      'In Supabase under Authentication, URL Configuration, set your new domain as the Site URL and add it to the redirect URLs.',
    ],
  }
  if (providers.includes('lovable')) finding.todo?.push('"Continue with Lovable" has no equivalent elsewhere. Remove that button.')
  if (wrapper) {
    finding.fixed = `${file} now signs in with Supabase directly. The code that calls it stays the same`
    finding.fix = () => {
      const client = app.files.get(file)?.match(/from\s+["']([^"']*supabase\/client)["']/)?.[1] ?? '../supabase/client'
      app.edit(file, signInWrapper(client))
      dropPackages(app, ['@lovable.dev/cloud-auth-js'])
    }
  } else finding.todo?.unshift('Replace `createLovableAuth()` with `supabase.auth.signInWithOAuth({ provider, options: { redirectTo } })`.')
  return finding
}

/** @type {Check} */
const connectors = (app) => {
  const hits = app.find(/https:\/\/connector-gateway\.lovable\.dev(?:\/[\w-]+)?/)
  if (hits.length === 0) return null
  const services = unique(hits.map((h) => h.match.split('/')[3]).filter(Boolean))
  return {
    id: 'connectors',
    title: `App connectors${services.length ? ` (${services.join(', ')})` : ''} run through Lovable`,
    breaks: 'Calls to these services are refused outside Lovable.',
    hits,
    level: 'breaks',
    todo: ["Call each service's own API with your own key instead. The request paths after the service name are usually the same as in its API docs."],
  }
}

/** @type {Check} */
const emails = (app) => {
  const hits = app.find(/["']@lovable\.dev\/(?:email-js|webhooks-js)["']|npm:@lovable\.dev\/(?:email-js|webhooks-js)/)
  if (hits.length === 0) return null
  return {
    id: 'emails',
    title: 'Emails are sent by Lovable',
    breaks: 'Sign-up, password reset and other emails stop arriving.',
    hits,
    level: 'breaks',
    todo: [
      'Set up your own sender (for example Resend) and verify your domain there.',
      'In Supabase under Authentication, Emails, enter its SMTP details, so that sign-up and password reset emails work.',
      `Replace \`sendLovableEmail\` with that sender in: ${unique(hits.map((h) => `\`${h.file}\``)).join(', ')}`,
    ],
  }
}

/** @type {Check} */
const platformPackages = (app) => {
  const known = {
    '@lovable.dev/workflows-sdk': 'runs its workflows on Lovable. Move them to Supabase cron jobs and Edge Functions, or another job runner.',
    '@lovable.dev/lovable-auth-js': 'signs users in. Its `custom-oidc` setup works with any OpenID Connect provider; the `lovable-auth` and `lovable-sso` setups do not leave Lovable.',
    '@lovable.dev/mcp-js': "builds your app's MCP server. It works elsewhere, and reports usage to api.lovable.dev.",
  }
  const used = Object.entries(known).filter(([name]) => name in app.deps)
  if (used.length === 0) return null
  return {
    id: 'packages',
    title: `Uses ${used.map(([n]) => n).join(', ')}`,
    breaks: 'Parts of these packages only work on Lovable.',
    hits: app.find(new RegExp(`["'](${used.map(([n]) => n.replace(/[/.]/g, '\\$&')).join('|')})(?:/[^"']*)?["']`)),
    level: 'breaks',
    todo: used.map(([name, text]) => `\`${name}\` ${text}`),
  }
}

/** @type {Check} */
const hosting = (app, { host }) => {
  const config = app.files.get('vercel.json')
  const catchAll = /"destination"\s*:\s*"\/(?:index\.html)?"/.test(config ?? '')
  if (app.stack === 'tanstack') {
    const range = app.deps['@lovable.dev/vite-tanstack-config']
    const old = range && isOlder(range, [2, 6, 2])
    if (!old && !(catchAll && config)) return null
    return {
      id: 'hosting',
      title: old ? 'The build only targets Lovable\'s own host' : 'vercel.json sends every page to index.html',
      breaks: 'Every page answers 404 on Vercel or Netlify.',
      hits: old ? app.find(/@lovable\.dev\/vite-tanstack-config/, (f) => f === 'package.json') : app.find(/"destination"/, (f) => f === 'vercel.json'),
      level: 'breaks',
      fixed: old ? 'Raised @lovable.dev/vite-tanstack-config to ^2.6.2, which detects Vercel, Netlify and Cloudflare by itself' : 'Removed the rewrite. This app has a server, so it answers its own routes',
      fix: () => {
        if (old) editPackage(app, (pkg) => setVersion(pkg, '@lovable.dev/vite-tanstack-config', '^2.6.2'))
        if (catchAll && config) {
          const json = JSON.parse(config)
          delete json.rewrites
          delete json.routes
          app.edit('vercel.json', Object.keys(json).length ? toJson(json) : null)
        }
      },
    }
  }
  const files = { vercel: 'vercel.json', netlify: 'public/_redirects' }
  if (host !== 'vercel' && host !== 'netlify') return null
  const done = host === 'vercel' ? catchAll : /\/\*\s+\/index\.html/.test(app.files.get('public/_redirects') ?? app.files.get('netlify.toml') ?? '') || /to\s*=\s*"\/index\.html"/.test(app.files.get('netlify.toml') ?? '')
  if (done) return null
  return {
    id: 'hosting',
    title: `No fallback route for ${title(host)}`,
    breaks: 'The home page works, but opening or refreshing any other page answers 404.',
    hits: [],
    level: 'breaks',
    fixed: `Added a fallback route to ${files[host]}`,
    fix: () => {
      if (host === 'vercel') {
        const json = config ? JSON.parse(config) : {}
        json.rewrites = [...(json.rewrites ?? []), { source: '/(.*)', destination: '/index.html' }]
        app.edit('vercel.json', toJson(json))
      } else {
        const rules = app.files.get('public/_redirects')
        app.edit('public/_redirects', `${rules ? `${rules.trimEnd()}\n` : ''}/* /index.html 200\n`)
      }
    },
  }
}

/** @type {Check} */
const exposedSecrets = (app) => {
  const hits = app.find(/import\.meta\.env\.(VITE_\w*(?:SECRET|SERVICE_ROLE|PRIVATE|OPENAI|ANTHROPIC|GEMINI|RESEND|STRIPE_(?!PUB)|OPENROUTER)\w*)/).filter((h) => !/PUBLISHABLE|ANON/.test(h.match))
  if (hits.length === 0) return null
  return {
    id: 'secrets',
    title: `Secret keys are sent to the browser: ${unique(hits.map((h) => h.match)).join(', ')}`,
    breaks: 'Anyone who opens your site can read them. This is true on Lovable too.',
    hits,
    level: 'breaks',
    todo: ['Make new keys, because the old ones are public. Store them with `npx supabase secrets set` without the `VITE_` prefix, and call the service from an Edge Function.'],
  }
}

/** @type {Check} */
const oldAddresses = (app) => {
  const hits = app.find(/https?:\/\/[\w-]+\.(?:lovable\.app|lovableproject\.com)/, (f) => isSource(f) || isMigration(f))
  if (hits.length === 0) return null
  return {
    id: 'addresses',
    title: `Links to ${unique(hits.map((h) => h.match.replace(/^https?:\/\//, ''))).slice(0, 2).join(' and ')} in the code`,
    breaks: 'Emails, redirects and allowed origins keep sending people to the old site.',
    hits,
    level: 'breaks',
    todo: ['Replace each address with your new domain. In Edge Functions, check lists of allowed origins too.'],
  }
}

/** @type {Check} */
const cronJobs = (app) => {
  const jobs = app.find(/cron\.schedule\s*\(\s*'([^']+)'/, isMigration)
  const secret = app.find(/LOVABLE_CRON_SECRET/)
  if (jobs.length === 0 && secret.length === 0) return null
  const pinned = app.projectRef && jobs.some((j) => app.files.get(j.file)?.includes(`${app.projectRef}.supabase.co`))
  return {
    id: 'cron',
    title: jobs.length ? `${count(jobs.length, 'scheduled job')}: ${unique(jobs.map((j) => j.match)).join(', ')}` : 'Scheduled jobs use a Lovable secret',
    breaks: pinned ? 'The jobs keep calling the old database, because its address is written into them.' : 'Scheduled jobs are not part of a database export.',
    hits: [...jobs, ...secret],
    level: 'breaks',
    todo: [
      'Schedule each job again in the new project with the new project address and key. Turn it off in the old project first, so that it does not run twice.',
      ...(secret.length ? ['`LOVABLE_CRON_SECRET` is set by Lovable. Make your own secret and use it in both the job and the function.'] : []),
    ],
  }
}

/** @type {Check} */
const editorPackages = (app) => {
  const present = EDITOR_PACKAGES.filter((p) => p in app.deps)
  const scripts = app.find(/<script[^>]+cdn\.gpteng\.co[^>]*>/, (f) => f.endsWith('.html'))
  if (present.length === 0 && scripts.length === 0) return null
  const pattern = new RegExp(`["'](?:${EDITOR_PACKAGES.map((p) => p.replace(/[/.]/g, '\\$&')).join('|')})["']`)
  return {
    id: 'editor',
    title: `Code for Lovable's editor: ${[...present, ...(scripts.length ? ['gptengineer.js'] : [])].join(', ')}`,
    breaks: scripts.length ? 'Visitors download a script they have no use for.' : 'Harmless, but it is one more package to keep up to date.',
    hits: [...app.find(pattern), ...scripts],
    level: 'cleanup',
    fixed: `Removed ${[...present, ...(scripts.length ? ['gptengineer.js'] : [])].join(', ')}`,
    fix: () => {
      for (const file of app.files.keys()) {
        if (/^vite\.config\.[cm]?[jt]s$/.test(file)) app.edit(file, removePlugins(app.text(file) ?? '', (s) => EDITOR_PACKAGES.includes(s)))
        if (file.endsWith('.html')) {
          app.edit(file, (app.text(file) ?? '').replace(/[ \t]*(?:<!--[^>]*(?:gptengineer|DO NOT REMOVE THIS SCRIPT)[^>]*-->\s*)?<script[^>]+cdn\.gpteng\.co[^>]*>\s*<\/script>[ \t]*\n?/gi, ''))
        }
      }
      dropPackages(app, present)
    },
  }
}

/** @type {Check} */
const branding = (app) => {
  const tag = /[ \t]*<meta[^>]+content=["'](?:https:\/\/lovable\.dev\/[^"']*|@lovable(?:_dev)?|Lovable)["'][^>]*>[ \t]*\n?/gi
  const tags = app.find(tag, (f) => f.endsWith('.html'))
  const titles = app.find(/<title>\s*(Lovable (?:App|Generated Project)|Vite \+ React[^<]*)\s*<\/title>/, (f) => f.endsWith('.html'))
  const inCode = app.find(/content:\s*["'](?:https:\/\/lovable\.dev\/[^"']*|@lovable(?:_dev)?|Lovable(?: App| Generated Project)?)["']/i)
  if (tags.length + titles.length + inCode.length === 0) return null
  return {
    id: 'branding',
    title: "Lovable's name or picture shows when someone shares your link",
    breaks: 'Links in WhatsApp, Slack and LinkedIn show a Lovable preview instead of yours.',
    hits: [...tags, ...titles, ...inCode],
    level: 'cleanup',
    todo: [
      'Add your own share picture (1200 by 630 pixels) as `og:image` and `twitter:image`.',
      ...(titles.length ? ['Replace the placeholder page title in `index.html`.'] : []),
      ...(inCode.length ? [`Replace the Lovable values in ${unique(inCode.map((h) => `\`${h.file}\``)).join(', ')}.`] : []),
    ],
    ...(tags.length && {
      fixed: 'Removed the Lovable tags from index.html',
      fix: () => {
        for (const file of unique(tags.map((t) => t.file))) app.edit(file, (app.text(file) ?? '').replace(tag, ''))
      },
    }),
  }
}

/** @type {Check[]} */
export const CHECKS = [
  exposedSecrets, uploadedAssets, aiGateway, signIn, emails, connectors, platformPackages, hosting, cronJobs, oldAddresses, editorPackages, branding,
]

/** Environment variables the app reads, by where they have to be set. @param {App} app @param {Options} options */
export function environment(app, options) {
  const provider = AI_PROVIDERS[options.ai]
  const browser = unique(app.find(/import\.meta\.env\.(VITE_\w+)/).map((h) => h.match)).sort()
  const rename = (/** @type {string} */ n) => (n === 'LOVABLE_API_KEY' ? provider.key : n)
  const secrets = unique(app.find(/Deno\.env\.get\(\s*["'](\w+)["']/, isFunction).map((h) => rename(h.match))).filter((n) => !BUILT_IN_SECRETS.test(n)).sort()
  const server = unique(app.find(/process\.env\.([A-Z]\w+)/, (f) => isSource(f) && f.startsWith('src/')).map((h) => rename(h.match))).filter((n) => n !== 'NODE_ENV').sort()
  return { browser, secrets, server }
}

/** What has to be moved with the database, read from the migrations. @param {App} app */
export function database(app) {
  const sql = [...app.files].filter(([f]) => isMigration(f)).map(([, text]) => text).join('\n')
  if (!sql && !app.exists('supabase/config.toml')) return null
  const all = (/** @type {RegExp} */ re) => unique([...sql.matchAll(re)].map((m) => m[1])).sort()
  return {
    migrations: [...app.files.keys()].filter(isMigration).length,
    buckets: all(/insert\s+into\s+storage\.buckets[^;]*?values\s*\(\s*'([^']+)'/gi),
    extensions: all(/create\s+extension\s+(?:if\s+not\s+exists\s+)?"?([\w-]+)"?/gi),
    functions: unique([...app.files.keys()].filter(isFunction).map(functionName)).filter((n) => n && !n.startsWith('_')).sort(),
  }
}

/** @param {string} client */
const signInWrapper = (client) => `import { supabase } from '${client}'

type Provider = 'google' | 'apple' | 'microsoft'

interface SignInOptions {
  redirect_uri?: string
  extraParams?: Record<string, string>
}

// Keeps the call the app already makes, lovable.auth.signInWithOAuth('google', ...),
// and sends it to your own Supabase project.
export const lovable = {
  auth: {
    async signInWithOAuth(provider: Provider, options: SignInOptions = {}) {
      const { error } = await supabase.auth.signInWithOAuth({
        provider: provider === 'microsoft' ? 'azure' : provider,
        options: {
          redirectTo: options.redirect_uri ?? window.location.origin,
          queryParams: options.extraParams,
        },
      })
      return error ? { error, redirected: false as const } : { error: null, redirected: true as const }
    },
  },
}
`

/** @param {App} app @param {string[]} names */
function dropPackages(app, names) {
  editPackage(app, (pkg) => {
    for (const group of ['dependencies', 'devDependencies']) for (const name of names) delete pkg[group]?.[name]
  })
}

/** @param {any} pkg @param {string} name @param {string} version */
function setVersion(pkg, name, version) {
  for (const group of ['dependencies', 'devDependencies']) if (pkg[group]?.[name]) pkg[group][name] = version
}

/** @param {App} app @param {(pkg: any) => void} change */
function editPackage(app, change) {
  const text = app.text('package.json') ?? '{}'
  const pkg = JSON.parse(text)
  change(pkg)
  const indent = text.match(/^([ \t]+)"/m)?.[1] ?? '  '
  app.edit('package.json', JSON.stringify(pkg, null, indent) + (text.endsWith('\n') ? '\n' : ''))
}

/** @param {string} range @param {number[]} wanted */
function isOlder(range, wanted) {
  const have = range.match(/(\d+)\.(\d+)\.(\d+)/)?.slice(1).map(Number)
  if (!have) return false
  for (let i = 0; i < 3; i++) if (have[i] !== wanted[i]) return have[i] < wanted[i]
  return false
}

/** @param {string} file */
const functionName = (file) => (isFunction(file) ? file.split('/')[2] : '')
/** @template T @param {T[]} list */
export const unique = (list) => [...new Set(list)]
/** @param {number} n @param {string} noun */
export const count = (n, noun) => `${n} ${noun}${n === 1 ? '' : 's'}`
/** @param {string} s */
const title = (s) => s[0].toUpperCase() + s.slice(1)
/** @param {any} value */
const toJson = (value) => JSON.stringify(value, null, 2) + '\n'
