/** @typedef {import('./checks.js').Finding} Finding */

/** @param {boolean} on */
export function palette(on) {
  const wrap = (/** @type {number} */ open, /** @type {number} */ close) => (/** @type {string} */ s) => (on ? `\x1b[${open}m${s}\x1b[${close}m` : s)
  return { bold: wrap(1, 22), dim: wrap(2, 22), red: wrap(31, 39), green: wrap(32, 39), yellow: wrap(33, 39), cyan: wrap(36, 39) }
}

/** @param {{ app: import('./app.js').App, findings: Finding[] }} result @param {{ color: boolean, width: number }} options */
export function renderInspection({ app, findings }, { color, width }) {
  const c = palette(color)
  const out = ['', `  ${c.bold(app.pkg.name ?? 'your app')} ${c.dim(`· ${app.stack === 'tanstack' ? 'TanStack Start' : 'React + Vite'} · ${app.files.size} files read`)}`, '']
  if (findings.length === 0) {
    out.push(`  ${c.green('✓')} Nothing in the code depends on Lovable.`, '')
    return out.join('\n')
  }
  const breaking = findings.filter((f) => f.level === 'breaks')
  const cleanup = findings.filter((f) => f.level === 'cleanup')
  out.push(breaking.length ? `  ${c.bold(`${breaking.length} ${breaking.length === 1 ? 'thing stops' : 'things stop'} working`)} outside Lovable.` : `  ${c.green('✓')} Nothing breaks outside Lovable.`, '')

  for (const f of [...breaking, ...cleanup]) {
    if (f === cleanup[0]) out.push(`  ${c.bold('Worth cleaning up')}`, '')
    out.push(`  ${f.level === 'breaks' ? c.red('✗') : c.yellow('•')} ${c.bold(f.title)}`)
    if (f.level === 'breaks') for (const line of wrap(f.breaks, width - 4)) out.push(`    ${line}`)
    const places = [...new Set(f.hits.map((h) => `${h.file}:${h.line}`))]
    if (places.length) out.push(`    ${c.cyan(places.slice(0, 2).join('  '))}${places.length > 2 ? c.dim(`  +${places.length - 2}`) : ''}`)
    out.push(`    ${owner(f, c)}`, '')
  }
  const auto = findings.filter((f) => f.fix || f.id === 'assets').length
  out.push(auto ? `  ${c.bold('moveout --fix')} works on ${auto} of these ${findings.length} and writes the rest down in MOVING.md.` : `  What is left needs you. ${c.bold('moveout --fix')} writes the steps down in MOVING.md.`, '')
  return out.join('\n')
}

/** @param {Finding} f @param {ReturnType<typeof palette>} c */
function owner(f, c) {
  if (f.id === 'assets') return c.green('moveout can copy them for you')
  if (f.fix && !f.todo?.length) return c.green('moveout can fix this')
  if (f.fix) return `${c.green('moveout can fix the code')}${c.dim(', the rest is a step for you')}`
  return c.dim('a step for you, explained in MOVING.md')
}

/** @param {{ findings: Finding[], changes: { file: string, action: string }[] }} result @param {{ color: boolean, undoable: boolean }} options */
export function renderChanges({ findings, changes }, { color, undoable }) {
  const c = palette(color)
  const out = ['']
  for (const f of findings.filter((x) => x.fixed)) out.push(`  ${c.green('✓')} ${c.bold(f.title)}`, `    ${f.fixed}`)
  out.push('')
  const sign = /** @type {Record<string, string>} */ ({ changed: '~', added: '+', deleted: '-' })
  const visible = changes.filter((x) => !x.file.startsWith('public/__l5e/'))
  for (const { file, action } of visible) out.push(`  ${c.dim(sign[action])} ${file}`)
  if (visible.length < changes.length) out.push(`  ${c.dim('+')} ${changes.length - visible.length} files in public/__l5e/`)
  const left = findings.filter((x) => x.todo?.length).length
  out.push('', `  Next: ${c.bold('npm install')}, then read ${c.bold('MOVING.md')}${left ? ` for the ${left} ${left === 1 ? 'part' : 'parts'} only you can do` : ''}.`)
  if (undoable) out.push(c.dim('  See every edit with git diff. Undo them all with git checkout . && git clean -fd'))
  out.push('')
  return out.join('\n')
}

/** @param {string} text @param {number} width */
function wrap(text, width) {
  /** @type {string[]} */
  const lines = ['']
  for (const word of text.split(' ')) {
    const last = lines[lines.length - 1]
    if (last && last.length + word.length + 1 > width) lines.push(word)
    else lines[lines.length - 1] = last ? `${last} ${word}` : word
  }
  return lines
}
