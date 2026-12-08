<script setup lang="ts">
// One task artifact, read through the bounded text route. Markdown goes through the existing safe renderer (vnodes, never an HTML
// string); HTML only ever becomes the escaped `srcdoc` of an iframe with an EMPTY sandbox (no scripts, no same-origin, no forms,
// popups or navigation) wrapped in the existing no-network CSP document. Nothing is injected into the application DOM.
// An expired attachment (72 h retention) shows only its metadata: no body, no download, even if a body was loaded earlier.
import { computed } from 'vue'
import { workflowDownloadUrl } from '../../../api/agentWorkflow'
import type { WorkflowArtifact, WorkflowFileContent } from '../../../types/agentWorkflow'
import AgentMarkdown from '../AgentMarkdownView'
import AgentNextIcon from '../AgentNextIcon.vue'
import { buildPreviewDocument, previewSandbox } from '../agentPreview'
import { prettyJson, previewKind } from './workflowModel'
import { formatBytes, formatTime, wt } from './workflowText'

const props = defineProps<{ taskId: string; artifact: WorkflowArtifact; file: WorkflowFileContent | null; loading: boolean; error: string; source: string; expired?: boolean }>()
const emit = defineEmits<{ close: [] }>()

const kind = computed(() => previewKind(props.artifact))
/** A body is shown only for a non-expired attachment. */
const shown = computed(() => (props.expired ? null : props.file))
const content = computed(() => shown.value?.content ?? '')
const json = computed(() => (kind.value === 'json' ? prettyJson(content.value) : null))
/** Scripts stay off: the sandbox value is '' (no allow-scripts, and never allow-same-origin). */
const sandbox = previewSandbox(false)
const srcdoc = computed(() => (kind.value === 'html' && shown.value ? buildPreviewDocument(content.value, false) : ''))
/** Only the backend's own `truncated` flag decides; no size heuristic. */
const truncated = computed(() => shown.value?.truncated === true)
const downloadHref = computed(() => workflowDownloadUrl(props.taskId, props.artifact.id))
</script>

<template>
  <section class="wf-preview" data-agent="workflow-preview" :aria-label="`${wt('preview')}：${artifact.name}`">
    <header class="wf-preview-h">
      <div class="wf-preview-t"><b :title="artifact.name">{{ artifact.name }}</b><span class="fine">{{ artifact.role }} · v{{ artifact.version }} · {{ formatBytes(artifact.bytes) }} · {{ formatTime(artifact.createdAt) }}</span><span class="fine" data-agent="workflow-preview-source">{{ wt('artifactSource') }}：{{ source }}</span></div>
      <a v-if="!expired" class="btn sm" data-agent="workflow-preview-download" :href="downloadHref" download rel="noopener"><AgentNextIcon name="file" class="sm"/>{{ wt('download') }}</a>
      <button type="button" class="icon-btn" :aria-label="wt('close')" data-agent="workflow-preview-close" @click="emit('close')"><AgentNextIcon name="x"/></button>
    </header>
    <p v-if="expired" class="banner" role="note" data-agent="workflow-preview-expired"><AgentNextIcon name="alert"/>{{ wt('artifactExpiredBody') }} <span class="fine">{{ artifact.id }}</span></p>
    <p v-if="artifact.status==='invalid'" class="banner" role="note" data-agent="workflow-preview-invalid"><AgentNextIcon name="alert"/>{{ wt('artifactInvalid') }}</p>
    <p v-if="artifact.frozen" class="fine"><span class="tag ok">{{ wt('artifactFrozen') }}</span></p>
    <p v-if="truncated && shown" class="banner info" role="note" data-agent="workflow-preview-truncated">{{ wt('previewTruncated', { shown: shown.content.length, total: shown.totalChars }) }}</p>
    <p v-if="!expired && loading" class="fine" role="status">{{ wt('loading') }}</p>
    <p v-else-if="!expired && error" class="error-text" role="alert">{{ wt('previewFailed') }}{{ error }}</p>
    <template v-else-if="shown">
      <div v-if="kind==='markdown'" class="wf-preview-doc" data-agent="workflow-preview-markdown"><AgentMarkdown :source="content" document-style/></div>
      <div v-else-if="kind==='html'" class="wf-preview-html" data-agent="workflow-preview-html">
        <p class="fine" role="note">{{ wt('previewHtmlNote') }}</p>
        <iframe data-agent="workflow-preview-frame" :title="artifact.name" :sandbox="sandbox" referrerpolicy="no-referrer" :srcdoc="srcdoc"/>
      </div>
      <template v-else>
        <p v-if="json && !json.parsed" class="fine">{{ wt('previewNotJson') }}</p>
        <pre class="wf-preview-pre" data-agent="workflow-preview-text" tabindex="0">{{ json ? json.text : content }}</pre>
      </template>
    </template>
  </section>
</template>
