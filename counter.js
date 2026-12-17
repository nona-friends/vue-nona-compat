import { createApp } from 'vue-nona-compat'
import { ref, h, onUnmounted } from 'vue'
const app = createApp({
  setup() {
    const count = ref(0)
    onUnmounted(() => console.log('closed', count.value))
    return () => h('column', { padding: 16, gap: 12 }, [
      h('button', { onClick() {
        count.value++
        app.applied().then(() => console.log('count', count.value))
      } }, 'Add'),
      h('text', null, String(count.value))
    ])
  }
}, { title: 'VueCounter', width: 480, height: 240 })
app.mount()
console.log('ready')
