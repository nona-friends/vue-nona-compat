import assert from 'node:assert/strict'
import { h, nextTick } from '@vue/runtime-core'
import { createTreeApp } from './tree-app.js'
import { installQueries } from './adapter.js'

const request = {query:{name:'items'}, variables:{id:4}}
function mount(label, enabled=true) {
  const transport = {
    label, calls:0,
    query() { this.calls++; throw Error('Cache reads must not issue a query') },
    ...(enabled ? {
      readQuery({query, variables}) {
        assert.equal(this, transport)
        assert.equal(query, request.query)
        return variables.id === 4 ? this.label : null
      }
    } : {})
  }
  const app = createTreeApp({
    render() { return h('text', null, 'demo') }
  }, {configure(a){a.use(installQueries, transport)}})
  const vm = app.mount()
  return {app, transport, provider:vm.$apollo.provider}
}
const a=mount('first'), b=mount('second'), c=mount('unused',false)
try {
  assert.equal(c.provider, undefined)
  const first = a.provider.clients.defaultClient
  assert.equal(a.provider.defaultClient, first)
  assert.equal('cache' in first, false)
  assert.equal(first.readQuery(request), 'first')
  assert.equal(first.readQuery({...request, variables:{id:5}}), null)
  assert.equal(b.provider.clients.defaultClient.readQuery(request), 'second')
  b.app.unmount()
  await nextTick()
  assert.equal(first.readQuery(request), 'first')
  assert.deepEqual([a,b,c].map(x=>x.transport.calls), [0,0,0])
  console.log('PASS optional synchronous readQuery, identity, misses, no implicit fetch and isolated apps')
} finally { a.app.unmount(); c.app.unmount() }

// Explicit application cache, independent of the transport-level read hook.
function withCache(cache, options={}) {
  let queries = 0
  const transport = {
    cache,
    query() { queries++; throw Error('Unexpected transport lookup') },
    ...options
  }
  const app = createTreeApp({
    created() {
      assert.equal(this.$apollo.provider?.defaultClient, this.$apollo.provider?.clients.defaultClient)
    },
    render() { return h('text', null, 'edit') }
  }, {configure(a){ a.use(installQueries, transport) }})
  return {app, provider:app.mount().$apollo.provider, calls:() => queries, transport}
}
function localCache() {
  const entries = new Map([[4,'demo']])
  const cache = Object.freeze({
    readQuery(args) {
      assert.equal(this, cache)
      assert.equal(args, request)
      return entries.get(args.variables.id) ?? null
    },
    writeQuery(args, value) {
      assert.equal(this, cache)
      entries.set(args.variables.id, value)
    },
    evict({id}) {
      assert.equal(this, cache)
      return entries.delete(id)
    }
  })
  return cache
}
const store = localCache()
const one = withCache(store)
const two = withCache(localCache(), {
  readQuery(args) {
    assert.equal(this, two.transport)
    assert.equal(args, request)
    return 'local copy'
  }
})
const disabled = [null, false, 'memory'].map(value => withCache(value))
try {
  const first = one.provider.defaultClient
  const second = two.provider.clients.defaultClient
  assert.equal(first.cache, store)
  assert.equal(first.readQuery, undefined)
  assert.equal(first.cache.readQuery(request), 'demo')
  assert.equal(first.cache.evict({id:4}), true)
  assert.equal(first.cache.readQuery(request), null)
  assert.equal(second.readQuery(request), 'local copy')
  assert.equal(second.cache.readQuery(request), 'demo')
  first.cache.writeQuery(request, 'updated')
  one.app.unmount()
  await nextTick()
  assert.equal(store.readQuery(request), 'updated')
  assert.equal(second.cache.readQuery(request), 'demo')
  for (const item of disabled) assert.equal(item.provider, undefined)
  for (const item of [one, two, ...disabled]) assert.equal(item.calls(), 0)
  console.log('PASS application cache identity, explicit eviction, aliases, isolation and no implicit fetch')
} finally {
  for (const item of [one, two, ...disabled]) item.app.unmount()
}
