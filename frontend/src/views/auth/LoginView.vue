<script setup lang="ts">
// Full-screen single-admin login (route meta `public`), rendered before and outside AppShell and the Agent workspace.
// States: checking the session -> check failed (fail closed + retry) -> not configured (form disabled, local init notice)
// -> form (pending / error). Decoration is local CSS + inline SVG only; nothing is fetched besides /api/auth.
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { t } from '../../i18n'
import { targetAfterLogin } from '../../auth/guard'
import { checkFailureKey, useLoginForm } from '../../auth/loginForm'
import { authState, isAuthenticated, refreshSession } from '../../auth/session'

const route = useRoute()
const router = useRouter()

function leave(): void {
  void router.replace(targetAfterLogin(router, route.query.redirect))
}

const form = useLoginForm(leave)
const { username, password, pending, emptyField, errorKey } = form
const showPassword = ref(false)
const usernameInput = ref<HTMLInputElement | null>(null)
const passwordInput = ref<HTMLInputElement | null>(null)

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
const usernameInvalid = computed(() => emptyField.value === 'username')
const passwordInvalid = computed(() => emptyField.value === 'password' || form.failure.value === 'invalidCredentials')

function focusField(field: 'username' | 'password'): void {
  void nextTick(() => (field === 'password' ? passwordInput.value : usernameInput.value)?.focus())
}

async function onSubmit(): Promise<void> {
  await form.submit()
  if (form.failure.value === 'empty') focusField(emptyField.value === 'password' ? 'password' : 'username')
  else if (form.failure.value === 'invalidCredentials') focusField('password')
}

async function retry(): Promise<void> {
  try {
    await refreshSession()
  } catch {
    return // the failure stays visible with the retry button
  }
  if (isAuthenticated()) leave()
}

watch(mode, (now) => {
  if (now === 'form') focusField(username.value === '' ? 'username' : 'password')
})
onMounted(() => {
  if (mode.value === 'form') focusField('username')
})
onBeforeUnmount(() => form.dispose())
</script>

