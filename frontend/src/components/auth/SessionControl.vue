<script setup lang="ts">
// Signed-in account + sign-out control, shared by the ERP top bar (`shell`) and the standalone Agent top bar (`agent`).
// Stops any active Agent run (after confirmation) before signing out; preserves exact auth/session contracts.
import { computed, nextTick, ref } from 'vue'
import { useRouter } from 'vue-router'
import { loadMessageBox } from '../../plugins/messageBox'
import { t } from '../../i18n'
import { LOGIN_ROUTE } from '../../auth/guard'
import { authState, hasRunningWork, logout, stopRunningWork } from '../../auth/session'
import DevicePanel from './DevicePanel.vue'

const props = withDefaults(defineProps<{ variant?: 'shell' | 'agent' }>(), { variant: 'shell' })

const router = useRouter()
const pending = ref(false)
const failed = ref(false)
const devicesOpen = ref(false)
const devicesTriggerRef = ref<HTMLButtonElement | null>(null)
const username = computed(() => authState.session?.username ?? null)
const buttonClass = computed(() => (props.variant === 'agent' ? 'agw-btn agw-btn--line' : 'session__btn'))
const deviceButtonClass = computed(() => (props.variant === 'agent' ? 'session__device-btn agw-btn agw-btn--line' : 'session__btn session__device-btn'))
const labelClass = computed(() => (props.variant === 'agent' ? 'agw-btn__label--wide' : 'session__label'))

function openDevices(event?: MouseEvent): void {
  const target = event?.currentTarget as unknown as { closest?: (selector: string) => { removeAttribute?: (name: string) => void } | null } | null | undefined
  target?.closest?.('details')?.removeAttribute?.('open')
  devicesOpen.value = true
}

function closeDevices(): void {
  devicesOpen.value = false
  void nextTick(() => devicesTriggerRef.value?.focus?.())
}

async function confirmStop(): Promise<boolean> {
  try {
    const messageBox = await loadMessageBox()
    await messageBox.confirm(t('auth.logout.runningBody'), t('auth.logout.runningTitle'), {
      confirmButtonText: t('auth.logout.runningConfirm'),
      cancelButtonText: t('auth.logout.runningCancel'),
      type: 'warning',
    })
    return true
  } catch {
    return false
  }
}

async function onLogout(): Promise<void> {
  if (pending.value) return
  failed.value = false
  if (hasRunningWork() && !(await confirmStop())) return
  pending.value = true
  try {
    await stopRunningWork()
    await logout()
    devicesOpen.value = false
    await router.replace({ name: LOGIN_ROUTE })
  } catch {
    failed.value = true
  } finally {
    pending.value = false
  }
}
</script>

<template>
  <div class="session" :class="`session--${variant}`" data-auth="session-control">
    <span v-if="username" class="session__user" data-auth="session-user" :title="t('auth.logout.signedInAs', { name: username })">
      <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" aria-hidden="true">
        <circle cx="8" cy="5.5" r="2.5" />
        <path d="M3 13.5c.8-2.3 2.7-3.5 5-3.5s4.2 1.2 5 3.5" />
      </svg>
      <span class="session__name">{{ username }}</span>
    </span>
    <button
      ref="devicesTriggerRef"
      type="button"
      :class="deviceButtonClass"
      data-auth="devices"
      aria-haspopup="dialog"
      :aria-expanded="devicesOpen ? 'true' : 'false'"
      aria-label="我的设备"
      title="我的设备"
      @click="openDevices"
    >
      <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
        <rect x="2" y="2.5" width="12" height="8.5" rx="1.4" />
        <path d="M5.5 13.5h5M8 11v2.5" />
      </svg>
      <span class="session__device-label">我的设备</span>
    </button>
    <button
      type="button"
      :class="buttonClass"
      data-auth="logout"
      :disabled="pending"
      :aria-busy="pending ? 'true' : 'false'"
      :aria-label="pending ? t('auth.logout.pending') : t('auth.logout.action')"
      :title="t('auth.logout.action')"
      @click="onLogout"
    >
      <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
        <path d="M6.5 2.5h-3v11h3M10 5l3 3-3 3M13 8H6" />
      </svg>
      <span :class="labelClass">{{ pending ? t('auth.logout.pending') : t('auth.logout.action') }}</span>
    </button>
    <span v-if="failed" class="session__error" role="alert" data-auth="logout-error">{{ t('auth.logout.failed') }}</span>
    <DevicePanel v-if="devicesOpen" :open="devicesOpen" @close="closeDevices" />
  </div>
