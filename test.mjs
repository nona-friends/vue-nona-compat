import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { runInNewContext } from 'node:vm'
import { compile } from './sfc.mjs'
import { host, node } from './tree.js'
import { application } from './scene.js'
import { h, ref, nextTick } from '@vue/runtime-core'

const parent = node('column')
const a = node('button'), b = node('#comment')
host.insert(a, parent)
host.insert(b, parent, a)
assert.equal(host.nextSibling(b), a)
host.insert(a, parent, b)
assert.equal(host.parentNode(a), parent)
assert.equal(host.nextSibling(a), b)
host.patchProp(a, 'onClick', null, () => {})
host.patchProp(a, 'onClick', a.props.onClick, null)
assert.ok(!('onClick' in a.props))
host.remove(a)
assert.equal(host.parentNode(a), null)

const fixture = body => '<script setup>import { NText } from "vue-nona-compat"</script>\n<template>' + body + '</template>'
for (const bad of ['<div/>','<NText v-html="a"/>','<Unknown/>']) {
  assert.throws(() => compile(fixture(bad), 'Bad.vue'), /Bad.vue:2/)
}
assert.doesNotMatch(compile(fixture('<NText>A</NText>'.repeat(30)), 'Static.vue'), /createStaticVNode/)

let window, subscriptions = 0
class Element {
  constructor(type, props, children) {
    this.type = type
    this.props = props
    this.children = children
    this.events = {}
  }
  on(key, fn) {
    assert.ok(!this.events[key])
    this.events[key] = fn
    subscriptions++
    return () => { subscriptions--; delete this.events[key] }
  }
  update(p) { Object.assign(this.props, p) }
  setChildren(c) { this.children = c }
  dispose() { this.dead = true }
  all(type) {
    return [ ...(this.type === type ? [this] : []), ...this.children.flatMap(c => c.all(type)) ]
  }
}
class Window {
  constructor(opts) { window = this; this.opts = opts }
  setRoot(el) { this.root = el; return this }
  open() {}
  dispose() { this.dead = true }
}
const gui = { Window, Element }
const logs = []
runInNewContext(readFileSync('out/demo.js','utf8'), {
  console: { log: (...args) => logs.push(args.join(' ')), error: console.error },
  process: { getBuiltinModule(name) { assert.equal(name,'nona:gui'); return gui } }
})
const all = type => window.root.all(type)
const input = all('entry')[0]
const settle = () => new Promise(resolve => setImmediate(resolve))
async function search(text) {
  input.props.text = text
  input.events.input({ text })
  await settle()
  assert.equal(all('entry')[0], input)
}
const labels = () => all('text').map(el => el.props.text)
assert.ok(labels().includes('Найдено служб: 2'))
const first = all('row')[0]
all('button')[1].events.activate()
await settle()
assert.equal(all('button')[1].props.text, 'Остановить')
all('button')[0].events.activate()
await settle()
assert.equal(all('row')[1], first)
assert.equal(all('button')[2].props.text, 'Остановить')
await search(' ГЕН ')
assert.ok(labels().includes('Генератор') && !labels().includes('Сервер'))
await search('нет')
assert.ok(labels().includes('Ничего не найдено'))
assert.equal(subscriptions, 2)
for (let i = 0; i < 100; i++) {
  await search('')
  assert.equal(subscriptions, 4)
  await search('нет')
  assert.equal(subscriptions, 2)
}
await search('')
assert.equal(all('row').length, 2)
all('button')[1].events.activate()
await settle()
assert.equal(logs.filter(line => line.startsWith('rows ')).at(-1), 'rows 2-,1+')
window.opts.onEvent({ type: 'close' })
assert.equal(logs.at(-1), 'closed')
assert.equal(subscriptions, 0)

const model = ref('A')
const listening = ref(true)
let calls = 0
const app = application(gui, { setup: () => () => h('entry', {
  modelValue: model.value, 'onUpdate:modelValue': listening.value ? value => {
    calls++
    if (value.startsWith('!')) return
    model.value = value.trim()
  } : null
}) }, {})
app.mount()
await app.applied()
model.value = 'B'
await nextTick()
await app.applied()
assert.equal(all('entry')[0].props.text, 'B')
assert.equal(calls, 0)
const field = all('entry')[0]
function edit(text) {
  field.props.text = text
  field.events.input({ text })
}
edit('!rejected')
await app.applied()
assert.equal(field.props.text, 'B', 'rejected edit must restore the model')
assert.equal(calls, 1)
const updates = []
const update = field.update.bind(field)
field.update = patch => { updates.push(patch); update(patch) }
edit('!temporary')
edit('LATEST')
await app.applied()
assert.equal(field.props.text, 'LATEST')
assert.equal(updates.length, 0, 'accepted edits must not rewrite the widget')
assert.equal(all('entry')[0], field)
assert.equal(calls, 3)
edit(' LATEST ')
await app.applied()
assert.equal(field.props.text, 'LATEST')
assert.equal(updates.length, 1)
listening.value = false
await app.applied()
edit('ignored')
await app.applied()
assert.equal(calls, 4)
assert.equal(field.props.text, 'LATEST')
edit('closing')
const closing = app.applied()
app.unmount()
await closing
assert.equal(field.props.text, 'closing')
assert.equal(subscriptions, 0)
console.log('PASS tree, SFC, demo, 100 cycles, model, close')
