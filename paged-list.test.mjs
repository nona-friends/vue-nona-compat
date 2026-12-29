import assert from 'node:assert/strict'
import { mkdir, writeFile } from 'node:fs/promises'
import { buildApplication } from './build.mjs'
import { createTestGui } from './test-gui.mjs'

await mkdir('out',{recursive:true})
await writeFile('out/paged.vue',`<script setup>
import { NPagedList, NButton, NRow } from 'vue-nona-compat'
const state = globalThis.pageTest
</script>
<template>
  <NPagedList :items="state.rows" :page-size="state.size" :height="460" next-label="More" previous-label="Earlier" empty-label="Empty">
    <template #default="{ item, index }">
      <NRow :key="item">
        <NButton @click="state.last = item">{{ item }}</NButton>
        <NButton @click="state.last = index">{{ index }}</NButton>
      </NRow>
    </template>
  </NPagedList>
</template>`)
await writeFile('out/paged-entry.js',`
 import { reactive } from 'vue'
 import * as compat from 'vue-nona-compat'
 import List from './paged.vue'
 globalThis.pageTest = reactive({ rows: Array.from({length:501},(_,i)=>'Row '+i), last:'', size:8 })
 globalThis.pageApi = compat
 const app = globalThis.pageApp = compat.createApp(List)
 app.mount()`)
await buildApplication('out/paged-entry.js','out/paged.js')
const driver=createTestGui(),old=process.getBuiltinModule
process.getBuiltinModule=name=>name==='nona:gui'?driver.gui:old(name)
try {
  await import('./out/paged.js')
  const { pageSlice } = globalThis.pageApi
  assert.equal(typeof pageSlice, 'function', 'Custom lists need the public pageSlice helper')
  const rows = Array.from('ABCDEFGHI', id => ({id}))
  const last = pageSlice(rows, 2, 4)
  assert.deepEqual(last, {
    items:[{id:'I'}], pageIndex:2, pageCount:3, offset:8, hasPrevious:true, hasNext:false
  })
  rows.pop()
  const shorter = pageSlice(rows, 2, 4)
  assert.deepEqual(shorter.items.map(row => row.id), ['E','F','G','H'])
  assert.equal(shorter.items[0], rows[4])
  assert.equal(shorter.offset, 4)
  assert.equal(shorter.pageIndex, 1)
  assert.equal(shorter.pageCount, 2)
  assert.equal(shorter.hasNext, false)
  assert.deepEqual(pageSlice(rows, -1, 4), {
    items:rows.slice(0, 4), pageIndex:0, pageCount:2, offset:0, hasPrevious:false, hasNext:true
  })
  assert.deepEqual(pageSlice([], 99, 4), {
    items:[], pageIndex:0, pageCount:1, offset:0, hasPrevious:false, hasNext:false
  })
  assert.throws(() => pageSlice('rows', 0, 1), TypeError)
  for (const value of [1.5, NaN, Infinity, '1']) {
    assert.throws(() => pageSlice(rows, value, 4), RangeError)
    assert.throws(() => pageSlice(rows, 0, value), RangeError)
  }
  for (const size of [-1, 0]) assert.throws(() => pageSlice(rows, 0, size), RangeError)
  console.log('PASS custom pages retain identity and clamp after the only final row is removed')

  const state=globalThis.pageTest, app=globalThis.pageApp
  const buttons=()=>driver.all('button')
  const button=title=>buttons().find(b=>b.props.text===title)
  const press=async title=>{
    assert.equal(button(title)?.props.enabled,true,title)
    button(title).events.activate()
    await app.applied()
  }
  assert.equal(button('Earlier').props.enabled,false)
  for(let p=0;p<63;p++){
    assert.ok(buttons().length<=18)
    assert.equal(driver.subscriptions(),buttons().length)
    await press('Row '+p*8)
    assert.equal(state.last,'Row '+p*8)
    if(p<62)await press('More')
  }
  assert.equal(button('More').props.enabled,false)
  await press('500')
  assert.equal(state.last,500)
  const oldButton=button('Row 500')
  await press('Earlier')
  assert.equal(oldButton.dead,true)
  assert.ok(button('Row 488'))
  state.rows=state.rows.slice(0,17)
  await app.applied()
  assert.ok(button('Row 16'))
  state.rows.pop()
  await app.applied()
  assert.equal(button('Row 16'),undefined)
  assert.equal(button('More').props.enabled,false)
  await press('8')
  assert.equal(state.last,8)
  state.rows.push('Row 16')
  await app.applied()
  assert.ok(button('Row 8'))
  assert.equal(button('More').props.enabled,true)
  state.rows[8]='Updated'
  await app.applied()
  assert.equal(button('Row 8'),undefined)
  await press('Updated')
  assert.equal(state.last,'Updated')
  await press('8')
  assert.equal(state.last,8)
  state.size=10
  await app.applied()
  assert.equal(button('Updated'),undefined)
  assert.equal(button('More').props.enabled,false)
  await press('10')
  assert.equal(state.last,10)
  state.rows=['only']
  await app.applied()
  assert.equal(buttons().length,2)
  await press('only')
  state.rows=[]
  await app.applied()
  assert.equal(driver.all('text')[0].props.text,'Empty')
  assert.equal(driver.subscriptions(),0)
  driver.close()
  console.log('PASS paged SFC, 501 rows in 63 pages, bounded controls, global indices, shrink and disposal')
} finally {
  process.getBuiltinModule=old
  delete globalThis.pageTest
  delete globalThis.pageApi
  delete globalThis.pageApp
}
