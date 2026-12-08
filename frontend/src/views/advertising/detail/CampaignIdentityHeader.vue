<script setup lang="ts">
// Campaign identity, state and freshness (AC-ADV-10/21).
import { computed } from 'vue'
import IdText from '../../../components/value/IdText.vue'
import StatusPair from '../../../components/value/StatusPair.vue'
import TagBadge from '../../../components/value/TagBadge.vue'
import ValueText from '../../../components/value/ValueText.vue'
import { t, type MessageKey } from '../../../i18n'
import type { CampaignIdentity } from '../../../types/advertising'
import { formatTimestamp } from '../../../utils/format'

const props = defineProps<{ identity: CampaignIdentity; asOf: string | null }>()

const targetingLabel = computed(() => t(`targeting.${props.identity.targetingMode}` as MessageKey))
const categoryLabel = computed(() => t(`category.${props.identity.targetingCategory}` as MessageKey))
</script>

<template>
  <section class="ident yfn-panel" :aria-label="t('detail.identity')">
    <div class="ident__badges">
      <TagBadge :label="identity.adType" tone="brand" />
      <TagBadge :label="targetingLabel" />
      <TagBadge :label="categoryLabel" />
      <StatusPair :state="identity.status" />
    </div>
    <dl class="ident__grid">
      <div>
        <dt>{{ t('campaign.marketId') }}</dt>
        <dd><IdText :value="identity.marketId" :label="t('campaign.marketId')" :max="40" /></dd>
      </div>
      <div>
        <dt>{{ t('campaign.campaignId') }}</dt>
        <dd><IdText :value="identity.campaignId" :label="t('campaign.campaignId')" :max="40" /></dd>
      </div>
      <div>
        <dt>{{ t('campaign.portfolio') }}</dt>
        <dd>
          <span v-if="identity.portfolioName">{{ identity.portfolioName }}</span>
          <ValueText v-else state="null" />
          <IdText v-if="identity.portfolioId" :value="identity.portfolioId" :label="t('campaign.portfolioId')" />
        </dd>
      </div>
      <div>
        <dt>{{ t('campaign.currency') }}</dt>
        <dd class="yfn-mono">{{ identity.currency }}</dd>
      </div>
      <div>
        <dt>{{ t('detail.statusObserved') }}</dt>
        <dd>{{ formatTimestamp(identity.status.observedAt) ?? t('status.timeUnknown') }} &middot; {{ identity.status.source ?? t('status.sourceUnknown') }}</dd>
      </div>
      <div>
        <dt>{{ t('provenance.asOf') }}</dt>
        <dd>{{ formatTimestamp(asOf) ?? t('provenance.asOfUnknown') }}</dd>
      </div>
    </dl>
  </section>
</template>

<style scoped>
.ident {
  display: flex;
  flex-direction: column;
  gap: var(--yfn-space-2);
  padding: var(--yfn-space-3);
}

.ident__badges {
  display: flex;
  flex-wrap: wrap;
  gap: var(--yfn-space-1);
  align-items: center;
}

.ident__grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(220px, 1fr));
  gap: var(--yfn-space-2) var(--yfn-space-4);
  margin: 0;
}

.ident__grid dt {
  font-size: var(--yfn-fs-xs);
  color: var(--yfn-text-muted);
}

.ident__grid dd {
  display: flex;
  flex-wrap: wrap;
  gap: var(--yfn-space-1);
  margin: 0;
}
</style>
