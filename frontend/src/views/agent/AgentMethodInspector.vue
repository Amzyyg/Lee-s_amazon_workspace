<script setup lang="ts">
// Bottom node inspector of the method workbench (collapsible, open by default): the node list on the left and the property form on the right edit the
// SAME draft as the canvas and read the SAME selected node id. Every edit is a pure draft change (nothing is written); removing a node keeps the
// manager's refusals (a node with children or cross-links is never deleted silently); the side only changes the mind-map layout.
import { computed, ref } from 'vue'
import { t } from '../../i18n'
import AgentNextIcon from './AgentNextIcon.vue'
import AgentFormField from './AgentFormField.vue'
import './agentPrototype.css'
import { descendantsOf, METHOD_LIMITS, outlineOf } from './agentMethods'
import { nodeName, resolveSides } from './methodCanvas'
import type { AgentMethodsState } from './useAgentMethods'

const props = defineProps<{ state: AgentMethodsState; open: boolean }>()
const emit = defineEmits<{ 'update:open': [open: boolean]; add: []; discuss: [] }>()
const s = props.state

const linkTarget = ref('')
const linkLabel = ref('')
const node = computed(() => s.selectedNode.value)
const outline = computed(() => outlineOf(s.draft.nodes))
const isRoot = computed(() => node.value?.parentId === null)
const parentChoices = computed(() => {
  const current = node.value
  if (!current) return []
  const blocked = descendantsOf(s.draft.nodes, current.id)
  return s.draft.nodes.filter((item) => item.id !== current.id && !blocked.has(item.id))
})
const linkChoices = computed(() => s.draft.nodes.filter((item) => item.id !== s.selectedNodeId.value))
const outgoing = computed(() => s.draft.edges.filter((edge) => edge.from === s.selectedNodeId.value))
const incoming = computed(() => s.draft.edges.filter((edge) => edge.to === s.selectedNodeId.value))
const shownSide = computed(() => (node.value ? resolveSides(s.draft.nodes).get(node.value.id) ?? 1 : 1))
const nameOf = (id: string): string => {
  const found = s.draft.nodes.find((item) => item.id === id)
  return found ? nodeName(found) : id
}
const value = (event: Event): string => (event.target as HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement).value
function setSide(raw: string): void {
  if (node.value) s.patchNode(node.value.id, { layoutSide: raw === 'left' || raw === 'right' ? raw : null })
}
function addLink(): void {
  const from = s.selectedNodeId.value
  if (from && linkTarget.value && s.link(from, linkTarget.value, linkLabel.value)) { linkTarget.value = ''; linkLabel.value = '' }
}
</script>

