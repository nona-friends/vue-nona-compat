import assert from 'node:assert/strict'
import { mkdir, mkdtemp, readFile, writeFile, copyFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { spawnSync } from 'node:child_process'
import { runInNewContext } from 'node:vm'
import { pathToFileURL } from 'node:url'

const root = process.cwd()
await mkdir(resolve(root, 'out'), {recursive:true})
const directory = await mkdtemp(resolve(root, 'out/consumer-'))
const npm = process.env.npm_execpath
if (!npm) throw Error('Run with npm run test:consumer')
function run(command, args, cwd, expected = 0) {
  const result = spawnSync(command, args, {cwd, encoding:'utf8'})
  if (result.error) throw result.error
  assert.equal(result.status, expected, result.stdout + result.stderr)
  return result.stdout + result.stderr
}
const pack = JSON.parse(run(process.execPath, [npm, 'pack', '--json', '--pack-destination', directory], root))
const tarball = pack[0].filename
assert.ok(pack[0].files.some(file => file.path === 'cli.mjs'))
await writeFile(resolve(directory, 'package.json'), JSON.stringify({
  name: 'external-vue-nona-example', private:true, type:'module',
  dependencies: {'vue-nona-compat': 'file:./' + tarball}
}))
run(process.execPath, [npm, 'install', '--ignore-scripts', '--no-audit', '--no-fund'], directory)
run(process.execPath, [npm, 'ci', '--offline', '--ignore-scripts', '--no-audit', '--no-fund'], directory)
// Resolve from the consumer, not this repository's package self-reference.
// Check the public subpaths independently of the bundler's runtime aliases.
const testing = resolve(directory, 'testing.mjs')
await writeFile(testing, `export {createTestGui} from 'vue-nona-compat/testing'
for (const name of ['vue-nona-compat', 'vue-nona-compat/adapter', 'vue-nona-compat/keys']) import.meta.resolve(name)
`)
const {createTestGui} = await import(pathToFileURL(testing).href)
const component = title => `<script setup>
import { ref, onUnmounted } from 'vue'
import { NColumn, NText, NButton } from 'vue-nona-compat'
const count = ref(0)
onUnmounted(() => console.log('closed'))
</script>
<template><NColumn><NText>${title} {{ count }}</NText>
<NButton @click="count++">Добавить</NButton></NColumn></template>`
await writeFile(resolve(directory, 'entry.js'), `import { createApp } from 'vue-nona-compat'
import App from './App.vue'
createApp(App, {title:'Consumer', width:400, height:200}).mount()
console.log('ready')
`)
const cli = ['node_modules/vue-nona-compat/cli.mjs', 'entry.js', 'bundle.js']
for (const title of ['Первый', 'Второй']) {
  await writeFile(resolve(directory, 'App.vue'), component(title))
  run(process.execPath, cli, directory)
  const {gui, all, close} = createTestGui()
  runInNewContext(await readFile(resolve(directory, 'bundle.js'), 'utf8'), {
    console, process: {getBuiltinModule: () => gui}
  })
  assert.equal(all('text')[0].props.text, title + ' 0')
  all('button')[0].events.activate()
  await new Promise(resolve => setImmediate(resolve))
  assert.equal(all('text')[0].props.text, title + ' 1')
  close()
}
await writeFile(resolve(directory, 'App.vue'), component('Invalid').replace('<NColumn>', '<div>'))
const invalid = run(process.execPath, cli, directory, 1)
assert.match(invalid, /App\.vue/)
// The CLI resolves 'vue' and the key helpers to the same runtime.
await writeFile(resolve(directory,'exports.js'), `import {h} from 'vue'
import {createApp, NPagedList, NTextView} from 'vue-nona-compat'
import {hostTable, hostTabs, hostListbox, useActivationScope} from 'vue-nona-compat/adapter'
import {dispatchKey, withKeys} from 'vue-nona-compat/keys'
const {Tabs, Tab} = hostTabs()
for (const host of [hostTable(), Tabs, Tab, hostListbox()]) {
  if (typeof host.setup !== 'function') throw Error('Missing host component')
}
globalThis.app = createApp({setup() {
  globalThis.live = useActivationScope().capture()
  let hits = 0
  const keys = {onKeydown:withKeys(() => hits++, ['escape'])}
  for (const key of ['Enter','Escape']) dispatchKey(keys,'keydown',{key})
  if (hits !== 1) throw Error('Unexpected key dispatch')
  return () => h(NPagedList, {items:['First','Second'],pageSize:1}, {
    default:({item}) => h(NTextView,{modelValue:item})
  })
}})
globalThis.app.mount()`)
run(process.execPath, [cli[0], 'exports.js', 'exports-bundle.js'], directory)
const smoke = createTestGui(), context = {console, process:{getBuiltinModule:() => smoke.gui}}
runInNewContext(await readFile(resolve(directory,'exports-bundle.js'),'utf8'), context)
assert.equal(context.live(), true)
assert.equal(smoke.all('textview')[0].props.text, 'First')
smoke.all('button').find(b => b.props.text === 'Next').events.activate()
await context.app.applied()
assert.equal(smoke.all('textview')[0].props.text, 'Second')
smoke.close()
assert.equal(context.live(), false)
console.log('PASS installed test GUI, paged text view, host factories, activation scope and Escape dispatch')
// Exercise the opt-in adapter from the installed package using public exports.
await writeFile(resolve(directory, 'query.graphql'), 'query Read { value }')
await writeFile(resolve(directory, 'Page.vue'), `<script>
import query from './query.graphql'
export default {
  data() {
    const client = this.$apollo.provider.clients.defaultClient
    const cached = client.readQuery({query, variables:{slot:1}})
    if (client.readQuery({query, variables:{slot:2}}) !== null) throw Error('Expected a cache miss')
    return { count:cached.value, operation:query.name }
  }
}
</script>
<template><section><Action @click.stop="count++"><template #title>{{ operation }} {{ count }}</template></Action></section></template>`)
await writeFile(resolve(directory, 'project.js'), `import { h } from 'vue'
import { createApp } from 'vue-nona-compat'
import { hostComponent, projectComponent, visibleNodes, readText, installQueries } from 'vue-nona-compat/adapter'
import Page from './Page.vue'
const shell = projectComponent(Page, {
  dispose() { console.log('closed') },
  configure(app) {
    app.use(installQueries, {
      query() { throw Error('Unexpected fetch while reading the cache') },
      readQuery({query,variables}) {
        if (query.name !== 'Read') throw Error('Wrong query document')
        return variables.slot === 1 ? {value:0} : null
      }
    })
    app.component('Action', hostComponent('action', ['title']))
  },
  render(root) {
    const action = visibleNodes(root).find(n => n.type === 'action')
    return h('button', {onClick:action.props.onClick}, readText(action))
  }
})
createApp(shell, {title:'Adapter',width:320,height:160}).mount()
console.log('ready')`)
await writeFile(resolve(directory, 'project-build.mjs'), `import {buildApplication} from 'vue-nona-compat/build'
import {nativeProfile} from 'vue-nona-compat/options'
import {queryDocuments} from 'vue-nona-compat/documents'
await buildApplication('project.js', 'project-bundle.js', {
  options:nativeProfile({elements:['section'],nativeEvents:true}),
  plugins:[queryDocuments()]
})`)
run(process.execPath, ['project-build.mjs'], directory)
const adapter = createTestGui()
runInNewContext(await readFile(resolve(directory, 'project-bundle.js'), 'utf8'), {
  console, process: {getBuiltinModule: () => adapter.gui}
})
assert.equal(adapter.all('button')[0].props.text,'Read 0')
adapter.all('button')[0].events.activate()
await new Promise(resolve => setImmediate(resolve))
assert.equal(adapter.all('button')[0].props.text,'Read 1')
adapter.close()
console.log('PASS installed Options API adapter, named slot, document, cache hit and miss, native event')
if (process.argv.includes('--elf')) {
  await writeFile(resolve(directory, 'App.vue'), component('Второй'))
  console.log(run(process.execPath, [...cli.slice(0,2), 'native', '--elf'], directory))
  await copyFile(resolve(directory,'native'), resolve(root,'out/consumer-native'))
  await copyFile(resolve(directory,'project-bundle.js'), resolve(root,'out/adapter-bundle.js'))
  await copyFile(resolve(directory,tarball), resolve(root,'out',tarball))
}
console.log('PASS installed tarball, offline reinstall, external SFC rebuild and validation', directory)
