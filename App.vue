<script setup>
import { ref, reactive, computed, watch, onMounted, onUnmounted, nextTick } from 'vue'
import { NColumn, NText, NInput, NButton } from 'vue-nona-compat'
import ServiceRow from './ServiceRow.vue'

const query = ref('')
const services = reactive([
  { id: 1, name: 'Сервер', running: false },
  { id: 2, name: 'Генератор', running: true }
])
const visible = computed(() => services.filter(s =>
  s.name.toLowerCase().includes(query.value.trim().toLowerCase())))
function toggle(id) {
  const service = services.find(s => s.id === id)
  service.running = !service.running
}
const status = computed(() => visible.value.map(s => s.id + (s.running ? '+' : '-')).join(','))
watch(status, value => nextTick(() => console.log('rows', value || 'empty')))
onMounted(() => console.log('mounted'))
onUnmounted(() => console.log('closed'))
</script>

<template>
  <NColumn :gap="12" :padding="16">
    <NText>{{ query ? 'Поиск' : 'Найти службу' }}</NText>
    <NInput v-model="query" placeholder="Найти службу" />
    <NText>Найдено служб: {{ visible.length }}</NText>
    <NButton @click="services.reverse()">Сменить порядок</NButton>
    <NColumn v-if="visible.length" :gap="12">
      <ServiceRow v-for="service in visible" :key="service.id" :service="service" @toggle="toggle" />
    </NColumn>
    <NText v-else>Ничего не найдено</NText>
  </NColumn>
</template>
