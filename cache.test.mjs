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
  const apollo = app.mount().$apollo
  return {app, apollo, provider:apollo.provider, calls:() => queries, transport}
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
  assert.equal(one.apollo.getClient(), first)
  assert.equal(first.refetchQueries, undefined)
  for (const item of disabled) {
    assert.equal(item.provider, undefined)
    assert.equal(item.apollo.getClient, undefined)
  }
  for (const item of [one, two, ...disabled]) assert.equal(item.calls(), 0)
  console.log('PASS application cache identity, explicit eviction, aliases, isolation and no implicit fetch')
} finally {
  for (const item of [one, two, ...disabled]) item.app.unmount()
}

// Refresh is explicit. The application decides which queries and scopes to refresh.
const document = Object.freeze({name:'items'})
const options = { include:[document] }
const result = Promise.resolve(['fresh'])
const failure = Error('offline')
const seen = []
const refresh = withCache(null, {
  mutate(args) { return args },
  refetchQueries(args) {
    assert.equal(this, refresh.transport)
    seen.push(args)
    return args === options ? result : Promise.reject(failure)
  }
})
const other = withCache(localCache(), {
  refetchQueries() { return 'another app' }
})
const unavailable = withCache(null, {refetchQueries:true})
try {
  const update = { mutation:'save', refetchQueries:[document] }
  assert.equal(refresh.apollo.mutate(update), update)
  assert.deepEqual(seen, [])
  const client = refresh.apollo.getClient()
  assert.equal(client, refresh.provider.defaultClient)
  assert.equal(client, refresh.provider.clients.defaultClient)
  assert.equal(client, refresh.apollo.getClient('defaultClient'))
  assert.throws(() => refresh.apollo.getClient('other'), /Unknown query client/)
  assert.equal(client.query, undefined)
  assert.equal(client.cache, undefined)
  assert.equal(client.readQuery, undefined)
  assert.equal(client.refetchQueries(options), result)
  assert.equal(seen[0], options)
  assert.equal(seen[0].include[0], document)
  assert.equal(other.apollo.getClient().refetchQueries(options), 'another app')
  await assert.rejects(client.refetchQueries({include:[]}), error => error === failure)
  assert.equal(unavailable.apollo.getClient, undefined)
  assert.equal(seen.length, 2)
  assert.equal(refresh.calls() + other.calls() + unavailable.calls(), 0)
  console.log('PASS explicit client refresh, identity, receiver, rejection and app isolation')
} finally {
  for (const item of [refresh, other, unavailable]) item.app.unmount()
}
