import assert from 'node:assert/strict'
import { mkdir,writeFile } from 'node:fs/promises'
import { test } from 'node:test'
import { buildApplication } from './build.mjs'
import { compile } from './sfc.mjs'
import { createTestGui } from './test-gui.mjs'

for (const tag of ['NInput','NTextView']) {
  const field = binding => compile(
    '<script setup>import { '+tag+' } from "vue-nona-compat"; const state={value:"",field:"text"}; const modelValue="text"</script>\n'+
    '<template><'+tag+' '+binding+'="state.value" /></template>', 'Field.vue')
  for (const binding of ['v-model','v-model:modelValue','v-model:model-value']) {
    await test('strict SFC binds '+binding+' on '+tag, () => {
      const code = field(binding)
      assert.match(code, /\b(?:modelValue|model-value)["']?:\s*state\.value/)
      assert.match(code, /onUpdate:modelValue/)
    })
  }
  for (const binding of ['v-model:value','v-model:[state.field]','v-model:[modelValue]']) {
    await test('strict SFC rejects '+binding+' on '+tag, () => {
      assert.throws(() => field(binding), error =>
        error.message.startsWith('Field.vue:2 unsupported '+binding))
    })
  }
}

await mkdir('out',{recursive:true})
await writeFile('out/textview.vue',`<script setup>
import { NTextView } from 'vue-nona-compat'
const state = globalThis.bufferTest
</script>
<template>
 <NTextView v-model="state.value" accessible-name="Notes" :editable="state.open" :wrap="state.wrap" :height="188" />
</template>`)
await writeFile('out/textview-entry.js',`
 import { reactive,watch } from 'vue'
 import { createApp } from 'vue-nona-compat'
 import Editor from './textview.vue'
 const state = globalThis.bufferTest = reactive({ value: 'One', open: true, wrap: false, changes: [] })
 watch(()=>state.value,v=>state.changes.push(v))
 const app = globalThis.bufferApp = createApp(Editor,{ onScene:globalThis.bufferReport })
 app.mount()`)
await buildApplication('out/textview-entry.js','out/textview.js')
const driver=createTestGui(), events=[]
const old=process.getBuiltinModule
process.getBuiltinModule=name=>name==='nona:gui'?driver.gui:old(name)
globalThis.bufferReport=controls=>events.push(controls)
try {
  await import('./out/textview.js')
  const state=globalThis.bufferTest, app=globalThis.bufferApp
  const field=driver.all('textview')[0]
  assert.deepEqual(field.props,{width:'fill',height:188,editable:true,wrap:false,text:'One',accessibleName:'Notes'})
  const patches=[]
  const update=field.update.bind(field)
  field.update=p=>{patches.push(p); update(p)}
  const edit=text=>{
    field.props.text=text
    field.events.input({text})
  }
  const multi='Строка 1\n\nСтрока 3 🐈\n'
  edit(multi)
  await app.applied()
  assert.equal(state.value,multi)
  assert.equal(events.at(-1)[0].text,multi)
  assert.deepEqual(patches,[],'accepted native edit must preserve selection')
  state.open=false
  state.wrap=true
  await app.applied()
  assert.deepEqual(patches,[{editable:false,wrap:true}])
  assert.equal(driver.all('textview')[0],field)
  edit('unexpected')
  await app.applied()
  assert.equal(field.props.text,multi,'read-only field rejects a stale edit')
  assert.deepEqual([...state.changes],[multi])
  state.value='New\nvalue'
  await app.applied()
  assert.equal(field.props.text,state.value)
  state.open=true
  await app.applied()
  edit('')
  await app.applied()
  assert.deepEqual([...state.changes],[multi,'New\nvalue',''])
  assert.equal(driver.subscriptions(),1)
  driver.close()
  console.log('PASS native multiline SFC v-model, Unicode, empty edits, selection-safe patches, mode changes and disposal')
} finally {
  process.getBuiltinModule=old
  delete globalThis.bufferTest
  delete globalThis.bufferApp
  delete globalThis.bufferReport
}
