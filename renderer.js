import { createRenderer } from '@vue/runtime-core'

console.log('loaded')
const api = createRenderer({})
if (typeof api.createApp === 'function') console.log('PASS renderer')
