import assert from 'node:assert/strict'
import { KeepAlive, h, nextTick, onUnmounted, ref } from '@vue/runtime-core'
import { application } from './scene.js'
import { createTestGui } from './test-gui.mjs'

const driver=createTestGui()
const route=ref('editor')
let releases=0
const Editor={setup(){
  const value=ref('draft'), clicks=ref(0)
  onUnmounted(()=>releases++)
  return ()=>h('column',{},[
    h('entry',{modelValue:value.value,'onUpdate:modelValue':v=>{value.value=v}}),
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
driver.all('entry')[0].events.input({text:'Запись'})
button().events.activate()
await settle()
assert.equal(button().props.text,'Запись 1')
for(let i=1;i<=100;i++){
  const old=button()
  route.value='list'
  await settle()
  assert.equal(driver.subscriptions(),0)
  assert.equal(old.dead,true)
  assert.equal(releases,0)
  route.value='editor'
  await settle()
  assert.equal(driver.subscriptions(),2,'restored view needs one subscription per control')
  assert.equal(driver.all('entry')[0].props.text,'Запись')
  assert.equal(button().dead,undefined)
  button().events.activate()
  await settle()
  assert.equal(button().props.text,'Запись '+(i+1))
}
route.value='list'
await settle()
driver.close()
assert.equal(releases,1)
console.log('PASS KeepAlive preserved draft and handlers over 100 returns and released the inactive view')
