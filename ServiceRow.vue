<script setup>
import { NRow, NText, NButton } from 'vue-nona-compat'
defineProps({ service: Object })
const emit = defineEmits(['toggle'])
</script>

<template>
  <NRow :gap="12">
    <NText>{{ service.name }}</NText>
    <NButton @click="emit('toggle', service.id)">{{ service.running ? 'Остановить' : 'Запустить' }}</NButton>
  </NRow>
</template>