<template>
  <div class="login" data-auth="login-page">
    <aside class="login__aside">
      <svg class="login__art" viewBox="0 0 480 640" preserveAspectRatio="xMidYMid slice" fill="none" aria-hidden="true" focusable="false">
        <g class="login__art-grid" stroke="currentColor" stroke-width="1">
          <path d="M0 96H480M0 192H480M0 288H480M0 384H480M0 480H480M0 576H480M96 0V640M192 0V640M288 0V640M384 0V640" />
        </g>
        <g class="login__art-bars" fill="currentColor">
          <rect x="64" y="424" width="24" height="136" rx="2" />
          <rect x="112" y="384" width="24" height="176" rx="2" />
          <rect x="160" y="440" width="24" height="120" rx="2" />
          <rect x="208" y="344" width="24" height="216" rx="2" />
          <rect x="256" y="304" width="24" height="256" rx="2" />
          <rect x="304" y="360" width="24" height="200" rx="2" />
          <rect x="352" y="264" width="24" height="296" rx="2" />
        </g>
        <path class="login__art-line" d="M64 336 L124 304 L184 320 L244 252 L304 270 L364 198 L420 172" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" />
        <g class="login__art-line" fill="currentColor">
          <circle cx="244" cy="252" r="3.5" />
          <circle cx="364" cy="198" r="3.5" />
          <circle cx="420" cy="172" r="3.5" />
        </g>
      </svg>
      <div class="login__brandblock">
        <span class="login__mark" aria-hidden="true">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 19V11M10 19V5M16 19v-6M20 19H3" /></svg>
        </span>
        <p class="login__brand">{{ t('app.name') }}</p>
        <p class="login__tagline">{{ t('auth.login.tagline') }}</p>
      </div>
    </aside>

    <main class="login__main">
      <section class="login__card" aria-labelledby="login-heading">
        <header class="login__head">
          <p class="login__brand login__brand--compact">{{ t('app.name') }}</p>
          <h1 id="login-heading" class="login__title">{{ t('auth.login.heading') }}</h1>
          <p class="login__subtitle">{{ t('auth.login.tagline') }}</p>
        </header>

        <div class="login__body">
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
                  :aria-describedby="error ? 'login-error' : undefined"
                  @input="form.clearError"
                />
              </div>
              <div class="login__field">
                <label class="login__label" for="login-password">{{ t('auth.login.password') }}</label>
                <div class="login__secret">
                  <input
                    id="login-password"
                    ref="passwordInput"
                    v-model="password"
                    class="login__input login__input--secret"
                    data-auth="password"
                    name="password"
                    :type="showPassword ? 'text' : 'password'"
                    autocomplete="current-password"
                    autocapitalize="none"
                    spellcheck="false"
                    maxlength="256"
                    :aria-invalid="passwordInvalid ? 'true' : undefined"
                    :aria-describedby="error ? 'login-error' : undefined"
                    @input="form.clearError"
                  />
                  <button
                    type="button"
                    class="login__reveal"
                    data-auth="toggle-password"
                    aria-controls="login-password"
                    :aria-pressed="showPassword ? 'true' : 'false'"
                    :aria-label="showPassword ? t('auth.login.hidePassword') : t('auth.login.showPassword')"
                    :title="showPassword ? t('auth.login.hidePassword') : t('auth.login.showPassword')"
                    @click="showPassword = !showPassword"
                  >
                    <svg v-if="showPassword" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M2 2l12 12M6.6 6.6a2 2 0 0 0 2.8 2.8M4.2 4.3C2.9 5.2 2 6.5 1.5 8c1.1 3 3.7 5 6.5 5 1.3 0 2.5-.4 3.6-1.1M7 3.1c.3 0 .7-.1 1-.1 2.8 0 5.4 2 6.5 5-.3.9-.8 1.7-1.4 2.4" /></svg>
                    <svg v-else viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M1.5 8C2.6 5 5.2 3 8 3s5.4 2 6.5 5c-1.1 3-3.7 5-6.5 5S2.6 11 1.5 8z" /><circle cx="8" cy="8" r="2" /></svg>
                  </button>
                </div>
              </div>
              <p v-if="error" id="login-error" class="login__error" role="alert" data-auth="error">{{ error }}</p>
              <button type="submit" class="login__submit" data-auth="submit" :disabled="pending" :aria-busy="pending ? 'true' : 'false'">
                {{ pending ? t('auth.login.submitting') : t('auth.login.submit') }}
              </button>
            </fieldset>
          </form>
        </div>

        <footer class="login__foot">
          <p>{{ t('auth.login.sessionNote') }}</p>
          <p>{{ t('auth.login.resetHint') }}</p>
        </footer>
      </section>
    </main>
  </div>
</template>

<style scoped>
.login {
  display: grid;
  grid-template-columns: minmax(300px, 40%) minmax(0, 1fr);
  min-height: 100vh;
  background: var(--yfn-surface-app);
  color: var(--yfn-text-body);
  font-family: var(--yfn-font-sans);
}

/* ---- Deep Midnight-Ink architectural rail ---- */
.login__aside {
  position: relative;
  display: flex;
  flex-direction: column;
  justify-content: flex-end;
  overflow: hidden;
  padding: 40px;
  background: var(--yfn-rail-bg-deep);
  border-right: 1px solid var(--yfn-rail-border);
  color: var(--yfn-rail-text);
}

.login__art {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
}

.login__art-grid {
  color: var(--yfn-rail-border);
  opacity: 0.65;
}

.login__art-bars {
  color: var(--yfn-rail-hover);
}

.login__art-line {
  color: var(--yfn-brand-500);
  opacity: 0.85;
}

.login__brandblock {
  position: relative;
  padding: 16px 18px;
  border: 1px solid var(--yfn-rail-border);
  border-radius: var(--yfn-radius-panel);
  background: var(--yfn-rail-bg);
}

.login__mark {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 34px;
  height: 34px;
  margin-bottom: 12px;
  border-radius: var(--yfn-radius-md);
  background: var(--yfn-brand-mark-bg);
  box-shadow: var(--yfn-brand-mark-shadow);
  color: var(--yfn-rail-active-text);
}

.login__mark svg {
  width: 18px;
  height: 18px;
}

