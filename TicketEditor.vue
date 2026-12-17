<script setup>
import { inject, computed } from 'vue'
import { NColumn, NRow, NText, NButton, NInput } from 'vue-nona-compat'
const props = defineProps({ draft: Object })
const emit = defineEmits(['change', 'save', 'cancel'])
const error = inject('validation')
const title = computed({
  get: () => props.draft.title,
  set: title => emit('change', { ...props.draft, title })
})
</script>
<template>
  <NColumn :gap="4">
    <slot />
    <NInput v-model="title" placeholder="Название" />
    <NText>{{ error || ((draft.closed ? 'Закрыта' : 'Открыта') + ' · ' + (draft.urgent ? 'Срочный' : 'Обычный')) }}</NText>
    <NRow :gap="6">
      <NButton @click="emit('change', { ...draft, closed: !draft.closed })">Статус</NButton>
      <NButton @click="emit('change', { ...draft, urgent: !draft.urgent })">Приоритет</NButton>
      <NButton @click="emit('save')">Сохранить</NButton>
      <NButton @click="emit('cancel')">Отмена</NButton>
    </NRow>
  </NColumn>
</template>
