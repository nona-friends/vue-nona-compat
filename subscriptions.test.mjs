import assert from 'node:assert/strict'
import { h, ref, nextTick } from '@vue/runtime-core'
import { createTreeApp } from './tree-app.js'
import { installQueries } from './adapter.js'

const id=ref(1), hidden=ref(false), paused=ref(false), room=ref('a')
const channel=ref('view')
let refresh
const pending=[], streams=[], seen=[], errors=[], commands=[]
const client={
 query({variables}){return new Promise(resolve=>pending.push(n=>resolve({data:{total:n,id:variables.id}})))},
 mutate(args){assert.equal(this,client);commands.push(args);return Promise.resolve('ok')},
 subscribe(args){
  assert.equal(this,client)
  return {subscribe(observer){
   const stream={args,...observer,closed:0}
   streams.push(stream)
   const close=()=>{stream.closed++}
   return args.query==='notifications'?close:{unsubscribe:close}
  }}
 }
}
const tree=createTreeApp({
 data:()=>({count:0}),
 apollo:{
  count:{query:'totals',variables(){return {id:id.value}},skip:()=>hidden.value,
   update:data=>data.total,result({data}){seen.push(data.total)},
   subscribeToMore:[
    {document:'adds',variables(){return {room:room.value}},skip:()=>paused.value,
     updateQuery(previous,{subscriptionData,variables}){
      assert.equal(this.count,previous.total)
      assert.equal(variables.room,room.value)
      if(subscriptionData.data.refresh)refresh=this.$apollo.queries.count.refetch()
      if(subscriptionData.data.delta)return {...previous,total:previous.total+subscriptionData.data.delta}
     },onError:e=>errors.push(e.message)},
    {document:'clear',updateQuery:old=>({...old,total:0})}
   ]},
  $subscribe:{notes:{query:'notifications',skip:()=>hidden.value,
   context(){return {tag:channel.value}},result(event){seen.push(event.data.message)}}}
 },
 render(){return h('text',null,String(this.count))}
},{configure(app){app.use(installQueries,client)}})
const vm=tree.mount()
const active=()=>streams.filter(s=>!s.closed).map(s=>s.args.query).sort()
const last=name=>streams.filter(s=>s.args.query===name).at(-1)
const flush=async()=>{await nextTick();await nextTick()}
assert.deepEqual(active(),['notifications'])
assert.equal(pending.length,1)
assert.deepEqual(last('notifications').args.context,{tag:'view'})
assert.equal(await vm.$apollo.mutate({mutation:'save'}),'ok')
assert.deepEqual(commands,[{mutation:'save'}])
pending[0](2);await flush()
assert.deepEqual(active(),['adds','clear','notifications'])
const first=last('adds')
first.next({data:{delta:1}})
first.next({data:{delta:2}})
first.next({data:{delta:0}})
last('notifications').next({data:{message:'ok'}})
assert.deepEqual(seen,[2,3,5,'ok'])
assert.equal(vm.count,5)
const oldNotes=last('notifications'),beforeChanges=streams.length
const queued=Promise.resolve().then(()=>oldNotes.next({data:{message:'late'}}))
channel.value='other'
channel.value='view'
oldNotes.next({data:{message:'stale'}})
assert.equal(seen.at(-1),'ok')
assert.equal(streams.length,beforeChanges)
await queued
await flush()
assert.equal(seen.at(-1),'ok')
assert.equal(oldNotes.closed,1)
assert.equal(streams.length,beforeChanges+1)
room.value='b'
first.next({data:{delta:50}})
first.error(Error('stale stream'))
assert.equal(vm.count,5)
assert.deepEqual(errors,[])
await flush()
first.next({data:{delta:50}})
assert.equal(first.closed,1)
last('adds').error(Error('offline'))
assert.deepEqual(errors,['offline'])
paused.value=true
last('adds').next({data:{delta:100}})
assert.equal(vm.count,5)
await flush()
assert.deepEqual(active(),['clear','notifications'])
last('clear').next({data:{}})
assert.equal(vm.count,0)
paused.value=false;await flush()
const stale=last('adds')
id.value=2;await flush()
assert.deepEqual(active(),['notifications'])
pending[1](9);await flush()
stale.next({data:{delta:50}})
assert.equal(vm.count,9)
last('adds').next({data:{delta:50,refresh:true}})
assert.ok(refresh)
assert.equal(vm.count,9,'A merge callback refreshed its parent and retired itself')
assert.equal(seen.at(-1),9)
await flush()
assert.deepEqual(active(),['notifications'])
pending[2](10);await refresh;await flush()
assert.equal(vm.count,10)
hidden.value=true;await flush()
assert.deepEqual(active(),[])
hidden.value=false;await flush()
pending[3](11);await flush()
assert.deepEqual(active(),['adds','clear','notifications'])
tree.unmount()
last('adds').next({data:{delta:4}})
last('notifications').next({data:{message:'late'}})
assert.equal(vm.count,11)
assert.equal(seen.at(-1),11)
assert.ok(streams.every(s=>s.closed===1))
console.log('PASS subscription updates, conditional streams, refresh, invalidation, mutation forwarding and unmount')

