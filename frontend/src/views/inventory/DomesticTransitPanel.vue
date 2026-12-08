<script setup lang="ts">
// The catalogue is shared. The keyed workspace owns one grain's URL, request and held publication.
import { onMounted } from 'vue'
import { fetchDomesticOptions } from '../../api/domesticInventory'
import DataState from '../../components/state/DataState.vue'
import { useRequest } from '../../composables/useRequest'
import DomesticWorkspace from './DomesticWorkspace.vue'
import type { DomesticView } from './domesticCodec'

defineProps<{ view: DomesticView }>()
const options = useRequest(fetchDomesticOptions)
onMounted(() => { void options.run(null) })
</script>

<template>
  <DataState :phase="options.phase.value" :error="options.error.value" :has-data="options.data.value !== null"
    :is-empty="false" @retry="options.retry">
    <DomesticWorkspace v-if="options.data.value" :key="view" :view="view" :options="options.data.value" />
  </DataState>
</template>
