import { h, ref, computed, nextTick, KeepAlive } from 'vue'
import { pageSlice } from 'vue-nona-compat'
import { createTreeApp } from 'vue-nona-compat/tree-app'
import { hostTable, hostListbox, valueModel, readText, installQueries, useActivationScope, projectComponent } from 'vue-nona-compat/adapter'
import Caption from './Caption.vue'

async function checkPlainText() {
  const value = ref('<b>Текст</b>')
  const app = createTreeApp({render:() => h(Caption,{value:value.value})})
  const vm = app.mount()
  const node = vm.$el
  if (readText(node) !== value.value || node.children.length || Object.keys(node.props).length)
    throw Error('Expected literal text content')
  value.value = 0
  await app.applied()
  if (vm.$el !== node || readText(node) !== '0') throw Error('Lost text update')
  app.unmount()
  console.log('PASS native v-text retains literal content and node identity')
}

async function checkProjection() {
  const edit = ref(false), redraw = ref(0)
  let captures = 0
  const view = createTreeApp(projectComponent({
    updated() { redraw.value++ },
    render:() => edit.value ? h('field',{value:'draft'}) : h('summary',null,'closed')
  },{
    snapshot() { captures++; return edit.value },
    render(root, vm, open) {
      const node = root.children[0]
      if (open !== (node.type === 'field')) throw Error('Wrong editor snapshot')
      return h('text',{pass:redraw.value},open ? node.props.value : readText(node))
    }
  }))
  const page = view.mount()
  redraw.value++
  edit.value = true
  await nextTick()
  await view.applied()
  if (captures !== 2 || readText(page.$el) !== 'draft') throw Error('Missing field')
  view.unmount()
  console.log('PASS editor snapshot at logical tree commit')
}

async function checkTable() {
  const Table = hostTable({formatters:true, stateSlots:true})
  const rows = ref([{id:7, n:3}]), busy = ref(true)
  const app = createTreeApp({render() {
    return h(Table,{items:rows.value,busy:busy.value,fields:[{key:'n',formatter:n=>n*2}]},{
      'table-busy':()=>h('text',null,'Loading'),
      empty:()=>h('text',null,'Empty'),
      'cell(n)':({value,unformatted})=>h('text',null,value+'/'+unformatted)
    })
  }})
  const vm = app.mount()
  if (readText(vm.$el)!=='Loading') throw Error('Missing table progress')
  busy.value = false
  await nextTick()
  if (readText(vm.$el)!=='6/3') throw Error('Missing formatted table value')
  rows.value = []
  await nextTick()
  if (readText(vm.$el)!=='Empty') throw Error('Missing empty state')
  app.unmount()
  console.log('PASS table formatting, loading and empty states')
}

function checkPages() {
  const rows = ref([{id:1},{id:2},{id:3}]).value
  const page = computed(() => pageSlice(rows, 1, 2))
  const end = page.value
  if (end.items[0] !== rows[2] || end.offset !== 2 || end.hasNext || !end.hasPrevious)
    throw Error('Wrong last page')
  rows[2] = {id:4}
  if (page.value.items[0].id !== 4) throw Error('Stale reactive row')
  rows.pop()
  const current = page.value
  if (current.pageIndex !== 0 || current.pageCount !== 1 || current.items.length !== 2 ||
      current.items[0] !== rows[0] || current.hasNext || current.hasPrevious)
    throw Error('Lost rows after shrinking a list')
  console.log('PASS page slice identity and shrink')
}