const calls=[],received=[],channels=[],source=ref('a')
let release
const scoped=createTreeApp({
 data:()=>({value:0}),
 apollo:{
  value:{query:'values',variables:()=>({source:source.value,first:2}),
   result(){
    if(!release) release=this.$apollo.queries.value.subscribeToMore({
     document:'changed',variables(){return {source:source.value}},
     updateQuery(prev,{subscriptionData,variables}){
      received.push(variables.source)
      return {value:prev.value+subscriptionData.data.delta}
     }
    })
   }}
 },
 render(){return h('text',null,String(this.value))}
},{configure(app){app.use(installQueries,{
 async query({variables}){calls.push({...variables});return {data:{value:calls.length}}},
 subscribe({variables}){
  return {subscribe(observer){
   const c={...observer,variables,closed:0}
   channels.push(c)
   return {unsubscribe(){c.closed++}}
  }}
 }
})}})
const comp=scoped.mount()
await flush()
const handle=comp.$apollo.queries.value
assert.equal(typeof release,'function')
assert.equal(channels.length,1)
channels[0].next({data:{delta:3}})
assert.equal(comp.value,4)
const opts=Object.freeze({after:'2',filter:'active'})
await handle.refetch(opts)
await flush()
assert.deepEqual(calls[1],{source:'a',first:2,after:'2',filter:'active'})
assert.equal(channels[0].closed,1)
channels[0].next({data:{delta:10}})
assert.equal(comp.value,2)
await handle.refetch({first:null,last:2,after:null,before:'3'})
await handle.refetch()
await flush()
assert.deepEqual(calls[2],{source:'a',first:null,last:2,after:null,before:'3',filter:'active'})
assert.deepEqual(calls[3],calls[2])
source.value='b'
await flush()
assert.deepEqual(calls.at(-1),{source:'b',first:2})
assert.equal(channels.filter(c=>!c.closed).length,1)
channels.at(-1).next({data:{delta:7}})
assert.equal(comp.value,12)
assert.deepEqual(received,['a','b'])
release();release()
await handle.refetch()
await flush()
assert.ok(channels.every(c=>c.closed===1))
const off=handle.subscribeToMore({document:'last'})
await flush()
assert.equal(channels.at(-1).closed,0)
scoped.unmount()
off()
handle.subscribeToMore({document:'late'})
await flush()
assert.ok(channels.every(c=>c.closed===1))
console.log('PASS refetch variable merging and imperative subscription lifetime')
const feed=[],merged=[],failures=[]
const views=createTreeApp({
 data:()=>({records:[]}),apollo:{
  records:{query:'rows',variables:{page:1},
   error:e=>failures.push(e.message),
   subscribeToMore:[{document:'patch',variables:{room:2}},{document:'local',updateQuery:()=>({records:[12]})}]}
 },render(){return h('text',null,String(this.records[0]))}
},{configure(app){app.use(installQueries,{
 async query({variables}){return {data:{records:[variables.page]}}},
 subscribe({query}){return {subscribe(o){feed.push({query,...o});return ()=>{}}}},
 mergeSubscription(previous,{query,queryVariables,subscription,variables,subscriptionData}){
  if(subscriptionData.data.fail)throw Error('bad patch')
  merged.push([query,queryVariables.page,subscription,variables.room])
  if(subscriptionData.data.skip)return previous
  return {records:[previous.records[0]+subscriptionData.data.by]}
 }
})}})
const rowVM=views.mount()
await flush()
const patch=feed.find(s=>s.query==='patch')
patch.next({data:{by:3}})
assert.equal(rowVM.records[0],4)
patch.next({data:{skip:true}})
assert.equal(rowVM.records[0],4)
patch.next({data:{fail:true}})
assert.deepEqual(failures,['bad patch'])
feed.find(s=>s.query==='local').next({data:{}})
assert.equal(rowVM.records[0],12)
await rowVM.$apollo.queries.records.refetch({page:5})
await flush()
patch.next({data:{by:50}})
feed.filter(s=>s.query==='patch').at(-1).next({data:{by:2}})
assert.equal(rowVM.records[0],7)
views.unmount()
feed.filter(s=>s.query==='patch').at(-1).next({data:{by:9}})
assert.deepEqual(merged,[['rows',1,'patch',2],['rows',1,'patch',2],['rows',5,'patch',2]])
console.log('PASS transport subscription merge with the current query variables and explicit handler precedence')

