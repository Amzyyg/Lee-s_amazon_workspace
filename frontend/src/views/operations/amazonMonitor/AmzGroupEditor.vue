<script setup lang="ts">
import { computed, ref } from 'vue'
import { t } from '../../../i18n'
import type { AmzTarget } from '../../../types/amazonMonitor'
import { targetLabel } from './amazonMonitorModel'
import type { AmzLocalGroup } from './useAmzGroups'
const props = defineProps<{groups:AmzLocalGroup[]; targets:AmzTarget[]; selected:string; storageError:boolean}>()
const emit = defineEmits<{close:[]; commit:[next:AmzLocalGroup[], select:string]}>()
const id = ref(''), name = ref(''), members = ref<string[]>([]), deleting = ref(false), invalid = ref(false)
function choose(value:string) {
  const group = props.groups.find(g => g.id === value)
  id.value = group?.id ?? ''; name.value = group?.name ?? ''; members.value = [...group?.members ?? []]; deleting.value = false; invalid.value = false
}
choose(props.selected)
const memberSet = computed(() => new Set(members.value))
function toggle(key:string, checked:boolean) { members.value = checked ? [...new Set([...members.value,key])] : members.value.filter(m => m !== key) }
function save() {
  const label = name.value.trim()
  invalid.value = !label || props.groups.some(g => g.id !== id.value && g.name.toLowerCase() === label.toLowerCase())
  if (invalid.value) return
  const group = {id:id.value || `g-${Date.now().toString(36)}-${Math.random().toString(36).slice(2,9)}`,name:label,members:[...members.value]}
  emit('commit',id.value ? props.groups.map(g => g.id === id.value ? group : g) : [...props.groups, group], group.id)
}
function remove() {
  if (!id.value) return
  if (!deleting.value) { deleting.value = true; return }
  emit('commit',props.groups.filter(g => g.id !== id.value),props.selected === id.value ? '' : props.selected)
}
</script>
<template>
  <el-dialog :model-value="true" :title="t('amz.group.manage')" width="min(530px, 94vw)" :close-on-click-modal="false" @update:model-value="emit('close')">
    <div class="editor">
      <label>{{ t('amz.group.label') }}<select data-amz="group-edit-select" :value="id" @change="choose(($event.target as HTMLSelectElement).value)"><option value="">＋ {{ t('amz.group.new') }}</option><option v-for="g in groups" :key="g.id" :value="g.id">{{ g.name }}</option></select></label>
      <label>{{ t('amz.group.name') }}<el-input v-model="name" data-amz="group-name" :maxlength="60" /></label>
      <div class="members"><fieldset v-for="kind in (['shop','keyword'] as const)" :key="kind"><legend>{{ t(`amz.tab.${kind}`) }}</legend>
        <label v-for="target in targets.filter(a => a.type === kind)" :key="target.id"><input type="checkbox" :checked="memberSet.has(target.id)" :data-amz-member="target.id" @change="toggle(target.id,($event.target as HTMLInputElement).checked)" />{{ targetLabel(target) }}</label>
      </fieldset></div>
      <p>{{ t('amz.group.local') }}</p><p v-if="invalid || storageError" role="alert">{{ t(invalid ? 'amz.group.invalid' : 'amz.group.storageError') }}</p>
    </div>
    <template #footer><el-button v-if="id" type="danger" plain data-amz="group-remove" @click="remove">{{ t(deleting ? 'amz.group.confirm' : 'amz.group.remove') }}</el-button><el-button data-amz="group-cancel" @click="emit('close')">{{ t('common.cancel') }}</el-button><el-button type="primary" data-amz="group-save" @click="save">{{ t('amz.group.save') }}</el-button></template>
  </el-dialog>
</template>
<style scoped>
.editor { display: grid; gap: 8px; font-size: var(--yfn-fs-xs); }
.editor > label { display: grid; gap: 3px; font-weight: var(--yfn-fw-semibold); color: var(--yfn-text-secondary); }
.editor select { height: 28px; padding: 0 8px; border: 1px solid var(--yfn-border-strong); border-radius: var(--yfn-radius-sm); background: var(--yfn-surface-panel); color: var(--yfn-text-primary); font: inherit; }
.editor select:focus-visible { outline: none; border-color: var(--yfn-brand-500); box-shadow: var(--yfn-brand-focus-glow); }
.members { display: grid; gap: 6px; max-height: 36vh; overflow: auto; }
.members fieldset { margin: 0; padding: 6px 8px; border: 1px solid var(--yfn-border); border-radius: var(--yfn-radius-md); background: var(--yfn-surface-subtle); }
.members legend { padding: 0 4px; font-weight: var(--yfn-fw-semibold); color: var(--yfn-text-primary); }
.members label { display: flex; align-items: center; gap: 6px; padding: 3px 0; color: var(--yfn-text-body); overflow-wrap: anywhere; cursor: pointer; }
.editor p { margin: 0; color: var(--yfn-text-muted); }
.editor [role=alert] { padding: 5px 8px; border: 1px solid var(--yfn-danger-border); border-radius: var(--yfn-radius-sm); background: var(--yfn-danger-50); color: var(--yfn-danger-600); }
</style>
