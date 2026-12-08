<script setup lang="ts">
// Scope setup drawer (DESIGN.md 7.1). Every write targets the scope the drawer was opened for; the parent closes the
// drawer when the scope changes and re-reads only if the scope is still current. Keys are not edited here: they are
// global (服务密钥); the drawer only reads the shared ring counts for the provider picker (local read, no quota).
import { computed, nextTick, ref, shallowRef, watch } from 'vue'
import { fetchSharedOptions } from '../../api/sharedServices'
import StateNotice from '../../components/state/StateNotice.vue'
import { useBreakpoint } from '../../composables/useBreakpoint'
import { t } from '../../i18n'
import type { CredentialRingCounts, ProviderId, ProviderInfo, ScopeDetail } from '../../types/operations'
import OpKeywordEditor from './OpKeywordEditor.vue'
import OpProviderPicker from './OpProviderPicker.vue'
import type { SetupSection } from './viewTypes'

const props = defineProps<{
  open: boolean
  scope: ScopeDetail | null
  providers: ProviderInfo[]
  maxActiveKeywords: number
  section: SetupSection | null
}>()
const emit = defineEmits<{ 'update:open': [open: boolean]; changed: [] }>()

const bp = useBreakpoint()
const size = computed(() => (bp.below('sm') ? '100%' : 'var(--od-drawer-w)'))
const writeUnavailable = ref<string | null>(null)
const body = ref<HTMLElement | null>(null)
const scopeRef = computed(() => (props.scope ? { projectId: props.scope.projectId, siteCode: props.scope.siteCode } : null))
const rings = shallowRef<Partial<Record<ProviderId, CredentialRingCounts>> | null>(null)
let ringTicket = 0

async function loadRings(): Promise<void> {
  const ticket = ++ringTicket
  try {
    const options = await fetchSharedOptions(new AbortController().signal)
    if (ticket !== ringTicket) return
    const next: Partial<Record<ProviderId, CredentialRingCounts>> = {}
    for (const provider of options.providers) next[provider.providerId] = provider.ring
    rings.value = next
  } catch {
    if (ticket === ringTicket) rings.value = null
  }
}

watch(
  () => [props.open, props.section] as const,
  async ([open, section]) => {
    if (!open) return
    writeUnavailable.value = null
    rings.value = null
    void loadRings()
    if (!section) return
    await nextTick()
    body.value?.querySelector(`[data-section="${section}"]`)?.scrollIntoView({ block: 'start' })
  },
)

function onUnavailable(reason: string): void {
  writeUnavailable.value = reason
}
</script>

<template>
  <el-drawer
    :model-value="open"
    direction="rtl"
    :size="size"
    :title="scope ? t('ops.setup.title', { name: scope.projectName, site: scope.siteLabel }) : t('ops.strip.setup')"
    @update:model-value="(value: boolean) => emit('update:open', value)"
  >
    <div v-if="scope && scopeRef" ref="body" class="osd">
      <p class="osd__scope-note">{{ t('ops.setup.note') }}</p>
      <StateNotice v-if="writeUnavailable" kind="unavailable" variant="banner" :title="t('ops.setup.writeUnavailable')" :detail="writeUnavailable" />
      <div class="osd__card" data-section="keywords">
        <OpKeywordEditor
          :scope="scopeRef"
          :keywords="scope.keywords"
          :max-active="maxActiveKeywords"
          :disabled="writeUnavailable !== null"
          @changed="emit('changed')"
          @unavailable="onUnavailable"
        />
      </div>
      <div class="osd__card" data-section="provider">
        <OpProviderPicker
          :scope="scopeRef"
          :providers="providers"
          :current="scope.primaryProviderId"
          :disabled="writeUnavailable !== null"
          :rings="rings"
          @changed="emit('changed')"
          @unavailable="onUnavailable"
        />
      </div>
    </div>
  </el-drawer>
</template>

<style scoped>
.osd {
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.osd__scope-note {
  margin: 0;
  padding: 6px 10px;
  border: 1px solid var(--yfn-border-subtle);
  border-left: 3px solid var(--yfn-brand-600);
  border-radius: var(--yfn-radius-sm);
  background: var(--yfn-surface-subtle);
  color: var(--yfn-text-secondary);
  font-size: var(--yfn-fs-xs);
  line-height: var(--yfn-lh-base);
}

.osd__card {
  padding: 10px 12px;
  border: 1px solid var(--yfn-border);
  border-radius: var(--yfn-radius-panel);
  background: var(--yfn-surface-panel);
  box-shadow: var(--yfn-shadow-xs);
}
</style>
