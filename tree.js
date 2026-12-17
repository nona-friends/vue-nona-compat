export function node(type, text = '') {
  return { type, text, parent: null, children: [], props: {} }
}
function remove(child) {
  if (!child.parent) return
  const list = child.parent.children
  list.splice(list.indexOf(child), 1)
  child.parent = null
}
function check(ok, phase) {
  if (!ok) throw Error(phase)
}


export const host = {
  createElement: type => node(type),
  createText: text => node('#text', text),
  createComment: text => node('#comment', text),
  setText(el, text) { el.text = text },
  setElementText(el, text) {
    while (el.children.length) remove(el.children[0])
    el.text = text
  },
  patchProp(el, key, prev, value) {
    if (value == null) delete el.props[key]
    else el.props[key] = value
  },
  insert(child, parent, anchor) {
    if (child === anchor) return
    remove(child)
    const list = parent.children
    const at = anchor ? list.indexOf(anchor) : list.length
    check(at >= 0, 'anchor')
    list.splice(at, 0, child)
    child.parent = parent
  },
  remove,
  parentNode: el => el.parent,
  nextSibling(el) {
    if (!el.parent) return null
    const list = el.parent.children
    return list[list.indexOf(el) + 1] || null
  }
}
