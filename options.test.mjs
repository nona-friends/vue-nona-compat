import assert from 'node:assert/strict'
import { test } from 'node:test'
import { application } from './scene.js'
import { createTestGui } from './test-gui.mjs'
import { compileOptions, nativeProfile } from './options.mjs'
import { createTreeApp } from './tree-app.js'
import { h, nextTick } from '@vue/runtime-core'

const source = '<script>export default { data(){return {n:3}} }</script><template><n-label :value="n"><template #title>{{n}}</template></n-label></template>'
const js = compileOptions(source,'App.vue')
const only='<script>export default {render(){return "ready"}}</script>'
assert.throws(()=>compileOptions(only,'Implicit.vue'),/Implicit.vue/)
const handwritten=nativeProfile({renderScript:true})
const common='/* export default stays in a comment */ module.exports={render(){return "ok"}}'
assert.equal(compileOptions('<script>'+common+'</script>','Manual.vue',handwritten),common)
const inline=compileOptions(only,'Cell.vue',handwritten)
const module=await import('data:text/javascript,'+encodeURIComponent(inline))
assert.equal(module.default.render(),'ready')
for (const binding of ['export const __esModule=true', 'const flag=true; export {flag as __esModule}',
  'const __esModule="private"']) {
  const src=only.replace('<script>','<script>'+binding+'\n')
  const compiled=compileOptions(src,'Cell.vue',handwritten)
  const mod=await import('data:text/javascript,'+encodeURIComponent(compiled))
  assert.equal(mod.__esModule,true)
  assert.equal(mod.default.render(),'ready')
}
for(const bad of ['<script setup>const x=42</script>','<script src="file.js"></script>',only+'<style>p{}</style>'])
 assert.throws(()=>compileOptions(bad,'Rejected.vue',handwritten),/Rejected.vue/)
