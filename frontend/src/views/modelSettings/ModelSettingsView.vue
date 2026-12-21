<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, reactive, ref, shallowRef } from 'vue'
import { ElPopconfirm as epPopconfirm } from 'element-plus/es/components/popconfirm/index'
import { fetchModelSettings, MODEL_PURPOSES, removeModelCredential, reorderModelCredentials, saveModelCredential, type ModelCredential, type ModelPurpose, type ModelSettings } from '../../api/modelSettings'
import { beginCredentialEdit, type JevPreset } from './credentialForm'
import { toApiError } from '../../api/http'
import PageFrame from '../../components/layout/PageFrame.vue'
import TranslationAutomationPanel from './TranslationAutomationPanel.vue'
import { t } from '../../i18n'
import { registerLocalElementPlus } from '../../plugins/elementPlus'
import 'element-plus/theme-chalk/el-popconfirm.css'

registerLocalElementPlus(epPopconfirm)

const settings = shallowRef<ModelSettings | null>(null)
const loading = ref(false)
const busy = ref(false)
const error = ref('')
const formError = ref('')
const uncertain = ref(false)
const open = ref(false)
const editingId = ref<string | null>(null)
const form = reactive({ purpose: 'translation' as ModelPurpose, channel: '', baseUrl: '', model: '', secret: '', enabled: true })
let readController: AbortController | null = null
let writeController: AbortController | null = null
const locked = computed(() => busy.value || loading.value || uncertain.value)
const automation = shallowRef<{ refresh: () => Promise<void> } | null>(null)
function setAutomation(panel: unknown): void {
  automation.value = (panel as { refresh: () => Promise<void> } | null) ?? null
}
const title = (purpose: ModelPurpose) => t(purpose === 'translation' ? 'models.translation' : 'models.jev')

async function load() {
  readController?.abort()
  const active = new AbortController()
  readController = active
  loading.value = true
  try {
    const result = await fetchModelSettings(active.signal)
    if (active.signal.aborted) return
    settings.value = result
    uncertain.value = false
    error.value = ''
  } catch (caught) {
    if (!active.signal.aborted) error.value = toApiError(caught).reason ?? toApiError(caught).message
  } finally { if (readController === active) loading.value = false }
}
function edit(purpose: ModelPurpose, item?: ModelCredential, copy = false, preset?: JevPreset) {
  if (locked.value) return
  const next = beginCredentialEdit(purpose, item ?? null, copy, preset)
  editingId.value = next.editingId
  Object.assign(form, { purpose: next.purpose, channel: next.channel, baseUrl: next.baseUrl, model: next.model, secret: next.secret, enabled: next.enabled })
  formError.value = ''
  open.value = true
}
async function write(work: (signal: AbortSignal) => Promise<unknown>, purpose: ModelPurpose): Promise<boolean> {
  if (locked.value) return false
  const active = new AbortController()
  writeController = active
  busy.value = true
  error.value = ''
  try {
    await work(active.signal)
    if (active.signal.aborted) return false
    await load()
    // Key mutations sync remotely inline now; the panel reloads real sync state instead of assuming success.
    if (purpose === 'translation') void automation.value?.refresh()
    return true
  } catch (caught) {
    if (active.signal.aborted) return false
    const api = toApiError(caught)
    uncertain.value = api.kind === 'timeout' || api.kind === 'network' || api.kind === 'invalid'
    error.value = uncertain.value ? t('models.unknown') : api.reason ?? api.message
    return false
  } finally { if (writeController === active) busy.value = false }
}
function validBaseUrl(value: string) {
  try { const url = new URL(value); return url.protocol === 'https:' && !url.username && !url.password && !url.search && !url.hash }
  catch { return false }
}
async function save() {
  const body = { purpose: form.purpose, channel: form.channel.trim(), baseUrl: form.baseUrl.trim(), model: form.model.trim(), secret: form.secret || null, enabled: form.enabled }
  if (!body.channel || !body.model || !validBaseUrl(body.baseUrl) || (!editingId.value && !body.secret?.trim())) {
    formError.value = t('models.invalid'); return
  }
  const id = editingId.value
  const ok = await write(signal => saveModelCredential(id, body, signal), body.purpose)
  form.secret = ''
  if (ok) open.value = false
}
async function move(purpose: ModelPurpose, index: number, delta: number) {
  const rows = settings.value?.[purpose]
  if (!rows || !rows[index + delta]) return
  const ids = rows.map(item => item.id)
  ;[ids[index], ids[index + delta]] = [ids[index + delta]!, ids[index]!]
  await write(signal => reorderModelCredentials(purpose, ids, signal), purpose)
}
async function toggle(item: ModelCredential) {
  await write(signal => saveModelCredential(item.id, { purpose: item.purpose, channel: item.channel, baseUrl: item.baseUrl, model: item.model, enabled: !item.enabled }, signal), item.purpose)
}
onMounted(() => { void load() })
onBeforeUnmount(() => { readController?.abort(); writeController?.abort(); form.secret = '' })
</script>

