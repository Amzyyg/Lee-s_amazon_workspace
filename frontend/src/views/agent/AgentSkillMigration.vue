<script setup lang="ts">
// Compatibility entrance (Skill-centric API §1): legacy TEXT Skills stay readable and selectable here, but are not the daily Skill type.
// Conversion is explicit, per exact text version, into a schema 2 package draft (entry + sops/legacy.md with the original text). Old
// records, versions and history are never deleted; `confirmed` only marks the old record converted so it leaves new auto-discovery.
import { computed, onBeforeUnmount, ref, shallowRef } from 'vue'
import { convertTextSkill } from '../../api/agentAssets'
import type { LibraryEntry } from '../../types/agent'
import type { SkillDraft } from '../../types/agentAssets'
import type { AgentLibraryState } from './useAgentLibrary'
import { SKILL_ID } from './agentSkillPackage'
import { assetError } from './agentAssetUi'
import AgentFormField from './AgentFormField.vue'
import AgentNextIcon from './AgentNextIcon.vue'
const props = defineProps<{ state: AgentLibraryState; locked: boolean }>()
const emit = defineEmits<{ open: [id: string]; converted: [] }>()
const targetId = ref(''), packageId = ref(''), title = ref(''), markConverted = ref(false), busy = ref(false), error = ref(''), result = shallowRef<SkillDraft | null>(null)
const candidates = computed<LibraryEntry[]>(() => (props.state.list.value?.items ?? []).filter(item => item.status === 'active')) // the host converts exact ACTIVE versions only
const target = computed(() => candidates.value.find(item => item.id === targetId.value) ?? null)
const ready = computed(() => !props.locked && !busy.value && target.value !== null && SKILL_ID.test(packageId.value) && title.value.trim() !== '')
let controller: AbortController | null = null
function choose(item: LibraryEntry): void { targetId.value = item.id; title.value = item.title; packageId.value = ''; result.value = null; error.value = '' }
async function convert(): Promise<void> {
  const old = target.value; if (!old || !ready.value) return
  const c = new AbortController(); controller = c; busy.value = true; error.value = ''
  try {
    const value = await convertTextSkill({ id: packageId.value, title: title.value.trim(), textId: old.id, textVersion: old.version, ...(markConverted.value ? { confirmed: true as const } : {}) }, c.signal)
    if (!c.signal.aborted) { result.value = value; emit('converted') }
  } catch (e) { if (!c.signal.aborted) error.value = assetError(e) } finally { if (controller === c) { busy.value = false; controller = null } }
}
onBeforeUnmount(() => controller?.abort())
</script>
<template>
  <section class="card stack" data-agent="skill-migration" aria-label="旧资料与迁移">
    <div class="card-h"><AgentNextIcon name="history" class="sm"/><b>旧文字 Skill · 兼容与迁移</b><span class="tag r">兼容入口</span></div>
    <p class="fine">日常请使用 Skills 文件包。旧文字 Skill 在此保留查看与按消息附加的兼容能力；原文、版本与历史不会被删除。转换只针对选定的精确版本，生成新的文件包草稿（规范入口 + <code>sops/legacy.md</code> 原文），不会自动发布或启用。</p>
    <p v-if="!state.list.value" class="fine">先在下方列表中“加载”旧文字 Skill。</p>
    <div v-else-if="!candidates.length" class="empty">没有可转换的旧文字 Skill。</div>
    <template v-else>
      <div class="tbl-card table-scroll"><table class="tbl"><thead><tr><th>旧文字 Skill</th><th>版本 / 状态</th><th>转换记录</th><th><span class="sr-only">操作</span></th></tr></thead><tbody>
        <tr v-for="item in candidates" :key="item.id" :aria-selected="item.id===targetId"><td><b>{{ item.title }}</b><div class="fine mono">{{ item.id }}</div></td><td>v{{ item.version }} · {{ item.status==='active' ? '已启用' : '草稿' }}</td><td>{{ item.convertedTo ? `已转换为 ${item.convertedTo.id}${item.convertedTo.version ? ` @ r${item.convertedTo.version}` : ''}${item.convertedTo.state==='complete' ? '（已切换：不再被新任务自动发现）' : item.convertedTo.state==='pending' ? '（待切换：启用对应 Skill 包后旧项才停止自动发现）' : ''}` : '未记录转换' }}</td><td><button type="button" class="btn xs" :disabled="locked || busy" @click="choose(item)">选择</button></td></tr>
      </tbody></table></div>
      <form v-if="target" class="stack" data-agent="skill-migration-form" @submit.prevent="convert"><fieldset class="form-fields" :disabled="locked || busy">
        <p class="fine">将转换：<b>{{ target.title }}</b> @ v{{ target.version }}（{{ target.content.length.toLocaleString('en-US') }} 字符，原文完整放入 sops/legacy.md）</p>
        <div class="row2"><AgentFormField v-slot="{id}" label="新 Skill ID"><input :id="id" v-model="packageId" class="input" pattern="[a-z0-9][a-z0-9-]{0,79}" maxlength="80" required/></AgentFormField><AgentFormField v-slot="{id}" label="新 Skill 名称"><input :id="id" v-model="title" class="input" maxlength="100" required/></AgentFormField></div>
        <label class="check-row"><input v-model="markConverted" type="checkbox"/>记录待切换来源；对应包发布并启用后，旧文字 Skill 才退出新的使用入口（原文、版本与历史保留）</label>
        <div class="actions"><button type="submit" class="btn primary sm" data-agent="skill-migration-run" :disabled="!ready">创建转换草稿</button></div>
      </fieldset></form>
      <p v-if="error" class="error-text" role="alert">{{ error }}</p>
      <div v-if="result" class="banner info" role="status" data-agent="skill-migration-result"><span>已生成文件包草稿 <code>{{ result.id }}</code>（r{{ result.draftVersion }}，未发布、未启用）<template v-if="result.legacyOrigin">，来源 {{ result.legacyOrigin.id }} @ v{{ result.legacyOrigin.version }}</template>。</span><button type="button" class="btn xs" @click="emit('open', result.id)">在 Skills 中打开</button></div>
    </template>
  </section>
</template>
