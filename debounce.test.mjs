import assert from 'node:assert/strict'
import { mock } from 'node:test'
import { h, nextTick, ref } from '@vue/runtime-core'
import { createTreeApp } from './tree-app.js'
import { installQueries } from './adapter.js'

const clock = mock.timers
clock.enable({apis:['setTimeout']})
const turn = async () => { await nextTick(); await Promise.resolve(); await nextTick() }

function component() {
  const text = ref('a'), skip = ref(false)
  const calls = [], updates = [], errors = [], loading = [], observers = []
  const transport = {
    query({query, variables}) {
      return new Promise((resolve,reject) => calls.push({
        name:query, term:variables.term, variables, reply:value => resolve({data:{match:value}}), reject
      }))
    },
    observe({variables},notify) {
      const sub = {term:variables.term,notify,count:0}
      observers.push(sub)
      return () => sub.count++
    }
  }
  const app = createTreeApp({
    data:() => ({match:null,extra:null}),
    apollo:{
      match:{
        query:'items', variables:() => ({term:text.value}), debounce:500, skip:() => skip.value,
        watchLoading:state => loading.push(state),
        result:({data}) => updates.push(data.match), error:e => errors.push(e.message)
      }
    },
    render(){ return h('text',null,String(this.match)) }
  },{configure(a){ a.use(installQueries, transport) }})
  const vm = app.mount()
  return {app, vm, text, skip, calls, observers, updates, errors, loading, handle:vm.$apollo.queries.match}
}

