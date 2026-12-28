import { h, ref, nextTick, KeepAlive } from 'vue'
import { createTreeApp } from 'vue-nona-compat/tree-app'
import { installQueries, useActivationScope } from 'vue-nona-compat/adapter'

async function checkVisits() {
  const show = ref(true), selected = ref('first')
  const row = ref('A')
  let scope, first, open, mounts = 0
  const Editor = {setup() {
    mounts++
    scope = useActivationScope({ invalidateOn: selected })
    first = scope.capture()
    return () => {
      const wrap = scope.beginRender()
      const id = row.value
      return h('button', { onClick: wrap(suffix => id + suffix) }, id)
    }
  }}
  const List = {render:() => h('text',null,'List')}
  const pages = createTreeApp({
    render:() => h(KeepAlive,null,() => h(show.value ? Editor : List))
  }, {commit(root) {
    const button = root.children.find(node => node.type === 'button')
    if (button) open = button.props.onClick
  }})
  pages.mount()
  await nextTick()
  if (!first() || open('!') !== 'A!') throw Error('Lost first activation')
  const original = open
  row.value = 'B'
  await pages.applied()
  if (original('!') !== undefined || open('!') !== 'B!' || !first())
    throw Error('Unexpected handler lifetime after redraw')
  const beforeHide = open
  show.value = false
  await nextTick()
  const hidden = scope.capture()
  if (first() || hidden()) throw Error('Inactive page accepted work')
  show.value = true
  await nextTick()
  await pages.applied()
  if (beforeHide('!') !== undefined || open('!') !== 'B!') throw Error('Invalid handler after return')
  const current = scope.capture(), beforeChange = open
  if (mounts !== 1 || first() || hidden() || !current() || scope.revision !== 1)
    throw Error('Restored page accepted stale work')
  selected.value = 'second'
  selected.value = 'first'
  if (beforeChange('!') !== undefined || current() || !scope.active || scope.revision !== 1)
    throw Error('An outdated selection survived same-tick changes')
  const last = scope.capture()
  await nextTick()
  if (!last() || current()) throw Error('Unexpected selection after update')
  await pages.applied()
  if (open('!') !== 'B!') throw Error('Missing current action')
  pages.unmount()
  if (last() || open('!') !== undefined) throw Error('Closed page accepted work')
  console.log('PASS render handler replacement and disposal')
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
          checkVisits().then(() => {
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