const {functionalRender}=await import('./adapter.js')
const oldCell=functionalRender({functional:true,props:['n'],render(make,{props}){
 return make('label',{attrs:{id:'row'},class:'cell'},[make('slot-value',{props:{value:props.n}})])
}})
const vnode=oldCell.render.call({$props:{n:0}})
assert.equal(vnode.props.id,'row')
assert.equal(vnode.children[0].props.value,0)
assert.equal(vnode.props.class,'cell')
assert.equal(oldCell.functional,undefined)
assert.throws(()=>functionalRender({render(){}}),/functional/)
const invalid=functionalRender({functional:true,render:make=>make('field',{domProps:{innerHTML:'x'}})})
assert.throws(()=>invalid.render.call({}),/domProps/)
const tableProfile=nativeProfile({elements:['table','tr','td'],nativeEvents:true})
const table=compileOptions('<template><table><tr v-once><td>{{ title }}</td></tr><tr><td @click.self="up">..</td></tr></table></template>','Grid.vue',tableProfile)
assert.match(table,/setBlockTracking/)
assert.doesNotMatch(table,/withModifiers/)
assert.throws(()=>compileOptions('<template><n-button @click.self="up"/></template>','NoSelf.vue'),/NoSelf.vue.*self/)
const inert=compileOptions('<template><n-link @click.exact.prevent /></template>','Inert.vue',tableProfile)
assert.doesNotMatch(inert,/onClick|withModifiers/)
assert.throws(()=>compileOptions('<template><n-link @click.exact.prevent="up" /></template>','Active.vue',tableProfile),/Active.vue.*exact/)
assert.throws(()=>compileOptions('<template><n-link @click.exact.prevent /></template>','Implicit.vue'),/Implicit.vue.*exact/)
const legacyList='<template><template v-for="r in rows"><n-cell :key="r.id" :value="r.title" /></template></template>'
const legacy=nativeProfile({legacyForKeys:true})
assert.throws(()=>compileOptions(legacyList,'Default.vue'),/Default.vue.*key/)
const keyed=compileOptions(legacyList,'Legacy.vue',legacy)
assert.match(keyed,/key: r\.id/)
assert.match(keyed,/KEYED_FRAGMENT/)
assert.throws(()=>compileOptions(legacyList.replace('<n-cell','<n-col/><n-cell'),'Ambiguous.vue',legacy),/Ambiguous.vue.*key/)
assert.throws(()=>compileOptions(legacyList.replace('<n-cell','<n-cell v-if="r.ok"'),'Branch.vue',legacy),/Branch.vue.*key/)
const keys=nativeProfile({nativeEvents:true,keyEvents:true})
const guardOnly='<template><editor @keyup.enter.prevent @input="write"/></template>'
assert.throws(()=>compileOptions(guardOnly,'NoKeys.vue',tableProfile),/NoKeys.vue.*enter/)
const guarded=compileOptions(guardOnly,'NoDefault.vue',keys)
assert.doesNotMatch(guarded,/onKeyup|withKeys|withModifiers|vue-nona-compat\/keys/)
assert.match(guarded,/onInput/)
for (const directive of ['click.enter.prevent','keyup.unknown.prevent','keyup.enter','keyup.enter.prevent="save"']) {
  const source='<template><editor @'+directive+'/></template>'
  assert.throws(()=>compileOptions(source,'Guard.vue',keys),/Guard.vue.*(enter|unknown)/)
}
const editor='<template><editor @keydown.ctrl.enter.exact="send" @keydown.shift.ctrl.enter="queue" @keydown.exact.esc="cancel" @keyup.up="previous" @keyup.escape.exact="dismiss"/></template>'
for (const event of ['keydown.escape','keyup.escape']) {
  const source='<template><editor @'+event+'="dismiss"/></template>'
  assert.throws(()=>compileOptions(source,'NoEscape.vue',tableProfile),/NoEscape.vue.*escape/)
  assert.match(compileOptions(source,'Escape.vue',keys),/vue-nona-compat\/keys/)
}
assert.throws(()=>compileOptions('<template><editor @click.escape="dismiss"/></template>','Pointer.vue',keys),/Pointer.vue.*escape/)
assert.throws(()=>compileOptions(editor,'Strict.vue',tableProfile),/Strict.vue.*ctrl/)
assert.throws(()=>compileOptions('<template><editor @click.ctrl="action"/></template>','Pointer.vue',keys),/Pointer.vue.*ctrl/)
assert.throws(()=>compileOptions('<template><editor @keydown.unknown="action"/></template>','Other.vue',keys),/Other.vue.*unknown/)
const shortcuts=compileOptions(editor,'Keys.vue',keys)
assert.match(shortcuts,/vue-nona-compat\/keys/)
const {dispatchKey}=await import('./keys.js')
const renderCode=shortcuts.replaceAll('vue-nona-compat/keys',new URL('./keys.js',import.meta.url).href)
const form=(await import('data:text/javascript,'+encodeURIComponent(renderCode))).default
const calls=[]
let handlers
const keyApp=createTreeApp({...form,methods:{
  send(){calls.push('send')},queue(){calls.push('queue')},
  cancel(){calls.push('cancel')},previous(){calls.push('previous')},dismiss(){calls.push('dismiss')}
}},{configure(app){app.component('editor',{render(){return h('field',this.$attrs)}})},
 commit(root){handlers=root.children[0].props}})
keyApp.mount()
for(const event of [{key:'Enter'},{key:'Enter',ctrlKey:true,altKey:true},{key:'Enter',ctrlKey:true},
  {key:'Enter',ctrlKey:true,shiftKey:true},{key:'Escape',metaKey:true},{key:'Escape'}])
 dispatchKey(handlers,'keydown',event)
dispatchKey(handlers,'keyup',{key:'ArrowUp'})
dispatchKey(handlers,'keyup',{key:'Escape',ctrlKey:true})
dispatchKey(handlers,'keyup',{key:'Enter'})
dispatchKey(handlers,'keyup',{key:'Escape'})
dispatchKey(handlers,'keyup',{key:'Esc'})
dispatchKey(handlers,'keydown',{key:'Esc'})
assert.deepEqual(calls,['send','queue','cancel','previous','dismiss','cancel'])
keyApp.unmount()
const guardedKeys=nativeProfile({nativeEvents:true,keyEvents:true,keyEventGuards:true})
const mixed='<template><editor @keydown.enter.stop.prevent="submit" @keyup.esc.ctrl.exact.prevent="discard" /></template>'
for (const profile of [keys,nativeProfile({keyEvents:true,keyEventGuards:true}),nativeProfile({nativeEvents:true,keyEventGuards:true})]) {
  assert.throws(()=>compileOptions(mixed,'Guarded.vue',profile),/Guarded.vue.*enter/)
}
for (const event of ['click.enter.prevent','keydown.enter.capture','keydown.other.stop','keyup.unknown.prevent']) {
  assert.throws(()=>compileOptions('<template><editor @'+event+'="submit" /></template>','Guarded.vue',guardedKeys),/Guarded.vue.*unsupported/)
}
const guardedCode=compileOptions(mixed,'Guarded.vue',guardedKeys)
  .replaceAll('vue-nona-compat/keys',new URL('./keys.js',import.meta.url).href)
