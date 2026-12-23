import { readFile } from 'node:fs/promises'

// Bundle trusted named source documents for a transport supplied by the app.
// This is deliberately not a parser, schema validator or execution engine.
export function queryDocuments({ resolveImport = name => name } = {}) {
  return { name:'native-query-documents', setup(build) {
    build.onLoad({ filter:/\.graphql$/ }, async ({ path }) => {
      const source = await readFile(path, 'utf8')
      const name = source.match(/^[ \t]*(?:query|mutation|subscription|fragment)\s+(\w+)/m)?.[1]
      if (!name) throw Error(path + ' expected a named operation or fragment')
      const lines = []
      const parts = [JSON.stringify(source)]
      for (const line of source.split(/\r?\n/)) {
        if (!/^\s*#import\b/.test(line)) continue
        const spec = line.match(/^\s*#import\s+"([^"]+)"\s*$/)?.[1]
        if (!spec) throw Error(path + ' invalid #import')
        const key = 'part' + lines.length
        lines.push('import ' + key + ' from ' + JSON.stringify(resolveImport(spec, path)))
        parts.push(key + '.source')
      }
      lines.push('export default { name:' + JSON.stringify(name) + ',source:[' + parts.join(',') + '].join("\\n") }')
      return { contents:lines.join('\n') }
    })
  }}
}
