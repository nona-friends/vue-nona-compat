import { h, onUnmounted, reactive, shallowRef, triggerRef } from '@vue/runtime-core'
import { createTreeApp } from './tree-app.js'

// A semantic host for components whose native representation is chosen by a projector.
export function hostComponent(type, slots = [], slotProps) {
  return { inheritAttrs: false, setup(_, ctx) {
    const renderSlot = name => slotProps
      ? ctx.slots[name](slotProps(name, ctx.attrs))
      : ctx.slots[name]()
    return () => h(type, ctx.attrs, [
      ...slots.filter(name => ctx.slots[name]).map(name => h(name, {}, renderSlot(name))),
      ...(ctx.slots.default ? renderSlot('default') : [])
    ])
  }}
}

export function visibleNodes(root) {
  const output = []
  function walk(n) {
    if (!n || n.type === '#comment' || ('shown' in n.props && !n.props.shown)) return
    output.push(n)
    for (const child of n.children) walk(child)
  }
  walk(root)
  return output
}

export function readText(root) {
  return visibleNodes(root).map(n => n.text).filter(Boolean).join(' ').trim()
}

// Render the logical component through the same runtime as the native shell.
export function projectComponent(component, { rootProps, configure, render, onCommit, dispose }) {
  return { setup() {
    const current = shallowRef(null)
    let instance
    const logical = createTreeApp(component, { rootProps, configure, dispose, commit(root) {
      if (current.value === root) triggerRef(current)
      else current.value = root
      if (instance) onCommit?.(instance, root)
    }})
    onUnmounted(() => logical.unmount())
    instance = logical.mount()
    onCommit?.(instance, current.value)
    return () => render(current.value, instance)
  }}
}

// Small opt-in query bindings. Transport, document loading and cache belong to the app.
export function bindQueries(vm, client, specs) {
  const cleanup = []
  const queries = client.queries || (client.queries = {})
  for (const key of Object.keys(specs)) {
    const option = specs[key]
    const evaluate = f => typeof f === 'function' ? f.call(vm) : f
    const params = () => {
      if (evaluate(option.skip)) return null
      const args = {query:evaluate(option.query), variables:evaluate(option.variables) || {}}
      for (const name of ['errorPolicy', 'fetchPolicy', 'context']) {
        if (Object.hasOwn(option, name)) args[name] = evaluate(option[name])
      }
      return args
    }
    let version = 0
    let stopped = false
    const handle = reactive({loading:false, refetch:() => execute(params())})
    function loading(value) {
      if (handle.loading === value) return
      handle.loading = value
      option.watchLoading?.call(vm, value, value ? 1 : -1)
    }
    async function execute(args) {
      if (stopped) return
      const ticket = ++version
      loading(Boolean(args))
      if (!args) return
      try {
        const result = await client.query(args)
        if (ticket !== version) return
        if (!option.manual) vm[key] = option.update ? option.update.call(vm, result.data) : result.data[key]
        option.result?.call(vm, result)
        return result
      } catch (error) {
        if (ticket !== version) return
        if (!option.error) throw error
        option.error.call(vm, error)
      } finally {
        if (ticket === version) loading(false)
      }
    }
    queries[key] = handle
    const unwatch = vm.$watch(params, execute, { immediate:true, deep:true })
    cleanup.push(() => {
      stopped = true
      version++
      unwatch()
      loading(false)
      if (queries[key] === handle) delete queries[key]
    })
  }
  return () => cleanup.forEach(fn => fn())
}

// Vue plugin for a shared transport. The query handles belong to the
// component, so two mounted rows can both declare a query named "item".
export function installQueries(app, transport) {
  if (typeof transport?.query !== 'function') throw TypeError('Expected a query transport')
  if ('$apollo' in app.config.globalProperties) throw Error('A query client is already installed')
  const release = new WeakMap()
  const strategies = app.config.optionMergeStrategies
  strategies.apollo ??= (base, local) => ({ ...base, ...local })
  app.mixin({
    beforeCreate() {
      this.$apollo = { queries: Object.create(null), query: args => transport.query(args) }
    },
    created() {
      const specs = this.$options.apollo
      if (specs) release.set(this, bindQueries(this, this.$apollo, specs))
    },
    beforeUnmount() {
      release.get(this)?.()
      release.delete(this)
    }
  })
}