async function checkModels() {
  checkPages()
  await checkTable()
  const List = valueModel(hostListbox({grouped:true}), {prop:'selected', event:'select'})
  const selected = ref('a'), calls = []
  const items = [
    {text:'Closed',disabled:true,options:[{options:[{value:'x'}]}]},
    {text:'Open',options:[{value:'a'}, {value:false}]}
  ]
  const app = createTreeApp({render:() => h(List,{
    items, modelValue:selected.value,
    onSelect:value => calls.push(value),
    'onUpdate:modelValue':value => { selected.value = value }
  },{'list-item':({item,selected}) => h('text',null,selected ? String(item.value) : '-')})})
  const vm = app.mount()
  const choose = vm.$el.props.onChoose
  if (vm.$el.props.groups[2].start !== 1 || readText(vm.$el.children[1]) !== 'a')
    throw Error('Invalid grouped projection')
  choose(0)
  choose(2)
  await app.applied()
  choose(1)
  if (selected.value !== false || readText(vm.$el.children[2]) !== 'false')
    throw Error('Lost selected row after list update')
  selected.value = 'a'
  await app.applied()
  const old = vm.$el.props.onChoose
  app.unmount()
  old(2)
  if (calls.length !== 1 || calls[0] !== false || selected.value !== 'a')
    throw Error('Unexpected list event')
  console.log('PASS grouped item slots and named model listeners')
}

async function checkDecisions() {
  const page = ref(1)
  let choices, count = 0, presses = 0
  const app = createTreeApp({ setup() {
    const scope = useActivationScope()
    return () => {
      const guard = scope.beginRender(), decide = guard.once()
      const current = page.value
      choices = {
        accept:decide(() => {
          count++
          choices.cancel()
          page.value = current + 1
          return current
        }),
        cancel:decide(() => { count-- }),
        repeat:guard(() => { presses++ })
      }
      return h('button', {onClick:choices.accept}, String(current))
    }
  }})
  app.mount()
  await app.applied()
  const initial = choices
  if (initial.accept() !== 1 || initial.accept() !== undefined) throw Error('Repeated action')
  initial.cancel()
  initial.repeat()
  initial.repeat()
  if (count !== 1 || presses !== 2) throw Error('Unexpected decision or press count')
  await app.applied()
  if (choices.accept() !== 2 || count !== 2 || page.value !== 3) throw Error('Decision did not reset')
  await app.applied()
  app.unmount()
  choices.cancel()
  if (count !== 2) throw Error('Decision after close')
  console.log('PASS one decision per group and repeated ordinary presses')
}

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
  await checkDecisions()
}

async function checkPageFailure() {
  let errors = 0, position = 1, requests = 0
  const list = createTreeApp({
    data:() => ({rows:[]}),
    apollo:{rows:{query:'rows', error(){ errors++ }}},
    render(){ return h('text',null,this.rows.join(',')) }
  },{configure(a){
    a.use(installQueries,{
      query({variables}) {
        requests++
        if (variables?.after) return Promise.reject(Error('expired'))
        return Promise.resolve({data:{rows:[requests]}})
      },
      mergePage:(_,info) => info.fetchMoreResult
    },{fetchMoreErrors:'reject'})
  }})
  const vm = list.mount(), handle = vm.$apollo.queries.rows
  await list.applied()
  let caught = false
  try {
    await handle.fetchMore({variables:{after:'cursor'}})
    position++
  } catch (error) {
    if (error.message !== 'expired') throw error
    caught = true
    handle.stop()
  }
  if (!caught || errors || position !== 1 || vm.rows[0] !== 1) throw Error('Page changed after failure')
  handle.start()
  await list.applied()
  if (requests !== 3 || errors || handle.loading || vm.rows[0] !== 3) throw Error('Page restart failed')
  list.unmount()
  console.log('PASS caught page failure, retained position and query restart')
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
const refreshOptions = {include:['read']}
let refreshes = 0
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
          if (this.$apollo.getClient() !== client || refreshes ||
              client.refetchQueries(refreshOptions) !== 'updated' || refreshes !== 1)
            throw Error('Lost application refresh')
          console.log('PASS explicit query client refresh')
          this.$apollo.addSmartQuery('slow',{query:'read', debounce:30000, variables:()=>({term:'cancel'})})
          if (!this.$apollo.queries.slow.loading) throw Error('Expected a queued request')
          app.unmount()
          if (this.$apollo.queries.slow || calls.length !== 1) throw Error('Pending request survived disposal')
          checkPlainText().then(checkModels).then(checkPageFailure).then(checkRestart).then(checkVisits).then(checkProjection).then(() => {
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
    refetchQueries(args) {
      if (this.cache !== cache || args !== refreshOptions) throw Error('Unexpected refresh request')
      refreshes++
      return 'updated'
    },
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
