import { h, ref, watch, Text, Comment, Fragment } from 'vue'

function layout(type) {
  return (_, { attrs, slots }) => h(type, attrs, slots.default?.())
}
export const NRow = layout('row')
export const NColumn = layout('column')
function label(slots) {
  function text(value) {
    if (Array.isArray(value)) return value.map(text).join('')
    if (value == null || typeof value === 'boolean') return ''
    if (typeof value === 'string' || typeof value === 'number') return String(value)
    if (value.type === Comment) return ''
    if (value.type === Text || value.type === Fragment) return text(value.children)
    throw Error('NText and NButton accept text and fragments of text only')
  }
  return text(slots.default?.())
}
export const NText = (_, { slots }) => h('text', null, label(slots))
export const NButton = {
  props: { disabled: Boolean },
  emits: ['click'],
  setup(p, { slots, emit }) {
    return () => h('button', { disabled: p.disabled, onClick: () => emit('click') }, label(slots))
  }
}
export const NInput = {
  props: ['modelValue', 'placeholder'],
  emits: ['update:modelValue'],
  setup(p, { emit }) {
    return () => h('entry', {
      modelValue: p.modelValue, placeholder: p.placeholder,
      'onUpdate:modelValue': value => emit('update:modelValue', value)
    })
  }
}
export const NTextView = {
  props: {
    modelValue: { type: String, default: '' },
    accessibleName: String,
    editable: { type: Boolean, default: true },
    wrap: { type: Boolean, default: true }
  },
  emits: ['update:modelValue'],
  setup(p, { emit }) {
    return () => h('textview', {
      modelValue: p.modelValue, accessibleName: p.accessibleName,
      editable: p.editable, wrap: p.wrap,
      'onUpdate:modelValue': value => emit('update:modelValue', value)
    })
  }
}

// Only call the row slot for the visible page. A scrolling container alone
// would still allocate every interactive widget in the native window.
export const NPagedList = {
  props: {
    items: { type: Array, required: true },
    pageSize: { type: Number, default: 8 },
    height: { type: Number, default: 440 },
    gap: { type: Number, default: 2 },
    previousLabel: { type: String, default: 'Previous' },
    nextLabel: { type: String, default: 'Next' },
    emptyLabel: { type: String, default: '' }
  },
  setup(p, { slots }) {
    if (!slots.default) throw TypeError('NPagedList requires a row slot')
    const page = ref(0)
    const lastPage = () => {
      if (!Number.isInteger(p.pageSize) || p.pageSize < 1) throw RangeError('Invalid pageSize')
      return Math.max(0, Math.ceil(p.items.length / p.pageSize) - 1)
    }
    watch(lastPage, last => { if (page.value > last) page.value = last })
    const move = (delta, label, disabled) => h('button', {
      height: 34, width: 115, disabled, onClick: () => {
        page.value = Math.min(lastPage(), Math.max(0, page.value + delta))
      }
    }, label)
    return () => {
      const last = lastPage(), offset = page.value * p.pageSize
      const rows = []
      for (let i=offset; i<Math.min(offset + p.pageSize, p.items.length); i++) {
        rows.push(...slots.default({ item: p.items[i], index: i }))
      }
      if (!p.items.length) rows.push(h('text', {}, p.emptyLabel))
      return h('column', { height: p.height, width: 'fill', gap: 4 }, [
        h('column', { key: page.value, height: last ? Math.max(0, p.height - 42) : p.height,
          width: 'fill', gap: p.gap, scroll: true }, rows),
        last ? h('row', { height: 38, gap: 6, align: 'center' }, [
          move(-1, p.previousLabel, !page.value),
          h('text', { width: 'fill', textAlign: 'center', fontSize: 14 },
            (page.value + 1) + ' / ' + (last + 1)),
          move(1, p.nextLabel, page.value === last)
        ]) : null
      ])
    }
  }
}
