<script setup lang="ts">
// Full-screen single-admin login (route meta `public`), rendered before and outside AppShell and the Agent workspace.
// Design: Carbon D folded architectural prism backdrop, poster brand lockup, independent cobalt-spined sign-in surface,
// and 3-way theme control (light / dark / system). States: checking -> checkFailed -> notConfigured -> form.
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { targetAfterLogin } from '../../auth/guard'
import { checkFailureKey, useLoginForm } from '../../auth/loginForm'
import { authState, isAuthenticated, refreshSession } from '../../auth/session'
import { useTheme, type ThemeMode } from '../../composables/useTheme'
import { t, type MessageKey } from '../../i18n'

const THEME_OPTIONS: ReadonlyArray<{ mode: ThemeMode; labelKey: MessageKey }> = [
  { mode: 'light', labelKey: 'shell.theme.light' },
  { mode: 'dark', labelKey: 'shell.theme.dark' },
  { mode: 'system', labelKey: 'shell.theme.system' },
]

const route = useRoute()
const router = useRouter()
const theme = useTheme()
const showPassword = ref(false)
const usernameInput = ref<HTMLInputElement | null>(null)
const passwordInput = ref<HTMLInputElement | null>(null)

function leave(): void {
  showPassword.value = false
  void router.replace(targetAfterLogin(router, route.query.redirect))
}

const form = useLoginForm(leave)
const { username, password, pending, emptyField, errorKey, retryLocked, retryCountdown } = form

type Mode = 'checking' | 'checkFailed' | 'notConfigured' | 'form'
const mode = computed<Mode>(() => {
  if (authState.status === 'unknown' || authState.status === 'checking') return 'checking'
  if (authState.status === 'error') return 'checkFailed'
  if (authState.session !== null && !authState.session.configured) return 'notConfigured'
  return 'form'
})
const formDisabled = computed(() => mode.value !== 'form')
const retrying = computed(() => authState.status === 'checking')
const checkMessage = computed(() => t(checkFailureKey(authState.checkFailure)))
const error = computed(() => (errorKey.value ? t(errorKey.value) : ''))
const hasError = computed(() => retryCountdown.value !== null || error.value !== '')
const submitDisabled = computed(() => pending.value || retryLocked.value)
const usernameInvalid = computed(() => emptyField.value === 'username')
const passwordInvalid = computed(() => emptyField.value === 'password' || form.failure.value === 'invalidCredentials')
const isEnglish = computed(() => t('auth.login.title') === 'Sign in')
const resetSummary = computed(() => (isEnglish.value ? 'Password reset' : '密码重置说明'))
const retryPromptBefore = computed(() =>
  isEnglish.value ? 'Too many sign-in attempts. Try again in ' : '登录尝试过多，请于 ',
)
const retryPromptAfter = computed(() => (isEnglish.value ? '.' : ' 后重试'))
const submitLabel = computed(() => {
  if (pending.value) return t('auth.login.submitting')
  if (retryCountdown.value !== null) {
    return isEnglish.value ? `Try again in ${retryCountdown.value}` : `${retryCountdown.value} 后重试`
  }
  return t('auth.login.submit')
})

function focusField(field: 'username' | 'password'): void {
  void nextTick(() => (field === 'password' ? passwordInput.value : usernameInput.value)?.focus())
}

function onInputEnter(event: KeyboardEvent): void {
  if (submitDisabled.value) event.preventDefault()
}

async function onSubmit(): Promise<void> {
  if (submitDisabled.value) return
  if (username.value.trim() !== '' && password.value !== '') {
    showPassword.value = false
  }
  await form.submit()
  if (form.failure.value === 'empty') focusField(emptyField.value === 'password' ? 'password' : 'username')
  else if (form.failure.value === 'invalidCredentials') {
    showPassword.value = false
    focusField('password')
  }
}

async function retry(): Promise<void> {
  try {
    await refreshSession()
  } catch {
    return
  }
  if (isAuthenticated()) leave()
}

watch(mode, (now) => {
  if (now !== 'form') showPassword.value = false
  if (now === 'form') focusField(username.value === '' ? 'username' : 'password')
})
onMounted(() => {
  if (mode.value === 'form') focusField('username')
})
onBeforeUnmount(() => {
  showPassword.value = false
  form.dispose()
})
</script>

