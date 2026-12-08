<script setup lang="ts">
// One node of the path tree and, recursively, the branches it groups. The card shows the server title, state, a short
// server detail line and - for a node that also follows other parents (another lane or a second parent) - those parents
// by title. Internal node ids are never printed; they only drive focus and linkage.
import { t } from '../../i18n'
import { nodeStateText, stateTone } from './drFormat'
import type { DrTreeNode } from './drTree'

const props = defineProps<{ node: DrTreeNode; focused: string | null; tabStop: string | null; related: ReadonlySet<string>; titleOf: (id: string) => string }>()
const emit = defineEmits<{ focus: [id: string]; key: [event: KeyboardEvent, id: string] }>()

const id = props.node.entry.node.id
const alsoFrom = (): string => props.node.extraParents.map(props.titleOf).join(' · ')
</script>

<template>
  <li class="dr-tree__item" :class="{ 'dr-tree__item--on': related.has(id) }">
    <button
      type="button"
      class="dr-node"
      :class="[
        `dr-node--${stateTone(node.entry.node.state)}`,
        { 'dr-node--focused': focused === id, 'dr-node--related': related.has(id) },
      ]"
      :data-node="id"
      :tabindex="id === tabStop ? 0 : -1"
      :aria-current="focused === id ? 'step' : undefined"
      :aria-label="`${node.entry.node.title} · ${nodeStateText(node.entry.node.state)}${node.entry.node.action ? ` · ${t('dr.map.hasAction')}` : ''}`"
      @click="emit('focus', id)"
      @keydown="emit('key', $event, id)"
    >
      <span class="dr-node__top">
        <span class="dr-dot" :class="`dr-dot--${stateTone(node.entry.node.state)}`" aria-hidden="true" />
        <span class="dr-node__state">{{ nodeStateText(node.entry.node.state) }}</span>
        <span v-if="node.entry.node.action" class="dr-node__act" aria-hidden="true">★</span>
      </span>
      <span class="dr-node__title">{{ node.entry.node.title }}</span>
      <span v-if="node.entry.node.detail" class="dr-node__detail">{{ node.entry.node.detail }}</span>
      <span v-if="node.extraParents.length > 0" class="dr-node__also" :title="alsoFrom()">{{ t('dr.map.alsoFrom', { items: alsoFrom() }) }}</span>
    </button>
    <ul v-if="node.children.length > 0" class="dr-tree__children">
      <DrPathBranch
        v-for="child in node.children"
        :key="child.entry.node.id"
        :node="child"
        :focused="focused"
        :tab-stop="tabStop"
        :related="related"
        :title-of="titleOf"
        @focus="(next) => emit('focus', next)"
        @key="(event, next) => emit('key', event, next)"
      />
    </ul>
  </li>
</template>