try {
  const x = component()
  assert.equal(x.calls.length, 0, 'the initial reactive variables use the same debounce interval')
  assert.equal(x.handle.loading,true)
  clock.tick(400)
  await turn()
  x.text.value='аб'
  await turn()
  clock.tick(499)
  await turn()
  x.text.value='абв'
  await turn()
  clock.tick(499)
  await turn()
  assert.equal(x.calls.length,0)
  assert.equal(x.observers.length,0)
  clock.tick(1)
  await turn()
  assert.deepEqual(x.calls.map(r=>r.term),['абв'])
  assert.equal(x.observers.length,1)
  x.text.value='new'
  await turn()
  assert.equal(x.observers[0].count,1)
  x.observers[0].notify()
  x.calls[0].reply('stale')
  await turn()
  assert.equal(x.vm.match,null)
  assert.deepEqual(x.updates,[])
  assert.equal(x.handle.loading,true)
  assert.equal(x.calls.length,1)
  clock.tick(500)
  await turn()
  x.text.value='latest'
  await turn()
  x.calls[1].reject(Error('stale'))
  await turn()
  assert.deepEqual(x.errors,[])
  clock.tick(500)
  await turn()
  x.calls[2].reply('final')
  await turn()
  assert.deepEqual(x.calls.map(r=>r.term),['абв','new','latest'])
  assert.deepEqual(x.updates,['final'])
  assert.deepEqual(x.loading,[true,false])
  assert.equal(x.vm.match,'final')
  x.app.unmount()
  assert.ok(x.observers.every(o=>o.count===1))
  console.log('PASS reactive variable debounce, stale result, stale error and observers')

  const left = component(), right = component()
  left.text.value='left'
  right.text.value='right'
  await turn()
  clock.tick(450)
  await turn()
  left.skip.value=true
  await turn()
  assert.equal(left.handle.loading,false)
  clock.tick(50)
  await turn()
  assert.equal(left.calls.length,0)
  assert.deepEqual(right.calls.map(r=>r.term),['right'])
  right.calls[0].reply('right')
  left.skip.value=false
  await turn()
  clock.tick(100)
  await turn()
  const manual=left.handle.refetch({term:'now'})
  assert.deepEqual(left.calls.map(r=>r.term),['now'])
  left.calls[0].reply('manual')
  await manual
  clock.tick(500)
  await turn()
  assert.deepEqual(left.updates,['manual'])
  assert.equal(left.calls.length,1)
  assert.equal(right.vm.match,'right')
  const page=left.handle.fetchMore({updateQuery:(_,ctx)=>ctx.fetchMoreResult})
  left.text.value='pending'
  await turn()
  left.calls[1].reply('old page')
  await page
  assert.equal(left.vm.match,'manual')
  assert.equal(await left.handle.fetchMore({updateQuery(){throw Error('stale')}}),undefined)
  left.app.unmount()
  right.app.unmount()
  clock.tick(1000)
  await turn()
  assert.equal(left.calls.length,2)
  assert.deepEqual(left.loading,[true,false,true,false,true,false])
  console.log('PASS isolated timers, skip, immediate manual refetch, superseded pages and disposal')

  const sameTurn=component()
  const first=sameTurn.handle.refetch({before:'old'})
  sameTurn.calls[0].reply('first')
  await first
  await turn()
  sameTurn.text.value='new'
  const next=sameTurn.handle.refetch({after:'cursor'})
  assert.deepEqual(sameTurn.calls[1].variables,{term:'new',after:'cursor'})
  await turn()
  sameTurn.calls[1].reply('page')
  await next
  await turn()
  clock.tick(500)
  await turn()
  assert.equal(sameTurn.calls.length,2,'a queued watcher must not repeat the manual request')
  assert.deepEqual(sameTurn.updates,['first','page'])
  assert.equal(sameTurn.handle.loading,false)
  sameTurn.skip.value=true
  await sameTurn.handle.refetch({after:'ignored'})
  sameTurn.skip.value=false
  sameTurn.text.value='later'
  await turn()
  clock.tick(500)
  await turn()
  assert.equal(sameTurn.calls.length,3)
  assert.deepEqual(sameTurn.calls[2].variables,{term:'later'})
  sameTurn.calls[2].reply('later')
  await turn()
  sameTurn.app.unmount()
  console.log('PASS same-turn filter and refetch preserve the new cursor, skip and later input')

  const race=component()
  clock.tick(500)
  await turn()
  // Queue the old continuation before Vue queues its automatic pre-flush.
  race.calls[0].reply('obsolete')
  race.text.value='intermediate'
  race.text.value='second'
  await turn()
  assert.deepEqual(race.updates,[])
  assert.equal(race.vm.match,null)
  assert.deepEqual(race.loading,[true])
  clock.tick(500)
  await turn()
  assert.deepEqual(race.calls.map(c=>c.term),['a','second'])
  race.calls[1].reject(Error('obsolete'))
  race.text.value='final'
  race.observers[1].notify()
  assert.equal(race.calls.length,2,'the old observer must be inert before pre-flush')
  await turn()
  assert.deepEqual(race.errors,[])
  clock.tick(500)
  await turn()
  race.calls[2].reply('current')
  await turn()
  const oldPage=race.handle.fetchMore({updateQuery:(_,ctx)=>ctx.fetchMoreResult})
  race.calls[3].reply('obsolete page')
  race.skip.value=true
  const skipped=race.handle.fetchMore({updateQuery:(_,ctx)=>ctx.fetchMoreResult})
  assert.equal(race.calls.length,4)
  await Promise.all([oldPage,skipped])
  await turn()
  assert.deepEqual(race.updates,['current'])
  assert.deepEqual(race.loading,[true,false])
  race.app.unmount()
  assert.ok(race.observers.every(o=>o.count===1))
  console.log('PASS stale replies, errors, observer notifications and pages are invalidated before pre-flush')

  const dynamic=component()
  dynamic.skip.value=true
  await turn()
  const add=option=>dynamic.vm.$apollo.addSmartQuery('extra',{query:'extra',debounce:500,...option})
  add({variables:()=>({term:'drop'})})
  add({variables:{term:'static'}})
  assert.deepEqual(dynamic.calls.map(r=>r.term),['static'])
  dynamic.calls[0].reply(0)
  await turn()
  const doc=ref('first')
  add({query:()=>doc.value, variables:{term:'fixed'}})
  assert.equal(dynamic.calls[1].name,'first')
  doc.value='second'
  await turn()
  clock.tick(499)
  await turn()
  assert.equal(dynamic.calls.length,2)
  clock.tick(1)
  await turn()
  assert.equal(dynamic.calls[2].name,'second')
  const noWait=add({variables:()=>({term:'zero'}),debounce:0})
  assert.equal(noWait.loading,true)
  assert.equal(dynamic.calls[3].term,'zero')
  assert.throws(()=>add({debounce:-5}),RangeError)
  dynamic.app.unmount()
  clock.tick(1000)
  await turn()
  assert.equal(dynamic.calls.length,4)
  console.log('PASS replacement, static variables, dynamic document and zero delay')
} finally {
  clock.reset()
}
