// The app on disk: its text files, a few parsed settings, and edits that are
// collected first and written together at the end.
import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'

const TEXT = /\.(?:[cm]?[jt]sx?|json|html|css|scss|sql|toml|md|mdx|ya?ml|svelte|vue|txt|env)$|(?:^|\/)(?:\.env[\w.]*|_redirects)$/
const SKIP = new Set(['node_modules', '.git', 'dist', 'build', '.output', '.next', '.vercel', '.netlify', 'coverage'])
const MAX_BYTES = 2_000_000

export class UsageError extends Error {}

/** @typedef {{ file: string, line: number, text: string, match: string }} Hit */

export class App {
  /** @param {string} root */
  constructor(root) {
    this.root = path.resolve(root)
    if (!fs.existsSync(path.join(this.root, 'package.json'))) {
      throw new UsageError(`No package.json in ${this.root}. Run this in your app's folder, or pass its path.`)
    }
    /** @type {Map<string, string>} */
    this.files = new Map()
    this.#read('')
    /** @type {Map<string, string | Buffer | null>} */
    this.edits = new Map()
    this.pkg = JSON.parse(this.files.get('package.json') ?? '{}')
    this.deps = { ...this.pkg.dependencies, ...this.pkg.devDependencies }
    this.stack = this.deps['@tanstack/react-start'] ? /** @type {const} */ ('tanstack') : /** @type {const} */ ('vite')
    const env = [...this.files].filter(([f]) => /^\.env/.test(f)).map(([, text]) => text).join('\n')
    this.projectRef =
      this.files.get('supabase/config.toml')?.match(/^\s*project_id\s*=\s*"([a-z0-9]{20})"/m)?.[1] ??
      env.match(/https:\/\/([a-z0-9]{20})\.supabase\.co/)?.[1] ??
      null
  }

  /** @param {string} dir */
  #read(dir) {
    for (const entry of fs.readdirSync(path.join(this.root, dir), { withFileTypes: true })) {
      const file = dir ? `${dir}/${entry.name}` : entry.name
      if (entry.isDirectory()) {
        if (!SKIP.has(entry.name)) this.#read(file)
      } else if (entry.isFile() && TEXT.test(file) && fs.statSync(path.join(this.root, file)).size < MAX_BYTES) {
        this.files.set(file, fs.readFileSync(path.join(this.root, file), 'utf8'))
      }
    }
  }

  /** The current text of a file, with pending edits applied. @param {string} file */
  text(file) {
    const edited = this.edits.get(file)
    return typeof edited === 'string' ? edited : this.files.get(file)
  }

  /** @param {string} file @param {string | Buffer | null} content null deletes the file */
  edit(file, content) {
    if (content !== this.text(file)) this.edits.set(file, content)
  }

  /** @param {string} file */
  exists(file) {
    return this.edits.has(file) ? this.edits.get(file) !== null : fs.existsSync(path.join(this.root, file))
  }

  /** Every match of a pattern, with its line. @param {RegExp} pattern @param {(file: string) => boolean} [where] @returns {Hit[]} */
  find(pattern, where = isSource) {
    const global = new RegExp(pattern.source, [...new Set([...pattern.flags, 'g'])].join(''))
    /** @type {Hit[]} */
    const hits = []
    for (const [file, text] of this.files) {
      if (!where(file)) continue
      for (const m of text.matchAll(global)) {
        const line = text.slice(0, m.index).split('\n').length
        hits.push({ file, line, text: text.split('\n')[line - 1].trim(), match: m[1] ?? m[0] })
      }
    }
    return hits
  }

  /** Uncommitted changes would get mixed up with ours. @returns {boolean | null} null when this is not a git folder */
  isClean() {
    try {
      return execFileSync('git', ['status', '--porcelain'], { cwd: this.root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim() === ''
    } catch {
      return null
    }
  }

  /** @returns {{ file: string, action: 'changed' | 'added' | 'deleted' }[]} */
  write() {
    return [...this.edits].map(([file, content]) => {
      const full = path.join(this.root, file)
      const existed = fs.existsSync(full)
      if (content === null) {
        fs.rmSync(full)
        return { file, action: /** @type {const} */ ('deleted') }
      }
      fs.mkdirSync(path.dirname(full), { recursive: true })
      fs.writeFileSync(full, content)
      return { file, action: existed ? /** @type {const} */ ('changed') : /** @type {const} */ ('added') }
    })
  }
}

/** Code and config, without docs, lockfiles, migrations and env files. @param {string} file */
export function isSource(file) {
  return /\.(?:[cm]?[jt]sx?|html|css|svelte|vue|json)$/.test(file) && !/(?:^|\/)(?:package(?:-lock)?|tsconfig[\w.]*|components)\.json$|\.lock$/.test(file)
}
/** @param {string} file */
export const isFunction = (file) => file.startsWith('supabase/functions/')
/** @param {string} file */
export const isMigration = (file) => /^(?:supabase|drizzle)\/migrations\/.*\.sql$/.test(file)