const entry=(await import('data:text/javascript,'+encodeURIComponent(guardedCode))).default
const actions=[]
let bindings
const inputs=createTreeApp({...entry,methods:{submit(){actions.push('submit')},discard(){actions.push('discard')}}},
  {configure(app){app.component('editor',{render(){return h('field',this.$attrs)}})},
   commit(root){bindings=root.children[0].props}})
inputs.mount()
dispatchKey(bindings,'keydown',{key:'Escape'})
dispatchKey(bindings,'keydown',{key:'Enter'})
dispatchKey(bindings,'keyup',{key:'Escape'})
dispatchKey(bindings,'keyup',{key:'Escape',ctrlKey:true,altKey:true})
dispatchKey(bindings,'keyup',{key:'Escape',ctrlKey:true})
assert.deepEqual(actions,['submit','discard'])
inputs.unmount()
console.log('PASS direct key guards preserve key and modifier filtering without a browser event')
assert.match(js,/resolveComponent\("n-label"\)/)
assert.match(js,/title:/)
assert.throws(()=>compileOptions('<template><div/></template>','Unsafe.vue'), /Unsafe.vue.*div/)
assert.throws(()=>compileOptions('<template><n-label v-html="x"/></template>','Unsafe.vue'), /Unsafe.vue.*html/)
assert.throws(()=>compileOptions('<template><n-label/></template><style>p{}</style>','Styled.vue'), /Styled.vue/)
assert.ok(compileOptions('<template><n-label/></template>','Static.vue'))
const frames=[]
let closed=0
const app = createTreeApp({
  data(){ return {n:1} }, computed:{ doubled(){ return this.n*2 } },
  unmounted(){closed++},
  render(){return h('text',null,this.prefix+this.doubled)}
}, {configure(a){a.config.globalProperties.prefix='x'},commit(root){frames.push(root.children[0].text)}})
const vm=app.mount()
vm.n=2
vm.n=4
await nextTick()
await app.applied()
assert.deepEqual(frames,['x2','x8'])
app.unmount()
app.unmount()
assert.equal(closed,1)
const controls=createTestGui()
const desktop=application(controls.gui,{render(){return h('row',{background:'#ffffff',align:'center'},[
  h('text',{width:80,color:'#556677',fontWeight:600},'Text'),
  h('button',{width:96,height:34},'Apply')
])}})
desktop.mount()
assert.equal(controls.all('text')[0].props.color,'#556677')
assert.equal(controls.all('row')[0].props.align,'center')
assert.equal(controls.all('button')[0].props.width,96)
controls.close()
console.log('PASS options SFC, named slot, rejection, commit, dispose')
const textProfile=nativeProfile({elements:['input'],textInputModel:true})
const textTemplate='<template><input type="text" v-model="term" @input="notify"/></template>'
const code=compileOptions(textTemplate,'Term.vue',textProfile)
assert.doesNotMatch(code,/vModelText|withDirectives|runtime-dom/)
const compiled=await import('data:text/javascript,'+encodeURIComponent(
  code.replaceAll('"vue"',JSON.stringify(import.meta.resolve('@vue/runtime-core')))))
