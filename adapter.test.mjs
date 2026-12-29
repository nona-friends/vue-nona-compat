import assert from 'node:assert/strict'
import { h, mergeProps, nextTick, ref } from '@vue/runtime-core'
import { createTestGui } from './test-gui.mjs'
import { application } from './scene.js'
import { compileOptions, nativeProfile } from './options.mjs'
import { projectComponent, hostComponent, visibleNodes, readText, bindQueries, installQueries } from './adapter.js'
import { createTreeApp } from './tree-app.js'

const cfg=nativeProfile({elements:['section'], nativeEvents:true, attributes:{note:'plain'}})
const output=compileOptions('<template><section v-show="ok" @click.stop="go" v-note="msg"/></template>','Sample.vue',cfg)
assert.match(output,/shown:/)
assert.match(output,/plain:/)
assert.doesNotMatch(output,/withModifiers|vShow/)
assert.throws(()=>compileOptions('<template><section v-html="s"/></template>','Unsafe.vue',cfg), /Unsafe.vue/)
assert.throws(()=>compileOptions('<template><section @click.once="go"/></template>','Once.vue',cfg), /once/)
assert.throws(()=>compileOptions('<template><section @click.stop="go"/></template>','Strict.vue',nativeProfile({elements:['section']})), /stop/)
let disposed=0
const test=createTestGui()
assert.throws(()=>new test.gui.Element('text',{textAlign:'right'},[]),/textAlign/)
const aligned=new test.gui.Element('text',{textAlign:'center'},[])
assert.throws(()=>aligned.update({textAlign:'left'}),/textAlign/)
aligned.update({textAlign:'end'})
const Cell=hostComponent('cell',['title'])
const app=application(test.gui,projectComponent({
  data(){return {v:2}}, unmounted(){disposed++},
  render(){return h(Cell,{onAdd:()=>this.v++},{title:()=>String(this.v),default:()=>[h('p',{shown:false},'hidden')]})}
},{render(root){
 const cell=visibleNodes(root).find(n=>n.type==='cell')
 return h('button',{onClick:cell.props.onAdd},readText(cell))
}}))
app.mount()
assert.equal(test.all('button')[0].props.text,'2')
test.all('button')[0].events.activate()
for(let i=0;i<4;i++)await nextTick()
await app.applied()
assert.equal(test.all('button')[0].props.text,'3')
app.unmount()
assert.equal(disposed,1)
const scoped=createTestGui(),seen=[]
const Scoped=hostComponent('field',['label','absent'],(slot,attrs)=>{
 seen.push(slot)
 return slot==='label'?{value:attrs.value}:{submit:attrs.onSubmit}
})
const projection=application(scoped.gui,projectComponent({
 data:()=>({value:4}),
 render(){return h(Scoped,{value:this.value,onSubmit:()=>this.value++},{
  label:ctx=>String(ctx?.value),
  default:ctx=>h('action',{onClick:ctx?.submit},'Add')
 })}
},{render(root){
 const action=visibleNodes(root).find(n=>n.type==='action')
 return h('button',{onClick:action.props.onClick},readText(root))
}}))
projection.mount()
assert.equal(scoped.all('button')[0].props.text,'4 Add')
scoped.all('button')[0].events.activate()
for(let i=0;i<4;i++)await nextTick()
await projection.applied()
assert.equal(scoped.all('button')[0].props.text,'5 Add')
assert.deepEqual(seen,['label','default','label','default'])
projection.unmount()
const pageHost=createTestGui(),picked=[]
const Picker={
 props:{title:{type:String,default:'unset'},limit:{type:Number,default:2}},
 emits:['select'],
 render(){return h('action',{onClick:()=>this.$emit('select',this.limit)},this.title)}
}
const seed=Object.freeze({title:'Choice',limit:0,onSelect:n=>picked.push(n)})
const seeded=application(pageHost.gui,projectComponent(Picker,{
 rootProps:seed,render(root,vm){
  const action=visibleNodes(root).find(n=>n.type==='action')
  return h('button',{onClick:action.props.onClick},vm.title+' '+readText(root))
 }
}))
seeded.mount()
assert.equal(pageHost.all('button')[0].props.text,'Choice Choice')
pageHost.all('button')[0].events.activate()
assert.deepEqual(picked,[0])
seeded.unmount()
{
 const redraw=ref(0),edited=ref(false),events=[],frames=[],owners=[]
 let releases=0
 const Inspector=projectComponent({
  data(){return {id:owners.length,caption:'initial'}},
  created(){owners.push(this)},
  // An external render may also be scheduled after the inner renderer
  // changes the same mutable root but before its publication.
  updated(){redraw.value++},
  render(){return this.id===0&&edited.value?h('field',{value:this.caption}):h('summary',null,this.caption)}
 },{
  snapshot(vm,root){
   events.push(['capture',vm.id,root.children[0].type])
   return {id:vm.id,edit:vm.id===0&&edited.value,caption:vm.caption}
  },
  onCommit(vm,root){
   events.push(['commit',vm.id,root.children[0].type])
  },
  render(root,vm,committed){
   const pass=redraw.value
   assert.ok(committed)
   assert.equal(committed.id,vm.id)
   // An unrelated redraw can run before the inner app switches the field.
   const field=visibleNodes(root).find(n=>n.type==='field')
   assert.equal(Boolean(field),committed.edit)
   const caption=committed.edit?field.props.value:readText(root)
   assert.equal(caption,committed.caption)
   frames.push({pass,committed})
   return h('text',null,caption)
  },
  dispose(){releases++}
 })
 const outer=createTreeApp({render:()=>h('box',{},[h(Inspector),h(Inspector)])})
 const vm=outer.mount()
 assert.deepEqual(events,[['capture',0,'summary'],['commit',0,'summary'],
                          ['capture',1,'summary'],['commit',1,'summary']])
 const initial=frames.map(f=>f.committed)
 redraw.value++
 edited.value=true
 owners[0].caption='draft'
 // Let the nested renderer schedule its publication before waiting on the outer tree.
 await nextTick()
 await outer.applied()
 assert.equal(frames[2].pass,1)
 assert.equal(frames[2].committed,initial[0])
 assert.equal(frames[3].committed,initial[1])
 assert.deepEqual(frames.at(-1).committed,{id:0,edit:true,caption:'draft'})
 assert.equal(readText(vm.$el),'draft initial')
 assert.deepEqual(events.slice(4),[['capture',0,'field'],['commit',0,'field']])
 owners[1].caption='pending'
 await nextTick()
 outer.unmount()
 await nextTick()
 assert.equal(releases,2)
 assert.equal(events.length,6)
 console.log('PASS committed editor snapshots, sibling isolation, outer redraw and disposal')
}
{
 for(const value of [false,0,'',null,undefined]){
  const args=[]
  for(const options of [{},{snapshot:()=>value}]){
   const view=createTreeApp(projectComponent({render:()=>h('row')},{
    ...options,render(...params){args.push(params.slice(2));return h('text')}
   }))
   view.mount()
   view.unmount()
  }
  assert.deepEqual(args,[[],[value]])
 }
 console.log('PASS snapshot result identity and optional render argument')
}
{
 const caption=ref('first'),values=[]
 const view=createTreeApp(projectComponent(()=>h('text',null,caption.value),{
  snapshot(_vm,root){return readText(root)},
  render(root,_vm,value){
   assert.equal(value,readText(root))
   values.push(value)
   return h('text',null,value)
  }
 }))
 view.mount()
 caption.value='second'
 await nextTick()
 await view.applied()
 view.unmount()
 assert.deepEqual(values,['first','second'])
 console.log('PASS functional root changes publish new snapshots')
}
{
 const frames=[]
 const view=createTreeApp(projectComponent({
  data:()=>({edit:false}),
  mounted(){this.edit=true},
  render(){return this.edit?h('field',{modelValue:'updated'}):h('summary',null,'old')}
 },{
  snapshot(vm,root){
   const field=visibleNodes(root).find(n=>n.type==='field')
   return field?{input:{...field.props}}:{title:readText(root)}
  },
  render(_root,vm,value){
   frames.push([vm.edit,value.input?.modelValue??value.title])
   return h('text',null,frames.at(-1)[1])
  }
 }))
 view.mount()
 await nextTick()
 await view.applied()
 view.unmount()
 assert.deepEqual(frames,[[true,'old'],[true,'updated']])
 console.log('PASS tree-derived visibility when mounted changes reactive state')
}
const params=ref(0),calls=[],loading=[]
let instance,stop
const api={query(opts){return new Promise(resolve=>calls.push({opts,resolve}))}}
const other=createTestGui()
const query=application(other.gui,{
 data:()=>({value:0}),created(){instance=this;stop=bindQueries(this,api,{value:{skip(){return !params.value},query:()=> 'items',variables:()=>({id:params.value}),update:data=>data.row,watchLoading(v){loading.push(v)}}})},
 render(){return h('text',null,String(this.value))}
})
query.mount()
assert.equal(calls.length,0)
params.value=1; await nextTick()
params.value=2; await nextTick()
assert.equal(calls.length,2)
calls[1].resolve({data:{row:2}});await nextTick()
calls[0].resolve({data:{row:1}});await nextTick()
assert.equal(instance.value,2)
assert.deepEqual(loading,[true,false])
params.value=3;await nextTick()
params.value=0;await nextTick()
calls[2].resolve({data:{row:3}});await nextTick()
assert.equal(instance.value,2)
params.value=4;await nextTick()
const handle=api.queries.value
stop();stop();calls[3].resolve({data:{row:4}});await nextTick()
assert.equal(handle.loading,false)
assert.equal(api.queries.value,undefined)
assert.deepEqual(loading,[true,false,true,false,true,false])
assert.equal(instance.value,2)
let count=0,lastResult,lastError
const transport={
  async query({query,variables}) {
    assert.equal(query,'counts')
    assert.deepEqual(variables,{limit:5})
    if (++count===2) throw Error('unavailable')
    return {data:{value:count}}
  }
}
const release=bindQueries(instance,transport,{value:{
  query:'counts',variables:{limit:5},manual:true,
  result({data}) { lastResult=data.value },
  error(error) { lastError=error.message }
}})
await nextTick()
assert.equal(lastResult,1)
const manual=transport.queries.value
await manual.refetch()
assert.equal(lastError,'unavailable')
assert.equal(manual.loading,false)
await manual.refetch()
assert.equal(lastResult,3)
assert.equal(instance.value,2)
release()
await manual.refetch()
assert.equal(count,3)
const scope=ref('a'),sent=[],responses=[]
const partial={async query(args){
 sent.push(args)
 return {data:{rows:[null,5]},errors:[{message:'one row unavailable'}]}
}}
const stopPartial=bindQueries(instance,partial,{value:{
 query:'rows',variables:{limit:2},errorPolicy:'all',fetchPolicy:'network-only',
 context(){return {scope:scope.value}},update:data=>data.rows.filter(Boolean)[0],
 result:reply=>responses.push(reply.errors[0].message)
}})
await nextTick()
assert.deepEqual(sent[0],{query:'rows',variables:{limit:2},errorPolicy:'all',fetchPolicy:'network-only',context:{scope:'a'}})
assert.equal(instance.value,5)
scope.value='b'
await nextTick()
await nextTick()
assert.equal(sent[1].context.scope,'b')
assert.deepEqual(responses,['one row unavailable','one row unavailable'])
stopPartial()
query.unmount()
const instances=[],pending=[],delivered=[],showFirst=ref(true)
const source={
 query({query,variables}){
  assert.equal(this,source)
  if(query==='details')return Promise.resolve({data:42})
  return new Promise(resolve=>pending.push({id:variables.id,resolve}))
 }
}
const child={
 props:['id'],
 data:()=>({row:'empty',extra:''}),
 mixins:[{apollo:{extra:{query:'details',update:data=>data}}}],
 apollo:{row:{query:'lookup',variables(){return {id:this.id}},result(){delivered.push(this.id)}}},
 created(){instances.push(this)},
 render(){return h('entry',{},this.row+' '+this.extra)}
}
const siblings=createTreeApp({
 render(){return h('box',{},[showFirst.value?h(child,{key:1,id:1}):null,h(child,{key:2,id:2})])}
},{configure(app){app.use(installQueries,source)}})
siblings.mount()
await nextTick()
assert.deepEqual(pending.map(x=>x.id),[1,2])
const [a,b]=instances.map(x=>x.$apollo)
assert.notEqual(a.queries.row,b.queries.row)
assert.equal(a.queries.row.loading,true)
assert.equal(instances[0].extra,42)
assert.deepEqual(await b.query({query:'details'}),{data:42})
const inactive=a.queries.row
showFirst.value=false
await siblings.applied()
assert.equal(inactive.loading,false)
assert.equal(a.queries.row,undefined)
assert.equal(b.queries.row.loading,true)
pending[0].resolve({data:{row:'late'}})
pending[1].resolve({data:{row:'ready'}})
await siblings.applied()
assert.deepEqual(delivered,[2])
assert.equal(instances[1].row,'ready')
const last=b.queries.row.refetch()
assert.equal(pending[2].id,2)
pending[2].resolve({data:{row:'new'}})
await last
assert.equal(instances[1].row,'new')
siblings.unmount()
assert.deepEqual(Object.keys(b.queries),[])
assert.equal(source.queries,undefined)
const { valueModel } = await import('./adapter.js')
const choice = ref(''), recorded = []
const field = valueModel({
 props:['value'],emits:['input'],
 render(){return h('action',{onClick:()=>this.$emit('input',this.value+'x')},this.$slots.default({current:this.value}))}
})
const form=createTreeApp({render(){
 return h(field,{modelValue:choice.value,onInput:v=>recorded.push(v),'onUpdate:modelValue':v=>choice.value=v},
  {default:({current})=>current+'!'})
}})
const formVM=form.mount()
assert.equal(readText(formVM.$el),'!')
formVM.$el.props.onClick()
await form.applied()
assert.equal(readText(formVM.$el),'x!')
choice.value='updated'
await form.applied()
assert.equal(readText(formVM.$el),'updated!')
assert.deepEqual(recorded,['x'])
form.unmount()
console.log('PASS value/input bridge, slot forwarding and silent model updates')
const {hostTable}=await import('./adapter.js')
const Rows=hostTable({rowKey:obj=>obj.id})
const items=ref([{id:'a',points:0},{id:'b',points:2}])
const rowEvents=[]
const grid=createTreeApp({render(){
 return h(Rows,{items:items.value,fields:[{key:'points'},'id']},{
  'cell(points)':({item,value,index,field})=>h('action',{onClick:()=>rowEvents.push([item.id,index,field.key,value])},String(value))
 })
}})
const tableVM=grid.mount()
const body=()=>visibleNodes(tableVM.$el).filter(n=>n.type==='host-row')
const firstRow=body()[0]
assert.equal(readText(firstRow),'0 a')
items.value.reverse()
await grid.applied()
assert.equal(body()[1],firstRow)
visibleNodes(firstRow).find(n=>n.type==='action').props.onClick()
assert.deepEqual(rowEvents,[['a',1,'points',0]])
items.value=[]
await grid.applied()
assert.equal(body().length,0)
grid.unmount()
console.log('PASS table scoped cells, missing slot, zero value, keyed reorder and refreshed index')
{
 const Table=hostTable({formatters:true,stateSlots:true,localPaging:true,localSort:true})
 const loading=ref(true), page=ref(1), unit=ref('km')
 const sample=Object.freeze([{id:10,distance:12},{id:20,distance:2}].map(Object.freeze))
 const formatted=[], values=[]
 const fields=[
  {key:'distance', sortable:true, formatter(value,key,row){
   formatted.push([value,key,row])
   return value+' '+unit.value
  }},
  {key:'id', formatter:id=>id===20?false:0},
  {key:'other', formatter:()=>null}
 ]
 const app=createTreeApp({render(){return h(Table,
  {fields,items:sample,busy:loading.value,currentPage:page.value,perPage:1},{
   'table-busy':()=>h('busy',{},'Loading'),
   empty:()=>h('empty',{},'No entries'),
   'cell(distance)':({item,value,unformatted,index})=>{
    values.push([item,value,unformatted,index])
    return h('amount',{},value)
   }
  })}})
 const vm=app.mount()
 try {
  assert.equal(readText(vm.$el),'Loading')
  assert.equal(vm.$el.type,'host-table')
  assert.deepEqual(formatted,[])
  loading.value=false
  await app.applied()
  assert.deepEqual(formatted,[[12,'distance',sample[0]]])
  assert.deepEqual(values,[[sample[0],'12 km',12,0]])
  assert.equal(readText(vm.$el),'12 km 0')
  vm.$el.props.onSort('distance')
  await app.applied()
  assert.equal(readText(vm.$el),'2 km false')
  assert.equal(vm.$el.children[0].props.item,sample[1])
  assert.equal(formatted.length,2)
  const retained=vm.$el.children[0]
  unit.value='m'
  await app.applied()
  assert.equal(vm.$el.children[0],retained)
  assert.equal(readText(vm.$el),'2 m false')
  page.value=3
  await app.applied()
  assert.equal(readText(vm.$el),'No entries')
  assert.equal(vm.$el.props.totalRows,2)
  loading.value=true
  await app.applied()
  assert.equal(readText(vm.$el),'Loading')
  assert.equal(formatted.length,3)
 } finally { app.unmount() }
 for(const enabled of [false,true]){
  const Single=enabled?hostTable({formatters:true}):hostTable()
  const data=ref([{id:1,n:5}])
  const example=createTreeApp({render(){return h(Single,
   {fields:[{key:'n',formatter:n=>n*2}],items:data.value,busy:true},{
    'table-busy':()=>h('busy'),empty:()=>h('empty'),
    'cell()':p=>h('number',{},String(p.value))
   })}})
  const root=example.mount()
  assert.equal(readText(root.$el),enabled?'10':'5')
  data.value=[]
  await example.applied()
  assert.equal(root.$el.children.length,0)
  example.unmount()
 }
 console.log('PASS table field formatting after paging, raw values, generic slots, loading and empty states')
}
const object=Object.freeze({id:7,title:'Read only',_showDetails:true})
const list=ref([object,{id:8,title:'Second'}])
const detailsTree=createTreeApp({render(){
 return h(Rows,{items:list.value,fields:['title']},{
  'cell(title)':({toggleDetails,detailsShowing})=>h('toggle',{onClick:toggleDetails},detailsShowing?'close':'open'),
  'row-details':({item,index})=>h('more',null,index+' '+item.title)
 })
}})
const detailsVM=detailsTree.mount()
const shown=()=>visibleNodes(detailsVM.$el).filter(n=>n.type==='host-details').map(readText)
const toggle=async index=>{
 visibleNodes(detailsVM.$el).filter(n=>n.type==='toggle')[index].props.onClick()
 await detailsTree.applied()
}
assert.deepEqual(shown(),['0 Read only'])
await toggle(1)
assert.deepEqual(shown(),['0 Read only','1 Second'])
list.value.reverse();await detailsTree.applied()
await toggle(1)
assert.deepEqual(shown(),['0 Second'])
assert.equal(object._showDetails,true)
list.value=[{id:8,title:'Replacement',_showDetails:false}];await detailsTree.applied()
assert.deepEqual(shown(),[])
detailsTree.unmount()
console.log('PASS row detail slots, independent expansion, immutable inputs and refreshed data')
const sorts=[]
const selection=ref({sortBy:'title',sortDesc:false})
const sortable=createTreeApp({render(){
 return h(Rows,{items:[{id:4}],fields:[{key:'title',sortable:true},{key:'rank',sortable:true},'id'],
  'sort-by':selection.value.sortBy,'sort-desc':selection.value.sortDesc,
  onSortChanged:s=>{sorts.push(s);selection.value=s}})
}})
const ordered=sortable.mount()
for(const key of ['title','title','unknown','id','rank']){
 ordered.$el.props.onSort(key)
 await sortable.applied()
}
assert.deepEqual(sorts,[{sortBy:'title',sortDesc:true},{sortBy:'title',sortDesc:false},{sortBy:'rank',sortDesc:false}])
assert.equal(ordered.$el.props.sortBy,'rank')
assert.equal(ordered.$el.props.sortDesc,false)
sortable.unmount()
console.log('PASS controlled column sorting and rejection of unknown or fixed columns')
const pageNumber=ref(2)
const localRows=hostTable({localPaging:true,localSort:true})
const fixtures=Object.freeze([{id:1,n:4},{id:2,n:10},{id:3,n:4},{id:4,n:1},{id:5,n:30}])
const localTree=createTreeApp({render(){return h(localRows,{items:fixtures,
  fields:['id',{key:'n',sortable:true}],'current-page':pageNumber.value,perPage:2},
  {'cell(n)':({index,item})=>h('x',{},index+'='+item.n)})}})
