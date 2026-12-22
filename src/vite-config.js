// Takes a plugin out of vite.config without disturbing the rest of the file.
import { parse } from '@babel/parser'

/** @param {string} code @param {(source: string) => boolean} isUnwanted @returns {string} */
export function removePlugins(code, isUnwanted) {
  const ast = parse(code, { sourceType: 'module', plugins: ['typescript'] })
  /** @type {Set<string>} */
  const names = new Set()
  /** @type {{ start: number, end: number }[]} */
  const cuts = []

  for (const node of ast.program.body) {
    if (node.type !== 'ImportDeclaration' || !isUnwanted(node.source.value)) continue
    for (const s of node.specifiers) names.add(s.local.name)
    cuts.push(wholeLine(code, node))
  }
  if (cuts.length === 0) return code

  /** @param {any} node @returns {boolean} */
  const mentions = (node) => {
    if (!node || typeof node !== 'object') return false
    if (node.type === 'Identifier' && names.has(node.name)) return true
    return Object.entries(node).some(([k, v]) => k !== 'loc' && (Array.isArray(v) ? v.some(mentions) : mentions(v)))
  }
  /** @param {any} node */
  const visit = (node) => {
    if (!node || typeof node !== 'object') return
    if (node.type === 'ArrayExpression') {
      node.elements.forEach((/** @type {any} */ element, /** @type {number} */ i) => {
        if (!element) return
        // Only drop the element that is the plugin call, not a wrapper around other plugins.
        if (element.type !== 'ArrayExpression' && isPluginCall(element, names)) {
          const next = node.elements[i + 1]
          const previous = node.elements[i - 1]
          if (next) cuts.push({ start: element.start, end: next.start })
          else cuts.push({ start: previous ? previous.end : element.start, end: trailingComma(code, element.end) })
        } else visit(element)
      })
      return
    }
    for (const [k, v] of Object.entries(node)) {
      if (k === 'loc') continue
      if (Array.isArray(v)) v.forEach(visit)
      else visit(v)
    }
  }
  ast.program.body.filter((n) => n.type !== 'ImportDeclaration' && mentions(n)).forEach(visit)

  let out = code
  for (const { start, end } of cuts.sort((a, b) => b.start - a.start)) out = out.slice(0, start) + out.slice(end)
  return out
}

/** tagger(), or mode === 'development' && tagger(), or cond ? tagger() : null
 * @param {any} node @param {Set<string>} names @returns {boolean} */
function isPluginCall(node, names) {
  if (node.type === 'CallExpression') return node.callee.type === 'Identifier' && names.has(node.callee.name)
  if (node.type === 'LogicalExpression') return isPluginCall(node.right, names)
  if (node.type === 'ConditionalExpression') return isPluginCall(node.consequent, names) || isPluginCall(node.alternate, names)
  return false
}

/** @param {string} code @param {any} node */
function wholeLine(code, node) {
  const end = code.indexOf('\n', node.end)
  return { start: node.start, end: end < 0 ? code.length : end + 1 }
}

/** @param {string} code @param {number} at */
function trailingComma(code, at) {
  const m = code.slice(at).match(/^\s*,/)
  return m ? at + m[0].length : at
}