<template>
  <div class="login" data-auth="login-page">
    <div class="login__backdrop" aria-hidden="true">
      <svg class="login__prism" viewBox="0 0 1600 1000" preserveAspectRatio="xMidYMid slice" fill="none" aria-hidden="true" focusable="false">
        <rect width="1600" height="1000" fill="var(--yfn-login-prism-1)" />
        <polygon points="240,0 1600,0 1600,1000 -180,1000" fill="var(--yfn-login-prism-2)" />
        <polygon points="520,0 1600,0 1600,1000 100,1000" fill="var(--yfn-login-prism-3)" />
        <polygon points="790,0 1600,0 1600,1000 370,1000" fill="var(--yfn-login-prism-4)" />
        <polygon points="1040,0 1600,0 1600,1000 620,1000" fill="var(--yfn-login-prism-5)" />
        <polygon points="1260,0 1600,0 1600,1000 840,1000" fill="var(--yfn-login-prism-6)" />
        <polygon points="1450,0 1600,0 1600,1000 1030,1000" fill="var(--yfn-login-prism-7)" />
        <line x1="240" y1="0" x2="-180" y2="1000" stroke="var(--yfn-login-prism-seam)" stroke-width="1" />
        <line x1="520" y1="0" x2="100" y2="1000" stroke="var(--yfn-login-prism-edge)" stroke-width="1" />
        <line x1="790" y1="0" x2="370" y2="1000" stroke="var(--yfn-login-prism-rib)" stroke-width="4" />
        <line x1="796" y1="0" x2="376" y2="1000" stroke="var(--yfn-login-prism-edge)" stroke-width="1" />
        <line x1="1040" y1="0" x2="620" y2="1000" stroke="var(--yfn-login-prism-edge)" stroke-width="1" />
        <line x1="1260" y1="0" x2="840" y2="1000" stroke="var(--yfn-login-prism-seam)" stroke-width="1" />
        <line x1="0" y1="740" x2="1600" y2="740" stroke="var(--yfn-login-prism-seam)" stroke-width="1" />
      </svg>
    </div>

    <header class="login__utility">
      <div class="login__theme" role="group" :aria-label="t('shell.theme.switch')">
        <button
          v-for="opt in THEME_OPTIONS"
          :key="opt.mode"
          type="button"
          class="login__theme-btn"
          :data-theme-mode="opt.mode"
          :aria-pressed="theme.mode.value === opt.mode ? 'true' : 'false'"
          @click="theme.setMode(opt.mode)"
        >
          {{ t(opt.labelKey) }}
        </button>
      </div>
    </header>

    <div class="login__layout">
      <aside class="login__brand-pane">
        <div class="login__lockup">
          <span class="login__mark" aria-hidden="true">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" focusable="false">
              <rect x="3" y="3" width="8" height="8" rx="1.5" />
              <rect x="13" y="3" width="8" height="5" rx="1.5" />
              <rect x="13" y="11" width="8" height="10" rx="1.5" />
              <rect x="3" y="14" width="8" height="7" rx="1.5" />
            </svg>
          </span>
          <div class="login__brand-text">
            <p class="login__brand-name">{{ t('app.name') }}</p>
            <p class="login__brand-tagline">{{ t('auth.login.tagline') }}</p>
          </div>
        </div>
      </aside>

      <main class="login__pane">
        <section class="login__surface" aria-labelledby="login-heading">
          <header class="login__head">
            <h1 id="login-heading" class="login__title">{{ t('auth.login.heading') }}</h1>
          </header>

          <p v-if="mode === 'checking'" class="login__status" role="status" data-auth="checking">{{ t('auth.login.checking') }}</p>

          <div v-else-if="mode === 'checkFailed'" class="login__notice login__notice--danger" role="alert" data-auth="check-failed">
            <p class="login__notice-title">{{ t('auth.login.checkFailedTitle') }}</p>
            <p class="login__notice-body">{{ checkMessage }}</p>
            <button type="button" class="login__retry" data-auth="retry" :disabled="retrying" @click="retry">{{ t('auth.login.retry') }}</button>
          </div>

          <div v-else-if="mode === 'notConfigured'" class="login__notice login__notice--warning" role="alert" data-auth="not-configured">
            <p class="login__notice-title">{{ t('auth.login.notConfiguredTitle') }}</p>
            <p class="login__notice-body">{{ t('auth.login.notConfiguredBody') }}</p>
          </div>

          <form class="login__form" novalidate data-auth="login-form" @submit.prevent="onSubmit">
            <fieldset class="login__fieldset" :disabled="formDisabled">
              <legend class="yfn-sr-only">{{ t('auth.login.heading') }}</legend>
              <div class="login__field">
                <label class="login__label" for="login-username">{{ t('auth.login.username') }}</label>
                <div class="login__control">
                  <input
                    id="login-username"
                    ref="usernameInput"
                    v-model="username"
                    class="login__input"
                    data-auth="username"
                    name="username"
                    type="text"
                    autocomplete="username"
                    autocapitalize="none"
                    spellcheck="false"
                    maxlength="128"
                    :aria-invalid="usernameInvalid ? 'true' : undefined"
                    :aria-describedby="hasError ? 'login-error' : undefined"
                    @input="form.clearError"
                    @keydown.enter="onInputEnter"
                  />
                </div>
              </div>

              <div class="login__field">
                <label class="login__label" for="login-password">{{ t('auth.login.password') }}</label>
                <div class="login__control">
                  <input
                    id="login-password"
                    ref="passwordInput"
                    v-model="password"
                    class="login__input login__input--secret"
                    data-auth="password"
                    name="password"
                    :type="showPassword ? 'text' : 'password'"
                    :data-shown="showPassword ? 'true' : 'false'"
                    autocomplete="current-password"
                    autocapitalize="none"
                    spellcheck="false"
                    maxlength="256"
                    :aria-invalid="passwordInvalid ? 'true' : undefined"
                    :aria-describedby="hasError ? 'login-error' : undefined"
                    @input="form.clearError"
                    @keydown.enter="onInputEnter"
                  />
                  <button
                    type="button"
                    class="login__eye"
                    data-auth="toggle-password"
                    aria-controls="login-password"
                    :aria-pressed="showPassword ? 'true' : 'false'"
                    :aria-label="showPassword ? t('auth.login.hidePassword') : t('auth.login.showPassword')"
                    :title="showPassword ? t('auth.login.hidePassword') : t('auth.login.showPassword')"
                    @click="showPassword = !showPassword"
                  >
                    <svg v-if="showPassword" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">
                      <path d="M2 2l12 12M6.6 6.6a2 2 0 0 0 2.8 2.8M4.2 4.3C2.9 5.2 2 6.5 1.5 8c1.1 3 3.7 5 6.5 5 1.3 0 2.5-.4 3.6-1.1M7 3.1c.3 0 .7-.1 1-.1 2.8 0 5.4 2 6.5 5-.3.9-.8 1.7-1.4 2.4" />
                    </svg>
                    <svg v-else viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">
                      <path d="M1.5 8C2.6 5 5.2 3 8 3s5.4 2 6.5 5c-1.1 3-3.7 5-6.5 5S2.6 11 1.5 8z" />
                      <circle cx="8" cy="8" r="2" />
                    </svg>
                  </button>
                </div>
              </div>

              <p
                v-if="hasError"
                id="login-error"
                class="login__error"
                :class="{ 'login__error--throttled': retryLocked }"
                role="alert"
                data-auth="error"
              >
                <template v-if="retryCountdown">{{ retryPromptBefore }}<strong class="login__countdown" data-auth="retry-countdown">{{ retryCountdown }}</strong>{{ retryPromptAfter }}</template>
                <template v-else>{{ error }}</template>
              </p>

              <button
                type="submit"
                class="login__submit"
                :class="{ 'login__submit--throttled': retryLocked }"
                data-auth="submit"
                :disabled="submitDisabled"
                :aria-busy="pending ? 'true' : 'false'"
              >
                <span>{{ submitLabel }}</span>
                <span v-if="!submitDisabled" class="login__submit-arrow" aria-hidden="true">→</span>
              </button>
            </fieldset>
          </form>

          <footer class="login__foot">
            <p class="login__session">{{ t('auth.login.sessionNote') }}</p>
            <details class="login__reset">
              <summary class="login__reset-summary">
                <span>{{ resetSummary }}</span>
                <svg class="login__reset-chev" width="12" height="12" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">
                  <path d="M4 6l4 4 4-4" />
                </svg>
              </summary>
              <p class="login__reset-body">{{ t('auth.login.resetHint') }}</p>
            </details>
          </footer>
        </section>
      </main>
    </div>
  </div>
