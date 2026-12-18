<script setup>
import { NColumn, NText } from 'vue-nona-compat'
import { inject } from 'vue'
defineProps({ title: String })
const count = inject('count')
</script>
<template>
  <NColumn :gap="4">
    <NText>{{ title }}</NText>
    <slot />
    <slot name="footer" />
    <NText>Injected {{ count }}</NText>
  </NColumn>
</template>
