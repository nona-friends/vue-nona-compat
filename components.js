import { h } from 'vue'

function layout(type) {
  return (_, { attrs, slots }) => h(type, attrs, slots.default?.())
}
export const NRow = layout('row')
export const NColumn = layout('column')
function label(slots) {
  return (slots.default?.() || []).map(v => v.children).join('')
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