</template>

<style scoped>
.login {
  position: relative;
  min-height: 100vh;
  min-height: 100dvh;
  width: 100%;
  display: flex;
  flex-direction: column;
  background: var(--yfn-login-page);
  color: var(--yfn-login-fg-1);
  font-family: var(--yfn-font-sans);
  font-size: 14px;
  line-height: 1.5;
  overflow-x: hidden;
}

.login__backdrop {
  position: fixed;
  inset: 0;
  z-index: 0;
  pointer-events: none;
}

.login__prism {
  display: block;
  width: 100%;
  height: 100%;
}

.login__utility {
  position: relative;
  z-index: 20;
  display: flex;
  align-items: center;
  justify-content: flex-end;
  flex-wrap: wrap;
  gap: 8px 12px;
  padding: 14px 24px;
  width: 100%;
}

.login__theme {
  display: inline-flex;
  align-items: center;
  gap: 2px;
  padding: 2px;
  border-radius: 5px;
  background: var(--yfn-login-ctrl-bg);
  border: 1px solid var(--yfn-login-ctrl-border);
  backdrop-filter: blur(8px);
}

.login__theme-btn {
  border: 0;
  background: transparent;
  color: var(--yfn-login-fg-3);
  font: inherit;
  font-size: 12px;
  line-height: 1;
  padding: 5px 9px;
  border-radius: 3px;
  cursor: pointer;
  white-space: nowrap;
  transition: background-color 120ms ease, color 120ms ease;
}