let count=0
const editRoot=createTreeApp({...compiled.default,data:()=>({term:'one'}),methods:{notify(){count++}}})
const editorVM=editRoot.mount()
assert.equal(editorVM.$el.props.modelValue,'one')
editorVM.$el.props['onUpdate:modelValue']('текст')
editorVM.$el.props.onInput()
await editRoot.applied()
assert.equal(editorVM.term,'текст')
editorVM.term='reset'
await editRoot.applied()
assert.equal(editorVM.$el.props.modelValue,'reset')
assert.equal(count,1)
editRoot.unmount()
assert.throws(()=>compileOptions(textTemplate,'Strict.vue',nativeProfile({textInputModel:true})),/Strict.vue.*input/)
for(const value of ['type="file"','type="checkbox"',':type="kind"',':value="other"','v-bind="attrs"']){
  assert.throws(()=>compileOptions(textTemplate.replace('type="text"',value),'Field.vue',textProfile),/Field.vue.*input/)
}
console.log('PASS explicit logical text input model, standalone updates and unsafe type rejection')

const plain=nativeProfile({elements:['span'],textContent:true})
const caption='<template><span v-text="value" /></template>'
assert.throws(()=>compileOptions(caption,'Strict.vue',nativeProfile({elements:['span']})),/Strict.vue line 1.*v-text/)
for(const attributes of [{show:'textContent'},{note:'textcontent'},{note:'innerHtml'}]){
  assert.doesNotThrow(()=>nativeProfile({attributes}))
  assert.throws(()=>nativeProfile({attributes,textContent:true}),/Unsafe host property/)
}
for(const settings of [{ignore:['text']},{attributes:{text:'value'}}]){
  assert.throws(()=>nativeProfile({...settings,textContent:true}),/v-text/)
}
async function textComponent(source) {
  const code=compileOptions(source,'Caption.vue',plain)
  assert.doesNotMatch(code,/textContent|innerHTML|withDirectives|runtime-dom/)
  return (await import('data:text/javascript,'+encodeURIComponent(
    code.replaceAll('"vue"',JSON.stringify(import.meta.resolve('@vue/runtime-core')))))).default
}
assert.throws(()=>compileOptions('<template>\n<span v-text="a" v-text="b"/>\n</template>','Conflict.vue',plain),
  /Conflict.vue line 2.*Duplicate attribute/)
const captions=createTreeApp({...await textComponent(caption),data:()=>({value:'<b>Чай & кофе</b>'})})
const label=captions.mount(),hostLabel=label.$el
assert.equal(hostLabel.text,'<b>Чай & кофе</b>')
assert.equal(hostLabel.children.length,0)
assert.deepEqual(hostLabel.props,{})
for(const [value,expected] of [[null,''],[false,'false'],[0,'0'],['{{ title }}','{{ title }}']]){
  label.value=value
  await captions.applied()
  assert.equal(label.$el,hostLabel)
  assert.equal(hostLabel.text,expected)
}
captions.unmount()
const scoped=await textComponent(`<template>
  <n-scope v-slot="{ prefix }">
    <span v-for="(row, i) in rows" :key="row.id" v-text="prefix + i + row.title"/>
  </n-scope>
</template>`)
const list=createTreeApp({...scoped,components:{
  'n-scope':{render(){return h('row',this.$slots.default({prefix:'№'}))}}
},data:()=>({rows:[{id:1,title:'A'},{id:2,title:'B'}]})})
const listVM=list.mount()
const spans=()=>listVM.$el.children.filter(n=>n.type==='span')
const originals=spans()
assert.deepEqual(originals.map(n=>n.text),['№0A','№1B'])
listVM.rows.reverse()
await list.applied()
assert.deepEqual(spans().map(n=>n.text),['№0B','№1A'])
assert.equal(spans()[0],originals[1])
list.unmount()
for(const bad of ['<n-card v-text="value"/>','<div v-text="value"/>','<span v-text/>',
  '<span v-text="  "/>','<span v-text.trim="value"/>','<span v-text:x="value"/>',
  '<span v-text="value">old</span>','<span v-text="value"><span/></span>',
  ...['textContent="x"',':text-content="other"','v-html="other"',':innerHTML="other"',
    'v-bind="attrs"',':[key]="other"'].map(binding=>'<span v-text="value" '+binding+'/>')]){
  assert.throws(()=>compileOptions('<template>\n'+bad+'</template>','BadText.vue',plain),/BadText.vue line 2/,bad)
}
console.log('PASS opt-in v-text updates plain host text and preserves keyed loops and slot scope')

