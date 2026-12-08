<script setup lang="ts">
import type { Finding } from '../../types/agentFoundation'
defineProps<{finding:Finding;busy:boolean}>()
const emit=defineEmits<{evidence:[id:string]}>()
const labels={identity:'业务身份',period:'业务窗口',currency:'实际币种',extent:'全量／分页',attribution:'ASIN归属',measure:'期间／当前快照'}
const statuses={valid:'本项一致',invalid:'本项不符',notRecorded:'未核查'}
</script>
<template>
 <article class="stack" data-agent="finding-checks">
  <b>{{ finding.kind }} · {{ finding.text }}</b>
  <p class="fine">定位与分项核查仅确认已存资料口径，不认证自由文本解释、建议或因果正确；verified=false。</p>
  <details v-if="finding.claim" class="advanced"><summary>本条显式口径声明</summary><pre class="raw-text">{{ JSON.stringify(finding.claim,null,2) }}</pre></details>
  <ul><li v-for="(citation,index) in finding.citations" :key="index" class="stack">
   <div class="actions"><code>{{ citation.sourceKind }}:{{ citation.sourceId }}<template v-if="citation.version"> @v{{ citation.version }}</template></code><span class="tag" :class="citation.validation.status==='invalid'?'warn':''">字段定位：{{ statuses[citation.validation.status] }}</span></div>
   <p>{{ citation.validation.reason }}</p><pre v-if="citation.locator" class="raw-text">{{ JSON.stringify(citation.locator) }}</pre><pre v-if="Object.hasOwn(citation.validation,'value')" class="raw-text">{{ JSON.stringify(citation.validation.value) }}</pre>
   <div v-if="citation.checks" class="stack" data-agent="finding-check-list"><div v-for="(check,key) in citation.checks" :key="key" class="kv"><span>{{ labels[key] }}</span><div><b :class="check.status==='invalid'?'error-text':'fine'">{{ statuses[check.status] }}</b><p class="fine">{{ check.reason }}</p></div></div></div>
   <button v-if="citation.sourceKind==='business'" type="button" class="btn xs" :disabled="busy" @click="emit('evidence',citation.sourceId)">查看已存证据</button>
  </li></ul>
  <section v-if="finding.derivation" class="banner" data-agent="finding-derivation"><b>固定差值核对：{{ statuses[finding.derivation.validation.status] }}</b><p>规则 {{ finding.derivation.ruleId }} · 输入引用 {{ finding.derivation.inputs.map(i=>i+1).join(' − ') }}</p><p>候选：{{ finding.derivation.output ?? '未知' }} · 宿主计算：{{ finding.derivation.computed ?? '未计算' }}</p><p>{{ finding.derivation.validation.reason }}</p></section>
  <p class="fine">{{ finding.limitations.join('；') }}</p>
 </article>
</template>
