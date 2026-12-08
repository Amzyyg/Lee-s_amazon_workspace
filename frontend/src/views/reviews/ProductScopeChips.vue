<script setup lang="ts">
// The exact product scope of a detail tab. A focus is a key list (`pk`), so this chip names the key when there is
// one and counts them when there are several; removing it clears the whole list, because a partially removed list
// would silently change which rows a later drill describes.
import { computed } from 'vue'
import { t } from '../../i18n'
import type { ReviewsProductKey } from '../../types/reviews'
import { productKeyLabel, productKeysLabel } from './reviewsCodec'

const props = defineProps<{ keys: readonly ReviewsProductKey[] }>()

const emit = defineEmits<{ clear: [] }>()

const label = computed(() => productKeysLabel(props.keys))
const title = computed(() => props.keys.map((key) => productKeyLabel(key)).join('\n'))
</script>

<template>
  <div v-if="keys.length > 0" class="rv-scope" role="group" :aria-label="t('reviews.product.chip')">
    <span class="rv-scope__k">{{ t('reviews.product.chip') }}</span>
    <span class="rv-scope__chip" :title="title">
      <span class="rv-scope__id">{{ label }}</span>
      <button
        type="button"
        class="rv-scope__x"
        :title="t('reviews.product.remove', { product: label })"
        :aria-label="t('reviews.product.remove', { product: label })"
        @click="emit('clear')"
      >
        ×
      </button>
    </span>
  </div>
</template>
