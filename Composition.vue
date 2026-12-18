<script setup>
import { ref, computed, provide, watch, onUnmounted } from 'vue'
import { NColumn, NRow, NText, NButton, NInput } from 'vue-nona-compat'
import CompositionPanel from './CompositionPanel.vue'
const show = ref(true)
const reverse = ref(false)
const count = ref(0)
const field = ref('kept')
const names = computed(() => reverse.value ? ['B', 'A'] : ['A', 'B'])
provide('count', count)
watch(count, value => console.log('composition count', value))
watch(show, value => console.log('editor', value ? 'open' : 'closed'))
onUnmounted(() => console.log('closed'))
function action() { count.value += reverse.value ? 10 : 1 }
</script>
<template>
  <NColumn>
    <NInput v-model="field" placeholder="persistent" />
    <CompositionPanel title="Outer">
      <CompositionPanel title="Inner">
        <NText>Items:<template v-for="name in names" :key="name">{{ ' ' + name }}</template><template v-if="show">!</template></NText>
        <NRow v-for="name in names" :key="name">
          <NText>{{ name }}</NText>
          <NButton @click="action">{{ name }} action</NButton>
        </NRow>
        <NInput v-if="show" v-model="field" placeholder="temporary" />
        <template #footer>
          <NText>Count {{ count }}</NText>
        </template>
      </CompositionPanel>
      <template #footer>
        <NButton @click="reverse = !reverse">Reverse</NButton>
        <NButton @click="show = !show">Toggle editor</NButton>
      </template>
    </CompositionPanel>
  </NColumn>
</template>