<template>
  <section v-if="open" class="card method-inspector" data-agent="method-inspector" role="region" :aria-label="t('agent.methods.wb.inspector')">
    <div class="card-h"><AgentNextIcon name="edit"/><b>{{ t('agent.methods.wb.inspectorTitle') }}</b><span v-if="node" class="tag" data-agent="inspector-node-id">#{{ node.id }}</span><button type="button" class="icon-btn r" data-agent="inspector-close" :aria-label="t('agent.methods.wb.inspectorClose')" :title="t('agent.methods.wb.inspectorClose')" @click="emit('update:open',false)"><AgentNextIcon name="chev"/></button></div>
    <div class="actions"><button type="button" class="btn xs" data-agent="node-add-child" :disabled="!node || s.draft.nodes.length>=METHOD_LIMITS.nodes" @click="emit('add')"><AgentNextIcon name="plus" class="sm"/>{{ t('agent.methods.node.addChild') }}</button><button type="button" class="btn danger xs" data-agent="node-remove" :disabled="!node" @click="node && s.remove(node.id)"><AgentNextIcon name="trash" class="sm"/>{{ t('agent.methods.node.remove') }}</button></div>
    <p v-if="s.graphNotice.value" class="banner" data-agent="method-graph-notice" role="status">{{ s.graphNotice.value }}</p>
    <details class="advanced"><summary>{{ t('agent.methods.graph.outline') }}</summary><div class="advanced-body" data-agent="method-outline" :aria-label="t('agent.methods.graph.outline')"><div v-for="entry in outline" :key="entry.id" :style="{paddingLeft:`${entry.depth*12}px`}"><button type="button" class="tree-file" :class="{sel:s.selectedNodeId.value===entry.id}" :aria-pressed="s.selectedNodeId.value===entry.id" :data-node-pick="entry.id" @click="s.selectNode(entry.id)">{{ nameOf(entry.id) }}</button></div></div></details>
    <div v-if="node" data-agent="method-node-editor">
      <AgentFormField v-slot="{id}" :label="t('agent.methods.node.name')" :hint="`${node.title.length} / ${METHOD_LIMITS.nodeTitle}`"><input :id="id" type="text" class="input" data-agent="node-title" :value="node.title" :maxlength="METHOD_LIMITS.nodeTitle" @input="s.patchNode(node.id,{title:value($event)})"/></AgentFormField>
      <div class="row2"><AgentFormField v-slot="{id}" :label="t('agent.methods.node.parent')"><select :id="id" class="select" data-agent="node-parent" :value="node.parentId??''" :disabled="isRoot" @change="s.reparent(node.id,value($event))"><option v-if="isRoot" value="">{{ t('agent.methods.node.rootNoParent') }}</option><option v-for="choice in parentChoices" :key="choice.id" :value="choice.id">{{ nodeName(choice) }}</option></select></AgentFormField><AgentFormField v-slot="{id}" :label="t('agent.methods.wb.side')"><select :id="id" class="select" data-agent="node-side" :value="node.layoutSide??''" :disabled="isRoot" @change="setSide(value($event))"><option value="">{{ t('agent.methods.wb.sideAuto') }}</option><option value="left">{{ t('agent.methods.wb.sideLeft') }}</option><option value="right">{{ t('agent.methods.wb.sideRight') }}</option></select></AgentFormField></div>
      <p v-if="!isRoot" class="fine" data-agent="node-side-now">{{ t('agent.methods.wb.sideHint',{side:t(shownSide<0?'agent.methods.wb.sideLeft':'agent.methods.wb.sideRight')}) }}</p>
      <AgentFormField v-slot="{id}" :label="t('agent.methods.node.question')" :hint="`${node.question.length} / ${METHOD_LIMITS.nodeQuestion}`"><textarea :id="id" class="textarea" rows="6" data-agent="node-question" :value="node.question" :maxlength="METHOD_LIMITS.nodeQuestion" @input="s.patchNode(node.id,{question:value($event)})"/></AgentFormField>
      <details class="advanced"><summary>{{ t('agent.methods.edge.title') }}</summary><div class="advanced-body">
        <div v-if="outgoing.length+incoming.length>0" class="stack" data-agent="node-edges"><div v-for="edge in outgoing" :key="`o-${edge.to}`" data-edge="out"><AgentFormField v-slot="{id}" :label="`→ ${nameOf(edge.to)}`"><input :id="id" type="text" class="input" :value="edge.label" :maxlength="METHOD_LIMITS.edgeLabel" :aria-label="t('agent.methods.edge.label')" @input="s.relabel(edge.from,edge.to,value($event))"/></AgentFormField><button type="button" class="btn danger xs" :title="t('agent.methods.edge.remove')" @click="s.unlink(edge.from,edge.to)">{{ t('agent.methods.edge.remove') }}</button></div><div v-for="edge in incoming" :key="`i-${edge.from}`" data-edge="in"><AgentFormField v-slot="{id}" :label="`← ${nameOf(edge.from)}`"><input :id="id" type="text" class="input" :value="edge.label" :maxlength="METHOD_LIMITS.edgeLabel" :aria-label="t('agent.methods.edge.label')" @input="s.relabel(edge.from,edge.to,value($event))"/></AgentFormField><button type="button" class="btn danger xs" :title="t('agent.methods.edge.remove')" @click="s.unlink(edge.from,edge.to)">{{ t('agent.methods.edge.remove') }}</button></div></div><p v-else class="fine">{{ t('agent.methods.edge.none') }}</p>
        <AgentFormField v-slot="{id}" :label="t('agent.methods.edge.target')"><select :id="id" v-model="linkTarget" class="select" data-agent="edge-target"><option value="">{{ t('agent.methods.wb.noLink') }}</option><option v-for="choice in linkChoices" :key="choice.id" :value="choice.id">{{ nodeName(choice) }}</option></select></AgentFormField><AgentFormField v-slot="{id}" :label="t('agent.methods.edge.label')"><input :id="id" v-model="linkLabel" type="text" class="input" data-agent="edge-label" :maxlength="METHOD_LIMITS.edgeLabel" :placeholder="t('agent.methods.edge.label')"/></AgentFormField><button type="button" class="btn sm" data-agent="edge-add" :disabled="linkTarget === ''" @click="addLink">{{ t('agent.methods.edge.add') }}</button>
      </div></details>
      <p class="fine">{{ t('agent.methods.wb.autoStaged') }}</p><button type="button" class="btn sm" data-agent="node-discuss" @click="emit('discuss')"><AgentNextIcon name="spark"/>{{ t('agent.methods.wb.discussNode') }}</button>
    </div>
    <p v-else class="fine">{{ t('agent.methods.node.pick') }}</p>
  </section>
  <button v-else type="button" class="btn sm method-inspector-open" data-agent="inspector-open" @click="emit('update:open',true)"><AgentNextIcon name="edit"/>{{ t('agent.methods.wb.inspectorOpen') }}</button>
</template>
