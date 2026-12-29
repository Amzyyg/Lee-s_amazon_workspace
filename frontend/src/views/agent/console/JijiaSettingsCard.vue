<script setup lang="ts">
import { computed, nextTick, onMounted, ref } from 'vue'
import {
  describeJijiaLastCheckStatus,
  describeJijiaSettingsState,
  describeJijiaToolStatus,
  formatDisplayTime,
  useJijiaSettings,
} from './internalData'
import { consumeFocusJijiaSettings } from './useAgentConsole'

const props = withDefaults(
  defineProps<{
    consoleWritable?: boolean
  }>(),
  {
    consoleWritable: true,
  },
)

const emit = defineEmits<{
  (e: 'changed'): void
}>()

const cardEl = ref<HTMLElement | null>(null)
const appIdInputEl = ref<HTMLInputElement | null>(null)

const jijia = useJijiaSettings()

const canWrite = computed(() => props.consoleWritable && Boolean(jijia.settings.value?.writable))
const showCredentialForm = computed(
  () => Boolean(jijia.settings.value && (!jijia.settings.value.hasCredentials || jijia.editingCredentials.value)),
)

const stateMeta = computed(() =>
  jijia.settings.value ? describeJijiaSettingsState(jijia.settings.value.state) : null,
)

const sourceTag = computed(() => {
  const src = jijia.settings.value?.source
  if (src === 'page') return '经营台页面配置'
  if (src === 'server') return '服务端已配置'
  return ''
})

const lastCheckMeta = computed(() =>
  jijia.settings.value?.lastCheck
    ? describeJijiaLastCheckStatus(jijia.settings.value.lastCheck.status)
    : null,
)

async function onSave(): Promise<void> {
  if (!canWrite.value || jijia.busy.value) return
  const updated = await jijia.saveCredentials()
  if (updated) emit('changed')
}

async function onRecheck(): Promise<void> {
  if (jijia.busy.value) return
  const updated = await jijia.recheck()
  if (updated) emit('changed')
}

async function onConfirmClear(): Promise<void> {
  if (!canWrite.value || jijia.busy.value) return
  const updated = await jijia.confirmClear()
  if (updated) emit('changed')
}

async function onRefresh(): Promise<void> {
  await jijia.refreshAfterConflict()
}

onMounted(async () => {
  const shouldFocus = consumeFocusJijiaSettings()
  await jijia.loadSettings()
  if (shouldFocus) {
    await nextTick()
    cardEl.value?.scrollIntoView({ behavior: 'smooth', block: 'start' })
    if (showCredentialForm.value && canWrite.value && appIdInputEl.value) {
      appIdInputEl.value.focus({ preventScroll: true })
    } else {
      cardEl.value?.focus({ preventScroll: true })
    }
  }
})
</script>

