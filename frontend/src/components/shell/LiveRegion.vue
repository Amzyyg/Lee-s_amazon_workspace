<script setup lang="ts">
import { useAnnouncerMessage } from '../../composables/useAnnouncer'

const message = useAnnouncerMessage()
</script>

<template>
  <div class="yfn-sr-only" role="status" aria-live="polite" aria-atomic="true">{{ message }}</div>
</template>