.login__theme-btn:hover {
  color: var(--yfn-login-fg-1);
  background: var(--yfn-login-blue-soft);
}

.login__theme-btn[aria-pressed='true'] {
  background: var(--yfn-login-ctrl-active-bg);
  color: var(--yfn-login-ctrl-active-fg);
  font-weight: 600;
}

.login__theme-btn:focus-visible {
  outline: 2px solid var(--yfn-login-focus-ring);
  outline-offset: 2px;
}

.login__layout {
  position: relative;
  z-index: 5;
  flex: 1;
  width: 100%;
  max-width: 1120px;
  margin: 0 auto;
  padding: 16px 36px 60px;
  display: grid;
  grid-template-columns: minmax(0, 1fr) 396px;
  align-items: center;
  gap: 48px;
}

.login__brand-pane {
  align-self: center;
  padding: 12px 0;
  min-width: 0;
}

.login__lockup {
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  gap: 18px;
}

.login__mark {
  width: 46px;
  height: 46px;
  border-radius: 2px;
  background: var(--yfn-login-blue);
  color: var(--yfn-login-on-blue);
  box-shadow: 6px 6px 0 var(--yfn-login-blue-soft-hi);
  display: inline-flex;
  align-items: center;
  justify-content: center;
  flex: none;
}

.login__mark svg {
  width: 25px;
  height: 25px;
}

.login__brand-text {
  min-width: 0;
}

.login__brand-name {
  margin: 0;
  font-size: 38px;
  font-weight: 700;
  letter-spacing: 0.06em;
  line-height: 1.15;
  color: var(--yfn-login-fg-1);
}

.login__brand-tagline {
  position: relative;
  margin: 14px 0 0;
  padding-top: 14px;
  font-size: 15px;
  color: var(--yfn-login-fg-2);
}

.login__brand-tagline::before {
  content: '';
  position: absolute;
  top: 0;
  left: 0;
  width: 44px;
  height: 2px;
  background: var(--yfn-login-blue);
}

.login__pane {
  min-width: 0;
}

.login__surface {
  background: var(--yfn-login-card);
  border: 1px solid var(--yfn-login-line-2);
  border-left: 4px solid var(--yfn-login-blue);
  border-radius: 2px;
  padding: 32px 32px 28px;
  box-shadow: var(--yfn-login-card-shadow);
}

.login__head {
  margin-bottom: 22px;
}

.login__title {
  margin: 0;
  font-size: 23px;
  font-weight: 700;
  letter-spacing: -0.015em;
  line-height: 1.25;
  color: var(--yfn-login-fg-1);
}

.login__status {
  margin: 0 0 16px;
  padding: 9px 11px;
  border: 1px solid var(--yfn-login-blue-border);
  border-left: 3px solid var(--yfn-login-blue);
  border-radius: 2px;
  background: var(--yfn-login-blue-soft);
  font-size: 12.5px;
  color: var(--yfn-login-fg-2);
}

.login__notice {
  margin: 0 0 16px;
  padding: 10px 12px;
  border: 1px solid;
  border-left-width: 3px;
  border-radius: 2px;
  font-size: 12.5px;
}

.login__notice--danger {
  border-color: var(--yfn-login-danger-border);
  border-left-color: var(--yfn-login-danger);
  background: var(--yfn-login-danger-bg);
  color: var(--yfn-login-danger-fg);
}

