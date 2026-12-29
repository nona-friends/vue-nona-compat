import assert from 'node:assert/strict'
import { KeepAlive, h, nextTick, onUnmounted, ref, watch } from '@vue/runtime-core'
import { useActivationScope } from './adapter.js'
import { application } from './scene.js'
import { createTestGui } from './test-gui.mjs'
import { createTreeApp } from './tree-app.js'

assert.throws(() => useActivationScope(), /component setup/)

// Complete the work at a chosen lifecycle boundary, without a clock or a timer.
const published = []
function begin(scope, output = published) {
  const stillCurrent = scope.capture()
  let finish
  const ready = new Promise(resolve => { finish = resolve })
  const done = ready.then(value => {
    if (stillCurrent()) output.push(value)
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

// One confirmation or cancellation can win before Vue draws the next scene.
{
  const visible = ref(true), selection = ref('A'), version = ref(0)
  const calls = []
  let actions
  const Editor = { setup() {
    const scope = useActivationScope({ invalidateOn:selection })
    return () => {
      const guard = scope.beginRender()
      const confirm = guard.once(), choose = guard.once()
      const label = selection.value + version.value
      actions = {
        guard, confirm,
        save:confirm(function (...args) {
          calls.push([label, this, ...args])
          actions.cancel()
          return this
        }),
        cancel:confirm(() => calls.push('cancel')),
        next:choose(() => calls.push('next')),
        back:choose(() => calls.push('back')),
        ordinary:guard(() => calls.push('ordinary'))
      }
      return h('button', { onClick:actions.save }, label)
    }
  }}
  const Other = { render:() => h('text', null, 'Other') }
  const pages = createTreeApp({
    render:() => h(KeepAlive, null, () => h(visible.value ? Editor : Other))
  })
  pages.mount()
  await pages.applied()
  const receiver = {}, original = actions
  assert.throws(() => original.confirm(false), TypeError)
  assert.equal(original.save.call(receiver, 3, 8), receiver)
  assert.equal(original.save(), undefined)
  assert.equal(original.cancel(), undefined)
  original.next()
  original.back()
  original.ordinary()
  original.ordinary()
  assert.deepEqual(calls, [['A0', receiver, 3, 8], 'next', 'ordinary', 'ordinary'])

  const later = original.guard.once()(() => 'expired')
  version.value++
  await pages.applied()
  assert.equal(later(), undefined)
  assert.equal(original.guard.once()(() => 'old')(), undefined)
  actions.cancel()
  assert.equal(actions.save(), undefined)
  assert.equal(calls.at(-1), 'cancel')
  const reject = actions.guard.once(), fail = new Error('failed')
  assert.throws(reject(() => { throw fail }), error => error === fail)
  assert.equal(reject(() => 'retry')(), undefined)
  const asyncGroup = actions.guard.once()
  const result = Promise.reject(fail)
  const first = asyncGroup(() => result)()
  assert.equal(first, result)
  assert.equal(asyncGroup(() => 'too early')(), undefined)
  await assert.rejects(first, error => error === fail)
  assert.equal(asyncGroup(() => 'too late')(), undefined)

  const old = actions.next
  selection.value = 'B'
  selection.value = 'A'
  assert.equal(old(), undefined)
  await pages.applied()
  const fromActive = actions.save
  visible.value = false
  await pages.applied()
  assert.equal(fromActive(), undefined)
  visible.value = true
  await pages.applied()
  assert.equal(fromActive(), undefined)
  assert.equal(actions.save.call(receiver), receiver)
  const removed = actions.back
  pages.unmount()
  assert.equal(removed(), undefined)
  assert.equal(calls.length, 6)
}
console.log('PASS independent decision groups, reentry, errors and retained pages')

// One retained view can replace every row without changing its route or selection.
{
  const shown = ref(true), selection = ref('items'), row = ref('first')
  const calls = [], responses = []
  let view, handlers, oldFactory
  const Table = {
    setup() {
      view = useActivationScope({ invalidateOn: selection })
      return () => {
        const guard = view.beginRender()
        oldFactory = guard
        const value = row.value
        return h('button', {
          onClick: guard(function (prefix, suffix) {
            calls.push(value)
            return this.id + prefix + value + suffix
          }),
          onCancel: guard(() => value)
        }, value)
      }
    }
  }
  const shell = createTreeApp({
    render: () => h(KeepAlive, null, () => h(shown.value ? Table : Empty))
  }, { commit(root) {
    const button = root.children.find(n => n.type === 'button')
    if (button) handlers = { ...button.props }
  } })
  shell.mount()
  await shell.applied()
  const initial = handlers, bindFirst = oldFactory
  const pending = begin(view, responses)
  assert.throws(() => bindFirst(undefined), TypeError)
  assert.equal(initial.onClick.call({ id:'a' }, ':', '!'), 'a:first!')
  assert.equal(initial.onCancel(), 'first')
  const shadowed = Object.assign(function (suffix) { return this.id + suffix }, { apply: null })
  assert.equal(bindFirst(shadowed).call({ id:'active' }, '!'), 'active!')
  const fail = bindFirst(() => { throw Error('application error') })
  assert.throws(fail, /application error/)

  row.value = 'second'
  assert.equal(initial.onCancel(), 'first', 'ordinary ref changes wait for the next render')
  await shell.applied()
  assert.equal(initial.onClick(), undefined)
  assert.equal(initial.onCancel(), undefined)
  assert.equal(fail(), undefined)
  assert.equal(bindFirst(() => 'late')(), undefined)
  assert.equal(handlers.onClick.call({ id:'b' }, '/', '?'), 'b/second?')
  assert.deepEqual(calls, ['first', 'second'])
  await pending('same visit')
  assert.deepEqual(responses, ['same visit'], 'a render must not cancel an unrelated read')
  const second = handlers.onCancel
  selection.value = 'other'
  selection.value = 'items'
  assert.equal(second(), undefined, 'invalidateOn takes effect synchronously')
  await shell.applied()
  assert.equal(second(), undefined)
  assert.equal(handlers.onCancel(), 'second')
  assert.equal(view.revision, 0)

  const previous = handlers.onCancel
  shown.value = false
  await shell.applied()
  assert.equal(previous(), undefined)
  const hidden = view.beginRender()(() => 'hidden')
  shown.value = true
  await shell.applied()
  assert.equal(previous(), undefined)
  assert.equal(hidden(), undefined)
  assert.equal(handlers.onCancel(), 'second')
  assert.equal(view.revision, 1)
  const fresh = handlers.onCancel
  shell.unmount()
  assert.equal(fresh(), undefined)
  assert.equal(view.beginRender()(() => 'unmounted')(), undefined)
  console.log('PASS render handlers expire on redraw, selection change, deactivation and close')
}

for (const kind of ['ref', 'getter', 'list']) {
  const activeTab = ref('A'), sort = ref('asc'), shown = ref(true)
  const results = [], changes = []
  let scope, click, reads = 0
  const order = () => { reads++; return sort.value }
  const invalidateOn = kind === 'ref' ? activeTab : kind === 'getter' ? order : [activeTab, order]
  const Results = {setup() {
    scope = useActivationScope({invalidateOn})
    return () => {
      // Only capture() can cause a new handler to reach this button.
      const current = scope.capture()
      return h('button', {onClick: () => current()}, 'Apply')
    }
  }}
  const pages = createTreeApp({
    render: () => h(KeepAlive, null, () => h(shown.value ? Results : Empty))
  }, {commit(root) {
    click = root.children.find(node => node.type === 'button')?.props.onClick
  }})
  pages.mount()
  await pages.applied()
  const stop = watch([() => scope.active, () => scope.revision], value => changes.push(value), {flush:'sync'})
  const first = click
  assert.equal(first(), true)
  const source = kind === 'getter' ? sort : activeTab
  const original = source.value
  source.value = original
  await pages.applied()
  assert.equal(first(), true, kind + ': equal assignment keeps the current capture')

  const finish = begin(scope, results)
  source.value = kind === 'getter' ? 'desc' : 'B'
  assert.equal(first(), false, kind + ': invalidate before the next tick')
  const intermediate = scope.capture()
  assert.equal(intermediate(), true)
  source.value = original
  assert.equal(first(), false, kind + ': returning to the same value must not revive a handler')
  assert.equal(intermediate(), false)
  await pages.applied()
  assert.notEqual(click, first)
  assert.equal(click(), true, kind + ': publish a fresh handler after the round trip')

  if (kind === 'list') {
    const afterTab = click
    sort.value = 'desc'
    assert.equal(afterTab(), false, 'the second source invalidates independently')
    await pages.applied()
    assert.equal(click(), true)
  }
  await begin(scope, results)('new')
  await finish('stale')
  assert.deepEqual(results, ['new'])
  assert.equal(scope.active, true)
  assert.equal(scope.revision, 0)
  assert.deepEqual(changes, [], 'changing a source must not start a new visit')
  stop()

  const beforeHiding = click
  shown.value = false
  await pages.applied()
  const whileHidden = scope.capture()
  const pending = begin(scope, results)
  source.value = 'hidden'
  assert.equal(scope.active, false)
  assert.equal(scope.capture()(), false)
  shown.value = true
  await pages.applied()
  assert.equal(beforeHiding(), false)
  assert.equal(whileHidden(), false)
  assert.equal(scope.revision, 1)
  assert.equal(click(), true)
  await pending('hidden')

  const lastHandler = click
  const lateResult = begin(scope, results)
  pages.unmount()
  const readsAtUnmount = reads
  source.value = original
  await nextTick()
  assert.equal(reads, readsAtUnmount, 'unmount stops the source watcher')
  assert.equal(scope.active, false)
  assert.equal(lastHandler(), false)
  assert.equal(scope.capture()(), false)
  await lateResult('removed')
  assert.deepEqual(results, ['new'])
}
console.log('PASS activation scope invalidation by ref, getter and multiple sources')

{
  const driver = createTestGui()
  const calls = []
  const view = application(driver.gui, {render:() => h('text',null,'Editor')})
  view.mount()
  view.addShortcut(0xff0d,4,() => calls.push('save'))
  view.addShortcut(0xff0d,5,() => calls.push('publish'))
  view.addShortcut(0xff1b,0,() => calls.push('cancel'))
  const saved = driver.shortcut(0xff0d,4)
  assert.deepEqual(calls, ['save'])
  assert.equal(saved, true)
  assert.equal(driver.shortcut(0xff0d,5), true)
  assert.equal(driver.shortcut(0xff1b,4), false)
  assert.equal(driver.shortcut(0xff0d,0), false)
  assert.equal(driver.shortcut(0xff1b,0), true)
  driver.shortcut()
  assert.deepEqual(calls, ['save','publish','cancel','cancel'])
  driver.close()
  assert.equal(driver.shortcut(0xff0d,4), false)
  assert.equal(driver.shortcut(0xff0d,5), false)
  assert.equal(driver.shortcut(0xff1b,0), false)
  assert.equal(calls.length, 4)
}
{
  const driver = createTestGui()
  const win = new driver.gui.Window({})
  const calls = []
  const first = win.addShortcut(1,0,function () {
    assert.equal(this,win)
    calls.push('first')
  })
  const second = win.addShortcut(1,0,function () {
    assert.equal(this,win)
    calls.push('second')
    return 'latest'
  })
  assert.equal(driver.shortcut(1,0),true)
  assert.equal(driver.shortcut(),'latest')
  second()
  second()
  assert.equal(driver.shortcut(1,0),true)
  first()
  assert.equal(driver.shortcut(1,0),false)
  assert.deepEqual(calls,['second','second','first'])
}
console.log('PASS test shortcuts select exact keys and modifiers and release on close')
