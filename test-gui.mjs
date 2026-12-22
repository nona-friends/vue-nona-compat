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
    constructor(opts) { window = this; this.opts = opts }
    setRoot(el) { this.root = el; return this }
    open() {}
    addShortcut(key, modifiers, callback) {
      this.shortcut = callback
      return () => { this.shortcut = null }
    }
    dispose() { this.dead = true }
  }
  const gui = { Window, Element }
  return {
    gui,
    shortcut: () => window.shortcut(),
    all: type => window.root.all(type),
    subscriptions: () => subscriptions,
    close() {
      window.opts.onEvent({ type: 'close' })
      assert.equal(subscriptions, 0)
    }
  }
}