.login__brand {
  margin: 0;
  font-size: var(--yfn-fs-xl);
  font-weight: var(--yfn-fw-semibold);
  color: var(--yfn-rail-strong);
  letter-spacing: var(--yfn-tracking-tight);
}

.login__tagline {
  margin: 5px 0 0;
  font-size: var(--yfn-fs-base);
  color: var(--yfn-rail-muted);
  line-height: 1.45;
}

/* ---- Compact precision sign-in panel ---- */
.login__main {
  display: flex;
  align-items: center;
  justify-content: center;
  min-width: 0;
  padding: 28px 20px;
}

.login__card {
  width: 100%;
  max-width: 380px;
  border: 1px solid var(--yfn-border);
  border-radius: var(--yfn-radius-panel);
  background: var(--yfn-surface-panel);
  box-shadow: var(--yfn-shadow-2);
  overflow: hidden;
}

.login__head {
  padding: 16px 22px 14px;
  background: var(--yfn-surface-head);
  border-bottom: 1px solid var(--yfn-border);
}

.login__brand--compact {
  display: none;
  margin-bottom: 8px;
  font-size: var(--yfn-fs-base);
  font-weight: var(--yfn-fw-semibold);
  color: var(--yfn-brand-600);
}

.login__title {
  display: flex;
  align-items: center;
  gap: 8px;
  margin: 0;
  font-size: var(--yfn-fs-xl);
  font-weight: var(--yfn-fw-semibold);
  color: var(--yfn-text-primary);
  line-height: 1.3;
}

.login__title::before {
  content: '';
  width: 3px;
  height: 15px;
  border-radius: var(--yfn-radius-sm);
  background: var(--yfn-brand-600);
  flex: none;
}

.login__subtitle {
  margin: 5px 0 0;
  font-size: var(--yfn-fs-sm);
  color: var(--yfn-text-muted);
}

.login__body {
  padding: 18px 22px;
}

.login__status {
  margin: 0 0 14px;
  padding: 7px 10px;
  border: 1px solid var(--yfn-border);
  border-left: 3px solid var(--yfn-brand-600);
  border-radius: var(--yfn-radius-md);
  background: var(--yfn-surface-subtle);
  font-size: var(--yfn-fs-base);
  color: var(--yfn-text-secondary);
}

.login__notice {
  margin: 0 0 14px;
  padding: 10px 12px;
  border: 1px solid;
  border-left-width: 3px;
  border-radius: var(--yfn-radius-md);
  font-size: var(--yfn-fs-base);
}

.login__notice--danger {
  border-color: var(--yfn-danger-border);
  border-left-color: var(--yfn-danger-600);
  background: var(--yfn-danger-50);
  color: var(--yfn-danger-600);
}

.login__notice--warning {
  border-color: var(--yfn-warning-border);
  border-left-color: var(--yfn-warning-600);
  background: var(--yfn-warning-50);
  color: var(--yfn-warning-600);
}

.login__notice-title {
  margin: 0;
  font-weight: var(--yfn-fw-semibold);
}

.login__notice-body {
  margin: 4px 0 0;
  font-size: var(--yfn-fs-sm);
  color: var(--yfn-text-body);
  line-height: 1.45;
}

.login__retry {
  margin-top: 8px;
  height: 27px;
  padding: 0 12px;
  border: 1px solid var(--yfn-border-strong);
  border-radius: var(--yfn-radius-md);
  background: var(--yfn-surface-panel);
  color: var(--yfn-text-primary);
  font: inherit;
  font-size: var(--yfn-fs-sm);
  font-weight: var(--yfn-fw-medium);
  cursor: pointer;
  transition: var(--yfn-transition-colors);
}

.login__retry:hover:not(:disabled) {
  border-color: var(--yfn-brand-500);
  background: var(--yfn-brand-50);
  color: var(--yfn-brand-700);
}

.login__retry:focus-visible {
  outline: none;
  box-shadow: var(--yfn-focus-ring);
}

.login__retry:disabled {
  cursor: progress;
  opacity: 0.6;
}

.login__fieldset {
  display: flex;
  flex-direction: column;
  gap: 14px;
  min-width: 0;
  margin: 0;
  padding: 0;
  border: 0;
}

