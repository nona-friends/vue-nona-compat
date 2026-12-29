import {
  h, cloneVNode, Fragment, Comment, Text, mergeProps, reactive, shallowRef, triggerRef,
  getCurrentInstance, onActivated, onDeactivated, onScopeDispose, onUnmounted, watch
} from '@vue/runtime-core'
import { createTreeApp } from './tree-app.js'

// One identity per visible visit. Old promises stay stale after A -> B -> A.
export function useActivationScope({ invalidateOn } = {}) {
  const instance = getCurrentInstance()
  if (!instance) throw Error('useActivationScope requires component setup')
  // A child created after its parent was cached missed the deactivation hook.
  // These instance fields are specific to the pinned Vue runtime.
  let seen = true
  for (let node = instance; node; node = node.parent) {
    if (node.isDeactivated) { seen = false; break }
  }
  const state = shallowRef({ active:seen, revision:0 })
  // A synchronous watcher sees both edges of A -> B -> A in one Vue tick.
  // Only consumers of capture() or beginRender() re-render on selection changes.
  const selection = invalidateOn === undefined ? null : shallowRef({})
  if (selection) watch(invalidateOn, () => {
    if (state.value.active) selection.value = {}
  }, { flush:'sync' })
  let disposed = false
  function hide() {
    if (state.value.active) state.value = { active:false, revision:state.value.revision }
  }
  onDeactivated(hide)
  onActivated(() => {
    // KeepAlive also calls this on initial mount, after setup has run.
    if (disposed || state.value.active) return
    const revision = seen ? state.value.revision + 1 : 0
    seen = true
    state.value = { active:true, revision }
  })
  onScopeDispose(() => { disposed = true; hide() })
  function capture() {
    const visit = state.value
    const token = selection?.value
    return () => visit.active && state.value === visit && (!selection || token === selection.value)
  }
  // Event handlers can expire sooner than requests made during the same visit.
  // Share a single guard factory across all handlers in a render.
  let latest
  function beginRender() {
    const current = capture()
    latest = current
    function wrap(handler, group) {
      if (typeof handler !== 'function') throw new TypeError('Expected a render handler')
      return function (...args) {
        if (latest !== current || !current() || group?.used) return
        // Consume before dispatch, including synchronous reentry and errors.
        if (group) group.used = true
        return Reflect.apply(handler, this, args)
      }
    }
    const guard = handler => wrap(handler)
    guard.once = () => {
      const group = { used:false }
      return handler => wrap(handler, group)
    }
    return guard
  }
  return {
    get active() { return state.value.active },
    get revision() { return state.value.revision },
    capture,
    beginRender
  }
}

// Map one explicit component contract without changing model semantics globally.
export function valueModel(component, {prop='value', event='input'} = {}) {
  const simple = name => typeof name === 'string' && /^[a-z][a-zA-Z0-9]*$/.test(name)
  if (!simple(prop) || !simple(event) || /^(?:key|ref|is|class|style|constructor|on[A-Z0-9].*)$/.test(prop) ||
      /^(?:vnode[A-Z])|Once$/.test(event)) throw TypeError('Invalid component model binding')
  const listener = 'on' + event[0].toUpperCase() + event.slice(1)
  return {
    inheritAttrs:false, props:['modelValue'], emits:['update:modelValue'],
    setup(props, {attrs, emit, slots}) {
      const update = value => emit('update:modelValue', value)
      return () => h(component, mergeProps(attrs, {[prop]:props.modelValue, [listener]:update}), slots)
    }
  }
}

// Limited bridge for trusted render(h, {props}) modules with flat vnode data.
export function functionalRender(component) {
  const {functional, render, ...options} = component
  if (!functional || typeof render !== 'function') throw TypeError('Expected a functional render component')
  function create(type, data, children) {
    if (!data || Array.isArray(data) || typeof data !== 'object') {
      return h(type, null, children === undefined ? data : children)
    }
    for (const name of Object.keys(data)) {
      if (!['class','key','attrs','props'].includes(name)) throw TypeError('Unsupported vnode data '+name)
    }
    const args = { ...data.attrs, ...data.props }
    if ('innerHTML' in args || 'outerHTML' in args) throw TypeError('Unsupported markup')
    if ('class' in data) args.class = data.class
    if ('key' in data) args.key = data.key
    return h(type, args, children)
  }
  return { ...options, render() { return render.call(this, create, {props:this.$props}) } }
}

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

