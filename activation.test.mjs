import assert from 'node:assert/strict'
import { KeepAlive, h, nextTick, onUnmounted, ref, watch } from '@vue/runtime-core'
import { useActivationScope } from './adapter.js'
import { application } from './scene.js'
import { createTestGui } from './test-gui.mjs'
import { createTreeApp } from './tree-app.js'

assert.throws(() => useActivationScope(), /component setup/)

// Complete the work at a chosen lifecycle boundary, without a clock or a timer.
const published = []
function begin(scope) {
  const stillCurrent = scope.capture()
  let finish
  const ready = new Promise(resolve => { finish = resolve })
  const done = ready.then(value => {
    if (stillCurrent()) published.push(value)
  })
  return value => { finish(value); return done }
}

const driver = createTestGui()
const selected = ref('A')
const instances = []
const Page = {
  props: ['name'],
  setup({ name }) {
    const scope = useActivationScope()
    assert.equal(scope.active, true)
    assert.equal(scope.revision, 0)
    const page = { name, scope, initial: scope.capture(), finish: begin(scope), unmounts: 0 }
    instances.push(page)
    onUnmounted(() => { page.unmounts++ })
    return () => h('text', {}, name)
  }
}
const app = application(driver.gui, {
  render: () => h(KeepAlive, { max: 2 }, () => h(Page, { key: selected.value, name: selected.value }))
})
async function visit(name) {
  selected.value = name
  await nextTick()
  await app.applied()
  assert.deepEqual(driver.all('text').map(node => node.props.text), [name])
}

app.mount()
await visit('A')
const [a] = instances
assert.equal(a.initial(), true, 'initial activation must preserve captures made in setup')
assert.equal(a.scope.revision, 0)
await a.finish('initial')
assert.deepEqual(published, ['initial'])

const activity = [], revisions = []
const stopActivity = watch(() => a.scope.active, value => activity.push(value))
const stopRevision = watch(() => a.scope.revision, value => revisions.push(value))
const finishOld = begin(a.scope)
await visit('B')
const b = instances[1]
assert.equal(a.unmounts, 0)
assert.equal(a.scope.active, false)
assert.equal(a.scope.revision, 0)
assert.equal(a.initial(), false)
assert.equal(b.initial(), true)
const hidden = a.scope.capture()
const finishHidden = begin(a.scope)
assert.equal(hidden(), false)

await visit('A')
assert.equal(instances.length, 2, 'A should be restored from the cache')
assert.equal(a.scope.active, true)
assert.equal(a.scope.revision, 1)
assert.equal(a.initial(), false)
assert.equal(hidden(), false, 'a hidden capture must never become valid')
assert.equal(b.scope.active, false)
assert.deepEqual(activity, [false, true])
assert.deepEqual(revisions, [1])
stopActivity()
stopRevision()
await begin(a.scope)('current')
await finishOld('old visit')
await finishHidden('started while hidden')
assert.deepEqual(published, ['initial', 'current'])

// A second return advances the revision again. Evict A while B is retained.
await visit('B')
assert.equal(b.scope.revision, 1)
await visit('A')
assert.equal(a.scope.revision, 2)
const finishEvicted = begin(a.scope)
const beforeEviction = a.scope.capture()
await visit('B')
await visit('C')
const c = instances[2]
assert.equal(a.unmounts, 1)
assert.equal(a.scope.active, false)
assert.equal(a.scope.revision, 2)
assert.equal(b.unmounts, 0)
await visit('A')
const replacement = instances[3]
assert.notEqual(replacement.scope, a.scope)
assert.equal(replacement.initial(), true)
assert.equal(replacement.scope.revision, 0)
assert.equal(beforeEviction(), false, 'reusing a key must not revive an evicted instance')
await finishEvicted('evicted')
assert.deepEqual(published, ['initial', 'current'])

driver.close()
assert.equal(replacement.scope.active, false)
assert.equal(replacement.initial(), false)
assert.equal(c.scope.active, false)
assert.deepEqual(instances.map(p => p.unmounts), [1, 1, 1, 1])
await replacement.finish('closed')
await c.finish('closed while hidden')
await b.finish('closed after eviction')
assert.deepEqual(published, ['initial', 'current'])

// An ordinary component has no KeepAlive deactivation hook on removal.
const plain = createTreeApp(Page, { rootProps: { name: 'Plain' } })
plain.mount()
const last = instances.at(-1)
assert.equal(last.initial(), true)
plain.unmount()
assert.equal(last.unmounts, 1)
assert.equal(last.scope.active, false)
assert.equal(last.initial(), false)
assert.equal(last.scope.capture()(), false)
await last.finish('unmounted')
assert.deepEqual(published, ['initial', 'current'])

// Vue can still mount a child in an inactive, cached subtree.
const visible = ref(true), late = ref(false)
let childScope, fromHidden
const Child = {setup() {
  childScope = useActivationScope()
  fromHidden = begin(childScope)
  return () => h('text', null, 'Late')
}}
const Parent = {render:() => h('column', null, late.value ? [h(Child)] : [])}
const Empty = {render:() => h('text', null, 'Empty')}
const nested = createTreeApp({
  render:() => h(KeepAlive, null, () => h(visible.value ? Parent : Empty))
})
nested.mount()
visible.value = false
await nextTick()
late.value = true
await nextTick()
assert.equal(childScope.active, false)
visible.value = true
await nextTick()
assert.equal(childScope.active, true)
assert.equal(childScope.revision, 0)
assert.equal(childScope.capture()(), true)
await fromHidden('created while hidden')
assert.deepEqual(published, ['initial', 'current'])
visible.value = false
await nextTick()
visible.value = true
await nextTick()
assert.equal(childScope.revision, 1)
nested.unmount()
assert.equal(childScope.active, false)
console.log('PASS activation scope across initial mount, returns, eviction, close and direct unmount')
