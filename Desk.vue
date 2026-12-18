<script setup>
import { provide, watch, onUnmounted } from 'vue'
import { NColumn, NRow, NText, NButton, NInput } from 'vue-nona-compat'
import TicketEditor from './TicketEditor.vue'
import { useTickets } from './tickets.js'
const { query, onlyOpen, reverse, page, pages, rows, matches, draft, history, error, edit, updateDraft, save, undo } = useTickets()
provide('validation', error)
defineExpose({ toggleSort: () => { reverse.value = !reverse.value } })
watch(matches, items => console.log('matched', items.length), { flush: 'post' })
onUnmounted(() => console.log('closed'))
</script>

<template>
  <NColumn :padding="16" :gap="6">
    <NText>Заявок: {{ matches.length }} · {{ page }}/{{ pages }}</NText>
    <NInput v-model="query" placeholder="Поиск" />
    <NRow :gap="6">
      <NButton @click="onlyOpen = !onlyOpen">{{ onlyOpen ? 'Все' : 'Открытые' }}</NButton>
      <NButton @click="reverse = !reverse">Порядок</NButton>
      <NButton @click="edit()" :disabled="!!draft">Создать</NButton>
      <NButton @click="undo" :disabled="!history.length || !!draft">Вернуть</NButton>
    </NRow>
    <NRow v-for="item in rows" :key="item.id">
      <NText>#{{ item.id }} · {{ item.title }} · {{ item.closed ? 'Закрыта' : 'Открыта' }} · {{ item.urgent ? 'Срочный' : 'Обычный' }}</NText>
      <NButton :disabled="!!draft" @click="edit(item)">№{{ item.id }}</NButton>
    </NRow>
    <NText v-if="!rows.length">Ничего не найдено</NText>
    <NRow>
      <NButton :disabled="page === 1" @click="page--">Назад</NButton>
      <NButton :disabled="page === pages" @click="page++">Далее</NButton>
    </NRow>
    <TicketEditor v-if="draft" :draft="draft" @change="updateDraft" @save="save" @cancel="draft = null">
      <NText>{{ draft.id ? 'Редактор №' + draft.id : 'Новая заявка' }}</NText>
    </TicketEditor>
    <NText v-else>История: {{ history.slice(-5).map(change => '№' + change.id).join(' · ') }}</NText>
  </NColumn>
</template>