const localVM=localTree.mount(),localTable=()=>localVM.$el
const slice=()=>localTable().children.map(n=>[n.props.item.id,n.props.index,readText(n)])
assert.deepEqual(slice(),[[3,0,'3 0=4'],[4,1,'4 1=1']])
assert.equal(localTable().props.totalRows,5)
const savedNode=localTable().children[0]
localTable().props.onSort('n')
await localTree.applied()
assert.equal(localTable().children[0],savedNode)
assert.deepEqual(slice().map(r=>r[0]),[3,2])
localTable().props.onSort('id')
await localTree.applied()
assert.equal(localTable().props.sortBy,'n')
localTable().props.onSort('n')
pageNumber.value=1
await localTree.applied()
assert.deepEqual(slice().map(r=>r[0]),[5,2])
assert.equal(localTable().props.sortDesc,true)
pageNumber.value=3
await localTree.applied()
assert.deepEqual(slice(),[[4,0,'4 0=1']])
pageNumber.value=4
await localTree.applied()
assert.deepEqual(slice(),[])
localTree.unmount()
const passthrough=createTreeApp({render(){return h(Rows,{items:fixtures,currentPage:2,perPage:2,fields:['id']})}})
assert.equal(passthrough.mount().$el.children.length,5)
passthrough.unmount()
const controlled=createTreeApp({render(){return h(localRows,{items:fixtures,perPage:2,
  fields:[{key:'n',sortable:true}],sortBy:'n',onSortChanged:change=>sorts.push(change)})}})