<template>
  <PageFrame dense layout="platform" :title="t('models.title')">
    <template #actions><el-button size="small" :loading="loading" :disabled="busy" @click="load">{{ t('models.reload') }}</el-button></template>
    <el-alert v-if="error" type="error" :title="error" :closable="false" />
    <div class="model-settings">
      <section v-for="purpose in MODEL_PURPOSES" :key="purpose" class="model-section" :aria-label="title(purpose)">
        <header class="model-head">
          <div class="model-head__left">
            <h2 class="model-head__title">{{ title(purpose) }}</h2>
            <el-tag v-if="purpose === 'jev'" size="small" type="info">
              {{ settings?.jevStatus === 'pending' ? t('models.jevStatusPending') : t('models.jevStatus') }}
            </el-tag>
          </div>
          <div class="model-add">
            <template v-if="purpose === 'jev'">
              <el-button size="small" type="primary" :disabled="locked || !settings" @click="edit(purpose, undefined, false, 'official')">{{ t('models.addOfficial') }}</el-button>
              <el-button size="small" :disabled="locked || !settings" @click="edit(purpose, undefined, false, 'relay')">{{ t('models.addRelay') }}</el-button>
            </template>
            <el-button v-else size="small" type="primary" :disabled="locked || !settings" @click="edit(purpose)">{{ t('models.add') }}</el-button>
          </div>
        </header>

        <div class="model-workspace">
          <div v-if="purpose === 'jev' && settings?.jevStatus === 'pending'" class="model-policy" role="note">
            <p class="model-note">{{ t('models.jevNotePending') }}</p>
          </div>
          <div class="model-config">
            <div v-if="settings && !settings[purpose].length" class="model-empty">
              <p class="model-note">{{ t('models.empty') }}</p>
            </div>
            <ol v-else-if="settings" class="model-list">
              <li v-for="(item, index) in settings[purpose]" :key="item.id" class="model-row" :class="{ 'is-disabled': !item.enabled }">
                <span class="model-order yfn-num">#{{ index + 1 }}</span>
                <div class="model-identity">
                  <div class="model-identity__top">
                    <strong>{{ item.channel }} / {{ item.model }}</strong>
                    <el-tag size="small" :type="item.enabled ? 'success' : 'info'">{{ item.enabled ? t('models.enabled') : t('models.disabled') }}</el-tag>
                  </div>
                  <div class="model-identity__sub">
                    <span class="yfn-mono">{{ item.baseUrl }}</span>
                    <code class="model-hint">{{ item.secretHint }}</code>
                  </div>
                </div>
                <div class="model-actions">
                  <el-button size="small" :disabled="locked || index === 0" :aria-label="`${t('models.up')} ${item.channel} / ${item.model}`" @click="move(purpose, index, -1)">↑</el-button>
                  <el-button size="small" :disabled="locked || index === settings[purpose].length - 1" :aria-label="`${t('models.down')} ${item.channel} / ${item.model}`" @click="move(purpose, index, 1)">↓</el-button>
                  <el-button size="small" link type="primary" :disabled="locked" @click="edit(purpose, item)">{{ t('models.edit') }}</el-button>
                  <el-button size="small" link :disabled="locked" @click="edit(purpose, item, true)">{{ t('models.copy') }}</el-button>
                  <el-button size="small" link :disabled="locked" @click="toggle(item)">{{ item.enabled ? t('models.disable') : t('models.enable') }}</el-button>
                  <el-popconfirm :title="t('models.removeConfirm', { channel: item.channel, model: item.model })" :width="300" :confirm-button-text="t('models.remove')" :cancel-button-text="t('models.cancel')" @confirm="write(signal => removeModelCredential(item.id, signal), item.purpose)">
                    <template #reference><el-button size="small" link type="danger" :disabled="locked">{{ t('models.remove') }}</el-button></template>
                  </el-popconfirm>
                </div>
              </li>
            </ol>
          </div>
        </div>

        <TranslationAutomationPanel v-if="purpose === 'translation'" :ref="setAutomation" />
      </section>
    </div>
  </PageFrame>
  <el-drawer v-model="open" :title="`${title(form.purpose)} · ${editingId ? t('models.edit') : t('models.add')}`" size="min(560px, 94vw)" :close-on-click-modal="false" :show-close="!busy" :close-on-press-escape="!busy" @closed="form.secret = ''">
    <form class="model-form" @submit.prevent="save">
      <label class="model-field">
        <span class="model-field__label">{{ t('models.channel') }}</span>
        <el-input v-model="form.channel" size="small" maxlength="100" :placeholder="form.purpose === 'jev' ? t('models.channelHintJev') : t('models.channelHint')" :disabled="locked" />
      </label>
      <label class="model-field">
        <span class="model-field__label">{{ t('models.baseUrl') }}</span>
        <el-input v-model="form.baseUrl" size="small" maxlength="500" :placeholder="form.purpose === 'jev' ? '' : 'https://api.example.com/v1'" :disabled="locked" />
        <small>{{ form.purpose === 'jev' ? t('models.baseHintJev') : t('models.baseHint') }}</small>
      </label>
      <label class="model-field">
        <span class="model-field__label">{{ t('models.model') }}</span>
        <el-input v-model="form.model" size="small" maxlength="200" :placeholder="form.purpose === 'jev' ? t('models.modelHintJev') : t('models.modelHint')" :disabled="locked" />
      </label>
      <label class="model-field">
        <span class="model-field__label">{{ t('models.key') }}</span>
        <el-input v-model="form.secret" size="small" type="password" autocomplete="new-password" maxlength="4096" :placeholder="editingId ? t('models.keyKeep') : ''" :disabled="locked" />
        <small>{{ form.purpose === 'jev' ? t('models.keyNoteJev') : t('models.keyNote') }}</small>
      </label>
      <div class="model-field model-field--inline">
        <span class="model-field__label">{{ t('models.enabled') }}</span>
        <el-switch v-model="form.enabled" size="small" :active-text="t('models.enabled')" :disabled="locked" />
      </div>
      <el-alert v-if="formError || error" type="error" :title="formError || error" :closable="false" />
    </form>
    <template #footer>
      <el-button size="small" :disabled="busy" @click="open = false">{{ t('models.cancel') }}</el-button>
      <el-button size="small" type="primary" :loading="busy" :disabled="locked" @click="save">{{ t('models.save') }}</el-button>
    </template>
  </el-drawer>
