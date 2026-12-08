<script setup lang="ts">
// Project create / edit / delete (DESIGN.md 7.2). One entity for project and category-project: name + sites.
// A new project starts empty. Removal is a soft deactivation that keeps trend/usage history; only a pending/processing
// run of the removed scope delays it (409 activeRun, server reason shown). Re-selecting the same site restores only its own content.
import { computed, ref, watch } from 'vue'
import { createProject, deleteProject, updateProject } from '../../api/operations'
import { useBreakpoint } from '../../composables/useBreakpoint'
import { t } from '../../i18n'
import type { OperationsProject, SiteCode, SiteRef } from '../../types/operations'
import { SITE_ORDER, projectSites } from './operationsCodec'
import { useWriteAction } from './useWriteAction'

const props = defineProps<{ open: boolean; mode: 'create' | 'edit'; project: OperationsProject | null; sites: SiteRef[] }>()
const emit = defineEmits<{ 'update:open': [open: boolean]; saved: [projectId: string]; deleted: [projectId: string] }>()

const bp = useBreakpoint()
const name = ref('')
const selected = ref<SiteCode[]>([])
const confirmName = ref('')
const writer = useWriteAction(() => undefined)

const siteOptions = computed(() => SITE_ORDER.map((code) => props.sites.find((site) => site.siteCode === code) ?? { siteCode: code, label: code }))
const nameValid = computed(() => name.value.trim().length >= 1 && name.value.trim().length <= 120)
const sitesValid = computed(() => selected.value.length > 0)

watch(
  () => props.open,
  (open) => {
    if (!open) return
    name.value = props.mode === 'edit' && props.project ? props.project.name : ''
    selected.value = props.mode === 'edit' && props.project ? projectSites(props.project) : []
    confirmName.value = ''
    writer.error.value = null
  },
  { immediate: true },
)

async function save(): Promise<void> {
  if (!nameValid.value || !sitesValid.value) return
  const sites = SITE_ORDER.filter((code) => selected.value.includes(code))
  if (props.mode === 'create') {
    const created = await writer.run((signal) => createProject({ name: name.value.trim(), sites }, signal))
    if (created) emit('saved', created.projectId)
    return
  }
  const project = props.project
  if (!project) return
  const updated = await writer.run((signal) => updateProject(project.projectId, { name: name.value.trim(), sites }, signal))
  if (updated) emit('saved', updated.projectId)
}

async function remove(): Promise<void> {
  const project = props.project
  if (!project || confirmName.value !== project.name) return
  const removed = await writer.run((signal) => deleteProject(project.projectId, signal))
  if (removed) emit('deleted', project.projectId)
}
</script>

<template>
  <el-dialog
    :model-value="open"
    :title="mode === 'create' ? t('ops.pj.createTitle') : t('ops.pj.editTitle')"
    :fullscreen="bp.below('sm')"
    width="520px"
    @update:model-value="(value: boolean) => emit('update:open', value)"
  >
    <form class="opd" @submit.prevent="save">
      <label class="opd__field">
        <span>{{ t('ops.pj.name') }}</span>
        <el-input v-model="name" maxlength="120" show-word-limit :disabled="writer.busy.value" />
      </label>
      <span v-if="!nameValid && name !== ''" class="opd__invalid">{{ t('ops.pj.nameInvalid') }}</span>
      <fieldset class="opd__field">
        <legend>{{ t('ops.pj.sites') }}</legend>
        <el-checkbox-group v-model="selected" :disabled="writer.busy.value">
          <el-checkbox v-for="site in siteOptions" :key="site.siteCode" :value="site.siteCode">{{ site.label }}</el-checkbox>
        </el-checkbox-group>
      </fieldset>
      <span v-if="!sitesValid" class="opd__invalid">{{ t('ops.pj.sitesInvalid') }}</span>
      <p class="od-note">{{ mode === 'create' ? t('ops.pj.createNote') : t('ops.pj.siteNote') }}</p>
      <p v-if="writer.error.value" class="opd__error" role="alert">{{ writer.error.value }}</p>

      <div v-if="mode === 'edit' && project" class="opd__danger">
        <p class="od-note">{{ t('ops.pj.deleteConfirm', { name: project.name }) }}</p>
        <div class="opd__danger-row">
          <el-input v-model="confirmName" size="small" :aria-label="t('ops.pj.deleteConfirm', { name: project.name })" :disabled="writer.busy.value" />
          <el-button size="small" type="danger" :disabled="confirmName !== project.name || writer.busy.value" @click="remove">
            {{ t('ops.pj.deleteAction') }}
          </el-button>
        </div>
      </div>
    </form>
    <template #footer>
      <el-button size="small" @click="emit('update:open', false)">{{ t('ops.cancel') }}</el-button>
      <el-button size="small" type="primary" :loading="writer.busy.value" :disabled="!nameValid || !sitesValid" @click="save">{{ t('ops.pj.save') }}</el-button>
    </template>
  </el-dialog>
</template>

<style scoped>
.opd {
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.opd__field {
  display: flex;
  flex-direction: column;
  gap: 4px;
  margin: 0;
  padding: 0;
  border: 0;
}

.opd__field > span,
.opd__field > legend {
  padding: 0;
  font-size: var(--yfn-fs-xs);
  font-weight: var(--yfn-fw-semibold);
  color: var(--yfn-text-secondary);
}

.opd__field :deep(.el-checkbox-group) {
  display: flex;
  flex-wrap: wrap;
  gap: 4px 12px;
  padding: 6px 8px;
  border: 1px solid var(--yfn-border-subtle);
  border-radius: var(--yfn-radius-sm);
  background: var(--yfn-surface-subtle);
}

.opd__field :deep(.el-checkbox) {
  margin-right: 0;
}

.opd__invalid,
.opd__error {
  margin: 0;
  color: var(--yfn-danger-600);
  font-size: var(--yfn-fs-xs);
}

.opd__danger {
  display: flex;
  flex-direction: column;
  gap: 6px;
  margin-top: 6px;
  padding: 8px 10px;
  border: 1px solid var(--yfn-danger-border);
  border-left: 3px solid var(--yfn-danger-600);
  border-radius: var(--yfn-radius-sm);
  background: var(--yfn-danger-50);
}

.opd__danger-row {
  display: flex;
  gap: 6px;
}
</style>
