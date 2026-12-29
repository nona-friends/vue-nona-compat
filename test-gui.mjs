import assert from 'node:assert/strict'

export function createTestGui() {
  let window, subscriptions = 0
  function validate(type, props) {
    if (type === 'text' && 'textAlign' in props)
      assert.ok(['start','center','end'].includes(props.textAlign), 'Invalid GUI text layout mode: textAlign')
  }
  class Element {
    constructor(type, props, children) {
      validate(type, props)
      this.type = type
      this.props = props
      this.children = children
      this.events = {}
    }
    on(key, fn) {
      assert.ok(!this.events[key])
      this.events[key] = fn
      subscriptions++
      return () => { subscriptions--; delete this.events[key] }
    }
    update(p) { validate(this.type, p); Object.assign(this.props, p) }
    setChildren(c) { this.children = c }
    dispose() { this.dead = true }
    all(type) {
      return [ ...(this.type === type ? [this] : []), ...this.children.flatMap(c => c.all(type)) ]
    }
  }
  class Window {
    constructor(opts) { window = this; this.opts = opts; this.shortcuts = [] }
    setRoot(el) { this.root = el; return this }
    open() {}
    addShortcut(key, modifiers, callback) {
      const binding = {key, modifiers, callback}
      this.shortcuts.push(binding)
      return () => {
        const index = this.shortcuts.indexOf(binding)
        if (index !== -1) this.shortcuts.splice(index, 1)
      }
    }
    dispose() { this.dead = true }
  }
  const gui = { Window, Element }
  return {
    gui,
    shortcut(key, modifiers) {
      if (!window || window.dead) return false
      if (!arguments.length) return window.shortcuts.at(-1)?.callback.call(window)
      const binding = window.shortcuts.findLast(s => s.key === key && s.modifiers === modifiers)
      if (!binding) return false
      binding.callback.call(window)
      return true
    },
    all: type => window.root.all(type),
    subscriptions: () => subscriptions,
    close() {
      window.opts.onEvent({ type: 'close' })
      assert.equal(subscriptions, 0)
      assert.equal(window.shortcuts.length, 0, 'Unreleased window shortcuts')
    }
  }
}
