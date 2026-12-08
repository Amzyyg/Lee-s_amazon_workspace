<script setup lang="ts">
// Readable question-set editor: each question shows its original source (read-only, never rewritten) next to the editable collection
// question, conditions and rewrite note. Raw JSON stays an advanced editor. Saving and freezing are separate explicit actions, each
// producing a new artifact version; freezing additionally needs an explicit confirmation. "复制Top5问题" copies the current editor
// value of the origin=top5 collection questions only (no save, no freeze). An expired question-set attachment shows only metadata.
import { computed, ref, watch } from 'vue'
import AgentNextIcon from '../AgentNextIcon.vue'
import type { WorkflowQuestionSetState } from './useWorkflowQuestionSet'
import { addSupplementary, needsRewriteNote, questionSetMeta, type QuestionRow } from './workflowModel'
import { stepTone, wt } from './workflowText'

const props = defineProps<{ qs: WorkflowQuestionSetState; locked: boolean; saving: string | null }>()
const freezeConfirmed = ref(false)
const meta = computed(() => (props.qs.base.value ? questionSetMeta(props.qs.base.value) : null))

// A new server version is loaded automatically only when nothing local is unsaved; otherwise the user decides (qsNewer banner).
watch(() => props.qs.current.value?.id ?? null, (id) => { if (id && !props.qs.dirty.value && id !== props.qs.loadedId.value) void props.qs.load() }, { immediate: true })

function edit(row: QuestionRow, field: 'collectionQuestion' | 'conditions' | 'rewriteNote' | 'kind', value: string): void {
  row[field] = value
  props.qs.markDirty()
}
function remove(index: number): void {
  props.qs.draft.value?.rows.splice(index, 1)
  props.qs.markDirty()
}
function add(): void {
  if (!props.qs.draft.value) return
  addSupplementary(props.qs.draft.value)
  props.qs.markDirty()
}
async function save(frozen: boolean): Promise<void> {
  if (frozen && !freezeConfirmed.value) return
  if (await props.qs.save(frozen)) freezeConfirmed.value = false
}
</script>