.login__notice--warning {
  border-color: var(--yfn-login-warn-border);
  border-left-color: var(--yfn-login-warn);
  background: var(--yfn-login-warn-bg);
  color: var(--yfn-login-warn-fg);
}

.login__notice-title {
  margin: 0;
  font-weight: 600;
}

.login__notice-body {
  margin: 4px 0 0;
  font-size: 12px;
  color: var(--yfn-login-fg-2);
  line-height: 1.45;
}

.login__retry {
  margin-top: 8px;
  height: 28px;
  padding: 0 12px;
  border: 1px solid var(--yfn-login-line-2);
  border-radius: 2px;
  background: var(--yfn-login-card);
  color: var(--yfn-login-fg-1);
  font: inherit;
  font-size: 12px;
  font-weight: 600;
  cursor: pointer;
  transition: background-color 120ms ease, border-color 120ms ease, color 120ms ease;
}

.login__retry:hover:not(:disabled) {
  border-color: var(--yfn-login-blue);
  background: var(--yfn-login-blue-soft);
  color: var(--yfn-login-blue-text);
}

.login__retry:focus-visible {
  outline: 2px solid var(--yfn-login-focus-ring);
  outline-offset: 2px;
}

.login__retry:disabled {
  cursor: progress;
  color: var(--yfn-login-fg-disabled);
}

.login__fieldset {
  display: flex;
  flex-direction: column;
  gap: 16px;
  min-width: 0;
  margin: 0;
  padding: 0;
  border: 0;
}

.login__fieldset:disabled {
  opacity: 0.58;
}

