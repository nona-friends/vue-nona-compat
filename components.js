import { h, Text, Comment, Fragment } from 'vue'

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