const head=controlled.mount()
head.$el.props.onSort('n')
await controlled.applied()
assert.deepEqual(sorts.at(-1),{sortBy:'n',sortDesc:true})
assert.deepEqual(head.$el.children.map(n=>n.props.item.id),[1,2])
controlled.unmount()
for(const perPage of [undefined,0,1.5,-1]){
  const render=localRows.setup({}, {attrs:{items:fixtures,perPage,fields:['id']},slots:{}})
  assert.throws(render,/positive table page/)
}
console.log('PASS optional local sort before paging, stable ties, page indices and immutable items')
let conversions=0
const durations=hostTable({localSort:true,localPaging:true,sortValue:(item,key)=>{
  conversions++
  return key==='duration'?item.ms:item[key]
}})
const durationRows=[{id:1,duration:'1 min',ms:60000},{id:2,duration:'15 s',ms:15000},
  {id:3,duration:'2 min',ms:120000}]
const durationTree=createTreeApp({render(){return h(durations,{items:durationRows,
  fields:[{key:'duration',sortable:true}],perPage:2})}})
const durationVM=durationTree.mount()
assert.equal(conversions,0)
durationVM.$el.props.onSort('duration')
await durationTree.applied()
assert.deepEqual(durationVM.$el.children.map(readText),['15 s','1 min'])
assert.equal(conversions,3)
durationTree.unmount()
console.log('PASS one local sort conversion per row, independent of visible text')
console.log('PASS independent query scopes, mixin options, imperative query, refresh and disposal')
console.log('PASS projected slots, visibility, events, query skip, stale result and disposal')