<template>
  <article
    id="acJijiaSettingsCard"
    ref="cardEl"
    class="mcp-card jj-card"
    tabindex="-1"
    aria-label="积加 ERP 自有只读配置"
  >
    <div class="mcp-hd">
      <div class="ch-name-row">
        <span class="ch-name">积加 ERP（自有只读）</span>
        <span class="tag tag-brand">内部数据查询</span>
        <span v-if="stateMeta" class="tag" :class="stateMeta.cls">
          {{ stateMeta.label }}
        </span>
        <span class="tag">自有免费 · 全 ERP 共 60 次/分</span>
      </div>
    </div>

    <div class="mcp-body">
      <div class="mcp-row">
        <span class="mcp-k">使用范围与安全说明</span>
        <div class="mcp-v">
          <span class="set-sub">
            在下方填写积加只读账号的 X-App-Id 和 X-App-Key 并保存连接；使用积加账号已授权的全部店铺，只开放列出的只读工具，不执行任何写操作，内部库数据不会发给积加。
          </span>
        </div>
      </div>

      <div v-if="jijia.loading.value && !jijia.settings.value" class="set-sub" role="status">
        正在读取积加配置…
      </div>

      <div v-if="jijia.error.value" class="inline-banner is-err jj-selectable" role="alert">
        <span class="jj-err-text">{{ jijia.error.value }}</span>
        <div class="ctl-grp">
          <button
            v-if="jijia.conflict.value"
            type="button"
            class="btn btn-sm"
            :disabled="jijia.busy.value"
            @click="onRefresh"
          >
            {{ jijia.loading.value ? '刷新中…' : '刷新最新配置' }}
          </button>
          <button
            v-else-if="!jijia.settings.value"
            type="button"
            class="btn btn-sm"
            :disabled="jijia.busy.value"
            @click="onRefresh"
          >
            重试
          </button>
        </div>
      </div>

      <div v-if="jijia.saving.value || jijia.checking.value" class="inline-banner is-info" role="status">
        <span>正在连接积加并核验只读工具（最长约 45 秒），请稍候，勿重复提交。</span>
      </div>

      <template v-if="jijia.settings.value">
        <div v-if="!canWrite" class="inline-banner" role="status">
          <span>当前为只读模式，无法修改或清除积加账号；仍可查看状态或重新检查连接。</span>
        </div>

        <!-- Credentials Section -->
        <div class="mcp-row">
          <span class="mcp-k">积加只读账号</span>
          <div class="mcp-v">
            <form
              v-if="showCredentialForm"
              class="jj-form"
              autocomplete="off"
              @submit.prevent="onSave"
            >
              <div class="jj-field">
                <label class="jj-lbl" for="acJijiaAppId">X-App-Id</label>
                <input
                  id="acJijiaAppId"
                  ref="appIdInputEl"
                  v-model="jijia.appId.value"
                  type="text"
                  name="jijia-app-id"
                  class="field-input jj-input mono"
                  autocomplete="off"
                  autocapitalize="off"
                  autocorrect="off"
                  spellcheck="false"
                  placeholder="请输入积加 X-App-Id"
                  :disabled="!canWrite || jijia.busy.value"
                />
              </div>

              <div class="jj-field">
                <label class="jj-lbl" for="acJijiaAppKey">X-App-Key</label>
                <input
                  id="acJijiaAppKey"
                  v-model="jijia.appKey.value"
                  type="password"
                  name="jijia-app-key"
                  class="field-input jj-input mono"
                  autocomplete="new-password"
                  autocapitalize="off"
                  autocorrect="off"
                  spellcheck="false"
                  placeholder="请输入积加 X-App-Key"
                  :disabled="!canWrite || jijia.busy.value"
                />
              </div>

              <div class="jj-form-actions">
                <button
                  type="submit"
                  class="btn btn-primary jj-btn"
                  :disabled="!canWrite || jijia.busy.value"
                >
                  {{ jijia.saving.value ? '保存并连接中…' : '保存并连接' }}
                </button>
                <button
                  v-if="jijia.settings.value.hasCredentials && jijia.editingCredentials.value"
                  type="button"
                  class="btn btn-ghost jj-btn"
                  :disabled="jijia.busy.value"
                  @click="jijia.cancelReplaceCredentials()"
                >
                  取消
                </button>
              </div>
              <span class="set-sub">保存成功后会立即清空上方输入框，不会写入本地存储或浏览器记录。</span>
            </form>

            <div v-else class="jj-configured">
              <div class="jj-cred-line">
                <strong class="jj-cred-mask">已填写，不回显</strong>
                <span v-if="sourceTag" class="tag">{{ sourceTag }}</span>
              </div>

              <div v-if="jijia.settings.value.lastCheck" class="jj-check-box jj-selectable">
                <div class="jj-check-top">
                  <span v-if="lastCheckMeta" class="tag" :class="lastCheckMeta.cls">
                    {{ lastCheckMeta.label }}
                  </span>
                  <span class="set-sub num">
                    最近检查：{{ formatDisplayTime(jijia.settings.value.lastCheck.at) }}
                  </span>
                  <code v-if="jijia.settings.value.lastCheck.code" class="mono jj-code">
                    {{ jijia.settings.value.lastCheck.code }}
                  </code>
                </div>
                <p v-if="jijia.settings.value.lastCheck.message" class="jj-check-msg">
                  {{ jijia.settings.value.lastCheck.message }}
                </p>
              </div>

              <div class="jj-actions">
                <button
                  type="button"
                  class="btn jj-btn"
                  :disabled="jijia.busy.value"
                  @click="onRecheck"
                >
                  {{ jijia.checking.value ? '检查中…' : '重新检查' }}
                </button>
                <button
                  type="button"
                  class="btn jj-btn"
                  :disabled="!canWrite || jijia.busy.value"
                  @click="jijia.startReplaceCredentials()"
                >
                  更换账号
                </button>
                <button
                  type="button"
                  class="btn btn-danger-outline jj-btn"
                  :disabled="!canWrite || jijia.busy.value"
                  @click="jijia.requestClear()"
                >
                  清除
                </button>
              </div>

              <div
                v-if="jijia.confirmingClear.value"
                class="jj-clear-confirm"
                role="region"
                aria-label="确认清除积加账号"
              >
                <span>
                  确认清除已保存的积加只读账号？清除后将停用积加查询，不影响内部库查询。
                </span>
                <div class="ctl-grp">
                  <button
                    type="button"
                    class="btn btn-danger btn-sm"
                    :disabled="jijia.busy.value"
                    @click="onConfirmClear"
                  >
                    {{ jijia.clearing.value ? '清除中…' : '确认清除' }}
                  </button>
                  <button
                    type="button"
                    class="btn btn-ghost btn-sm"
                    :disabled="jijia.clearing.value"
                    @click="jijia.cancelClear()"
                  >
                    取消
                  </button>
                </div>
              </div>
            </div>
          </div>
        </div>

        <!-- Tools Status List -->
        <div class="mcp-row">
          <span class="mcp-k">只读工具状态</span>
          <div class="mcp-v">
            <div v-if="jijia.settings.value.tools.length === 0" class="set-sub">
              暂无已声明的积加只读工具。
            </div>
            <ul v-else class="jj-tool-list" aria-label="积加只读工具列表">
              <li
                v-for="tool in jijia.settings.value.tools"
                :key="tool.id"
                class="jj-tool-row"
              >
                <div class="jj-tool-top">
                  <div class="jj-tool-title">
                    <span class="jj-tool-label">{{ tool.label }}</span>
                    <code class="mono jj-tool-id">{{ tool.id }}</code>
                    <span v-if="tool.module" class="tag">{{ tool.module }}</span>
                  </div>
                  <span class="tag" :class="describeJijiaToolStatus(tool.status).cls">
                    {{ describeJijiaToolStatus(tool.status).label }}
                  </span>
                </div>
                <p v-if="tool.detail" class="jj-tool-detail jj-selectable">
                  {{ tool.detail }}
                </p>
              </li>
            </ul>
          </div>
        </div>
      </template>
    </div>
  </article>
