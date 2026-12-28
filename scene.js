import { createRenderer, nextTick } from '@vue/runtime-core'
import { host, node } from './tree.js'

function attributes(n) {
  const p = n.props
  if (n.type === 'textview') return {
    text: p.modelValue ?? '', accessibleName: p.accessibleName ?? '',
    editable: p.editable ?? true, wrap: p.wrap ?? true,
    height: p.height ?? 120, width: p.width ?? 'fill'
  }
  if (n.type === 'entry') return { text: p.modelValue || '', accessibleName: p.placeholder || '', height: p.height ?? 40, width:p.width ?? 'fill' }
  if (n.type === 'button') return { text: n.text, enabled: !p.disabled, height: p.height ?? 40, width: p.width ?? 160 }
  if (n.type === 'text' || n.type === '#text') return {
    text: n.text, height: p.height ?? 32, fontSize: p.fontSize ?? 16, width: p.width ?? 'fill',
    color:p.color ?? '#000000', fontWeight:p.fontWeight ?? 400,
    textAlign:p.textAlign ?? 'start', ellipsis:p.ellipsis ?? 'none'
  }
  const attrs = { gap: Number(p.gap || 0), padding: Number(p.padding || 0), align: p.align || 'stretch' }
  for (const key of ['width','height','background','radius','borderWidth','borderColor','scroll']) {
    if(p[key]!=null) attrs[key]=p[key]
  }
  return attrs
}

export function application(gui, component, options) {
  const { onScene, ...windowOptions } = options || {}
  const root = node('column')
  let live = new Set()
  let pending = null
  let closed = false
  let mounted = false
  const shortcuts = []
  function sync(n, seen) {
    const children = []
    for (const child of n.children) {
      if (child.type === '#comment' || (child.type === '#text' && !child.text)) continue
      if (n.type === 'text' || n.type === 'button') continue
      children.push(sync(child, seen))
    }
    const props = attributes(n)
    if (n.type === 'text' || n.type === 'button' || n.type === '#text') {
      props.text = n.text + n.children.map(c => c.type === '#text' ? c.text : '').join('')
    }
    if (!n.widget) {
      // KeepAlive can reuse the node for a different widget after a return.
      const widget = new gui.Element(n.type === '#text' ? 'text' : n.type, props, children)
      n.widget = widget
      if (n.type === 'button') n.off = widget.on('activate', () => {
        if (closed || n.widget !== widget) return
        if (!n.props.disabled && n.props.onClick) n.props.onClick()
      })
      if (n.type === 'entry' || n.type === 'textview') n.off = widget.on('input', event => {
        if (closed || n.widget !== widget) return
        n.prev.text = event.text
        const update = n.props['onUpdate:modelValue']
        if (update && !(n.type === 'textview' && n.props.editable === false)) update(event.text)
        // A rejected edit leaves the parent ref unchanged, so Vue may
        // issue no patch. Reconcile against the final value for this turn.
        if ('modelValue' in n.props && !closed && !pending) {
          pending = Promise.resolve().then(() => nextTick()).then(commit)
        }
      })
    } else {
      const patch = {}
      for (const key of Object.keys(props)) if (props[key] !== n.prev[key]) patch[key] = props[key]
      if (Object.keys(patch).length) n.widget.update(patch)
      if (children.length !== n.last.length || children.some((c,i) => c !== n.last[i])) {
        n.widget.setChildren(children)
      }
    }
    n.prev = props
    n.last = children
    seen.add(n)
    return n.widget
  }
  function commit() {
    pending = null
    if (closed) return
    const seen = new Set()
    sync(root, seen)
    for (const n of live) if (!seen.has(n)) {
      const widget = n.widget
      n.widget = null
      if (n.off) n.off()
      widget.dispose()
      n.off = n.prev = n.last = null
    }
    live = seen
    if (mounted) reportScene()
  }
  function reportScene() {
    if (!onScene) return
    onScene([...live].filter(n => n.type === 'button' || n.type === 'entry' || n.type === 'textview').map(n => {
      let native = null
      try { native = win.inspectControl(n.widget) } catch (_) {}
      return { type: n.type, text: n.widget.properties?.text || n.prev.text,
        bounds: n.widget.bounds, native }
    }))
  }
  const ops = { ...host }
  for (const key of ['setText','setElementText','insert','remove','patchProp']) {
    ops[key] = (...args) => {
      host[key](...args)
      if (mounted && !closed && !pending) pending = nextTick().then(commit)
    }
  }
  const app = createRenderer(ops).createApp(component)
  function unmount() {
    if (closed) return
    closed = true
    app.unmount()
    for (const off of shortcuts) off()
    shortcuts.length = 0
    for (const n of live) if (n.off) n.off()
    live.clear()
    win.dispose()
  }
  const win = new gui.Window({ ...windowOptions, onEvent(event) {
    if (event.type === 'close') unmount()
  } })
  return {
    mount() {
      const instance = app.mount(root)
      commit()
      win.setRoot(root.widget).open()
      mounted = true
      reportScene()
      return instance
    },
    addShortcut(keyval, modifiers, callback) {
      const off = win.addShortcut(keyval, modifiers, callback)
      shortcuts.push(off)
    },
    unmount,
    applied() { return nextTick().then(() => pending) }
  }
}
