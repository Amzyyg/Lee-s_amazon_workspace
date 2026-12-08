// The display currency of the page currently shown, offered to nested money widgets (detail links, budget-usage popovers)
// without threading a prop through every table. Without a provider the answer is 'original': a widget never assumes a
// conversion that its page did not request.
import { inject, provide, ref, type InjectionKey, type Ref } from 'vue'
import type { DisplayCurrency } from '../types/currency'

const KEY: InjectionKey<Readonly<Ref<DisplayCurrency>>> = Symbol('yfn-display-currency')
const FALLBACK = ref<DisplayCurrency>('original')

export function provideDisplayCurrency(source: Readonly<Ref<DisplayCurrency>>): void {
  provide(KEY, source)
}

export function useDisplayCurrency(): Readonly<Ref<DisplayCurrency>> {
  return inject(KEY, FALLBACK)
}
