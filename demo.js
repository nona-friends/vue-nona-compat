import { createApp } from 'vue-nona-compat'
import App from './App.vue'
const app = createApp(App, { title: 'Службы', width: 520, height: 400,
  onScene: controls => console.log('scene', JSON.stringify(controls)) })
app.mount()
console.log('ready')
