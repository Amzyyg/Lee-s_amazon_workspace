<template>
  <div class="login-stage">
    <div class="login-card">
      <div class="login-head">
        <h1>Hozelock 采购订单生成器</h1>
        <p>请输入访问密码以进入采购订单生成与历史记录系统</p>
      </div>
      <form class="login-body" @submit.prevent="onSubmit">
        <label class="field-label" for="accessPwdInput">访问密码</label>
        <input
          id="accessPwdInput"
          v-model="password"
          class="input"
          type="password"
          placeholder="请输入访问密码"
          autocomplete="current-password"
          :disabled="submitting"
        />
        <div v-if="errorMsg" class="err-tag" style="margin-top: 10px; display: block;">
          {{ errorMsg }}
        </div>
        <button type="submit" class="btn btn-primary" :disabled="submitting">
          {{ submitting ? '验证中...' : '进入系统' }}
        </button>
      </form>
    </div>
  </div>
</template>

<script setup>
import { ref } from 'vue'
import { api } from '../api.js'

const emit = defineEmits(['logged-in'])

const password = ref('')
const errorMsg = ref('')
const submitting = ref(false)

async function onSubmit() {
  if (!password.value) {
    errorMsg.value = '请输入访问密码'
    return
  }
  errorMsg.value = ''
  submitting.value = true
  try {
    const session = await api.login(password.value)
    password.value = ''
    emit('logged-in', session)
  } catch (err) {
    errorMsg.value = err.detail || '登录失败'
  } finally {
    submitting.value = false
  }
}
</script>
