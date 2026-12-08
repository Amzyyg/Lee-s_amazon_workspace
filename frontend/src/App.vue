<script setup lang="ts">
import { computed } from 'vue'
import { useRoute } from 'vue-router'
import AppShell from './components/shell/AppShell.vue'
import { authState } from './auth/session'

const route = useRoute()
// Nothing renders before the first navigation resolves (the auth gate is waiting for GET /api/auth/session).
const resolved = computed(() => route.matched.length > 0)
// The login page (meta `public`) is the only screen shown without a login; it renders before and outside every shell.
const isPublic = computed(() => resolved.value && route.meta.public === true)
// Business screens (ERP shell and Agent) exist only while signed in: signing out / a 401 unmounts them at once.
const signedIn = computed(() => resolved.value && !isPublic.value && authState.authenticated)
// Routes flagged `meta.standalone` (the Agent workspace) render on their own full-screen canvas, without the ERP shell.
const standalone = computed(() => route.meta.standalone === true)
</script>

<template>
  <el-config-provider size="small">
  <RouterView v-if="isPublic" v-slot="{ Component }">
    <component :is="Component" :key="String(route.name ?? '')" />
  </RouterView>
  <template v-else-if="signedIn">
  <RouterView v-if="standalone" v-slot="{ Component }">
    <component :is="Component" :key="String(route.name ?? '')" />
  </RouterView>
  <AppShell v-else>
    <!-- Keyed by route name: views remount when the module changes, and are reused within a module. -->
    <RouterView v-slot="{ Component }">
      <component :is="Component" :key="String(route.name ?? '')" />
    </RouterView>
  </AppShell>
  </template>
  </el-config-provider>
</template>
