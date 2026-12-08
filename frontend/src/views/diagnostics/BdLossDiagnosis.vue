<script setup lang="ts">
// Loss diagnosis summary: ONE headline result, the confirmed facts, a prioritised investigation list and what still needs
// verification. Each investigation entry is a real action: it opens its evidence on the right (diagnosis → evidence →
// next place). The wording keeps the accounting branch from the backend; it never claims a cause it cannot prove.
import { t } from '../../i18n'
import type { EvidenceTarget, LossDiagnosisView } from './asinDiagnosis'
import { evidenceText } from './diagnosticsFormat'

defineProps<{ view: LossDiagnosisView; selected: EvidenceTarget; headingId: string }>()
const emit = defineEmits<{ open: [target: EvidenceTarget] }>()

const targetText = (id: EvidenceTarget): string => t(`bd.dx.evidence.${id}`)
</script>

<template>
  <section class="bd-panel bd-dx" :aria-labelledby="headingId" data-section="loss-diagnosis">
    <header class="bd-panel__head">
      <h2 :id="headingId" class="bd-panel__title">{{ t('bd.dx.title') }}</h2>
      <span class="bd-dx__meta">
        <span class="bd-muted">{{ t('bd.dx.window') }}</span>
        <span v-if="view.evidenceState" class="bd-ev" :class="`bd-ev--${view.evidenceState}`">{{ evidenceText(view.evidenceState) }}</span>
      </span>
    </header>

    <p class="bd-dx__headline" :class="{ 'bd-dx__headline--muted': view.state === 'unavailable', 'bd-dx__headline--ok': view.classification === 'profitable' }">{{ view.headline }}</p>

    <section class="bd-dx__block" :aria-label="t('bd.dx.facts')">
      <h3 class="bd-subtitle">{{ t('bd.dx.facts') }}</h3>
      <dl class="bd-dx__facts">
        <div v-for="fact in view.facts" :key="fact.key" class="bd-dx__fact">
          <dt>
            {{ fact.label }}
            <el-tooltip v-if="fact.hint" :content="fact.hint" placement="top">
              <button type="button" class="bd-help bd-help--sm" :aria-label="fact.hint">?</button>
            </el-tooltip>
          </dt>
          <dd :class="{ 'bd-loss': fact.loss }">{{ fact.value }}</dd>
        </div>
      </dl>
    </section>

    <section v-if="view.state === 'ready'" class="bd-dx__block" :aria-label="t('bd.dx.investigate')">
      <h3 class="bd-subtitle">{{ t('bd.dx.investigate') }}</h3>
      <p v-if="view.investigate.length === 0" class="bd-muted">{{ t('bd.dx.noPriority') }}</p>
      <ol v-else class="bd-dx__list">
        <li v-for="(item, index) in view.investigate" :key="item.id">
          <button type="button" class="bd-dx__item" :class="[`bd-dx__item--${item.tone}`, { 'bd-dx__item--on': selected === item.id }]" :aria-pressed="selected === item.id" :data-target="item.id" @click="emit('open', item.id)">
            <span class="bd-dx__rank" aria-hidden="true">{{ index + 1 }}</span>
            <span class="bd-dx__body">
              <strong class="bd-dx__title">{{ item.title }}</strong>
              <span class="bd-dx__detail">{{ item.detail }}</span>
            </span>
            <span class="bd-dx__go">{{ item.action }} →</span>
          </button>
        </li>
      </ol>
    </section>

    <div v-if="view.others.length > 0" class="bd-dx__others">
      <span class="bd-muted">{{ t('bd.dx.other') }}</span>
      <button v-for="id in view.others" :key="id" type="button" class="bd-dx__chip" :class="{ 'bd-dx__chip--on': selected === id }" :aria-pressed="selected === id" @click="emit('open', id)">{{ targetText(id) }}</button>
    </div>

    <section v-if="view.pending.length > 0" class="bd-dx__block bd-dx__pending" :aria-label="t('bd.dx.pending')">
      <h3 class="bd-subtitle">{{ t('bd.dx.pending') }}</h3>
      <ul class="bd-dx__bullets">
        <li v-for="(text, index) in view.pending" :key="index">{{ text }}</li>
      </ul>
    </section>
  </section>
</template>