const pendingFactory=[],owners=[]
const factoryTree=createTreeApp({
  props:['kind'], data:()=>({page:1,items:[]}),
  apollo:{items(){
    owners.push(this.kind)
    return {
      query:this.kind,
      variables(){return {page:this.page}},
      update(data){return data.rows.map(x=>this.kind+'-'+x)}
    }
  }},
  render(){return h('list',{},this.items.join(','))}
},{rootProps:{kind:'books'},configure(app){
  app.use(installQueries,{query(args){return new Promise(resolve=>pendingFactory.push({args,resolve}))}})
}})
const factoryVM=factoryTree.mount()
assert.deepEqual(owners,['books'])
factoryVM.page=2
await nextTick()
assert.deepEqual(pendingFactory.map(x=>x.args),[
  {query:'books',variables:{page:1}}, {query:'books',variables:{page:2}}
])
pendingFactory[1].resolve({data:{rows:['a']}})
await factoryTree.applied()
pendingFactory[0].resolve({data:{rows:['late']}})
await factoryTree.applied()
assert.equal(readText(factoryVM.$el),'books-a')
assert.deepEqual(owners,['books'])
factoryVM.page=3
await nextTick()
factoryTree.unmount()
pendingFactory[2].resolve({data:{rows:['disposed']}})
await nextTick()
assert.deepEqual(factoryVM.items,['books-a'])
assert.equal(factoryVM.$apollo.queries.items,undefined)
console.log('PASS per-component query factories, reactive variables and stale responses')

{
 const {hostTabs}=await import('./adapter.js')
 const {Fragment,Comment}=await import('@vue/runtime-core')
 const {Tabs,Tab}=hostTabs()
 const selected=ref(0),items=ref(['A','B','C']),events=[],life=[]
 const Pane={props:['label'],mounted(){life.push('+'+this.label)},unmounted(){life.push('-'+this.label)},
  render(){return h('text',{},'pane '+this.label)}}
 const panels=()=>[h(Comment),h(Fragment,null,[h(Fragment,null,items.value.map(label=>
  h(Tab,{key:label,disabled:label==='C'},{title:()=>label,default:()=>h(Pane,{label})})))])]
 const controlled=createTreeApp({render(){return h(Tabs,{value:selected.value,onInput:i=>events.push(i)},{
  default:panels,'toolbar-end':()=>h('action',{},'Add')
 })}})
 const view=controlled.mount()
 assert.deepEqual(life,['+A'])
 assert.equal(readText(view.$el),'A pane A B C Add')
 const select=view.$el.props.onSelect
 for(const i of [-1,0,0.5,'1',2,3,1])select(i)
 await controlled.applied()
 assert.deepEqual(events,[1])
 assert.deepEqual(life,['+A'])
 selected.value=1
 await controlled.applied()
 assert.deepEqual(life,['+A','-A','+B'])
 assert.equal(readText(view.$el),'A B pane B C Add')
 items.value=['C','B','A']
 await controlled.applied()
 assert.deepEqual(life,['+A','-A','+B'])
 select(1)
 view.$el.props.onSelect(0)
 assert.deepEqual(events,[1])
 const latest=view.$el.props.onSelect
 controlled.unmount()
 latest(2)
 assert.deepEqual(events,[1])
 items.value=['A','B','C']
 const lazy=createTreeApp({render(){return h(Tabs,{},panels)}})
 const local=lazy.mount()
 local.$el.props.onSelect(1)
 await lazy.applied()
 assert.equal(local.$el.props.value,1)
 assert.equal(readText(local.$el),'A B pane B C')
 items.value=['A']
 await lazy.applied()
 assert.equal(readText(local.$el),'A pane A')
 lazy.unmount()
 items.value=['A','B','C']
 const model=createTreeApp({render(){return h(Tabs,{modelValue:selected.value,
  'onUpdate:modelValue':i=>{events.push(i);selected.value=i}},panels)}})
 const modern=model.mount()
 modern.$el.props.onSelect(0)
 await model.applied()
 assert.deepEqual(events,[1,0])
 assert.equal(readText(modern.$el),'A pane A B C')
 model.unmount()
 console.log('PASS lazy tab slots, keyed panes, controlled and local selection, stale input')
}

