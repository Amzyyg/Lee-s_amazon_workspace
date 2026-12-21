<template>
  <div v-if="booting" class="login-stage">
    <div class="card" style="padding: 24px 36px; color: var(--navy); font-weight: 600;">
      正在检查登录状态...
    </div>
  </div>

  <LoginView v-else-if="!session.access" @logged-in="handleLoggedIn" />

  <div v-else>
    <header class="topbar">
      <div class="brand-area">
        <div class="brand-mark">HZ</div>
        <div class="brand-title">Hozelock 采购订单生成器</div>
      </div>

      <nav class="nav-tabs" aria-label="主导航">
        <button
          type="button"
          class="nav-btn"
          :class="{ active: activeTab === 'generator' }"
          @click="activeTab = 'generator'"
        >
          生成器
        </button>
        <button
          type="button"
          class="nav-btn"
          :class="{ active: activeTab === 'orders' }"
          @click="activeTab = 'orders'"
        >
          订单记录
        </button>
        <button
          type="button"
          class="nav-btn"
          :class="{ active: activeTab === 'prices' }"
          @click="activeTab = 'prices'"
        >
          价格表
          <span class="nav-lock-dot">{{ session.admin ? '已解锁' : '已锁定' }}</span>
        </button>
        <button
          type="button"
          class="nav-btn"
          :class="{ active: activeTab === 'flowchart' }"
          @click="activeTab = 'flowchart'"
        >
          流程图
        </button>
      </nav>

      <div class="topbar-right">
        <button type="button" class="btn-logout" @click="handleLogout">退出登录</button>
      </div>
    </header>

    <main class="page-wrap" :class="{ 'page-wrap--flow': activeTab === 'flowchart' }">
      <GeneratorView v-if="activeTab === 'generator'" :notify="notify" />

      <OrdersView
        v-else-if="activeTab === 'orders'"
        :session="session"
        :notify="notify"
        @update-session="applySession"
      />

      <PriceTableView
        v-else-if="activeTab === 'prices'"
        :session="session"
        :notify="notify"
        @update-session="applySession"
      />

      <iframe
        v-else
        src="/api/flowchart"
        title="欧洲站点 HZ 采购及出货全流程图"
        class="flowchart-frame"
      />
    </main>
  </div>

  <div class="toast-stack" aria-live="polite">
    <div v-for="t in toasts" :key="t.id" class="toast" :class="t.type">
      {{ t.msg }}
    </div>
  </div>
</template>

<script setup>
import { onMounted, reactive, ref } from 'vue'
import { api, setForbiddenHandler, setUnauthorizedHandler } from './api.js'
import LoginView from './components/LoginView.vue'
import GeneratorView from './components/GeneratorView.vue'
import OrdersView from './components/OrdersView.vue'
import PriceTableView from './components/PriceTableView.vue'

const booting = ref(true)
const activeTab = ref('generator')
const session = reactive({ access: false, admin: false, admin_until: null })
const toasts = ref([])
let toastSeq = 0

function notify(msg, type = '') {
  const id = ++toastSeq
  toasts.value.push({ id, msg, type })
  setTimeout(() => {
    toasts.value = toasts.value.filter((t) => t.id !== id)
  }, 3600)
}

function applySession(data) {
  session.access = Boolean(data && data.access)
  session.admin = Boolean(data && data.admin)
  session.admin_until = data ? data.admin_until : null
}

function handleLoggedIn(data) {
  applySession(data)
  activeTab.value = 'generator'
  notify('登录成功')
}

async function handleLogout() {
  try {
    await api.logout()
  } catch (err) {
    notify(err.detail || '退出登录失败', 'danger')
  }
  applySession({ access: false, admin: false, admin_until: null })
}

setUnauthorizedHandler((detail) => {
  applySession({ access: false, admin: false, admin_until: null })
  notify(detail || '登录已失效，请重新登录', 'warn')
})

setForbiddenHandler((detail) => {
  session.admin = false
  session.admin_until = null
  notify(detail || '管理员权限已过期，请重新解锁', 'warn')
})

onMounted(async () => {
  try {
    const data = await api.getSession()
    applySession(data)
  } catch (err) {
    notify(err.detail || '获取会话状态失败', 'danger')
  } finally {
    booting.value = false
  }
})
</script>
