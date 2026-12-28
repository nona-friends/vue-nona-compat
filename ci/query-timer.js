import { h, ref, nextTick, KeepAlive } from 'vue'
import { createTreeApp } from 'vue-nona-compat/tree-app'
import { installQueries, useActivationScope } from 'vue-nona-compat/adapter'

async function checkVisits() {
  const show = ref(true), selected = ref('first')
  let scope, first, mounts = 0
  const Editor = {setup() {
    mounts++
    scope = useActivationScope({ invalidateOn: selected })
    first = scope.capture()
    return () => h('text',null,'Editor')
  }}
  const List = {render:() => h('text',null,'List')}
  const pages = createTreeApp({
    render:() => h(KeepAlive,null,() => h(show.value ? Editor : List))
  })
  pages.mount()
  await nextTick()
  if (!first()) throw Error('Lost first activation')
  show.value = false
  await nextTick()
  const hidden = scope.capture()
  if (first() || hidden()) throw Error('Inactive page accepted work')
  show.value = true
  await nextTick()
  const current = scope.capture()
  if (mounts !== 1 || first() || hidden() || !current() || scope.revision !== 1)
    throw Error('Restored page accepted stale work')
  selected.value = 'second'
  selected.value = 'first'
  if (current() || !scope.active || scope.revision !== 1)
    throw Error('An outdated selection survived same-tick changes')
  const last = scope.capture()
  await nextTick()
  if (!last() || current()) throw Error('Unexpected selection after update')
  pages.unmount()
  if (last()) throw Error('Closed page accepted work')
}

async function checkRestart() {
  const id = ref(1), calls = []
  let reply, released = 0
  const rows = createTreeApp({
    data:() => ({row:0}),
    apollo:{row:{query:'row', variables:() => ({id:id.value})}},
    render(){ return h('text',null,String(this.row)) }
  },{configure(a){
    a.use(installQueries,{
      observe(){ return () => { released++ } },
      query({variables}){
        calls.push(variables.id)
        if (variables.id === 1) return new Promise(resolve => { reply = resolve })
        return Promise.resolve({data:{row:variables.id}})
      }
    })
  }})
  const vm = rows.mount(), handle = vm.$apollo.queries.row
  handle.stop()
  handle.stop()
  id.value = 2
  await handle.refetch()
  if (calls.length !== 1 || handle.loading || released !== 1) throw Error('Query did not stop')
  handle.start()
  handle.start()
  await rows.applied()
  reply({data:{row:1}})
  await nextTick()
  if (vm.row !== 2 || calls.length !== 2 || handle.loading) throw Error('Expected only the current row')
  rows.unmount()
  handle.start()
  await nextTick()
  if (calls.length !== 2 || released !== 2) throw Error('Disposed query restarted')
  console.log('PASS query pause, restart and late response')
}

const cache = {
  value: 'saved',
  readQuery() { return this.value },
  evict() { this.value = null }
}
const text = ref('a'), calls = []
const app = createTreeApp({
  data:() => ({value:'', slow:null}),
  apollo:{
    value:{
      query:'read', debounce:100, variables:()=>({term:text.value}),
      result() {
        if (this.value !== 'новый' || calls.length !== 1 || calls[0] !== this.value) {
          throw Error('Expected one result for the final input')
        }
        nextTick(() => {
          if (this.$apollo.queries.value.loading) throw Error('Still loading')
          const provider = this.$apollo.provider
          const client = provider.defaultClient
          if (client !== provider.clients.defaultClient || client.cache !== cache ||
              client.cache.readQuery() !== 'saved') throw Error('Lost application cache')
          client.cache.evict()
          if (cache.value !== null || calls.length !== 1) throw Error('Unexpected cache effect')
          console.log('PASS application cache identity and eviction')
          this.$apollo.addSmartQuery('slow',{query:'read', debounce:30000, variables:()=>({term:'cancel'})})
          if (!this.$apollo.queries.slow.loading) throw Error('Expected a queued request')
          app.unmount()
          if (this.$apollo.queries.slow || calls.length !== 1) throw Error('Pending request survived disposal')
          checkRestart().then(checkVisits).then(() => {
            console.log('PASS activation scope across page changes')
            console.log('PASS selection changes within a visit')
            console.log('PASS one debounced request and timer disposal')
          })
        })
      }
    }
  },
  render() { return h('text',null,this.value) }
},{configure(a){
  a.use(installQueries,{
    cache,
    query({variables}) {
      calls.push(variables.term)
      return Promise.resolve({data:{value:variables.term}})
    }
  })
}})
app.mount()
if (calls.length) throw Error('Immediate request')
text.value = 'но'
nextTick(() => { text.value = 'новый' })