{
 const {hostListbox}=await import('./adapter.js')
 const List=hostListbox()
 const items=[{value:null},{value:0},{value:false},{value:'fixed',disabled:true}]
 const choice=ref(null),events=[]
 const tree=createTreeApp({render(){return h(List,{
   modelValue:choice.value,items,'onUpdate:modelValue':value=>{events.push(value);choice.value=value}
 },{footer:()=>h('action',{},'More')})}})
 const vm=tree.mount()
 assert.deepEqual(vm.$el.props.selectedValues,[null])
 assert.equal(readText(vm.$el),'More')
 const stale=vm.$el.props.onChoose
 for(const index of [0,4,-1,0.5,'1',3,1])stale(index)
 await tree.applied()
 assert.deepEqual(vm.$el.props.selectedValues,[0])
 stale(2)
 vm.$el.props.onChoose(0)
 await tree.applied()
 assert.deepEqual(events,[0,null])
 assert.deepEqual(vm.$el.props.selectedValues,[null])
 choice.value=false
 await tree.applied()
 assert.deepEqual(vm.$el.props.selectedValues,[false])
 const closed=vm.$el.props.onChoose
 tree.unmount()
 closed(1)
 assert.deepEqual(events,[0,null])
 const initial=Object.freeze([null])
 const many=createTreeApp({render(){return h(List,{items,selected:initial,multiple:'',onSelect:v=>events.push(v)})}})
 const box=many.mount()
 box.$el.props.onChoose(1)
 box.$el.props.onChoose(0)
 assert.deepEqual(events.slice(-2),[[null,0],[]])
 assert.deepEqual(initial,[null])
 many.unmount()
 const empty=createTreeApp({render(){return h(List,{items})}})
 assert.deepEqual(empty.mount().$el.props.selectedValues,[])
 empty.unmount()
 console.log('PASS listbox null vs absent, zero, false, multiple, stale callbacks and disabled options')
}

{
 const filter=ref('a'),pages=[],published=[],errors=[]
 let notify
 const transport={
  query:args=>new Promise((resolve,reject)=>pages.push({args,resolve,reject})),
  subscribe:()=>({subscribe:({next})=>{notify=next;return {unsubscribe(){}}}}),
  mergePage:(prev,{fetchMoreResult,variables,query})=>{
   assert.equal(query,'items')
   assert.equal(variables.cursor,2)
   return {rows:[...prev.rows,...fetchMoreResult.rows]}
  }
 }
 const tree=createTreeApp({
  data:()=>({rows:[]}),
  apollo:{rows:{query:'items',client:'records',variables:()=>({category:filter.value,limit:2}),
   result:({data})=>published.push(data.rows),error:e=>errors.push(e.message),
   subscribeToMore:{document:'live',updateQuery:(_,info)=>info.subscriptionData.data}}},
  render(){return h('text',{},this.rows.join(','))}
 },{configure:app=>installQueries(app,transport)})
 const vm=tree.mount(),handle=vm.$apollo.queries.rows
 const answer=(i,...rows)=>pages[i].resolve({data:{rows}})
 answer(0,1,2)
 await tree.applied()
 assert.equal(typeof handle.fetchMore,'function')
 const more=()=>handle.fetchMore({variables:{cursor:2}})
 const first=more()
 const again=more()
 assert.equal(pages.length,2)
 assert.deepEqual(pages[1].args,{query:'items',client:'records',variables:{category:'a',limit:2,cursor:2}})
 assert.equal(handle.loading,false)
 answer(1,3,4)
 await Promise.all([first,again])
 assert.deepEqual(vm.rows,[1,2,3,4])
 const extra=handle.fetchMore({variables:{cursor:4},query:'next',
  updateQuery:(prev,{fetchMoreResult,variables})=>{
   assert.equal(variables.category,'a')
   return {rows:prev.rows.concat(fetchMoreResult.rows)}
  }})
 assert.equal(pages[2].args.query,'next')
 answer(2,5)
 await extra
 assert.deepEqual(vm.rows,[1,2,3,4,5])
 const stale=more()
 filter.value='b'
 await nextTick()
 answer(4,6,7)
 await nextTick()
 answer(3,99)
 await stale
 assert.deepEqual(vm.rows,[6,7])
 const racing=more()
 notify({data:{rows:[8]}})
 answer(5,99)
 await racing
 const failed=more()
 pages[6].reject(Error('retry'))
 await failed
 assert.deepEqual(errors,['retry'])
 const superseded=more()
 const refreshed=handle.refetch({limit:4})
 answer(8,9,10)
 await refreshed
 answer(7,99)
 await superseded
 const late=more()
 assert.equal(pages[9].args.variables.limit,4)
 tree.unmount()
 answer(9,99)
 await late
 await more()
 assert.equal(pages.length,10)
 assert.deepEqual(published,[[1,2],[1,2,3,4],[1,2,3,4,5],[6,7],[8],[9,10]])
 console.log('PASS cursor continuation, named client, merge, coalescing, stale filter, refresh, event, cleanup')
}

{
 const {hostTabs}=await import('./adapter.js')
 const {Tabs,Tab}=hostTabs({activeByTab:true})
 const selected=ref('B'),visited=ref(new Set(['B'])),live=[],clicks=[]
 const Pane={props:['label'],mounted(){live.push(this.label)},beforeUnmount(){live.splice(live.indexOf(this.label),1)},
  render(){return h('text',{},'pane '+this.label)}}
 const items=ref(['A','B','C','D'])
 const tree=createTreeApp({render(){return h(Tabs,{},()=>items.value.map(name=>h(Tab,{
  key:name,title:name,active:selected.value===name,lazy:name==='C'||!visited.value.has(name),disabled:name==='D',
  onClick(){clicks.push(name);visited.value.add(name);selected.value=name}
 },()=>h(Pane,{label:name}))))}})
 const vm=tree.mount()
 await tree.applied()
 assert.equal(vm.$el.props.value,1)
 assert.deepEqual(live,['B'])
 const stale=vm.$el.props.onSelect
 stale(3)
 stale(1)
 stale(0)
 await tree.applied()
 assert.deepEqual(live,['B','A'])
 assert.equal(readText(vm.$el),'A pane A B C D')
 stale(2)
 vm.$el.props.onSelect(2)
 await tree.applied()
 assert.deepEqual(live,['B','A','C'])
 items.value=['C','B','A','D']
 await tree.applied()
 assert.equal(vm.$el.props.value,0)
 assert.equal(readText(vm.$el),'C pane C B A D')
 vm.$el.props.onSelect(1)
 await tree.applied()
 assert.deepEqual(live,['B','A'])
 assert.deepEqual(clicks,['A','C','B'])
 tree.unmount()
 assert.deepEqual(live,[])
 console.log('PASS per-tab active state, keyed retained content and lazy disposal')
}