.login__field {
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.login__label {
  font-size: 12px;
  font-weight: 600;
  color: var(--yfn-login-fg-2);
  letter-spacing: 0.02em;
}

.login__control {
  position: relative;
  display: flex;
  align-items: center;
}

.login__input {
  width: 100%;
  height: 42px;
  padding: 0 12px;
  border-radius: 2px;
  border: 1px solid var(--yfn-login-line-2);
  background: var(--yfn-login-input);
  color: var(--yfn-login-fg-1);
  font: inherit;
  font-size: 14px;
  transition: border-color 120ms ease, box-shadow 120ms ease;
}

.login__input:hover:not(:disabled) {
  border-color: var(--yfn-login-line-3);
}

.login__input:focus {
  outline: none;
  border-color: var(--yfn-login-blue);
  box-shadow: 0 0 0 3px var(--yfn-login-blue-soft);
}

.login__input[aria-invalid='true'] {
  border-color: var(--yfn-login-danger);
}

.login__input[aria-invalid='true']:focus {
  border-color: var(--yfn-login-danger);
  box-shadow: 0 0 0 3px var(--yfn-login-danger-bg);
}

.login__input:disabled {
  background: var(--yfn-login-disabled-bg);
  border-color: var(--yfn-login-disabled-border);
  color: var(--yfn-login-fg-disabled);
  cursor: not-allowed;
}

.login__input--secret {
  padding-right: 40px;
  font-family: var(--yfn-font-mono);
  font-size: 13px;
  letter-spacing: 0.04em;
}

.login__input--secret[data-shown='true'] {
  font-family: var(--yfn-font-sans);
  font-size: 14px;
  letter-spacing: 0.01em;
  color: var(--yfn-login-blue-text);
}

.login__eye {
  position: absolute;
  right: 5px;
  top: 50%;
  transform: translateY(-50%);
  width: 30px;
  height: 30px;
  border: 0;
  border-radius: 2px;
  background: transparent;
  color: var(--yfn-login-fg-3);
  display: inline-flex;
  align-items: center;
  justify-content: center;
  cursor: pointer;
  transition: background-color 120ms ease, color 120ms ease;
}

.login__eye:hover:not(:disabled) {
  color: var(--yfn-login-fg-1);
  background: var(--yfn-login-blue-soft);
}

.login__eye:focus-visible {
  outline: 2px solid var(--yfn-login-focus-ring);
  outline-offset: 1px;
}

.login__eye:disabled {
  cursor: not-allowed;
  color: var(--yfn-login-fg-disabled);
}

.login__eye svg {
  width: 16px;
  height: 16px;
}

.login__error {
  margin: -2px 0 0;
  padding: 8px 10px;
  border: 1px solid var(--yfn-login-danger-border);
  border-left: 3px solid var(--yfn-login-danger);
  border-radius: 2px;
  background: var(--yfn-login-danger-bg);
  color: var(--yfn-login-danger-fg);
  font-size: 12.5px;
  line-height: 1.45;
}

.login__error--throttled {
  padding: 10px 12px;
  border-color: var(--yfn-login-danger);
  border-left-width: 4px;
  font-size: 13px;
  font-weight: 600;
}

.login__countdown {
  font-family: var(--yfn-font-mono);
  font-size: 15px;
  font-weight: 700;
  font-variant-numeric: tabular-nums;
  letter-spacing: 0.04em;
  color: var(--yfn-login-danger);
}

.login__submit {
  margin-top: 4px;
  height: 42px;
  width: 100%;
  border: 1px solid var(--yfn-login-blue-deep);
  border-radius: 2px;
  background: var(--yfn-login-blue);
  color: var(--yfn-login-on-blue);
  font: inherit;
  font-size: 14px;
  font-weight: 600;
  letter-spacing: 0.04em;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 8px;
  cursor: pointer;
  transition: background-color 120ms ease, border-color 120ms ease;
}

.login__submit:hover:not(:disabled) {
  background: var(--yfn-login-blue-hover);
  border-color: var(--yfn-login-blue-hover);
}

.login__submit-arrow {
  transition: transform 140ms ease;
}

.login__submit:hover:not(:disabled) .login__submit-arrow {
  transform: translateX(2px);
}

.login__submit:focus-visible {
  outline: 2px solid var(--yfn-login-focus-ring);
  outline-offset: 2px;
}

.login__submit:disabled {
  cursor: not-allowed;
  background: var(--yfn-login-disabled-bg);
  border-color: var(--yfn-login-disabled-border);
  color: var(--yfn-login-fg-disabled);
}

.login__submit[aria-busy='true'] {
  cursor: progress;
}

.login__submit--throttled {
  font-variant-numeric: tabular-nums;
}

.login__foot {
  margin-top: 20px;
  padding-top: 15px;
  border-top: 1px solid var(--yfn-login-line-1);
  display: flex;
  flex-direction: column;
  gap: 8px;
  font-size: 12px;
  color: var(--yfn-login-fg-3);
}

.login__session {
  margin: 0;
  line-height: 1.45;
}

.login__reset {
  margin: 0;
}

.login__reset-summary {
  list-style: none;
  display: inline-flex;
  align-items: center;
  gap: 5px;
  color: var(--yfn-login-blue-text);
  font-weight: 500;
  cursor: pointer;
  user-select: none;
  padding: 2px 0;
  border-radius: 2px;
}

.login__reset-summary::-webkit-details-marker {
  display: none;
}

.login__reset-summary:focus-visible {
  outline: 2px solid var(--yfn-login-focus-ring);
  outline-offset: 2px;
}

.login__reset-chev {
  transition: transform 140ms ease;
}

.login__reset[open] .login__reset-chev {
  transform: rotate(180deg);
}

.login__reset-body {
  margin: 6px 0 0;
  padding: 8px 10px;
  border-radius: 2px;
  background: var(--yfn-login-subtle);
  border-left: 2px solid var(--yfn-login-blue);
  color: var(--yfn-login-fg-2);
  line-height: 1.5;
}

@media (max-height: 740px) {
  .login__utility {
    padding-top: 10px;
    padding-bottom: 10px;
  }
  .login__surface {
    padding: 24px 26px 22px;
  }
  .login__head {
    margin-bottom: 16px;
  }
  .login__fieldset {
    gap: 12px;
  }
  .login__foot {
    margin-top: 14px;
    padding-top: 12px;
  }
}

@media (max-width: 860px) {
  .login__layout {
    grid-template-columns: minmax(0, 1fr);
    max-width: 440px;
    gap: 22px;
    padding: 12px 18px 64px;
    align-content: center;
  }
  .login__lockup {
    flex-direction: row;
    align-items: center;
    gap: 13px;
  }
  .login__mark {
    width: 38px;
    height: 38px;
  }
  .login__mark svg {
    width: 21px;
    height: 21px;
  }
  .login__brand-name {
    font-size: 24px;
  }
  .login__brand-tagline {
    margin-top: 4px;
    padding-top: 0;
    font-size: 13px;
  }
  .login__brand-tagline::before {
    display: none;
  }
  .login__surface {
    padding: 24px 20px 22px;
  }
}

@media (max-width: 380px) {
  .login__utility {
    padding-left: 12px;
    padding-right: 12px;
    gap: 6px 8px;
  }
  .login__theme-btn {
    padding: 5px 7px;
    font-size: 11px;
  }
  .login__surface {
    padding: 20px 14px 18px;
  }
}
</style>
