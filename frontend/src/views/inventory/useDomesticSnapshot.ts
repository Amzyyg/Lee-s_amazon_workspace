// Version hold shared by the two domestic views. The table only ever shows one response: a response for the
// same non-pagination scope but a different publication is held back, because pages of two publications are
// never mixed. Only an explicit reload from page 1 accepts the new version.
import { ref, shallowRef, watch, type Ref, type ShallowRef } from 'vue'
import type { RequestHandle } from '../../composables/useRequest'
import type { DomesticQueryBody } from '../../types/domesticInventory'
import { domesticScopeKey } from './domesticCodec'

export interface DomesticSnapshot<R> {
  displayed: ShallowRef<R | null>
  displayedScope: Ref<string>
  displayedVersion: Ref<string>
  versionConflict: Ref<boolean>
  /** Accept the next response even when it belongs to a newer publication. */
  acceptNext: () => void
}

export function useDomesticSnapshot<R extends { dataVersion: string }>(
  rows: RequestHandle<{ body: DomesticQueryBody }, R>,
): DomesticSnapshot<R> {
  // Vue's shallowRef overloads resolve to a union of signatures under a generic type parameter, so the ref is
  // declared once here rather than casting at every use.
  const displayed = shallowRef(null) as ShallowRef<R | null>
  const displayedScope = ref('')
  const displayedVersion = ref('')
  const versionConflict = ref(false)
  let acceptNext = false

  watch(rows.data, (next) => {
    const params = rows.dataParams.value
    if (next === null || params === null) return
    const scope = domesticScopeKey(params.body)
    const sameScope = scope === displayedScope.value
    if (acceptNext || !sameScope || next.dataVersion === displayedVersion.value) {
      displayed.value = next
      displayedScope.value = scope
      displayedVersion.value = next.dataVersion
      versionConflict.value = false
      acceptNext = false
      return
    }
    versionConflict.value = true
  })

  return {
    displayed,
    displayedScope,
    displayedVersion,
    versionConflict,
    acceptNext: () => {
      acceptNext = true
    },
  }
}
