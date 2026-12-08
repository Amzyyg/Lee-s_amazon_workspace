<script setup lang="ts">
// Compact list of the rules that fired for this ASIN (an optional evidence view, NOT the loss diagnosis): title, severity,
// evidence state and the exact operands of the exact window. No rule boundary, no server original text and no repeated
// "caveat / action" blocks. A net loss and a negative average per unit are ONE result (the second is folded into the first).
// Advertising rules offer the drill; a finding list on incomplete data is never worded as "no issue".
import { computed } from 'vue'
import { t } from '../../i18n'
import type { BdFinding } from '../../types/businessDiagnostics'
import { caveatText, evidenceText, findingTitle, fmtOperand, groupFindings, operandLabel, severityText } from './diagnosticsFormat'

const props = withDefaults(defineProps<{ findings: readonly BdFinding[]; unit: string | null; complete?: boolean }>(), { complete: false })
const emit = defineEmits<{ drill: [level: string] }>()

const FOLDED_INTO_NET_LOSS = 'negativeUnitEconomics'
const rows = computed(() => {
  const hasNetLoss = props.findings.some((finding) => finding.code === 'netLoss')
  const visible = props.findings.filter((finding) => !(hasNetLoss && finding.code === FOLDED_INTO_NET_LOSS))
  const folded = hasNetLoss && props.findings.some((finding) => finding.code === FOLDED_INTO_NET_LOSS)
  return groupFindings(visible).flatMap((group) => group.findings).map((finding) => ({ finding, folded: folded && finding.code === 'netLoss' }))
})
const isAdDrill = (finding: BdFinding): boolean => finding.drill !== null && finding.drill.endpoint.endsWith('/advertising')
</script>

<template>
  <div class="bd-findings bd-findings--compact" data-section="rules">
    <p v-if="findings.length === 0" class="bd-empty">{{ complete ? t('bd.ws.findingsEmpty') : t('bd.ws.findingsEmptyPartial') }}</p>
    <ul v-else class="bd-flist">
      <li v-for="(row, index) in rows" :key="`${row.finding.group}:${row.finding.code}:${index}`" class="bd-finding bd-finding--row" :class="`bd-finding--${row.finding.evidenceState}`">
        <div class="bd-finding__line">
          <span class="bd-sev" :class="`bd-sev--${row.finding.severity}`" aria-hidden="true" />
          <span class="bd-finding__title">{{ findingTitle(row.finding.code, row.finding.title) }}</span>
          <span class="bd-sevtag" :class="`bd-sevtag--${row.finding.severity}`">{{ severityText(row.finding.severity) }}</span>
          <span class="bd-ev" :class="`bd-ev--${row.finding.evidenceState}`">{{ evidenceText(row.finding.evidenceState) }}</span>
          <el-button v-if="isAdDrill(row.finding)" size="small" text @click="emit('drill', row.finding.drill!.level)">{{ t('bd.finding.drill') }}</el-button>
        </div>
        <p v-if="row.finding.operands.length > 0" class="bd-finding__ops">
          <span v-for="operand in row.finding.operands" :key="operand.name" class="bd-finding__op"><span class="bd-muted">{{ operandLabel(operand.name, operand.label) }}</span> {{ fmtOperand(operand) }}<small v-if="operand.unit === 'money' && unit && operand.value !== null"> {{ unit }}</small></span>
          <span class="bd-muted">{{ t('bd.finding.window', { start: row.finding.window.start, end: row.finding.window.end }) }}</span>
        </p>
        <p v-if="row.folded" class="bd-muted">{{ t('bd.rules.folded') }}</p>
        <p v-if="caveatText(row.finding.caveat)" class="bd-muted">{{ caveatText(row.finding.caveat) }}</p>
      </li>
    </ul>
  </div>
</template>