</template>

<style scoped>
.model-settings {
  display: flex;
  flex-direction: column;
  gap: 10px;
  min-width: 0;
}

.model-section { padding: var(--yfn-panel-pad); border: 1px solid var(--yfn-border); border-radius: var(--yfn-radius-panel); background: var(--yfn-surface-panel); box-shadow: var(--yfn-shadow-panel); display: flex; flex-direction: column; gap: 10px; }

.model-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  flex-wrap: wrap;
  gap: 6px 12px;
  padding-bottom: 8px;
  border-bottom: 1px solid var(--yfn-border-subtle);
}

.model-head__left {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 8px;
}

.model-head__title {
  display: inline-flex;
  align-items: center;
  gap: 7px;
  font-size: var(--yfn-panel-title-fs);
  font-weight: var(--yfn-fw-bold);
  margin: 0;
  color: var(--yfn-text-primary);
}

.model-head__title::before {
  content: '';
  width: 3px;
  height: 12px;
  border-radius: 2px;
  background: var(--yfn-brand-600);
  flex-shrink: 0;
}

.model-add {
  margin-left: auto;
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
}

.model-add .el-button + .el-button {
  margin-left: 0;
}

.model-workspace {
  display: grid;
  grid-template-columns: minmax(0, 1fr);
  gap: 10px;
}