</template>

<style scoped>
.mcp-card {
  border: 1px solid var(--yfn-border);
  border-radius: var(--yfn-radius-panel);
  background: var(--yfn-surface-pure);
  box-shadow: var(--yfn-shadow-panel);
  overflow: hidden;
}
.mcp-hd {
  padding: 10px 12px;
  background: var(--yfn-surface-head);
  border-bottom: 1px solid var(--yfn-border-subtle);
  display: flex;
  align-items: center;
  justify-content: space-between;
  flex-wrap: wrap;
  gap: 8px 12px;
}
.mcp-body {
  padding: 10px 12px;
  display: flex;
  flex-direction: column;
  gap: 10px;
}
.mcp-row {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  flex-wrap: wrap;
  gap: 6px 12px;
  padding-bottom: 10px;
  border-bottom: 1px solid var(--yfn-border-subtle);
}
.mcp-row:last-child {
  padding-bottom: 0;
  border-bottom: 0;
}
.mcp-k {
  font-size: var(--yfn-fs-xs);
  font-weight: var(--yfn-fw-semibold);
  color: var(--yfn-text-secondary);
  min-width: 110px;
  padding-top: 2px;
}
.mcp-v {
  flex: 1 1 220px;
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.jj-card:focus:not(:focus-visible) {
  outline: none;
}

.jj-selectable {
  user-select: text;
  -webkit-user-select: text;
}

.jj-err-text {
  overflow-wrap: anywhere;
  word-break: break-word;
}

.jj-form {
  display: flex;
  flex-direction: column;
  gap: 10px;
  min-width: 0;
}

.jj-field {
  display: flex;
  flex-direction: column;
  gap: 4px;
  min-width: 0;
}

.jj-lbl {
  font-size: var(--yfn-fs-xs);
  font-weight: var(--yfn-fw-semibold);
  color: var(--yfn-text-primary);
}

.jj-input {
  width: 100%;
  min-width: 0;
}

.jj-form-actions,
.jj-actions {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 8px;
}

.jj-configured {
  display: flex;
  flex-direction: column;
  gap: 8px;
  min-width: 0;
}

.jj-cred-line {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 6px;
}

.jj-cred-mask {
  font-size: var(--yfn-fs-base);
  color: var(--yfn-text-primary);
}

.jj-check-box {
  padding: 7px 9px;
  border-radius: var(--yfn-radius-sm);
  border: 1px solid var(--yfn-border-subtle);
  background: var(--yfn-surface-subtle);
  display: flex;
  flex-direction: column;
  gap: 4px;
  min-width: 0;
}

.jj-check-top {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 6px;
}

.jj-code {
  font-size: var(--yfn-fs-xs);
  color: var(--yfn-text-secondary);
  overflow-wrap: anywhere;
}

.jj-check-msg {
  margin: 0;
  font-size: var(--yfn-fs-xs);
  color: var(--yfn-text-primary);
  overflow-wrap: anywhere;
  word-break: break-word;
}

.jj-clear-confirm {
  padding: 9px 11px;
  border-radius: var(--yfn-radius-sm);
  border: 1px solid var(--yfn-danger-border);
  background: var(--yfn-danger-50);
  display: flex;
  flex-direction: column;
  gap: 7px;
  font-size: var(--yfn-fs-xs);
  color: var(--yfn-text-primary);
}

.jj-tool-list {
  margin: 0;
  padding: 0;
  list-style: none;
  display: flex;
  flex-direction: column;
  gap: 6px;
  min-width: 0;
}

.jj-tool-row {
  padding: 7px 9px;
  border: 1px solid var(--yfn-border-subtle);
  border-radius: var(--yfn-radius-sm);
  background: var(--yfn-surface-subtle);
  display: flex;
  flex-direction: column;
  gap: 4px;
  min-width: 0;
}

.jj-tool-top {
  display: flex;
  align-items: center;
  justify-content: space-between;
  flex-wrap: wrap;
  gap: 6px 8px;
  min-width: 0;
}

.jj-tool-title {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 5px;
  min-width: 0;
  flex: 1 1 160px;
}

.jj-tool-label {
  font-size: var(--yfn-fs-base);
  font-weight: var(--yfn-fw-semibold);
  color: var(--yfn-text-primary);
}

.jj-tool-id {
  font-size: var(--yfn-fs-xs);
  color: var(--yfn-text-muted);
  overflow-wrap: anywhere;
}

.jj-tool-detail {
  margin: 0;
  padding-top: 4px;
  border-top: 1px dashed var(--yfn-border-subtle);
  font-size: var(--yfn-fs-xs);
  color: var(--yfn-text-secondary);
  overflow-wrap: anywhere;
  word-break: break-word;
}

@media (max-width: 600px) {
  .mcp-k {
    min-width: 0;
  }

  .jj-input {
    height: 38px;
    font-size: 16px;
    padding: 0 10px;
  }

  .jj-btn {
    min-height: 36px;
    padding: 0 12px;
  }

  .jj-form-actions .btn-primary {
    flex: 1 1 160px;
  }

  .jj-actions {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }

  .jj-actions .jj-btn:first-child {
    grid-column: 1 / -1;
  }
}
</style>