const sample='<template><n-search v-model.trim="term" v-model:limit.number="size"/></template>'
const models=nativeProfile({componentModelModifiers:true,elements:['input'],textInputModel:true})
assert.throws(()=>compileOptions(sample,'Strict.vue'),/Strict.vue line 1.*trim/)
for(const bad of ['<n-search v-model.lazy="term" />','<input v-model.trim="term"/>',
  '<n-search @click.trim="run"/>','<n-search v-model.trim.unknown="term"/>']){
  assert.throws(()=>compileOptions('<template>\n'+bad+'</template>','Invalid.vue',models),/Invalid.vue line 2/)
}
const transformed=compileOptions(sample,'Search.vue',models)
const search=(await import('data:text/javascript,'+encodeURIComponent(
  transformed.replaceAll('"vue"',JSON.stringify(import.meta.resolve('@vue/runtime-core')))))).default
const componentRoot=createTreeApp({...search,data:()=>({term:'',size:0}),components:{
  'n-search':{props:['modelValue','limit'],emits:['update:modelValue','update:limit'],render(){
    return h('field',{change:s=>this.$emit('update:modelValue',s),limit:s=>this.$emit('update:limit',s)})
  }}
}})
const searchVM=componentRoot.mount()
searchVM.$el.props.change('  чай  ')
searchVM.$el.props.limit('12')
await componentRoot.applied()
assert.equal(searchVM.term,'чай')
assert.equal(searchVM.size,12)
searchVM.$el.props.limit('many')
assert.equal(searchVM.size,'many')
componentRoot.unmount()
console.log('PASS opt-in component model trim and number via Vue emits')

for (const name of ['innerHTML','outerHTML']) {
  for (const modifier of ['', '.trim', '.number']) {
    const binding='v-model:'+name+modifier
    await test('rejects '+binding+' with component model modifiers enabled',()=>{
      const template='<template>\n<n-search '+binding+'="term"/></template>'
      assert.throws(()=>compileOptions(template,'Invalid.vue',models),/Invalid.vue line 2 unsupported .*HTML/)
    })
  }
}
for (const name of ['modelValue','model-value']) {
  await test('rejects static '+name+' alongside an input model',()=>{
    const template=textTemplate.replace('type="text"',name+'="fixed"')
    assert.throws(()=>compileOptions(template,'Field.vue',textProfile),/Field.vue line 1 unsupported text input/)
  })
}

// Single-file bundles turn import() into a promise of a plain namespace.
// Verify Vue can still unwrap the component and receive its declared prop.
const { build } = await import('esbuild')
async function assertLazy(source,profile) {
  const lazy = await build({
    bundle:true, write:false, format:'esm', platform:'neutral',
    stdin:{contents:`import {defineAsyncComponent} from 'vue'
      export default defineAsyncComponent(()=>import('./Lazy.vue'))`},
    plugins:[{name:'sample',setup(b){
      b.onResolve({filter:/^vue$/},()=>({path:import.meta.resolve('@vue/runtime-core'),external:true}))
      b.onResolve({filter:/Lazy\.vue$/},()=>({path:'Lazy.vue',namespace:'sample'}))
      b.onLoad({filter:/.*/,namespace:'sample'},({path})=>({contents:compileOptions(source,path,profile)}))
    }}]
  })
  const Lazy=(await import('data:text/javascript,'+encodeURIComponent(lazy.outputFiles[0].text))).default
  const lazyTree=createTreeApp({render(){return h(Lazy,{title:'Hello'})}})
  const lazyVM=lazyTree.mount()
  try {
    await new Promise(resolve=>setImmediate(resolve))
    await lazyTree.applied()
    assert.equal(lazyVM.$el.type,'note')
    assert.equal(lazyVM.$el.props.label,'Hello')
  } finally {
    lazyTree.unmount()
  }
}
await assertLazy('<script>export default {props:["title"]}</script><template><note :label="title" /></template>',
  nativeProfile({elements:['note']}))
console.log('PASS bundled async component receives its declared prop')
await test('bundled script-only async component receives its declared prop',()=>assertLazy(
  `<script>import {h} from 'vue'
    export default {props:['title'],render(){return h('note',{label:this.title})}}</script>`,
  handwritten))