.model-policy,
.model-config {
  min-width: 0;
}

.model-policy {
  display: flex;
  flex-direction: column;
  gap: 6px;
  padding: 8px 10px;
  border: 1px solid var(--yfn-border-subtle);
  border-radius: var(--yfn-radius-md);
  background: var(--yfn-surface-subtle);
}

.model-note {
  margin: 0;
  color: var(--yfn-text-secondary);
  font-size: var(--yfn-fs-xs);
  line-height: 1.45;
}

.model-note--sub {
  padding-top: 6px;
  border-top: 1px solid var(--yfn-border-subtle);
  color: var(--yfn-text-muted);
}

.model-empty {
  padding: 12px;
  border: 1px dashed var(--yfn-border-strong);
  border-radius: var(--yfn-radius-md);
  background: var(--yfn-surface-subtle);
}

.model-list {
  list-style: none;
  margin: 0;
  padding: 0;
  border: 1px solid var(--yfn-border);
  border-radius: var(--yfn-radius-md);
  background: var(--yfn-surface-panel);
  overflow: hidden;
}

.model-row {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 6px 12px;
  padding: 8px 10px;
  border-bottom: 1px solid var(--yfn-border-subtle);
  transition: background-color var(--yfn-dur-fast) var(--yfn-ease);
}

.model-row:last-child {
  border-bottom: 0;
}

.model-row:hover {
  background: var(--yfn-table-row-hover);
}

.model-order {
  padding: 1px 6px;
  border: 1px solid var(--yfn-border);
  border-radius: var(--yfn-radius-sm);
  background: var(--yfn-surface-subtle);
  font-family: var(--yfn-font-mono);
  font-size: var(--yfn-fs-xs);
  font-weight: var(--yfn-fw-bold);
  color: var(--yfn-text-secondary);
}

.model-identity {
  flex: 1 1 220px;
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 3px;
  overflow-wrap: anywhere;
}

.model-identity__top {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 6px;
}

.model-identity__sub {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;
  color: var(--yfn-text-secondary);
  font-size: var(--yfn-fs-xs);
}

.model-hint {
  padding: 0 6px;
  border: 1px solid var(--yfn-border-subtle);
  border-radius: var(--yfn-radius-sm);
  background: var(--yfn-vs-redacted-bg);
  color: var(--yfn-vs-redacted-fg);
  font-family: var(--yfn-font-mono);
  font-size: var(--yfn-fs-xs);
  font-weight: var(--yfn-fw-semibold);
}

.model-actions {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 5px;
  margin-left: auto;
}

.model-actions .el-button + .el-button {
  margin-left: 0;
}

.is-disabled .model-identity strong {
  color: var(--yfn-text-muted);
}

.model-form {
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.model-field {
  display: flex;
  flex-direction: column;
  gap: 5px;
  padding: 8px 10px;
  border: 1px solid var(--yfn-border-subtle);
  border-radius: var(--yfn-radius-md);
  background: var(--yfn-surface-subtle);
}

.model-field--inline {
  flex-direction: row;
  align-items: center;
  justify-content: space-between;
}

.model-field__label {
  font-size: var(--yfn-fs-xs);
  font-weight: var(--yfn-fw-bold);
  color: var(--yfn-text-secondary);
}

.model-form small {
  color: var(--yfn-text-muted);
  font-size: var(--yfn-fs-xs);
  line-height: 1.35;
}
</style>
