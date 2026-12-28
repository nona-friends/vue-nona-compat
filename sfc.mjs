import { readFile } from 'node:fs/promises'
import { parse, compileScript } from '@vue/compiler-sfc'
import { parse as parseTemplate } from '@vue/compiler-dom'

export function compile(source, filename) {
  const { descriptor: d, errors } = parse(source, { filename })
  if (errors.length) throw Error(filename + ' ' + errors[0])
  if (!d.scriptSetup || !d.template || d.styles.length || d.script ||
      d.scriptSetup.lang || d.template.lang || d.customBlocks.length)
    throw Error(filename + ' expected template and JS script setup only')
  function visit(n) {
    if (n.type === 1) {
      function fail(item, name) {
        throw Error(filename + ':' + (d.template.loc.start.line + item.loc.start.line - 1) +
          ' unsupported ' + name)
      }
      if (!['slot','template'].includes(n.tag) && !/^[A-Z]/.test(n.tag)) fail(n, n.tag)
      for (const p of n.props) {
        if (p.type === 7) {
          if (!['bind','on','model','if','else','else-if','for','slot'].includes(p.name)
            || p.modifiers.length) fail(p, p.loc.source)
          if (p.name === 'model') {
            if (!['NInput','NTextView'].includes(n.tag)) fail(p, p.loc.source)
            if (p.arg && (!p.arg.isStatic || !['modelValue','model-value'].includes(p.arg.content)))
              fail(p, p.loc.source)
          }
        }
        if (['style','class','innerHTML'].includes(p.arg?.content || p.name)) fail(p, p.loc.source)
      }
    }
    for (const c of n.children || []) visit(c)
  }
  const ast = parseTemplate(d.template.content)
  visit(ast)
  const script = compileScript(d, { id: filename, inlineTemplate: true,
    templateOptions: { compilerOptions: { hoistStatic: false } } })
  function resolve(n) {
    if (n.type === 1 && /^[A-Z]/.test(n.tag) && !script.bindings[n.tag])
      throw Error(filename + ':' + (d.template.loc.start.line + n.loc.start.line - 1) + ' unknown ' + n.tag)
    for (const c of n.children || []) resolve(c)
  }
  resolve(ast)
  return script.content
}

export const sfc = { name: 'native-sfc', setup(build) {
  build.onLoad({ filter: /\.vue$/ }, async ({ path }) => ({
    contents: compile(await readFile(path, 'utf8'), path), loader: 'js'
  }))
} }