{
const requests=[], observers=[], page=ref(1), pause=ref(false), unmount=[]
const store={
 async query({variables}){requests.push(variables.i);return {data:{count:requests.length}}},
 observe(options,refresh){
  assert.equal(this,store)
  const ticket={...options,refresh,closed:0}
  observers.push(ticket)
  return ()=>ticket.closed++
 }
}
const app=createTreeApp({
 data(){return {count:0,extra:null}},
 apollo:{count:{query:'totals',variables:()=>({i:page.value}),skip:()=>pause.value,pollInterval:50}},
 beforeUnmount(){
  this.$apollo.queries.count.stopPolling()
  unmount.push('stopped')
 },
 render(){return h('text',null,String(this.count))}
},{configure(a){a.use(installQueries,store)}})
const scope=app.mount()
await flush()
const live=name=>observers.filter(o=>o.query===name&&!o.closed)
const watchCount=()=>live('totals').at(-1)
assert.equal(live('totals').length,1)
assert.equal(watchCount().pollInterval,50)
const pendingObserver=watchCount()
page.value=2;await flush()
await pendingObserver.refresh()
assert.equal(pendingObserver.closed,1)
assert.deepEqual(requests,[1,2])
const activeObserver=watchCount()
await activeObserver.refresh()
assert.equal(watchCount(),activeObserver,'refresh must not re-register its own observer')
assert.equal(scope.count,3)
const handle=scope.$apollo.queries.count
handle.stopPolling()
assert.equal(watchCount().pollInterval,0)
handle.startPolling(70)
assert.equal(watchCount().pollInterval,70)
assert.throws(()=>handle.startPolling(-1))
assert.deepEqual(requests,[1,2,2])
await handle.refetch({i:9})
assert.equal(watchCount().variables.i,9)
pause.value=true;await flush()
assert.equal(live('totals').length,0)
pause.value=false;await flush()
assert.equal(watchCount().variables.i,2)
const add=()=>scope.$apollo.addSmartQuery('extra',{query:'one',variables:{i:7},update:d=>d.count*2})
const earlier=add()
await flush()
assert.equal(scope.extra,12)
const old=live('one')[0]
const later=add()
await flush()
await old.refresh()
await earlier.refetch()
assert.equal(scope.extra,14)
assert.equal(live('one').length,1)
assert.equal(scope.$apollo.queries.extra,later)
assert.throws(()=>scope.$apollo.addSmartQuery('count',{query:'collision'}))
const current=live('one')[0]
app.unmount()
await current.refresh()
assert.deepEqual(requests,[1,2,2,9,2,7,7])
assert.deepEqual(unmount,['stopped'])
assert.ok(observers.every(o=>o.closed===1))
assert.equal(scope.$apollo.queries.extra,undefined)
assert.equal(scope.$apollo.queries.count,undefined)
assert.throws(add)
console.log('PASS query observers, explicit polling changes, lazy query replacement and beforeUnmount cleanup')
}

