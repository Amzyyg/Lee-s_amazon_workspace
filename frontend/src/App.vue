<script setup lang="ts">
import { computed, onBeforeUnmount, watch } from 'vue'
import { useRoute } from 'vue-router'
import { authState } from './auth/session'
import { workbenchShell } from './plugins/workbench'

const route = useRoute()
// Nothing renders before the first navigation resolves (the auth gate is waiting for GET /api/auth/session).
const resolved = computed(() => route.matched.length > 0)
// The login page (meta `public`) is the only screen shown without a login; it renders before and outside every shell.
const isPublic = computed(() => resolved.value && route.meta.public === true)
// Business screens (ERP shell and Agent) exist only while signed in: signing out / a 401 unmounts them at once.
const signedIn = computed(() => resolved.value && !isPublic.value && authState.authenticated)
// Routes flagged `meta.standalone` (the Agent workspace) render on their own full-screen canvas, without the ERP shell.
const standalone = computed(() => route.meta.standalone === true)
const isolatedAgent = computed(() => signedIn.value && standalone.value)

function syncStandaloneScope(active: boolean): void {
  const root = typeof document !== 'undefined' ? document.documentElement : null
  if (!root) return
  if (active && typeof root.setAttribute === 'function') root.setAttribute('data-agent-standalone', '')
  else if (!active && typeof root.removeAttribute === 'function') root.removeAttribute('data-agent-standalone')
}

watch(isolatedAgent, syncStandaloneScope, { immediate: true })
onBeforeUnmount(() => syncStandaloneScope(false))
</script>

<template>
  <RouterView v-if="isPublic" v-slot="{ Component }">
    <component :is="Component" :key="String(route.name ?? '')" />
  </RouterView>
  <template v-else-if="signedIn">
    <RouterView v-if="standalone" v-slot="{ Component }">
      <div v-if="Component" class="yfn-agent-scope">
        <component :is="Component" :key="String(route.name ?? '')" />
      </div>
    </RouterView>
    <component :is="workbenchShell" v-else-if="workbenchShell !== null">
      <!-- Keyed by route name: views remount when the module changes, and are reused within a module. -->
      <RouterView v-slot="{ Component }">
        <component :is="Component" :key="String(route.name ?? '')" />
      </RouterView>
    </component>
  </template>
</template>
