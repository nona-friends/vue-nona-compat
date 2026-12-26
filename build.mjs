import { sfc } from './sfc.mjs'
import { optionsSfc } from './options.mjs'
import { build } from 'esbuild'
import { fileURLToPath } from 'node:url'
import { resolve } from 'node:path'

export async function buildApplication(entry, outfile, { options, plugins = [], alias = {}, define = {} } = {}) {
  const result = await build({
    plugins: [...plugins, options ? optionsSfc(options) : sfc], entryPoints: [resolve(entry)], outfile: resolve(outfile),
    platform: 'neutral', format: 'iife', bundle: true,
    alias: {
      ...alias,
      'vue-nona-compat/keys': fileURLToPath(new URL('./keys.js', import.meta.url)),
      'vue-nona-compat/adapter': fileURLToPath(new URL('./adapter.js', import.meta.url)),
      'vue-nona-compat/tree-app': fileURLToPath(new URL('./tree-app.js', import.meta.url)),
      vue: fileURLToPath(new URL('dist/runtime-core.esm-bundler.js', import.meta.resolve('@vue/runtime-core/package.json'))),
      'vue-nona-compat': fileURLToPath(new URL('./index.js', import.meta.url))
    }, mainFields: ['module'], metafile: true,
    define: {
      ...define,
      'process.env.NODE_ENV': '"production"',
      __VUE_OPTIONS_API__: options ? 'true' : 'false',
      __VUE_PROD_DEVTOOLS__: 'false',
      __VUE_PROD_HYDRATION_MISMATCH_DETAILS__: 'false'
    }
  })
  const inputs = Object.keys(result.metafile.inputs)
  console.log(inputs)
  for (const name of ['runtime-core', 'reactivity', 'runtime-dom']) {
    if (inputs.filter(p => p.includes('@vue/' + name + '/')).length !==
        (name === 'runtime-dom' ? 0 : 1)) throw Error(name)
  }
  return inputs
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const target = process.argv[2] || 'probe'
  if (!['probe', 'renderer', 'state', 'counter', 'demo', 'composition', 'desk'].includes(target)) throw Error(target)
  await buildApplication(target + '.js', 'out/' + target + '.js')
}
