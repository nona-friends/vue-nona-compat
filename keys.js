// Template helpers for the opt-in key event profile. No browser globals.
export * from '@vue/runtime-core'
const modifiers=['ctrl','shift','alt','meta']
const names={
  enter:['Enter'],esc:['Escape','Esc'],escape:['Escape'],up:['ArrowUp','Up'],down:['ArrowDown','Down'],
  left:['ArrowLeft','Left'],right:['ArrowRight','Right'],space:[' '],tab:['Tab'],
  delete:['Backspace','Delete']
}
export function withKeys(handler, keys) {
  return e => {
    if (keys.some(key=>names[key]?.includes(e?.key))) return handler(e)
  }
}
export function withModifiers(handler, guards) {
  return e => {
    for (const name of modifiers) {
      const pressed=Boolean(e?.[name+'Key'])
      if (guards.includes(name) ? !pressed : guards.includes('exact') && pressed) return
    }
    return handler(e)
  }
}
export function dispatchKey(props, type, event) {
  if (type!=='keydown' && type!=='keyup') throw Error('Expected keydown or keyup')
  if (!event || typeof event.key!=='string') throw TypeError('Expected a key name')
  const handlers=props[type==='keydown'?'onKeydown':'onKeyup']
  if (Array.isArray(handlers)) {
    for (const handler of handlers) handler(event)
  } else handlers?.(event)
}