{
 const {Tabs,Tab}=(await import('./adapter.js')).hostTabs({activeByTab:true})
 const selected=ref(0), events=[]
 const tabs=createTreeApp({render(){return h(Tabs,{},()=>['A','B','C'].map((title,i)=>
  h(Tab,mergeProps({
   key:title,title,active:selected.value===i,disabled:i===2,
   onClick(...args){events.push(['first',title,...args]);selected.value=i}
  },{onClick(...args){events.push(['second',selected.value,...args])}}))
 ))}})
 const vm=tabs.mount()
 const select=vm.$el.props.onSelect
 select(2)
 select(1)
 await tabs.applied()
 select(0)
 vm.$el.props.onSelect(1)
 vm.$el.props.onSelect(0)
 await tabs.applied()
 assert.deepEqual(events,[['first','B'],['second',1],['first','A'],['second',0]])
 tabs.unmount()

 const order=ref(false), calls=[]
 const grid=createTreeApp({render(){return h(Rows,mergeProps({
  fields:[{key:'name',sortable:true},'id'],items:[],sortBy:'name',sortDesc:order.value,
  onSortChanged(change){calls.push(['first',change]);order.value=change.sortDesc}
 },{onSortChanged(change){calls.push(['second',change,order.value])}}))}})
 const view=grid.mount()
 view.$el.props.onSort('id')
 view.$el.props.onSort('name')
 await grid.applied()
 view.$el.props.onSort('name')
 await grid.applied()
 assert.deepEqual(calls,[
  ['first',{sortBy:'name',sortDesc:true}],['second',{sortBy:'name',sortDesc:true},true],
  ['first',{sortBy:'name',sortDesc:false}],['second',{sortBy:'name',sortDesc:false},false]
 ])
 assert.equal(calls[0][1],calls[1][1])
 grid.unmount()
 console.log('PASS Vue merged listeners run once in order for tab selection and column sorting')
}

{
 const {hostListbox}=await import('./adapter.js')
 const events=[],selected=ref(0),disabled=ref(false),choice=ref()
 const List=hostListbox({notifySelect:true})
 const tree=createTreeApp({render(){return h(List,{
  ref:choice,modelValue:selected.value,items:[{value:0},{value:1,disabled:true},{value:2},{value:null}],
  disabled:disabled.value,onShown:()=>events.push('open'),
  'onUpdate:modelValue':v=>{events.push(['model',v]);selected.value=v},
  onSelect:v=>events.push(['picked',v,selected.value])
 })}})
 const vm=tree.mount()
 await tree.applied()
 const stale=vm.$el.props.onChoose
 stale(0);stale(1);stale(2)
 await tree.applied()
 assert.deepEqual(events,[['model',2],['picked',2,2]])
 stale(3)
 const open=choice.value.open
 open()
 disabled.value=true
 await tree.applied()
 open()
 vm.$el.props.onChoose(3)
 selected.value=0
 disabled.value=false
 await tree.applied()
 assert.equal(events.length,3)
 vm.$el.props.onChoose(3)
 await tree.applied()
 tree.unmount()
 open()
 assert.deepEqual(events,[['model',2],['picked',2,2],'open',['model',null],['picked',null,null]])
 const basic=hostListbox()
 const app=createTreeApp({render(){return h(basic,{modelValue:0,items:[{value:1}],onSelect:()=>events.push('duplicate'),
  'onUpdate:modelValue':n=>events.push(n)})}})
 app.mount().$el.props.onChoose(0)
 assert.deepEqual(events.slice(-2),[['picked',null,null],1])
 app.unmount()
 console.log('PASS listbox model and explicit select order, imperative open, disabled and stale events')
}

{
 const observers=new Set(),calls=[],loading=[]
 let redirected,revision=1
 const transport={
  observe({variables},refresh){
   const observer={after:variables.after,refresh}
   observers.add(observer)
   return ()=>observers.delete(observer)
  },
  async query({variables}){
   calls.push(variables.after)
   return {data:{rows: [variables.after,revision]}}
  }
 }
 const tree=createTreeApp({
  data:()=>({rows:[]}),
  apollo:{rows:{query:'rows',variables:{after:'p1'},
   watchLoading(value){
    loading.push(value)
    if(value&&!redirected)redirected=this.$apollo.queries.rows.refetch({after:'p2'})
   }
  }},
  render(){return h('text',null,this.rows.join(' '))}
 },{configure(app){app.use(installQueries,transport)}})
 const vm=tree.mount()
 try{
  assert.ok(redirected)
  await redirected
  assert.deepEqual(vm.rows,['p2',1])
  assert.equal(observers.size,1)
  const [live]=observers
  revision++
  await live.refresh()
  assert.deepEqual(vm.rows,['p2',2],'refresh must keep the page selected by watchLoading')
  assert.equal(live.after,'p2')
  assert.deepEqual(calls,['p2','p2'])
  assert.deepEqual(loading,[true,false])
 }finally{
  tree.unmount()
 }
 assert.equal(observers.size,0)
 console.log('PASS synchronous refetch in watchLoading keeps the latest page on observed refresh')
}

{
 const {hostListbox}=await import('./adapter.js')
 const groups=Object.freeze([
  Object.freeze({text:'A',options:Object.freeze([{value:0},{value:null,disabled:true}])}),
  {text:'Empty',options:[]},
  {text:'B',disabled:true,options:[{value:'x'}]},
  {text:'C',options:[{value:false},{value:''}]}
 ])
 const List=hostListbox({grouped:true,notifySelect:true})
 const selected=ref('none'),reverse=ref(false),events=[]
 const view=createTreeApp({render(){return h(List,{
  items:reverse.value?[...groups].reverse():groups,modelValue:selected.value,
  'onUpdate:modelValue':v=>{selected.value=v;events.push(['model',v])},
  onSelect:v=>events.push(['select',v])
 })}})
 const vm=view.mount()
 const props=()=>vm.$el.props
 try{
  assert.deepEqual(props().items.map(i=>i.value),[0,null,'x',false,''])
  assert.deepEqual(props().groups.map(g=>[g.group.text,g.start,g.count]),[
   ['A',0,2],['Empty',2,0],['B',2,1],['C',3,2]])
  assert.equal(props().groups[0].group,groups[0])
  assert.equal(props().items[0],groups[0].options[0])
  assert.equal(props().items[2].disabled,true)
  assert.equal(groups[2].options[0].disabled,undefined)
  const stale=props().onChoose
  for(const i of [-1,1,2,5])stale(i)
  assert.deepEqual(events,[])
  stale(3)
  await view.applied()
  assert.deepEqual(props().selectedValues,[false])
  reverse.value=true
  await view.applied()
  stale(0)
  props().onChoose(1)
  await view.applied()
  assert.deepEqual(events,[['model',false],['select',false],['model',''],['select','']])
  assert.deepEqual(props().selectedValues,[''])
 }finally{view.unmount()}
 const multi=hostListbox({grouped:true}),picks=[]
 const original=Object.freeze([0])
 const many=createTreeApp({render:()=>h(multi,{items:groups,selected:original,multiple:true,onSelect:v=>picks.push(v)})})
 const choose=many.mount().$el.props.onChoose
 choose(3)
 many.unmount()
 choose(0)
 assert.deepEqual(picks,[[0,false]])
 assert.deepEqual(original,[0])
 console.log('PASS grouped selection, empty and disabled groups, stable values, multiple, reordering and disposal')
}