// Vue's mergeProps combines listeners on the same event in declaration order.
function invokeListeners(handlers, ...args) {
  if (!Array.isArray(handlers)) return handlers?.(...args)
  for (const handler of handlers) handler(...args)
}

// Keep all titles. By default only the selected panel is mounted.
export function hostTabs({activeByTab=false} = {}) {
  const Tab = {inheritAttrs:false, emits:activeByTab ? ['click'] : [], setup(_, {attrs, slots}) {
    return () => h('host-tab', attrs, [
      h('host-title', {}, slots.title?.() ?? String(attrs.title ?? '')),
      ...(activeByTab
        ? attrs.selected || attrs.lazy === false
          ? [h('host-panel', {shown:attrs.selected}, slots.default?.() ?? [])] : []
        : attrs.selected ? slots.default?.() ?? [] : [])
    ])
  }}
  const Tabs = {inheritAttrs:false, emits:['input','update:modelValue'], setup(_, {attrs, slots, emit}) {
    let local = shallowRef(0), generation = 0
    onScopeDispose(() => { generation++ })
    return () => {
      const list = [], current = ++generation
      function collect(nodes) {
        for (const node of nodes) {
          if (node.type === Fragment) collect(node.children)
          else if (node.type === Tab) list.push(node)
          else if (node.type !== Comment && !(node.type === Text && !node.children.trim())) {
            throw TypeError('Expected a Tab in Tabs')
          }
        }
      }
      collect(slots.default?.() ?? [])
      const enabled = index => Number.isInteger(index) && index >= 0 && index < list.length &&
        ![true,''].includes(list[index].props?.disabled)
      const model = 'modelValue' in attrs, controlled = model || 'value' in attrs
      const value = activeByTab ? list.findIndex(t => [true,''].includes(t.props?.active)) :
        model ? attrs.modelValue : controlled ? attrs.value :
        enabled(local.value) ? local.value : list.findIndex((_,i) => enabled(i))
      function onSelect(index) {
        if (generation !== current || index === value || !enabled(index)) return
        if (activeByTab) return invokeListeners(list[index].props?.onClick)
        if (!controlled) local.value = index
        emit(model ? 'update:modelValue' : 'input', index)
      }
      return h('host-tabs', {...attrs, value, onSelect}, [
        ...list.map((tab,i) => cloneVNode(tab, {selected:i===value})),
        ...(slots['toolbar-end']?.() ?? [])
      ])
    }
  }}
  return {Tabs,Tab}
}

// Number only selectable rows. Group headers and empty groups use no index.
function projectGroups(source) {
  const groups = [], items = [], ancestors = new Set()
  function visit(options, disabled, depth) {
    if (!Array.isArray(options) || ancestors.has(options)) throw TypeError('Expected acyclic option arrays')
    ancestors.add(options)
    for (const option of options) {
      if (option?.options !== undefined) {
        const group = {group:option, start:items.length, count:0, depth}
        groups.push(group)
        visit(option.options, disabled || option.disabled, depth + 1)
        group.count = items.length - group.start
      } else {
        items.push(disabled ? {...option, disabled:true} : option)
      }
    }
    ancestors.delete(options)
  }
  visit(source, false, 0)
  return {items, groups}
}

