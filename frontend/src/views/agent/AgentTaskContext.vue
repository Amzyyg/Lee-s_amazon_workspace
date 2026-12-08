<script setup lang="ts">
// Visible task context above the composer (Skill-centric API §2): current objective, the explicitly pinned Skill (kept for the whole
// task, clearable) and the trusted products used for knowledge matching. Products never widen data access; nothing loads on mount.
import { computed, onBeforeUnmount, ref } from 'vue'
import { t } from '../../i18n'
import type { BusinessOptions } from '../../types/agent'
import { currencyChoices, describeScope, shopKey } from './agentModel'
import { taskStatusText, TASK_PRODUCTS_MAX, type AgentTaskContextState } from './useAgentTaskContext'
import AgentAssetDialog from './AgentAssetDialog.vue'
import AgentFormField from './AgentFormField.vue'
import AgentNextIcon from './AgentNextIcon.vue'
const props = defineProps<{ state: AgentTaskContextState; scopeOptions: BusinessOptions | null }>()
const open = ref(false)
const s = props.state
const task = computed(() => s.task.value)
const options = computed(() => s.options.value ?? props.scopeOptions)
const skillLabel = computed(() => { const ref = task.value?.skillRef; if (!ref) return ''; const item = s.skills.value?.find(x => x.id === ref.id); return `${item?.title ?? ref.id} @ v${ref.version}` })
const formSkill = computed({ get: () => s.form.skillRef ? `${s.form.skillRef.id}@${s.form.skillRef.version}` : '', set: (value: string) => { const pin = task.value?.skillRef; if (pin && `${pin.id}@${pin.version}` === value) { s.form.skillRef = { ...pin }; return } const item = s.skills.value?.find(x => `${x.id}@${x.publishedVersion}` === value); s.form.skillRef = item && item.publishedVersion ? { id: item.id, version: item.publishedVersion } : null } })
const accessNote = computed(() => s.access.value === 'none' ? '普通会话：没有经营选项读取权限，任务不能添加产品；可在会话中先显式授权工作台数据或绑定 ASIN。' : s.access.value === 'asin' ? 'ASIN 会话：任务产品只能是该会话原绑定范围。' : s.access.value === 'workspace' ? '工作台会话：从原店铺选项选择精确站点并输入 ASIN；提交时由宿主按真实响应核对，不改变数据权限。' : '先开始或打开一个会话。')
const productText = (scope: import('../../types/agent').BusinessScope): string => describeScope(scope, options.value)
onBeforeUnmount(() => s.dispose())
</script>
<template>
  <div class="ctx-bar" data-agent="task-context">
    <template v-if="task === undefined"><span class="fine">任务上下文：未记录</span><button type="button" class="link-btn" :disabled="s.busy.value || s.access.value==='nosession'" @click="s.refresh()">读取</button></template>
    <template v-else-if="task === null || task.status==='closed'"><span class="fine">未建立调查任务（按消息自动选择 Skill）</span></template>
    <template v-else><span class="tag accent" :title="task.objective">任务：{{ task.objective.length > 36 ? task.objective.slice(0, 36) + '…' : task.objective }}</span><span class="fine">{{ taskStatusText(task.status) }}</span>
      <span v-if="task.skillRef" class="chip" data-agent="task-skill-pin"><span class="nm">当前指定：{{ skillLabel }}</span><button type="button" :aria-label="`清除指定 Skill ${skillLabel}`" :disabled="!s.writable.value" @click="open=true;s.form.skillRef=null"><AgentNextIcon name="x" class="sm"/></button></span>
      <span v-if="task.products.length" class="tag" :title="task.products.map(item=>describeScope(item,options)).join('；')">产品 {{ task.products.length }}</span></template>
    <button type="button" class="btn xs" data-agent="task-context-open" :disabled="s.access.value==='nosession'" @click="open=true">{{ task && task.status!=='closed' ? '管理任务' : '开始任务' }}</button>
  </div>
  <AgentAssetDialog :open="open" title="调查任务" wide :busy="s.busy.value" @close="open=false">
    <div class="stack" data-agent="task-context-form">
      <p class="fine">任务围绕一个调查目标延续；明确指定的 Skill 在整个任务内保持并可见；产品只用于匹配适用的知识资料，不改变数据权限或业务工具范围。更新指定 Skill 或产品时，宿主会结束旧任务并开始一个可见的新任务（目标延续）。</p>
      <p v-if="s.error.value" class="error-text" role="alert">{{ s.error.value }}<button v-if="s.conflict.value" type="button" class="link-btn" @click="s.refresh()">重新读取</button></p><p v-if="s.notice.value" class="notice-text" role="status">{{ s.notice.value }}</p>
      <div v-if="task && task.status!=='closed'" class="kv"><span>当前任务</span><b class="mono">#{{ task.id.slice(0, 8) }} · {{ taskStatusText(task.status) }} · {{ task.updatedAt }}</b></div>
      <AgentFormField v-slot="{id}" label="调查目标"><textarea :id="id" v-model="s.form.objective" class="textarea" rows="2" maxlength="2000" :disabled="s.busy.value"/></AgentFormField>
      <div class="field"><span class="lb">指定 Skill（可选，任务内保持）</span><div class="actions"><select v-model="formSkill" class="select" aria-label="指定 Skill" :disabled="s.busy.value || !s.skills.value"><option value="">不指定（按任务自动选择已启用 Skill）</option><option v-if="s.form.skillRef && !s.skills.value?.some(x=>x.id===s.form.skillRef?.id && x.publishedVersion===s.form.skillRef?.version)" :value="`${s.form.skillRef.id}@${s.form.skillRef.version}`">{{ s.form.skillRef.id }} @ v{{ s.form.skillRef.version }}</option><option v-for="item in s.skills.value ?? []" :key="item.id" :value="`${item.id}@${item.publishedVersion}`">{{ item.title }} @ v{{ item.publishedVersion }}</option></select><button type="button" class="btn sm" :disabled="s.busy.value" @click="s.loadSkills()">{{ s.skills.value ? '刷新' : '加载可指定的 Skill' }}</button></div><span class="hint">只列已启用、已发布且可运行的 Skill；不会因此启用停用项或扩大权限；配置型角色的白名单仍由宿主检查。</span></div>
      <section class="field" data-agent="task-products"><span class="lb">任务产品（最多 {{ TASK_PRODUCTS_MAX }} 个，用于知识匹配）</span><p class="fine">{{ accessNote }}</p>
        <ul v-if="s.form.products.length" class="issue-list"><li v-for="(item,index) in s.form.products" :key="index">{{ productText(item) }} <button v-if="s.access.value==='workspace'" type="button" class="link-btn" :disabled="s.busy.value" @click="s.removeProduct(index)">移除</button></li></ul><p v-else class="fine">未选择产品。</p>
        <div v-if="s.access.value==='asin'" class="actions"><button type="button" class="btn sm" :disabled="s.busy.value" @click="s.useBoundScope()">使用会话绑定范围</button><button v-if="s.form.products.length" type="button" class="btn sm" :disabled="s.busy.value" @click="s.form.products=[]">不使用产品</button></div>
        <template v-else-if="s.access.value==='workspace'"><button v-if="!s.options.value" type="button" class="btn sm" :disabled="s.busy.value" @click="s.loadOptions()">加载店铺选项</button>
          <div v-else class="row2"><AgentFormField v-slot="{id}" :label="t('agent.scope.field.shop')"><select :id="id" v-model="s.productDraft.shopKey" class="select"><option value="">{{ t('agent.scope.field.shopPlaceholder') }}</option><option v-for="shop in s.options.value.shops" :key="shopKey(shop)" :value="shopKey(shop)">{{ shop.label }}</option></select></AgentFormField><AgentFormField v-slot="{id}" :label="t('agent.scope.field.asin')"><input :id="id" v-model="s.productDraft.asin" class="input" maxlength="10" autocomplete="off" spellcheck="false" @blur="s.productDraft.asin=s.productDraft.asin.trim().toUpperCase()"/></AgentFormField><AgentFormField v-slot="{id}" :label="t('agent.scope.field.endDate')"><input :id="id" v-model="s.productDraft.endDate" class="input" type="date" :max="s.options.value.defaultEndDate"/></AgentFormField><AgentFormField v-slot="{id}" :label="t('agent.scope.field.currency')"><select :id="id" v-model="s.productDraft.currency" class="select"><option v-for="currency in currencyChoices(s.options.value)" :key="currency" :value="currency">{{ currency==='original' ? t('agent.scope.currencyOriginal') : currency }}</option></select></AgentFormField><div class="actions"><button type="button" class="btn sm" :disabled="s.busy.value || s.form.products.length>=TASK_PRODUCTS_MAX" @click="s.addProduct()">添加产品</button></div></div>
          <ul v-if="s.productIssues.value.length" class="error-text" role="alert"><li v-for="(issue,index) in s.productIssues.value" :key="index">{{ issue }}</li></ul></template>
      </section>
      <label class="check-row"><input v-model="s.confirmed.value" type="checkbox" :disabled="s.busy.value"/>我确认本次任务操作（会话空闲时提交；产品由宿主核对，失败不提交）</label>
    </div>
    <template #footer><button type="button" class="btn" @click="open=false">关闭</button><span class="spacer"/><button v-if="task && task.status!=='closed'" type="button" class="btn danger" data-agent="task-close" :disabled="!s.writable.value || !s.confirmed.value" @click="s.close()">结束任务</button><button v-if="task && task.status!=='closed'" type="button" class="btn" data-agent="task-update" :disabled="!s.writable.value || !s.confirmed.value" @click="s.update()">更新当前任务</button><button type="button" class="btn primary" data-agent="task-start" :disabled="!s.writable.value || !s.confirmed.value" @click="s.start()">开始新任务</button></template>
  </AgentAssetDialog>
</template>
