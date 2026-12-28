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
  assert.equal(first.readQuery(request), 'first')
  assert.equal(first.readQuery({...request, variables:{id:5}}), null)
  assert.equal(b.provider.clients.defaultClient.readQuery(request), 'second')
  b.app.unmount()
  await nextTick()
  assert.equal(first.readQuery(request), 'first')
  assert.deepEqual([a,b,c].map(x=>x.transport.calls), [0,0,0])
  console.log('PASS optional synchronous readQuery, identity, misses, no implicit fetch and isolated apps')
} finally { a.app.unmount(); c.app.unmount() }