// Preserve an explicit null option before the renderer removes null-valued props.
export function hostListbox({notifySelect=false, grouped=false} = {}) {
  return {inheritAttrs:false, emits:['select','update:modelValue','shown'], setup(_, {attrs, slots, emit, expose}) {
    let generation = 0, disposed = false
    const disabled = () => disposed || attrs.disabled === true || attrs.disabled === ''
    const open = () => { if (!disabled()) emit('shown') }
    expose({open})
    onScopeDispose(() => { disposed = true; generation++ })
    return () => {
      const current = ++generation
      const projection = grouped ? projectGroups(attrs.items ?? []) : {}
      const {multiple} = attrs
      const items = grouped ? projection.items : attrs.items
      const multi = multiple === '' || multiple === true
      const model = 'modelValue' in attrs
      const value = model ? attrs.modelValue : attrs.selected
      if (multi && value != null && !Array.isArray(value)) throw TypeError('Expected an array of selected values')
      const selectedValues = multi ? [...(value ?? [])] : value === undefined ? [] : [value]
      function onChoose(index) {
        if (generation !== current || !Number.isInteger(index) || index < 0 || index >= items.length) return
        const item = items[index]
        if (!item || item.disabled || disabled()) return
        const chosen = item.value
        const active = selectedValues.includes(chosen)
        if (chosen === undefined || (!multi && active)) return
        const next = !multi ? chosen : active ? selectedValues.filter(v=>v!==chosen) : [...selectedValues,chosen]
        emit(model ? 'update:modelValue' : 'select', next)
        if (notifySelect && model && !disposed) emit('select', next)
      }
      return h('host-listbox', {...attrs, ...projection, selectedValues, onChoose,
        onShown:() => { if (current === generation) open() }}, [
        ...(slots.default?.() ?? []),
        ...(grouped && slots['list-item'] ? items.map((item,index) => {
          const selected = selectedValues.includes(item.value)
          const key = typeof item.value + ':' + String(item.value)
          return h('host-option', {key,item,index,selected}, slots['list-item']({item,index,selected}))
        }) : []),
        ...(slots.footer ? [h('footer',{},slots.footer())] : [])
      ])
    }
  }}
}