.login__fieldset:disabled {
  opacity: 0.55;
}

.login__field {
  display: flex;
  flex-direction: column;
  gap: 5px;
}

.login__label {
  font-size: var(--yfn-fs-sm);
  font-weight: var(--yfn-fw-semibold);
  color: var(--yfn-text-secondary);
}

.login__input {
  width: 100%;
  height: 34px;
  padding: 0 10px;
  border: 1px solid var(--yfn-border-strong);
  border-radius: var(--yfn-radius-md);
  background: var(--yfn-surface-subtle);
  color: var(--yfn-text-primary);
  font: inherit;
  font-size: var(--yfn-fs-md);
  transition: var(--yfn-transition-colors);
}

.login__input:hover:not(:disabled) {
  border-color: var(--yfn-gray-400);
}

.login__input:focus {
  outline: none;
  background: var(--yfn-surface-panel);
  border-color: var(--yfn-brand-600);
  box-shadow: var(--yfn-brand-focus-glow);
}

.login__input[aria-invalid='true'] {
  border-color: var(--yfn-danger-600);
}

.login__input:disabled {
  background: var(--yfn-surface-sunken);
  cursor: not-allowed;
}

.login__secret {
  position: relative;
}

.login__input--secret {
  padding-right: 36px;
}

.login__reveal {
  position: absolute;
  top: 50%;
  right: 4px;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 26px;
  height: 26px;
  transform: translateY(-50%);
  border: 0;
  border-radius: var(--yfn-radius-sm);
  background: transparent;
  color: var(--yfn-text-muted);
  cursor: pointer;
  transition: var(--yfn-transition-colors);
}

.login__reveal svg {
  width: 15px;
  height: 15px;
}

.login__reveal:hover:not(:disabled) {
  background: var(--yfn-gray-75);
  color: var(--yfn-text-primary);
}

.login__reveal:focus-visible {
  outline: none;
  box-shadow: var(--yfn-focus-ring-inset);
}

.login__reveal:disabled {
  cursor: not-allowed;
}

.login__error {
  margin: -2px 0 0;
  padding: 7px 10px;
  border: 1px solid var(--yfn-danger-border);
  border-left: 3px solid var(--yfn-danger-600);
  border-radius: var(--yfn-radius-md);
  background: var(--yfn-danger-50);
  color: var(--yfn-danger-600);
  font-size: var(--yfn-fs-base);
}

.login__submit {
  height: 36px;
  margin-top: 2px;
  border: 1px solid var(--yfn-brand-700);
  border-radius: var(--yfn-radius-md);
  background: var(--yfn-brand-600);
  color: var(--yfn-text-inverse);
  font: inherit;
  font-size: var(--yfn-fs-md);
  font-weight: var(--yfn-fw-semibold);
  cursor: pointer;
  transition: var(--yfn-transition-colors);
}

.login__submit:hover:not(:disabled) {
  background: var(--yfn-brand-700);
}

.login__submit:focus-visible {
  outline: none;
  box-shadow: var(--yfn-focus-ring);
}

.login__submit:disabled {
  cursor: not-allowed;
  opacity: 0.7;
}

.login__submit[aria-busy='true'] {
  cursor: progress;
}

.login__foot {
  padding: 11px 22px;
  background: var(--yfn-surface-subtle);
  border-top: 1px solid var(--yfn-border-subtle);
  font-size: var(--yfn-fs-xs);
  color: var(--yfn-text-muted);
}

.login__foot p {
  margin: 0;
  line-height: 1.55;
}

.login__foot p + p {
  margin-top: 3px;
}

@media (max-width: 899px) {
  .login {
    grid-template-columns: minmax(0, 1fr);
  }

  .login__aside {
    display: none;
  }

  .login__brand--compact {
    display: block;
  }
}

@media (max-width: 479px) {
  .login__main {
    align-items: flex-start;
    padding: 20px 12px;
  }

  .login__card {
    box-shadow: var(--yfn-shadow-panel);
  }

  .login__head,
  .login__body,
  .login__foot {
    padding-left: 16px;
    padding-right: 16px;
  }
}
</style>
