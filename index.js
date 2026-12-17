import { application } from './scene.js'
export function createApp(component, options) {
  return application(process.getBuiltinModule('nona:gui'), component, options)
}
export * from './components.js'
