import { sfc } from './sfc.mjs'
import { build } from 'esbuild'

const target = process.argv[2] || 'probe'
if (!['probe', 'renderer', 'state', 'counter', 'demo', 'composition', 'desk'].includes(target)) throw Error(target)
const result = await build({
  plugins: [sfc], entryPoints: [target + '.js'], outfile: 'out/' + target + '.js',
  platform: 'neutral', format: 'iife', bundle: true,
  alias: { vue: '@vue/runtime-core', 'vue-nona-compat': './index.js' }, mainFields: ['module'], metafile: true,
  define: {
    'process.env.NODE_ENV': '"production"',
    __VUE_OPTIONS_API__: 'false',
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
