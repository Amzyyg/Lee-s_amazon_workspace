<script setup lang="ts">
// 027 return reading area. The three verified text columns keep their own meanings and are always read in this
// order: return reason, product listing title, customer comments. A return is not a review, and no column is
// summarised or replaced by another date. Reason labels are localized without changing source values.
import { computed } from 'vue'
import CopyButton from '../../components/value/CopyButton.vue'
import IdText from '../../components/value/IdText.vue'
import TagBadge from '../../components/value/TagBadge.vue'
import ValueText from '../../components/value/ValueText.vue'
import { t } from '../../i18n'
import type { ReturnRow } from '../../types/reviews'
import { categoryDisplayName } from '../../utils/categoryLabel'
import { formatDecimal } from '../../utils/format'
import { dispositionLabel, returnStatusLabel, returnReasonLabel, safeHttpsUrl, sourceValueTip, valueStateOf } from './reviewsFormat'

const props = defineProps<{ row: ReturnRow }>()

const image = computed(() => safeHttpsUrl(props.row.imageUrl))
</script>

<template>
  <div class="rv-ins">
    <div class="rv-ins__head">
      <img v-if="image" :src="image" alt="" class="rv-ins__img" loading="lazy" referrerpolicy="no-referrer" />
      <div v-else class="rv-ins__noimg">{{ t('listing.noImage') }}</div>
      <div>
        <p class="rv-ins__title">{{ row.productName ?? t('reviews.inspector.noName') }}</p>
        <TagBadge :label="t('reviews.inspector.title.returns')" tone="info" />
      </div>
    </div>

    <section class="rv-ins__section">
      <h3 class="yfn-section-title">{{ t('reviews.inspector.identifiers') }}</h3>
      <dl class="rv-ins__grid">
        <div>
          <dt>{{ t('reviews.field.asin') }}</dt>
          <dd><IdText icon-copy :value="row.asin" :label="t('reviews.field.asin')" :max="20" /></dd>
        </div>
        <div>
          <dt>{{ t('reviews.col.sku') }}</dt>
          <dd><IdText icon-copy :value="row.sku" :label="t('reviews.col.sku')" :max="20" /></dd>
        </div>
        <div>
          <dt>{{ t('reviews.col.msku') }}</dt>
          <dd><IdText icon-copy :value="row.msku" :label="t('reviews.col.msku')" :max="20" /></dd>
        </div>
        <div>
          <dt>{{ t('reviews.col.fnsku') }}</dt>
          <dd><IdText icon-copy :value="row.fnsku" :label="t('reviews.col.fnsku')" :max="20" /></dd>
        </div>
        <div>
          <dt>{{ t('reviews.col.spu') }}</dt>
          <dd><IdText icon-copy :value="row.spu" :label="t('reviews.col.spu')" :max="20" /></dd>
        </div>
        <div>
          <dt>{{ t('reviews.col.variationAsin') }}</dt>
          <dd><IdText icon-copy :value="row.variationAsin" :label="t('reviews.col.variationAsin')" :max="20" /></dd>
        </div>
        <div>
          <dt>{{ t('reviews.field.market') }}</dt>
          <dd><IdText icon-copy :value="row.marketId" :label="t('reviews.field.market')" :max="20" /></dd>
        </div>
        <div>
          <dt>{{ t('reviews.col.id') }}</dt>
          <dd><IdText icon-copy :value="row.id" :label="t('reviews.col.id')" :max="20" /></dd>
        </div>
      </dl>
    </section>

    <section class="rv-ins__section">
      <h3 class="yfn-section-title">{{ t('reviews.inspector.reading') }}</h3>

      <div class="rv-ins__block">
        <div class="rv-ins__blockhead">
          <h4>{{ t('reviews.col.reason') }}</h4>
          <CopyButton v-if="row.reason" :text="row.reason" :label="t('reviews.col.reason')" icon />
        </div>
        <p v-if="row.reason" class="rv-ins__text" :title="sourceValueTip(row.reason) ?? undefined">{{ returnReasonLabel(row.reason) }}</p>
        <ValueText v-else :state="valueStateOf(row.reason)" />
      </div>

      <div class="rv-ins__block">
        <div class="rv-ins__blockhead">
          <h4>{{ t('reviews.col.listingTitle') }}</h4>
          <CopyButton v-if="row.listingTitle" :text="row.listingTitle" :label="t('reviews.col.listingTitle')" icon />
        </div>
        <p v-if="row.listingTitle" class="rv-ins__text">{{ row.listingTitle }}</p>
        <ValueText v-else :state="valueStateOf(row.listingTitle)" />
        <p class="rv-ins__note">{{ t('reviews.col.listingTitleTip') }}</p>
      </div>

      <div class="rv-ins__block">
        <div class="rv-ins__blockhead">
          <h4>{{ t('reviews.col.customerComments') }}</h4>
          <CopyButton v-if="row.customerComments" :text="row.customerComments" :label="t('reviews.col.customerComments')" icon />
        </div>
        <p v-if="row.customerComments" class="rv-ins__text">{{ row.customerComments }}</p>
        <ValueText v-else :state="valueStateOf(row.customerComments)" />
      </div>
    </section>

    <section class="rv-ins__section">
      <h3 class="yfn-section-title">{{ t('reviews.inspector.fields') }}</h3>
      <dl class="rv-ins__grid">
        <div>
          <dt>{{ t('reviews.col.returnDate') }}</dt>
          <dd class="yfn-num">
            <span v-if="row.returnDate">{{ row.returnDate }}</span>
            <ValueText v-else state="null" />
          </dd>
        </div>
        <div>
          <dt>{{ t('reviews.col.status') }}</dt>
          <dd>
            <TagBadge
              v-if="row.status !== null"
              :label="returnStatusLabel(row.status) ?? ''"
              :title="sourceValueTip(row.status)"
            />
            <ValueText v-else state="null" />
          </dd>
        </div>
        <div>
          <dt>{{ t('reviews.col.disposition') }}</dt>
          <dd>
            <TagBadge
              v-if="row.disposition !== null"
              :label="dispositionLabel(row.disposition) ?? ''"
              :title="sourceValueTip(row.disposition)"
            />
            <ValueText v-else state="null" />
          </dd>
        </div>
        <div>
          <dt>{{ t('reviews.field.quantity') }}</dt>
          <dd class="yfn-num">
            <span v-if="row.quantity !== null">{{ formatDecimal(row.quantity, 'integer') }}</span>
            <ValueText v-else state="null" />
          </dd>
        </div>
        <div>
          <dt>{{ t('reviews.field.orderId') }}</dt>
          <dd><IdText icon-copy :value="row.orderId" :label="t('reviews.field.orderId')" :max="20" /></dd>
        </div>
        <div>
          <dt>{{ t('reviews.field.category') }}</dt>
          <dd>
            <span v-if="row.categoryName" :title="row.categoryName" :aria-label="row.categoryName">{{ categoryDisplayName(row.categoryName) }}</span>
            <ValueText v-else :state="valueStateOf(row.categoryName)" />
          </dd>
        </div>
        <div>
          <dt>{{ t('reviews.col.purchaseDate') }}</dt>
          <dd class="yfn-num">
            <span v-if="row.purchaseDate">{{ row.purchaseDate }}</span>
            <ValueText v-else state="null" />
          </dd>
        </div>
        <div>
          <dt>{{ t('reviews.col.createTime') }}</dt>
          <dd class="yfn-num">
            <span v-if="row.createTime">{{ row.createTime }}</span>
            <ValueText v-else state="null" />
          </dd>
        </div>
        <div>
          <dt>{{ t('reviews.col.updateDate') }}</dt>
          <dd class="yfn-num">
            <span v-if="row.updateTime">{{ row.updateTime }}</span>
            <ValueText v-else state="null" />
          </dd>
        </div>
        <div>
          <dt>{{ t('reviews.col.returnDateTime') }}</dt>
          <dd class="yfn-num">
            <span v-if="row.returnDateTime">{{ row.returnDateTime }}</span>
            <ValueText v-else state="null" />
          </dd>
        </div>
      </dl>
      <p class="rv-ins__note">{{ t('reviews.col.vocabularyTip') }}</p>
      <p class="rv-ins__note">{{ t('reviews.note.common') }}</p>
    </section>
  </div>
</template>
