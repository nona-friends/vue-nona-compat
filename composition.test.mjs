import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { runInNewContext } from 'node:vm'

let window
let listeners = 0
class Element {
  constructor(kind, props, children) {
    this.kind = kind
    this.props = {...props}
    this.children = children
    this.events = {}
  }
  update(patch) { Object.assign(this.props, patch) }
  setChildren(children) { this.children = children }
  on(name, callback) {
    assert.ok(!this.events[name])
    this.events[name] = callback
    listeners++
    return () => { delete this.events[name]; listeners-- }
  }
  dispose() { this.disposed = true }
}
class Window {
  constructor(options) { this.options = options; window = this }
  setRoot(root) { this.root = root; return this }
  open() {}
  dispose() {}
}
runInNewContext(readFileSync('out/composition.js','utf8'), {
  console, process:{getBuiltinModule: () => ({Element,Window})}
})
const walk = node => [node, ...node.children.flatMap(walk)]
const all = kind => walk(window.root).filter(node => node.kind === kind)
const labels = () => all('text').map(n => n.props.text)
const settle = () => new Promise(resolve => setImmediate(resolve))
async function click(text) {
  all('button').find(n => n.props.text === text).events.activate()
  await settle()
}
assert.ok(labels().includes('Outer') && labels().includes('Inner'))
assert.ok(labels().includes('Items: A B!'), labels())
const field = all('entry')[0]
const row = all('row')[0]
const action = all('button')[0]
await click('A action')
assert.ok(labels().includes('Count 1'))
assert.equal(labels().filter(text => text === 'Injected 1').length, 2)
await click('Reverse')
assert.ok(labels().includes('Items: B A!'))
assert.equal(all('row')[1], row)
assert.equal(all('button')[1], action)
await click('A action')
assert.ok(labels().includes('Count 11'))
assert.equal(labels().filter(text => text === 'Injected 11').length, 2)
const baseline = listeners
for (let i=0; i<100; i++) {
  const old = all('entry')[1]
  await click('Toggle editor')
  assert.ok(old.disposed && !old.events.input)
  assert.equal(listeners, baseline - 1)
  assert.ok(labels().includes('Items: B A'))
  await click('Toggle editor')
  assert.equal(listeners, baseline)
  assert.equal(all('entry')[0], field)
}
window.options.onEvent({type:'close'})
assert.equal(listeners, 0)
console.log('PASS nested named slots, fragments, keyed movement, handlers and 100 editor lifetimes')
