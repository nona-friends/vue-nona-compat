import assert from 'node:assert/strict'
import { KeepAlive, h, nextTick, onUnmounted, ref } from '@vue/runtime-core'
import { application } from './scene.js'
import { createTestGui } from './test-gui.mjs'

const driver=createTestGui()
const route=ref('editor')
let releases=0, edits=0
const Editor={setup(){
  const value=ref('draft'), clicks=ref(0)
  const update=v=>{edits++;value.value=v}
  onUnmounted(()=>releases++)
  return ()=>h('column',{},[
    h('entry',{modelValue:value.value,'onUpdate:modelValue':update}),
    h('textview',{modelValue:value.value,'onUpdate:modelValue':update}),
    h('button',{onClick:()=>clicks.value++},value.value+' '+clicks.value)
  ])
}}
const Other={render:()=>h('text',{},'List')}
const app=application(driver.gui,{render(){
  return h(KeepAlive,{},()=>h(route.value==='editor'?Editor:Other))
}})
app.mount()
const settle=async()=>{await nextTick();await app.applied()}
const button=()=>driver.all('button')[0]
const entry=()=>driver.all('entry')[0]
const textview=()=>driver.all('textview')[0]
entry().events.input({text:'Запись'})
button().events.activate()
await settle()
assert.equal(button().props.text,'Запись 1')
for(let i=1;i<=100;i++){
  const old=button()
  const click=old.events.activate, input=entry().events.input, edit=textview().events.input
  const before=edits
  const replay=()=>{
    input({text:'stale entry'})
    edit({text:'stale textview'})
    click()
    assert.equal(edits,before)
  }
  route.value='list'
  await settle()
  assert.equal(driver.subscriptions(),0)
  assert.equal(old.dead,true)
  assert.equal(releases,0)
  replay()
  route.value='editor'
  await settle()
  assert.equal(driver.subscriptions(),3,'restored view needs one subscription per control')
  replay()
  await settle()
  assert.equal(entry().props.text,'Запись')
  assert.equal(textview().props.text,'Запись')
  assert.equal(button().props.text,'Запись '+i)
  assert.equal(button().dead,undefined)
  if(i===1){
    entry().events.input({text:'Новый текст'})
    await settle()
    assert.equal(textview().props.text,'Новый текст')
    textview().events.input({text:'Запись'})
    await settle()
    assert.equal(entry().props.text,'Запись')
    assert.equal(edits,before+2)
  }
  button().events.activate()
  await settle()
  assert.equal(button().props.text,'Запись '+(i+1))
}
route.value='list'
await settle()
driver.close()
assert.equal(releases,1)
console.log('PASS KeepAlive preserved draft and handlers over 100 returns and released the inactive view')