{
 for(const [prop,event] of [['selected','select'],['visible','change']]){
  const model=ref(false),calls=[]
  const Child=valueModel({
   props:[prop],emits:[event],
   render(){return h('action',{onClick:()=>this.$emit(event,!this[prop])},
    this.$slots.default({value:this[prop]}))}
  },{prop,event})
  const listener='on'+event[0].toUpperCase()+event.slice(1)
  const view=createTreeApp({render:()=>h(Child,{
   modelValue:model.value,[listener]:v=>calls.push(['listener',v,model.value]),
   'onUpdate:modelValue':v=>{calls.push(['update',v]);model.value=v}
  },{default:({value})=>String(value)})})
  const vm=view.mount()
  try{
   assert.equal(readText(vm.$el),'false')
   vm.$el.props.onClick()
   await view.applied()
   assert.equal(readText(vm.$el),'true')
   model.value=false
   await view.applied()
   assert.equal(readText(vm.$el),'false')
   assert.deepEqual(calls,[['listener',true,false],['update',true]])
  }finally{view.unmount()}
 }
 console.log('PASS named model props and events, listener order, scoped slots and silent updates')
}

{
 const {hostListbox}=await import('./adapter.js')
 const List=hostListbox({grouped:true})
 const root={value:'root',text:'First'}, child={value:null,text:'Nested'}
 const items=[root,{text:'Outer',disabled:true,options:[
  {text:'Inner',options:[child]}]},{value:'null',text:'Last'}]
 const reversed=ref(false),picks=[]
 const view=createTreeApp({render:()=>h(List,{
  items:reversed.value?[...items].reverse():items, selected:null,onSelect:v=>picks.push(v)
 },{
  'list-item':({item,index,selected})=>h('label',null,index+' '+item.text+(selected?' ✓':'')),
  footer:()=>h('label',null,'End')
 })})
 const vm=view.mount()
 try{
  const rows=()=>vm.$el.children.filter(n=>n.type==='host-option')
  assert.deepEqual(rows().map(n=>readText(n)),['0 First','1 Nested ✓','2 Last'])
  assert.equal(readText(vm.$el.children.at(-1)),'End')
  assert.deepEqual(vm.$el.props.groups.map(g=>[g.start,g.count,g.depth]),[[1,1,0],[1,1,1]])
  assert.equal(rows()[1].props.item.disabled,true)
  assert.equal(child.disabled,undefined)
  const first=rows()[0]
  reversed.value=true
  await view.applied()
  assert.equal(rows()[2],first)
  assert.equal(readText(first),'2 First')
  vm.$el.props.onChoose(0)
  assert.deepEqual(picks,['null'])
 }finally{view.unmount()}
 const cycle=[]
 cycle.push({options:cycle})
 for(const invalid of [cycle,[{options:null}]]){
  const errors=[]
  const bad=createTreeApp({render:()=>h(List,{items:invalid})},{
   configure(app){app.config.errorHandler=err=>errors.push(err)}
  })
  bad.mount()
  bad.unmount()
  assert.equal(errors.length,1)
  assert.match(errors[0].message,/acyclic option arrays/)
 }
 for(const options of [{prop:'__proto__'},{prop:'key'},{prop:'onClick'},{event:''},
  {event:'vnodeMounted'},{prop:'on2'},{event:'changeOnce'}]){
  assert.throws(()=>valueModel({},options),/Invalid component model binding/)
 }
 console.log('PASS nested item slots, row identity, inherited disabled state and reserved bindings')
}

{
 const {mock}=await import('node:test')
 const clock=mock.timers
 const calls=[],loading=[],observers=[],streams=[],published=[],errors=[]
 const term=ref('a'),skip=ref(false),interval=ref(10)
 const transport={
  query({variables}){return new Promise((resolve,reject)=>calls.push({variables,resolve,reject}))},
  observe({pollInterval},refresh){
   const source={pollInterval,refresh,closed:0}
   observers.push(source)
   return ()=>source.closed++
  },
  subscribe(){return {subscribe(callbacks){
   const source={...callbacks,closed:0}
   streams.push(source)
   return {unsubscribe(){source.closed++}}
  }}}
 }
 const tree=createTreeApp({
  data:()=>({row:'initial'}),
  apollo:{row:{query:'item',debounce:100,variables:()=>({term:term.value}),
   skip:()=>skip.value,pollInterval:()=>interval.value,
   watchLoading:value=>loading.push(value),result:({data})=>published.push(data.row),
   error:e=>errors.push(e.message),
   subscribeToMore:{document:'changed',updateQuery:(_,info)=>info.subscriptionData.data}
  }},
  render(){return h('text',null,this.row)}
 },{configure(app){app.use(installQueries,transport)}})
 const tick=async(ms=0)=>{clock.tick(ms);await nextTick();await nextTick()}
 clock.enable({apis:['setTimeout']})
 const vm=tree.mount(),handle=vm.$apollo.queries.row
 try{
  await tick(90)
  handle.stop()
  handle.stop()
  assert.equal(handle.loading,false)
  term.value='b'
  await handle.refetch({term:'override'})
  await tick(200)
  assert.equal(calls.length,0)
  assert.deepEqual(loading,[true,false])
  skip.value=true
  handle.start()
  handle.start()
  await tick()
  await tick(100)
  assert.equal(calls.length,0)
  skip.value=false
  await tick()
  await tick(99)
  assert.equal(calls.length,0)
  await tick(1)
  assert.deepEqual(calls[0].variables,{term:'b'})
  calls[0].resolve({data:{row:'ready'}})
  await tick()
  const page=handle.fetchMore({variables:{after:1},updateQuery:()=>({row:'late page'})})
  handle.stop()
  interval.value=25
  term.value='c'
  observers[0].refresh()
  streams[0].next({data:{row:'late event'}})
  streams[0].error(Error('late error'))
  await handle.fetchMore()
  await tick(200)
  assert.equal(calls.length,2)
  assert.equal(observers[0].closed,1)
  assert.equal(streams[0].closed,1)
  assert.equal(vm.row,'ready')
  handle.start()
  handle.start()
  await tick()
  await tick(100)
  assert.equal(calls.length,3)
  assert.deepEqual(calls[2].variables,{term:'c'})
  assert.deepEqual(observers.map(o=>o.pollInterval),[10,25])
  calls[2].resolve({data:{row:'fresh'}})
  await tick()
  calls[1].resolve({data:{row:'stale'}})
  await page
  streams[1].next({data:{row:'live'}})
  const stale=handle.refetch()
  handle.stop()
  handle.start()
  term.value='d'
  await tick()
  calls[3].reject(Error('late failure'))
  await stale
  await tick(100)
  assert.deepEqual(calls[4].variables,{term:'d'})
  handle.stop()
  calls[4].resolve({data:{row:'stale'}})
  await tick()
  assert.equal(vm.row,'live')
  assert.deepEqual(errors,[])
  assert.deepEqual(published,['ready','fresh','live'])
  assert.ok(observers.every(o=>o.closed===1))
  assert.ok(streams.every(o=>o.closed===1))
 }finally{
  tree.unmount()
  clock.reset()
 }
 handle.start()
 await handle.refetch()
 await nextTick()
 assert.equal(calls.length,5)
 assert.equal(vm.$apollo.queries.row,undefined)
 console.log('PASS query stop and restart, skip, debounce, cursor, observer, stream and disposal')
}

