<script setup lang="ts">
// Before / after comparison of a method: content fields (line diff), nodes (added / removed / changed title, question, parent) and cross-links.
// Pure display of a MethodDiff computed from the fixed saved baseline and the proposal; it requests and changes nothing.
import { t } from '../../i18n'
import type { MethodDiff } from './agentMethods'
import './agentPrototype.css'

// `against` says what the "before" side is: the saved baseline (save review) or the diagram currently on the canvas (PiAgent proposal card).
withDefaults(defineProps<{ diff: MethodDiff; against?: 'saved' | 'current' }>(), { against: 'saved' })

const name = (node: { id: string; title: string }): string => node.title.trim() || node.id
const mark = { same: '  ', add: '+ ', del: '− ' } as const
</script>

<template>
  <section class="stack" data-agent="method-diff" :aria-label="t('agent.methods.diff.title')">
    <p class="fine" data-agent="method-diff-summary" :data-against="against" role="status">{{ diff.identical ? t(against==='current'?'agent.methods.diff.identicalCurrent':'agent.methods.diff.identical') : t(against==='current'?'agent.methods.diff.summaryCurrent':'agent.methods.diff.summary',{n:diff.count}) }}</p>
    <section v-for="change in diff.fields" :key="change.field" class="card" :data-diff="`field-${change.field}`"><div class="card-h"><b>{{ t(`agent.methods.field.${change.field}`) }}</b></div><pre class="raw-text" tabindex="0"><span v-for="(line,index) in change.lines" :key="index" :class="line.kind==='add'?'notice-text':line.kind==='del'?'error-text':''">{{ mark[line.kind] }}{{ line.text }}
</span></pre></section>
    <section v-if="diff.nodes.added.length+diff.nodes.removed.length+diff.nodes.changed.length>0" class="card stack" data-diff="nodes">
      <div class="card-h"><b>{{ t('agent.methods.diff.nodes') }}</b></div>
      <div v-for="node in diff.nodes.added" :key="`a-${node.id}`" class="stack" data-diff="node-added"><strong class="notice-text">+ {{ name(node) }}</strong><span class="preserve-text">{{ node.question }}</span></div>
      <div v-for="node in diff.nodes.removed" :key="`r-${node.id}`" class="stack" data-diff="node-removed"><strong class="error-text">− {{ name(node) }}</strong><span class="preserve-text">{{ node.question }}</span></div>
      <div v-for="change in diff.nodes.changed" :key="`c-${change.id}`" class="stack" data-diff="node-changed"><strong>~ {{ name(change.after) }}</strong><span v-if="change.fields.includes('title')" class="preserve-text">{{ t('agent.methods.diff.title') }}: {{ change.before.title }} → {{ change.after.title }}</span><span v-if="change.fields.includes('question')" class="preserve-text">{{ t('agent.methods.diff.question') }}: {{ change.before.question }} → {{ change.after.question }}</span><span v-if="change.fields.includes('parent')">{{ t('agent.methods.diff.parent') }}: {{ change.before.parentId??'—' }} → {{ change.after.parentId??'—' }}</span><span v-if="change.fields.includes('side')">{{ t('agent.methods.diff.side') }}: {{ change.before.layoutSide??'—' }} → {{ change.after.layoutSide??'—' }}</span></div>
    </section>
    <section v-if="diff.edges.added.length+diff.edges.removed.length+diff.edges.changed.length>0" class="card stack" data-diff="edges">
      <div class="card-h"><b>{{ t('agent.methods.diff.edges') }}</b></div>
      <div v-for="edge in diff.edges.added" :key="`a-${edge.from}>${edge.to}`" class="stack" data-diff="edge-added"><strong class="notice-text">+ {{ edge.from }} → {{ edge.to }}</strong><span class="preserve-text">{{ edge.label }}</span></div>
      <div v-for="edge in diff.edges.removed" :key="`r-${edge.from}>${edge.to}`" class="stack" data-diff="edge-removed"><strong class="error-text">− {{ edge.from }} → {{ edge.to }}</strong><span class="preserve-text">{{ edge.label }}</span></div>
      <div v-for="change in diff.edges.changed" :key="`c-${change.key}`" class="stack" data-diff="edge-changed"><strong>~ {{ change.after.from }} → {{ change.after.to }}</strong><span class="preserve-text">{{ change.before.label }} → {{ change.after.label }}</span></div>
    </section>
  </section>
</template>