{
 const replies=[], lifecycle=[], loading=[]
 let refresh,finish
 const row={
  emits:['done'],
  created(){lifecycle.push('mount');finish=()=>this.$emit('done')},
  beforeUnmount(){lifecycle.push('unmount')},
  render(){return h('text',null,'editor')}
 }
 const app=createTreeApp({
  data:()=>({value:null}),
  apollo:{value:{query:'value',watchLoading(state){loading.push(state)}}},
  render(){
   return this.$apollo.queries.value.loading?h('text',null,'loading'):
    h(row,{onDone:()=>lifecycle.push('done')})
  }
 },{configure(a){a.use(installQueries,{
   query(){return new Promise(resolve=>replies.push(n=>resolve({data:{value:n}})))},
   observe(args,notify){refresh=notify}
 })}})
 const vm=app.mount()
 const handle=vm.$apollo.queries.value
 assert.equal(handle.loading,true)
 const initial=refresh()
 assert.equal(handle.loading,true,'a pending first result is still loading')
 replies[1](1);await initial;replies[0](0);await flush()
 assert.equal(vm.value,1)
 const close=finish
 const older=refresh(),current=refresh()
 await flush()
 assert.deepEqual(lifecycle,['mount'],'a background refresh must keep the active child mounted')
 assert.equal(handle.loading,false)
 close()
 replies[3](3);await current;replies[2](2);await older;await flush()
 assert.equal(vm.value,3)
 assert.deepEqual(lifecycle,['mount','done'])
 assert.deepEqual(loading,[true,false])
 const foreground=handle.refetch()
 assert.equal(handle.loading,true,'an explicit refetch is foreground work')
 replies[4](4);await foreground;await flush()
 assert.equal(vm.value,4)
 assert.deepEqual(loading,[true,false,true,false])
 app.unmount()
 console.log('PASS background refresh keeps a mounted child and its pending event, explicit refetch still signals loading')
}

{
 const requests=[], streams=[], failures=[]
 let refresh
 const app=createTreeApp({
  data:()=>({rows:[]}),
  apollo:{rows:{
   query:'rows',variables:{scope:'a'},error:error=>failures.push(error.message),
   update(data){
    if(!Array.isArray(data.rows))throw Error('invalid rows')
    return data.rows.slice()
   },
   subscribeToMore:{document:'changes',updateQuery:(prev,{subscriptionData})=>({
    rows:[...prev.rows,subscriptionData.data.id]
   })}
  }},
  render(){return h('text',null,this.rows.join(','))}
 },{configure(a){a.use(installQueries,{
  query({variables}){return new Promise((resolve,reject)=>requests.push({
   variables,reply:rows=>resolve({data:{rows}}),reject
  }))},
  observe(args,notify){refresh=notify},
  subscribe(){return {subscribe(observer){
   const stream={...observer,closed:0}
   streams.push(stream)
   return ()=>stream.closed++
  }}}
 })}})
 const vm=app.mount()
 const handle=vm.$apollo.queries.rows
 requests[0].reply([1])
 await flush()
 const first=streams[0]
 const older=refresh(), latest=refresh()
 await flush()
 assert.equal(first.closed,1)
 requests[2].reject(Error('offline'))
 await latest
 await flush()
 requests[1].reply([99])
 await older
 await flush()
 assert.deepEqual(failures,['offline'])
 assert.equal(handle.loading,false)
 assert.equal(streams.filter(s=>!s.closed).length,1)
 first.next({data:{id:98}})
 streams.at(-1).next({data:{id:2}})
 assert.deepEqual(vm.rows,[1,2])
 const page=handle.fetchMore({variables:{after:2},updateQuery:(prev,{fetchMoreResult})=>({
  rows:prev.rows.concat(fetchMoreResult.rows)
 })})
 assert.deepEqual(requests[3].variables,{scope:'a',after:2})
 requests[3].reply([3])
 await page
 assert.deepEqual(vm.rows,[1,2,3])
 const retry=refresh()
 requests[4].reply([4])
 await retry
 await flush()
 assert.deepEqual(vm.rows,[4])
 assert.equal(streams.filter(s=>!s.closed).length,1)
 const invalid=refresh()
 requests[5].reply(null)
 await invalid
 await flush()
 assert.deepEqual(failures,['offline','invalid rows'])
 assert.deepEqual(vm.rows,[4])
 const nextPage=handle.fetchMore({variables:{after:4},updateQuery:(prev,{fetchMoreResult})=>({
  rows:prev.rows.concat(fetchMoreResult.rows)
 })})
 requests[6].reply([5])
 await nextPage
 assert.deepEqual(vm.rows,[4,5])
 assert.equal(streams.filter(s=>!s.closed).length,1)
 app.unmount()
 assert.ok(streams.every(s=>s.closed===1))
 console.log('PASS a failed background refresh restores live updates and paging for the published result')
}