// Build semantic, keyed rows for a projector. Layout stays in the native view.
export function hostTable({rowKey=item=>item.id,localPaging=false,localSort=false,
  formatters=false,stateSlots=false,
  sortValue=(item,key)=>item[key]} = {}) {
  return {inheritAttrs:false, setup(_, {attrs, slots}) {
    const expanded = new WeakMap()
    const order = shallowRef({sortBy:undefined,sortDesc:false})
    return () => {
      const fields = attrs.fields.map(f => typeof f === 'string' ? {key:f} : f)
      const props = {fields}
      let rows = attrs.items
      if (attrs.onSortChanged) {
        const sortBy = attrs.sortBy ?? attrs['sort-by']
        const sortDesc = Boolean(attrs.sortDesc ?? attrs['sort-desc'])
        Object.assign(props, {sortBy, sortDesc, onSort(key) {
          if (fields.some(f => f.key===key && f.sortable)) {
            invokeListeners(attrs.onSortChanged, {sortBy:key, sortDesc:key===sortBy && !sortDesc})
          }
        }})
      } else if (localSort) {
        const {sortBy,sortDesc} = order.value
        const sortable = key => fields.some(f => f.key===key && f.sortable)
        if (sortable(sortBy)) {
          const pairs = rows.map(item=>({item,value:sortValue(item,sortBy)}))
          const numeric = pairs.every(row=>Number.isFinite(row.value))
          if (!numeric) for (const row of pairs) row.value = String(row.value ?? '')
          pairs.sort(({value:x},{value:y}) => {
            return (x < y ? -1 : x > y ? 1 : 0) * (sortDesc ? -1 : 1)
          })
          rows = pairs.map(row=>row.item)
        }
        Object.assign(props, {sortBy,sortDesc,onSort(key) {
          if (sortable(key)) order.value = {sortBy:key,sortDesc:key===sortBy && !sortDesc}
        }})
      }
      if (localPaging) {
        const page = Number(attrs.currentPage ?? attrs['current-page'] ?? 1)
        const perPage = Number(attrs.perPage ?? attrs['per-page'])
        if (![page,perPage].every(n=>Number.isSafeInteger(n) && n>0))
          throw RangeError('Expected a positive table page and page size')
        const offset = (page-1)*perPage
        Object.assign(props, {page,perPage,totalRows:rows.length})
        rows = rows.slice(offset,offset+perPage)
      }
      // Slots replace the body, keeping the table's sorting and paging API.
      if (stateSlots) {
        const body = attrs.busy ? slots['table-busy'] : !rows.length && slots.empty
        if (body) return h('host-table', props, body())
      }
      return h('host-table', props, rows.map((item,index) => {
        const key = rowKey(item,index)
        if (key == null) throw Error('Missing table row key at '+index)
        let details
        if (slots['row-details']) {
          if (!expanded.has(item)) expanded.set(item, shallowRef(Boolean(item._showDetails)))
          const open = expanded.get(item)
          details = {detailsShowing:open.value, toggleDetails:() => { open.value = !open.value }}
        }
        const cells = fields.map(field => {
          const unformatted = item[field.key]
          const value = formatters && typeof field.formatter === 'function'
            ? field.formatter(unformatted,field.key,item) : unformatted
          const slot = slots['cell('+field.key+')'] || slots['cell()']
          return h('host-cell', {key:field.key,field},
            slot ? slot({item,field,index,value,...(formatters ? {unformatted} : {}),...details}) : String(value ?? ''))
        })
        if (details?.detailsShowing) {
          cells.push(h('host-details', {}, slots['row-details']({item,index,...details})))
        }
        return h('host-row', {key,item,index}, cells)
      }))
    }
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
export function projectComponent(component, { rootProps, configure, render, snapshot, onCommit, dispose }) {
  return { setup() {
    const current = shallowRef(null)
    let instance, committed, lastView, mounted = false
    function publish(root) {
      if (snapshot) committed = snapshot(instance, root)
      onCommit?.(instance, root)
    }
    const logical = createTreeApp(component, { rootProps, configure, dispose, commit(root) {
      if (current.value === root) triggerRef(current)
      else current.value = root
      if (mounted) publish(root)
    }})
    onUnmounted(() => {
      mounted = false
      lastView = committed = undefined
      logical.unmount()
    })
    // The initial commit runs inside mount(), before its proxy is available.
    instance = logical.mount()
    // Functional roots can mount successfully without an instance proxy.
    mounted = true
    publish(current.value)
    if (!snapshot) return () => render(current.value, instance)
    return () => {
      const root = current.value
      // An updated hook may redraw the outer view after the inner host has
      // patched this mutable root, before the batched commit is published.
      // Keep the last view until triggerRef above delivers that publication.
      if (!logical.pending) lastView = render(root, instance, committed)
      return lastView
    }
  }}
}

// Small opt-in query bindings. Transport, document loading and cache belong to the app.
function pageErrorMode({fetchMoreErrors = 'handle'} = {}) {
  if (fetchMoreErrors !== 'handle' && fetchMoreErrors !== 'reject') {
    throw new TypeError("fetchMoreErrors must be 'handle' or 'reject'")
  }
  return fetchMoreErrors
}

export function bindQueries(vm, client, specs, options) {
  const pageErrors = pageErrorMode(options)
  const cleanup = new Set()
  const queries = client.queries || (client.queries = {})
  const evaluate = f => typeof f === 'function' ? f.call(vm) : f
  function listen(spec, ready, deliver, fallback) {
    if (!client.subscribe) return () => {}
    const params = () => {
      const generation = ready()
      if (!generation || evaluate(spec.skip)) return null
      const args = {query:evaluate(spec.document ?? spec.query), variables:evaluate(spec.variables) || {}}
      if (Object.hasOwn(spec,'context')) args.context = evaluate(spec.context)
      return { generation, args }
    }
    // Retire a stream as soon as its own inputs change. Only reconnect once
    // per update, including a switch back to the original parameters.
    const inputs = shallowRef(null)
    const stopInputs = vm.$watch(params, current => { inputs.value = current },
      {immediate:true, deep:true, flush:'sync'})
    const unwatch = vm.$watch(() => inputs.value, (current, _, onCleanup) => {
      if (!current) return
      const { generation, args } = current
      let live = true, subscription
      const valid = () => live && current === inputs.value && generation === ready()
      const error = reason => {
        if (!valid()) return
        const handler = spec.onError || spec.error || fallback
        if (!handler) throw reason
        handler.call(vm, reason)
      }
      const close = () => {
        if (typeof subscription === 'function') subscription()
        else subscription?.unsubscribe()
      }
      onCleanup(() => { live = false; close() })
      try {
        subscription = client.subscribe(args).subscribe({
          next(event) {
            if (!valid()) return
            try { deliver(event, args.variables, args.query, valid) }
            catch (reason) { error(reason) }
          },
          error
        })
        if (!live) close()
      } catch (reason) { error(reason) }
    }, {immediate:true})
    const release = () => {
      if (!cleanup.delete(release)) return
      stopInputs()
      unwatch()
    }
    cleanup.add(release)
    return release
  }
  for (const key of Object.keys(specs)) {
    if (key === '$subscribe') {
      for (const spec of Object.values(specs[key])) {
        listen(spec, () => true, event => spec.result?.call(vm, event))
      }
      continue
    }
    // Resolve the factory once per binding. Reactive inputs belong in its callbacks.
    const option = evaluate(specs[key])
    const delay = option.debounce ?? 0
    if (!Number.isFinite(delay) || delay < 0 || delay > 2147483647) throw RangeError('Invalid debounce interval')
    const watchVariables = typeof option.variables === 'function'
    const watchDocument = typeof option.query === 'function' || typeof option.context === 'function'
    let cancelDelay
    const params = () => {
      if (evaluate(option.skip)) return null
      const args = {query:evaluate(option.query), variables:evaluate(option.variables) || {}}
      for (const name of ['errorPolicy', 'fetchPolicy', 'context', 'client']) {
        if (Object.hasOwn(option, name)) args[name] = evaluate(option[name])
      }
      return args
    }
    let version = 0
    let stopped = false
    const paused = shallowRef(false)
    const ready = shallowRef(0)
    let previous, activeQuery, continuation, hasResult = false
    function publish(result) {
      // A rejected transformation must not replace the page used by live updates.
      const data = result.data, ticket = version
      if (!option.manual) {
        const value = option.update ? option.update.call(vm, data) : data[key]
        // An update callback or a synchronous watcher can retire its own request.
        if (ticket !== version) return
        vm[key] = value
        if (ticket !== version) return
      }
      continuation = undefined
      previous = data
      option.result?.call(vm, result)
    }
    function subscribeToMore(spec) {
      if (stopped) return () => {}
      return listen(spec, () => ready.value, (subscriptionData, variables, subscription, valid) => {
        const data = spec.updateQuery
          ? spec.updateQuery.call(vm, previous, { subscriptionData, variables })
          : client.mergeSubscription?.(previous, {subscriptionData, variables, subscription,
            query:activeQuery.query, queryVariables:activeQuery.variables})
        if (valid() && data !== undefined && data !== previous) publish({data})
      }, option.error)
    }
    if (option.subscribeToMore) {
      for (const spec of [].concat(option.subscribeToMore)) subscribeToMore(spec)
    }
    let overrides = {}
    const inputs = shallowRef()
    function refetch(variables) {
      if (stopped || paused.value) return
      const args = params()
      // This explicit request already includes any inputs queued for this turn.
      if (inputs.value) inputs.value.handled = true
      if (args) {
        overrides = { ...overrides, ...variables }
        args.variables = { ...args.variables, ...overrides }
      }
      return execute(args)
    }
    // One continuation per published result. A refresh or live update supersedes it.
    function fetchMore({variables, query, updateQuery} = {}) {
      if (stopped || !ready.value) return Promise.resolve()
      if (continuation) return continuation.promise
      if (!updateQuery && !client.mergePage) {
        return Promise.reject(TypeError('Expected updateQuery or a transport mergePage hook'))
      }
      const args = {...activeQuery, query:query ?? activeQuery.query,
        variables:{...activeQuery.variables,...variables}}
      const request = continuation = {}
      request.promise = (async () => {
        let publishing = false
        try {
          const result = await client.query(args)
          if (request !== continuation) return
          const info = {fetchMoreResult:result.data, variables:args.variables}
          const data = updateQuery ? updateQuery.call(vm, previous, info)
            : client.mergePage(previous, {...info, query:activeQuery.query, queryVariables:activeQuery.variables})
          if (request === continuation && data !== undefined) {
            publishing = true
            publish({...result,data})
          }
          return result
        } catch (error) {
          if (!publishing && request !== continuation) return
          if (pageErrors === 'reject' || !option.error) throw error
          option.error.call(vm, error)
        } finally {
          if (request === continuation) continuation = undefined
        }
      })()
      return request.promise
    }
    let detach, requestedInterval
    const interval = () => requestedInterval ?? evaluate(option.pollInterval) ?? 0
    function observe(args) {
      const remove = detach
      detach = undefined
      remove?.()
      if (!args || !client.observe || stopped || paused.value || args !== activeQuery || detach) return
      let valid = false
      const release = client.observe({...args, pollInterval:interval()}, () => {
        if (valid && !stopped) return execute(args, true)
      })
      const close = () => {
        valid = false
        if (typeof release === 'function') release()
        else release?.unsubscribe()
      }
      // Registration can synchronously stop or replace the request.
      if (stopped || paused.value || args !== activeQuery || detach) return close()
      valid = true
      detach = close
    }
    function startPolling(ms) {
      if (stopped) return
      if (!Number.isFinite(ms) || ms < 0) throw RangeError('Invalid polling interval')
      requestedInterval = ms
      observe(activeQuery)
    }
    const handle = reactive({loading:false, stop, start, refetch, fetchMore, subscribeToMore, startPolling, stopPolling:() => startPolling(0)})
    function loading(value) {
      if (handle.loading === value) return
      handle.loading = value
      option.watchLoading?.call(vm, value, value ? 1 : -1)
    }
    function invalidate() {
      const ticket = ++version
      cancelDelay?.()
      cancelDelay = undefined
      continuation = undefined
      ready.value = 0
      activeQuery = undefined
      return ticket
    }
    function stop() {
      if (stopped || paused.value) return
      paused.value = true
      const ticket = invalidate()
      previous = undefined
      hasResult = false
      // The observer's cleanup can immediately start a replacement request.
      try {
        observe(undefined)
      } finally {
        if (ticket === version) loading(false)
      }
    }
    function start() {
      // Reuse the input watcher so skip, batching and debounce still apply.
      if (!stopped && paused.value) paused.value = false
    }
    async function execute(args, keepObservation = false, defer = false) {
      if (stopped || paused.value) return
      const ticket = invalidate()
      activeQuery = defer ? undefined : args
      // A notification for the same query keeps its published content alive.
      // Toggling a loading branch here could discard a child's pending emit.
      if (!keepObservation) {
        previous = undefined
        hasResult = false
      }
      loading(Boolean(args) && !hasResult)
      // A synchronous watchLoading callback can refetch with new variables.
      // Leave the new request's timer and observer in place.
      if (ticket !== version) return
      try {
        if (defer) {
          // A superseded watcher must settle even when its timer never fires.
          await new Promise(resolve => {
            const timer = setTimeout(resolve, delay)
            cancelDelay = () => { clearTimeout(timer); resolve() }
          })
          if (ticket !== version) return
          cancelDelay = undefined
          activeQuery = args
        }
        if (!keepObservation) observe(args)
        if (!args || ticket !== version) return
        const result = await client.query(args)
        if (ticket !== version) return
        publish(result)
        if (ticket === version) {
          hasResult = true
          ready.value = ticket
        }
        return result
      } catch (error) {
        if (ticket !== version) return
        // A failed notification leaves the last result on screen. Rebind its
        // streams and enable paging under the new ticket, even after overlaps.
        if (keepObservation && hasResult) ready.value = ticket
        if (!option.error) throw error
        option.error.call(vm, error)
      } finally {
        if (ticket === version) loading(false)
      }
    }
    queries[key] = handle
    if (client.observe && typeof option.pollInterval === 'function') {
      cleanup.add(vm.$watch(interval, () => {
        if (requestedInterval === undefined) observe(activeQuery)
      }))
    }
    // A reply can already be queued ahead of Vue's pre-flush. Retire it and
    // the old observer now, but batch the next automatic request as usual.
    const unwatchInputs = vm.$watch(() => paused.value ? null : params(), args => {
      overrides = {}
      if (!paused.value && (activeQuery || cancelDelay)) {
        invalidate()
        observe(undefined)
      }
      inputs.value = {args}
    }, {immediate:true, deep:true, flush:'sync'})
    const unwatch = vm.$watch(() => inputs.value, (current, previousInputs) => {
      if (current.handled) return
      const {args} = current
      const defer = delay > 0 && !!args && (watchVariables || (!!previousInputs?.args && watchDocument))
      return execute(args, false, defer)
    }, {immediate:true})
    cleanup.add(() => {
      stopped = true
      invalidate()
      observe(undefined)
      previous = undefined
      unwatchInputs()
      unwatch()
      loading(false)
      if (queries[key] === handle) delete queries[key]
    })
  }
  return () => {
    cleanup.forEach(fn => fn())
    cleanup.clear()
  }
}

// Vue plugin for a shared transport. The query handles belong to the
// component, so two mounted rows can both declare a query named "item".
export function installQueries(app, transport, options) {
  const policy = {fetchMoreErrors:pageErrorMode(options)}
  if (typeof transport?.query !== 'function') throw TypeError('Expected a query transport')
  if ('$apollo' in app.config.globalProperties) throw Error('A query client is already installed')
  const strategies = app.config.optionMergeStrategies
  strategies.apollo ??= (base, local) => ({ ...base, ...local })
  app.mixin({
    beforeCreate() {
      this.$apollo = { queries: Object.create(null), query: args => transport.query(args) }
      const {cache} = transport
      const hasCache = cache !== null && typeof cache === 'object'
      const canRead = typeof transport.readQuery === 'function'
      const canRefetch = typeof transport.refetchQueries === 'function'
      if (hasCache || canRead || canRefetch) {
        const defaultClient = {}
        if (hasCache) defaultClient.cache = cache
        if (canRead) defaultClient.readQuery = args => transport.readQuery(args)
        if (canRefetch) defaultClient.refetchQueries = args => transport.refetchQueries(args)
        this.$apollo.provider = {defaultClient, clients:{defaultClient}}
        this.$apollo.getClient = (name = 'defaultClient') => {
          if (name !== 'defaultClient') throw Error('Unknown query client')
          return defaultClient
        }
      }
      if (typeof transport.observe === 'function') {
        this.$apollo.observe = (args,refresh) => transport.observe(args,refresh)
      }
      if (typeof transport.mutate === 'function') this.$apollo.mutate = args => transport.mutate(args)
      if (typeof transport.mergePage === 'function') {
        this.$apollo.mergePage = (data,info) => transport.mergePage(data,info)
      }
      if (typeof transport.subscribe === 'function') this.$apollo.subscribe = args => transport.subscribe(args)
      if (typeof transport.mergeSubscription === 'function') {
        this.$apollo.mergeSubscription = (data,info) => transport.mergeSubscription(data,info)
      }
      const added = new Map()
      let disposed = false
      this.$apollo.addSmartQuery = (key, option) => {
        if (disposed) throw Error('Cannot add a query to an unmounted component')
        if (typeof key !== 'string' || !/^[a-zA-Z][a-zA-Z0-9_]*$/.test(key) ||
            Object.hasOwn(this.$options.apollo || {}, key) || key in Object.prototype) {
          throw Error('Invalid or reserved query name')
        }
        added.get(key)?.()
        added.set(key, bindQueries(this, this.$apollo, {[key]:option}, policy))
        return this.$apollo.queries[key]
      }
      onScopeDispose(() => {
        disposed = true
        for (const stop of added.values()) stop()
        added.clear()
      })
    },
    created() {
      const specs = this.$options.apollo
      if (specs) onScopeDispose(bindQueries(this, this.$apollo, specs, policy))
    }
  })
}
