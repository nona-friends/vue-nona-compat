import assert from 'node:assert/strict'
import { mkdir, mkdtemp, readFile, writeFile, copyFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { spawnSync } from 'node:child_process'
import { runInNewContext } from 'node:vm'
import { createTestGui } from './test-gui.mjs'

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
if (process.argv.includes('--elf')) {
  await writeFile(resolve(directory, 'App.vue'), component('Второй'))
  console.log(run(process.execPath, [...cli.slice(0,2), 'native', '--elf'], directory))
  await copyFile(resolve(directory,'native'), resolve(root,'out/consumer-native'))
}
console.log('PASS installed tarball, offline reinstall, external SFC rebuild and validation', directory)