<template>
  <section class="wf-qs" data-agent="workflow-question-set" :aria-label="wt('qsTitle')">
    <div class="sec-h"><h2>{{ wt('qsTitle') }}</h2><span v-if="qs.dirty.value" class="tag warn" data-agent="workflow-qs-dirty">{{ wt('qsDirty') }}</span></div>
    <p v-if="!qs.current.value" class="fine">{{ wt('qsNone') }}</p>
    <template v-else>
      <p v-if="qs.expiredArtifact.value" class="banner" role="note" data-agent="workflow-qs-expired"><AgentNextIcon name="alert"/>{{ wt('qsExpired', { name: qs.expiredArtifact.value.name, v: qs.expiredArtifact.value.version, id: qs.expiredArtifact.value.id }) }}</p>
      <p v-if="qs.newer.value && qs.dirty.value" class="banner" role="status" data-agent="workflow-qs-newer">{{ wt('qsNewer') }} <button type="button" class="link-btn" :disabled="qs.loading.value" @click="qs.load()">{{ wt('qsReload') }}</button></p>
      <p v-if="qs.error.value" class="error-text" role="alert">{{ qs.error.value }} <button type="button" class="link-btn" @click="qs.load()">{{ wt('retry') }}</button></p>
      <p v-if="qs.loading.value" class="fine" role="status">{{ wt('loading') }}</p>
      <template v-if="qs.loadedArtifact.value && !qs.expiredArtifact.value">
        <p class="wf-qs-meta fine">
          <span v-if="meta">{{ wt('qsMeta', { id: meta.id, v: meta.version, status: meta.status }) }}</span>
          <span>· {{ qs.loadedArtifact.value.name }} v{{ qs.loadedArtifact.value.version }}</span>
          <span class="tag" :class="stepTone(qs.loadedArtifact.value.status)">{{ qs.loadedArtifact.value.status }}</span>
          <span v-if="qs.loadedArtifact.value.frozen" class="tag ok">{{ wt('artifactFrozen') }}</span>
        </p>
        <p v-if="qs.loadedArtifact.value.frozen" class="fine">{{ wt('qsFrozenNote') }}</p>
        <p v-if="!qs.draft.value && !qs.loading.value" class="banner" role="note">{{ wt('qsUnknown') }}</p>
        <ol v-if="qs.draft.value" class="wf-q-list" data-agent="workflow-qs-rows">
          <li v-for="(row, index) in qs.draft.value.rows" :key="row.key" class="wf-q" :data-kind="row.kind">
            <div class="wf-q-h">
              <code>{{ row.questionId }}</code>
              <select class="select" :aria-label="`${wt('qsKind')} ${row.questionId}`" :value="row.kind" :disabled="locked" @change="edit(row, 'kind', ($event.target as HTMLSelectElement).value)">
                <option value="common">{{ wt('qsCommon') }}</option>
                <option value="supplementary">{{ wt('qsSupplementary') }}</option>
                <option v-if="row.kind!=='common' && row.kind!=='supplementary'" :value="row.kind">{{ row.kind || '—' }}</option>
              </select>
              <span class="tag">{{ wt('qsOrigin') }}：{{ row.origin || '—' }}</span>
              <span class="grow"/>
              <button v-if="row.origin!=='top5'" type="button" class="btn xs danger" :disabled="locked" @click="remove(index)">{{ wt('qsRemove') }}</button>
            </div>
            <div class="wf-q-source" data-agent="workflow-qs-source"><span class="fine">{{ wt('qsSource') }}</span><p>{{ row.sourceQuestion ?? wt('qsNoSource') }}</p></div>
            <label class="wf-q-field"><span class="fine">{{ wt('qsCollection') }}</span><textarea class="textarea" rows="2" data-agent="workflow-qs-collection" :value="row.collectionQuestion" :disabled="locked" @input="edit(row, 'collectionQuestion', ($event.target as HTMLTextAreaElement).value)"/></label>
            <label class="wf-q-field"><span class="fine">{{ wt('qsConditions') }}</span><textarea class="textarea" rows="2" :value="row.conditions" :disabled="locked" @input="edit(row, 'conditions', ($event.target as HTMLTextAreaElement).value)"/></label>
            <label class="wf-q-field"><span class="fine">{{ wt('qsRewrite') }}</span><textarea class="textarea" rows="2" :value="row.rewriteNote" :disabled="locked" @input="edit(row, 'rewriteNote', ($event.target as HTMLTextAreaElement).value)"/></label>
            <p v-if="needsRewriteNote(row)" class="fine wf-warn" role="note"><AgentNextIcon name="alert" class="sm"/>{{ wt('qsRewriteNeeded') }}</p>
          </li>
        </ol>
        <button v-if="qs.draft.value" type="button" class="btn sm" :disabled="locked" @click="add"><AgentNextIcon name="plus" class="sm"/>{{ wt('qsAdd') }}</button>
        <details class="wf-raw" :open="!qs.draft.value">
          <summary>{{ wt('qsRaw') }}</summary>
          <textarea class="textarea mono" rows="14" data-agent="workflow-qs-raw" :aria-label="wt('qsRaw')" :value="qs.rawText.value" :disabled="locked" spellcheck="false" @input="qs.editRaw(($event.target as HTMLTextAreaElement).value)"/>
          <p v-if="qs.rawError.value" class="error-text" role="alert">{{ qs.rawError.value }}</p>
          <button v-if="qs.rawEdited.value" type="button" class="btn xs" :disabled="locked" @click="qs.applyRaw()">{{ wt('qsRawApply') }}</button>
        </details>
        <div class="wf-qs-actions">
          <button type="button" class="btn sm" data-agent="workflow-qs-copy-top5" aria-describedby="workflow-qs-copy-help" :disabled="qs.top5Lines.value.length === 0" @click="qs.copyTop5()"><AgentNextIcon name="copy" class="sm"/>{{ wt('qsCopyTop5') }}</button>
          <button type="button" class="btn sm" data-agent="workflow-qs-save" :disabled="locked || !qs.dirty.value" @click="save(false)">{{ saving==='question-set:save' ? wt('starting') : wt('qsSaveDraft') }}</button>
          <label class="check-row"><input v-model="freezeConfirmed" type="checkbox" data-agent="workflow-qs-freeze-confirm" :disabled="locked"/><span>{{ wt('qsFreezeConfirm') }}</span></label>
          <button type="button" class="btn primary sm" data-agent="workflow-qs-freeze" :disabled="locked || !freezeConfirmed" @click="save(true)">{{ saving==='question-set:freeze' ? wt('starting') : wt('qsFreeze') }}</button>
        </div>
        <p id="workflow-qs-copy-help" class="fine" data-agent="workflow-qs-copy-help">{{ wt('qsCopyHelp') }}<template v-if="!qs.top5Lines.value.length"> {{ wt('qsCopyEmpty') }}</template></p>
        <p class="fine" role="status" aria-live="polite" data-agent="workflow-qs-copy-status" :class="{ 'error-text': qs.copyStatus.value==='error' }">{{ qs.copyStatus.value==='success' ? wt('qsCopyOk', { n: qs.copiedCount.value }) : qs.copyStatus.value==='error' ? wt('qsCopyFailed') : '' }}</p>
      </template>
    </template>
  </section>
</template>
