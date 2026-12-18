import { createApp } from 'vue-nona-compat'
import Desk from './Desk.vue'
const app = createApp(Desk, { title: 'Заявки', width: 860, height: 700 })
const instance = app.mount()
app.addShortcut(114, 4, () => instance.toggleSort())
console.log('ready')
