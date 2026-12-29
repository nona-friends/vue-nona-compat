import assert from 'node:assert/strict'
import { mkdir, mkdtemp, readFile, writeFile, copyFile, realpath, stat } from 'node:fs/promises'
import { rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { resolve, relative, isAbsolute, sep } from 'node:path'
import { spawnSync } from 'node:child_process'
import { runInNewContext } from 'node:vm'
import { fileURLToPath, pathToFileURL } from 'node:url'

const root = process.cwd()
await mkdir(resolve(root, 'out'), {recursive:true})
const npm = process.env.npm_execpath
if (!npm) throw Error('Run with npm run test:consumer')
// A project nested under the package could accidentally load its dependencies.
const temporary = await realpath(tmpdir())
const pathFromRoot = relative(await realpath(root), temporary)
assert.ok(isAbsolute(pathFromRoot) || pathFromRoot === '..' || pathFromRoot.startsWith('..' + sep),
  'Choose a temporary directory outside the package checkout')
const directory = await mkdtemp(resolve(temporary, 'vue-nona-consumer-'))
process.once('exit', () => rmSync(directory, {recursive:true, force:true, maxRetries:3}))
function run(command, args, cwd, expected = 0) {
  const result = spawnSync(command, args, {cwd, encoding:'utf8'})
  if (result.error) throw result.error
  assert.equal(result.status, expected, result.stdout + result.stderr)
  return result.stdout + result.stderr
}
const pack = JSON.parse(run(process.execPath, [npm, 'pack', '--json', '--pack-destination', directory], root))
const tarball = pack[0].filename
const source = JSON.parse(await readFile(resolve(root, 'package.json'), 'utf8'))
assert.equal(tarball, 'vue-nona-compat-' + source.version + '.tgz')
const files = new Set(pack[0].files.map(file => file.path))
for (const file of ['cli.mjs','elf.sh','README.md','SPEC.md','REPORT.md','CHANGELOG.md','SYSTEM-REQUIREMENTS.md']) assert.ok(files.has(file), file)
await writeFile(resolve(directory, 'package.json'), JSON.stringify({
  name: 'external-vue-nona-example', private:true, type:'module',
  dependencies: {'vue-nona-compat': 'file:./' + tarball}
}))
run(process.execPath, [npm, 'install', '--ignore-scripts', '--no-audit', '--no-fund'], directory)
run(process.execPath, [npm, 'ci', '--offline', '--ignore-scripts', '--no-audit', '--no-fund'], directory)
const lock = JSON.parse(await readFile(resolve(directory, 'package-lock.json'), 'utf8'))
assert.equal(lock.packages['node_modules/vue-nona-compat'].integrity, pack[0].integrity)
const installed = resolve(directory, 'node_modules/vue-nona-compat')
const manifest = JSON.parse(await readFile(resolve(installed,'package.json'), 'utf8'))
assert.equal(manifest.version, source.version)
assert.deepEqual(manifest.exports, source.exports)
// Check the public subpaths independently of the bundler's runtime aliases.
const testing = resolve(directory, 'testing.mjs')
await writeFile(testing, `export {createTestGui} from 'vue-nona-compat/testing'
export const resolveExport = name => import.meta.resolve(name)
`)
const {createTestGui, resolveExport} = await import(pathToFileURL(testing).href)
for (const key of ['.','./build','./options','./tree-app','./documents','./adapter','./keys','./testing']) {
  const target = manifest.exports[key]
  assert.ok(target && files.has(target.slice(2)), 'Missing packed export ' + key)
  const path = fileURLToPath(resolveExport('vue-nona-compat' + key.slice(1)))
  assert.ok((await stat(path)).isFile(), path)
  assert.equal(relative(installed, await realpath(path)), target.slice(2), key)
}
console.log('PASS external installation, archive integrity and public entry points')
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
await writeFile(resolve(directory,'exports.js'), `import {h, ref} from 'vue'
import {createApp, NPagedList, NTextView, pageSlice} from 'vue-nona-compat'
import {createTreeApp} from 'vue-nona-compat/tree-app'
import {hostTable, hostTabs, hostListbox, useActivationScope, readText} from 'vue-nona-compat/adapter'
import {dispatchKey, withKeys} from 'vue-nona-compat/keys'
const {Tabs, Tab} = hostTabs()
for (const host of [hostTable(), Tabs, Tab, hostListbox()]) {
  if (typeof host.setup !== 'function') throw Error('Missing host component')
}
const Table = hostTable({formatters:true,stateSlots:true})
const rows = ref([{id:1,n:3},{id:2,n:4}]), busy = ref(true)
const tree = createTreeApp({render() {
  const page = pageSlice(rows.value,1,1)
  return h(Table,{items:page.items,busy:busy.value,fields:[{key:'n',formatter:n=>2*n}]},{
    'table-busy':()=>h('text',null,'Loading'),
    empty:()=>h('text',null,'Empty'),
    'cell(n)':({value,unformatted})=>h('text',null,value+'/'+unformatted)
  })
}})
const table = tree.mount()
globalThis.table = {tree,rows,busy,text:()=>readText(table.$el)}
globalThis.app = createApp({setup() {
  const scope = useActivationScope()
  globalThis.live = scope.capture()
  let hits = 0
  const keys = {onKeydown:withKeys(() => hits++, ['escape'])}
  for (const key of ['Enter','Escape']) dispatchKey(keys,'keydown',{key})
  if (hits !== 1) throw Error('Unexpected key dispatch')
  return () => {
    const decide = scope.beginRender().once()
    globalThis.accept = decide(() => 'accepted')
    globalThis.cancel = decide(() => 'cancelled')
    return h(NPagedList, {items:['First','Second'],pageSize:1}, {
      default:({item}) => h(NTextView,{modelValue:item})
    })
  }
}})
globalThis.app.mount()`)
run(process.execPath, [cli[0], 'exports.js', 'exports-bundle.js'], directory)
const smoke = createTestGui(), context = {console, process:{getBuiltinModule:() => smoke.gui}}
runInNewContext(await readFile(resolve(directory,'exports-bundle.js'),'utf8'), context)
const {tree,rows,busy,text} = context.table
assert.equal(text(),'Loading')
busy.value = false
await tree.applied()
assert.equal(text(),'8/4')
rows.value.pop()
await tree.applied()
assert.equal(text(),'6/3')
rows.value.pop()
await tree.applied()
assert.equal(text(),'Empty')
tree.unmount()
assert.equal(context.live(), true)
assert.equal(context.accept(), 'accepted')
assert.equal(context.cancel(), undefined)
assert.equal(context.accept(), undefined)
assert.equal(smoke.all('textview')[0].props.text, 'First')
smoke.all('button').find(b => b.props.text === 'Next').events.activate()
await context.app.applied()
assert.equal(smoke.all('textview')[0].props.text, 'Second')
smoke.close()
assert.equal(context.live(), false)
console.log('PASS installed test GUI, paged text view, host factories, activation scope and Escape dispatch')
console.log('PASS installed tree app, paged table, formatting, loading and empty slots, one decision')
// Exercise the opt-in adapter from the installed package using public exports.
await writeFile(resolve(directory, 'query.graphql'), 'query Read { value }')
await writeFile(resolve(directory, 'Page.vue'), `<script>
import query from './query.graphql'
export default {
  data() {
    const client = this.$apollo.getClient()
    if (client !== this.$apollo.provider.clients.defaultClient) throw Error('Wrong query client')
    const cached = client.readQuery({query, variables:{slot:1}})
    if (client.readQuery({query, variables:{slot:2}}) !== null) throw Error('Expected a cache miss')
    return { count:cached.value, operation:query.name }
  },
  methods: {
    refresh() {
      this.count = this.$apollo.getClient().refetchQueries({include:[this.operation]})
    }
  }
}
</script>
<template><section><Action @click.stop="refresh"><template #title>
<span v-text="operation + ' ' + count" />
</template></Action></section></template>`)
await writeFile(resolve(directory, 'project.js'), `import { h } from 'vue'
import { createApp } from 'vue-nona-compat'
import { hostComponent, projectComponent, visibleNodes, readText, installQueries } from 'vue-nona-compat/adapter'
import Page from './Page.vue'
const shell = projectComponent(Page, {
  dispose() { console.log('closed') },
  configure(app) {
    let reads = 0
    app.use(installQueries, {
      query() { throw Error('Unexpected fetch while reading the cache') },
      refetchQueries({include}) {
        if (include.length !== 1 || include[0] !== 'Read') throw Error('Wrong refresh request')
        return ++reads
      },
      readQuery({query,variables}) {
        if (query.name !== 'Read') throw Error('Wrong query document')
        return variables.slot === 1 ? {value:0} : null
      }
    })
    app.component('Action', hostComponent('action', ['title']))
  },
  snapshot(vm) { return vm.operation + ' ' + vm.count },
  render(root, vm, caption) {
    const action = visibleNodes(root).find(n => n.type === 'action')
    if (readText(action) !== caption) throw Error('Stale committed caption')
    return h('button', {onClick:action.props.onClick}, caption)
  }
})
createApp(shell, {title:'Adapter',width:320,height:160}).mount()
console.log('ready')`)
await writeFile(resolve(directory, 'project-build.mjs'), `import {buildApplication} from 'vue-nona-compat/build'
import {nativeProfile} from 'vue-nona-compat/options'
import {queryDocuments} from 'vue-nona-compat/documents'
import {realpath} from 'node:fs/promises'
import {relative,isAbsolute,sep} from 'node:path'
const inputs = await buildApplication('project.js', 'project-bundle.js', {
  options:nativeProfile({elements:['section','span'],nativeEvents:true,textContent:true}),
  plugins:[queryDocuments()]
})
const root = await realpath('.')
for (const input of inputs) {
  const path = relative(root, await realpath(input))
  if (isAbsolute(path) || path === '..' || path.startsWith('..' + sep))
    throw Error('Dependency outside installed project ' + input)
}`)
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
console.log('PASS installed v-text, explicit client refresh and committed snapshot')
if (process.argv.includes('--elf')) {
  await writeFile(resolve(directory, 'App.vue'), component('Второй'))
  console.log(run(process.execPath, [...cli.slice(0,2), 'native', '--elf'], directory))
  await copyFile(resolve(directory,'native'), resolve(root,'out/consumer-native'))
  await copyFile(resolve(directory,'project-bundle.js'), resolve(root,'out/adapter-bundle.js'))
  await copyFile(resolve(directory,tarball), resolve(root,'out',tarball))
}
console.log('PASS installed tarball, offline reinstall, external SFC rebuild and validation')
