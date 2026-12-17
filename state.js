import { ref, computed, nextTick } from '@vue/runtime-core'

console.log('loaded')
const count = ref(0)
const double = computed(() => count.value * 2)
if (double.value !== 0) throw Error('initial')
count.value++
count.value++
nextTick().then(() => {
  if (count.value === 2 && double.value === 4) console.log('PASS state')
})
