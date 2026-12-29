import { createRenderer, nextTick } from '@vue/runtime-core'
import { host, node } from './tree.js'

export function createTreeApp(component, { rootProps, configure, commit, dispose } = {}) {
  const root = node('column')
  let mounted = false, closed = false, pending = null
  const ops = {...host}
  function publish() {
    pending = null
    if (!closed) commit?.(root)
  }
  for(const key of ['setText','setElementText','insert','remove','patchProp']) {
    ops[key] = (...args) => {
      host[key](...args)
      if(mounted && !closed && !pending) pending = nextTick().then(publish)
    }
  }
  const app = createRenderer(ops).createApp(component, rootProps)
  configure?.(app)
  return {
    mount() {
      if (closed || mounted) throw Error('Application already used')
      const instance = app.mount(root)
      mounted = true
      publish()
      return instance
    },
    get pending() { return pending !== null },
    applied() { return nextTick().then(()=>pending) },
    unmount() {
      if(closed) return
      closed = true
      if(mounted) app.unmount()
      dispose?.()
    }
  }
}