{
 const calls=[],loading=[]
 const tree=createTreeApp({
  data:()=>({value:'initial'}),
  apollo:{value:{query:'items',
   watchLoading(value){
    loading.push(value)
    if(loading.length===1)this.$apollo.queries.value.stop()
   },
   result(){this.$apollo.queries.value.stop()}
  }},
  render(){return h('text',null,this.value)}
 },{configure(app){app.use(installQueries,{
  async query(){calls.push('query');return {data:{value:'done'}}}
 })}})
 const vm=tree.mount(),handle=vm.$apollo.queries.value
 try{
  assert.deepEqual(loading,[true,false])
  assert.deepEqual(calls,[])
  handle.start()
  await tree.applied()
  await handle.fetchMore()
  assert.deepEqual(loading,[true,false,true,false])
  assert.equal(vm.value,'done')
  assert.equal(handle.loading,false)
  assert.deepEqual(calls,['query'])
 }finally{tree.unmount()}
 console.log('PASS stop from loading and result callbacks cannot publish additional work')
}

{
 const calls=[],released=[]
 const tree=createTreeApp({
  data:()=>({row:'initial'}),
  render(){return h('text',null,this.row)}
 })
 const vm=tree.mount()
 const transport={
  observe({variables}){
   if(variables.id===1)transport.queries.row.stop()
   return ()=>released.push(variables.id)
  },
  async query({variables}){calls.push(variables.id);return {data:{row:variables.id}}}
 }
 const id=ref(1)
 const dispose=bindQueries(vm,transport,{row:{
  query:'row',variables:()=>({id:id.value}),
  update(data){
   if(data.row===2)transport.queries.row.stop()
   return data.row
  }
 }})
 const handle=transport.queries.row
 try{
  assert.deepEqual(released,[1])
  assert.deepEqual(calls,[])
  id.value=2
  handle.start()
  await tree.applied()
  assert.equal(vm.row,'initial')
  id.value=3
  handle.start()
  await tree.applied()
  assert.equal(vm.row,3)
  assert.deepEqual(calls,[2,3])
 }finally{dispose();tree.unmount()}
 assert.deepEqual(released,[1,2,3])
 console.log('PASS stop during observer registration or update discards obsolete work')
}

{
 const pending=[],loading=[]
 let releases=0,restarted,failRelease=false
 const tree=createTreeApp({
  data:()=>({row:'initial'}),
  render(){return h('text',null,this.row)}
 })
 const vm=tree.mount()
 const transport={
  query(){return new Promise(resolve=>pending.push(row=>resolve({data:{row}})))},
  observe(){
   return ()=>{
    releases++
    if(releases===1){
     handle.start()
     restarted=handle.refetch()
    }else if(releases===2&&failRelease)throw Error('release failed')
   }
  }
 }
 const dispose=bindQueries(vm,transport,{row:{query:'item',watchLoading:v=>loading.push(v)}})
 const handle=transport.queries.row
 try{
  handle.stop()
  assert.equal(pending.length,2)
  assert.equal(handle.loading,true,'stop must preserve the query started by observer cleanup')
  pending[0]('first')
  await nextTick()
  assert.equal(vm.row,'initial')
  assert.deepEqual(loading,[true])
  failRelease=true
  assert.throws(()=>handle.stop(),/release failed/)
  assert.equal(handle.loading,false,'failed observer cleanup must still clear loading')
  pending[1]('second')
  await restarted
  assert.equal(vm.row,'initial')
  handle.start()
  await nextTick()
  assert.equal(pending.length,3)
  pending[2]('fresh')
  await tree.applied()
  assert.equal(vm.row,'fresh')
  assert.deepEqual(loading,[true,false,true,false])
 }finally{dispose();tree.unmount()}
 assert.equal(releases,3)
 console.log('PASS observer cleanup can restart a query or throw without corrupting loading')
}

// A pager may rely on catch to keep its displayed position. On the same
// component, initial loads and refreshes still belong to the query handler.
{
 const rejected = Error('expired'), handled = [], pending = []
 const spec = {query:'rows',error:e=>handled.push(e)}
 const transport = {
  query(args){
   return new Promise((resolve,reject)=>pending.push({args,resolve,reject}))
  },
  mergePage:(prev,{fetchMoreResult})=>fetchMoreResult
 }
 const view = createTreeApp({
  data:()=>({rows:[],extra:[]}), apollo:{rows:spec},
  render(){return h('text',null,this.rows.join(','))}
 },{configure:a=>a.use(installQueries,transport,{fetchMoreErrors:'reject'})})
 const vm = view.mount(), rows = vm.$apollo.queries.rows
 const answer = n => pending.shift().resolve({data:{rows:[n],extra:[n]}})
 const more = () => rows.fetchMore({variables:{after:'cursor'}})
 answer(1)
 await view.applied()
 const first = more()
 assert.equal(more(),first)
 pending.shift().reject(rejected)
 await assert.rejects(first,e=>e===rejected)
 assert.deepEqual(handled,[])
 assert.deepEqual(vm.rows,[1])
 const retry = more()
 answer(2)
 await retry
 assert.deepEqual(vm.rows,[2])
 const stale = more()
 const latest = rows.refetch()
 pending.shift().reject(rejected)
 answer(3)
 await Promise.all([stale,latest])
 assert.deepEqual(vm.rows,[3])
 const refresh = rows.refetch()
 pending.shift().reject(rejected)
 await refresh
 assert.deepEqual(handled,[rejected])
 const extra = vm.$apollo.addSmartQuery('extra',spec)
 answer(4)
 await view.applied()
 const dynamic = extra.fetchMore()
 pending.shift().reject(rejected)
 await assert.rejects(dynamic,e=>e===rejected)
 const late = extra.fetchMore()
 view.unmount()
 pending.shift().reject(rejected)
 await late
 assert.deepEqual(handled,[rejected])
 // The same transport can serve an independent binding with the default
 // behaviour. A failed initial load is always delivered to the query.
 for(const mode of ['handle','reject']){
  const app=createTreeApp({data:()=>({rows:[]}),render(){return h('text')}})
  const component=app.mount(), client={...transport}, failures=[]
  const dispose=bindQueries(component,client,
   {rows:{query:'rows',error:e=>failures.push(e)}},{fetchMoreErrors:mode})
  pending.shift().reject(rejected)
  await app.applied()
  assert.deepEqual(failures,[rejected])
  const handle=client.queries.rows
  const ready=handle.refetch()
  answer(5)
  await ready
  const request=handle.fetchMore()
  pending.shift().reject(rejected)
  if(mode==='handle')await request
  else await assert.rejects(request,e=>e===rejected)
  assert.equal(failures.length,mode==='handle'?2:1)
  assert.deepEqual(component.rows,[5])
  dispose()
  app.unmount()
 }
 assert.throws(()=>createTreeApp({},{configure:a=>a.use(installQueries,transport,
  {fetchMoreErrors:'unknown'})}),/fetchMoreErrors/)
 console.log('PASS opt-in page rejection, coalescing, retry, dynamic query, stale request and unmount')
}