</template>

<style scoped>
.session {
  display: inline-flex;
  flex: none;
  align-items: center;
  gap: 6px;
  min-width: 0;
}

.session__user {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  max-width: 140px;
  min-width: 0;
  padding: 2px 6px;
  border-radius: var(--yfn-radius-sm);
  font-size: var(--yfn-fs-xs);
  font-weight: var(--yfn-fw-medium);
}

.session__user svg {
  flex: none;
  width: 13px;
  height: 13px;
}

.session__name {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.session--shell .session__user {
  color: var(--yfn-text-secondary);
  background: var(--yfn-surface-panel);
  border: 1px solid var(--yfn-border-subtle);
}

.session--agent .session__user {
  color: var(--yfn-text-muted);
}

.session__btn {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  height: 23px;
  padding: 0 7px;
  border: 1px solid var(--yfn-border);
  border-radius: var(--yfn-radius-sm);
  background: var(--yfn-surface-panel);
  color: var(--yfn-text-secondary);
  font: inherit;
  font-size: var(--yfn-fs-xs);
  font-weight: var(--yfn-fw-semibold);
  white-space: nowrap;
  cursor: pointer;
  transition: var(--yfn-transition-colors);
}

.session__btn svg {
  flex: none;
  width: 12.5px;
  height: 12.5px;
}

.session__btn:hover:not(:disabled) {
  background: var(--yfn-gray-75);
  border-color: var(--yfn-border-strong);
  color: var(--yfn-text-primary);
}

.session__btn:focus-visible {
  outline: none;
  box-shadow: var(--yfn-focus-ring-inset);
}

.session__btn:disabled {
  cursor: progress;
  opacity: 0.65;
}

.session--agent .agw-btn {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  height: 26px;
  padding: 0 9px;
  border: 1px solid var(--yfn-border);
  border-radius: var(--yfn-radius-md);
  background: var(--yfn-surface-panel);
  color: var(--yfn-text-secondary);
  font: inherit;
  font-size: var(--yfn-fs-base);
  font-weight: var(--yfn-fw-semibold);
  white-space: nowrap;
  cursor: pointer;
  transition: var(--yfn-transition-colors);
}

.session--agent .agw-btn svg {
  flex: none;
  width: 14px;
  height: 14px;
}

.session--agent .agw-btn:hover:not(:disabled) {
  background: var(--yfn-gray-75);
  border-color: var(--yfn-border-strong);
  color: var(--yfn-text-primary);
}

.session--agent .agw-btn:focus-visible {
  outline: none;
  box-shadow: var(--yfn-focus-ring-inset);
}

.session--agent .agw-btn:disabled {
  cursor: progress;
  opacity: 0.65;
}

.session__device-label {
  white-space: nowrap;
}

.session__error {
  padding: 2px 7px;
  border-radius: var(--yfn-radius-sm);
  border: 1px solid var(--yfn-danger-border);
  background: var(--yfn-danger-50);
  color: var(--yfn-danger-600);
  font-size: var(--yfn-fs-xs);
  font-weight: var(--yfn-fw-semibold);
  white-space: nowrap;
}

@media (max-width: 1023px) {
  .session--shell .session__user {
    display: none;
  }
}

@media (max-width: 767px) {
  .session--agent .agw-btn {
    min-height: 36px;
    padding: 0 10px;
  }
}

@media (max-width: 639px) {
  .session--shell .session__btn {
    min-height: 32px;
    padding: 0 8px;
  }

  .session__label {
    position: absolute;
    width: 1px;
    height: 1px;
    overflow: hidden;
    clip: rect(0 0 0 0);
    white-space: nowrap;
  }
}
</style>
