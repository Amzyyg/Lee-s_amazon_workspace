<script setup lang="ts">
// A list of task-owned artifacts with their real version / status / source and explicit preview + authenticated download actions.
// Each attachment is kept 72 h from its own createdAt: the retention deadline is shown, and an expired one keeps its name / id /
// version for history but offers no preview or download (its body no longer exists).
import { ref } from 'vue'
import { workflowDownloadUrl } from '../../../api/agentWorkflow'
import type { WorkflowArtifact, WorkflowTask } from '../../../types/agentWorkflow'
import AgentNextIcon from '../AgentNextIcon.vue'
import { artifactSource, isArtifactExpired } from './workflowModel'
import { artifactStatusText, formatBytes, formatTime, stepTone, wt } from './workflowText'

const props = defineProps<{ task: WorkflowTask; artifacts: readonly WorkflowArtifact[]; activeId?: string | null; empty?: string; now?: number; allowDelete?: boolean; locked?: boolean }>()
const emit = defineEmits<{ preview: [id: string]; remove: [id: string] }>()
const deleting = ref<string | null>(null)
const expired = (item: WorkflowArtifact): boolean => isArtifactExpired(item, props.now ?? Date.now())
</script>

<template>
  <ul v-if="artifacts.length" class="wf-files" data-agent="workflow-artifacts">
    <li v-for="item in artifacts" :key="item.id" class="wf-file" :class="{ active: activeId===item.id, invalid: item.status==='invalid', expired: expired(item) }" :data-role="item.role" :data-expired="expired(item) ? 'true' : undefined">
      <AgentNextIcon name="file" class="sm"/>
      <div class="wf-file-main">
        <b :title="item.name">{{ item.name }}</b>
        <span class="fine">{{ item.role }} · v{{ item.version }} · {{ formatBytes(item.bytes) }} · {{ formatTime(item.createdAt) }}</span>
        <span class="fine">{{ artifactSource(task, item) }}</span>
        <span class="fine" data-agent="workflow-artifact-retention">{{ item.deletedAt ? `已手动删除 · ${formatTime(item.deletedAt)}` : expired(item) ? wt('artifactExpiredAt', { time: formatTime(item.expiredAt ?? item.expiresAt) }) : wt('artifactExpiresAt', { time: formatTime(item.expiresAt) }) }}</span>
      </div>
      <span class="tag" :class="stepTone(expired(item) ? 'expired' : item.status)">{{ item.deletedAt ? '已删除' : artifactStatusText(expired(item) ? 'expired' : item.status) }}</span>
      <span v-if="item.frozen" class="tag ok">{{ wt('artifactFrozen') }}</span>
      <button type="button" class="btn xs" :aria-pressed="activeId===item.id" data-agent="workflow-artifact-preview" :disabled="expired(item)" @click="emit('preview', item.id)">{{ wt('preview') }}</button>
      <span v-if="expired(item)" class="btn xs disabled" aria-disabled="true" data-agent="workflow-artifact-download-expired">{{ wt('download') }}</span>
      <a v-else class="btn xs" data-agent="workflow-artifact-download" :href="workflowDownloadUrl(task.id, item.id)" download rel="noopener">{{ wt('download') }}</a>
      <button v-if="allowDelete && !expired(item) && deleting!==item.id" type="button" class="btn xs danger" data-agent="workflow-artifact-delete" :disabled="locked || !!task.activeRunId" @click="deleting=item.id">删除</button>
      <div v-if="allowDelete && deleting===item.id && !expired(item)" class="banner" role="alertdialog" :aria-label="`删除 ${item.name}`" data-agent="workflow-artifact-delete-confirm">
        <p>永久删除「{{ item.name }}」？无法恢复。若正在绑定为输入或题集，将同时解除绑定；历史记录和其他附件保留。</p>
        <button type="button" class="btn xs danger" :disabled="locked || !!task.activeRunId" @click="emit('remove', item.id); deleting=null">确认删除</button>
        <button type="button" class="btn xs" :disabled="locked" @click="deleting=null">取消</button>
      </div>
    </li>
  </ul>
  <p v-else class="fine">{{ empty ?? wt('artifactsNone') }}</p>
</template>
