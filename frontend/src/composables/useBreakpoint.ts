// Shared viewport breakpoint state (one listener for the whole app).
import { computed, ref, type ComputedRef } from 'vue'
import { BREAKPOINT_ORDER, breakpointFor, type BreakpointName } from '../config/breakpoints'

const viewportWidth = ref(typeof window === 'undefined' ? 1440 : window.innerWidth)
let listening = false

function ensureListener(): void {
  if (listening || typeof window === 'undefined') return
  listening = true
  let frame = 0
  window.addEventListener('resize', () => {
    cancelAnimationFrame(frame)
    frame = requestAnimationFrame(() => {
      viewportWidth.value = window.innerWidth
    })
  })
}

export interface BreakpointState {
  width: ComputedRef<number>
  name: ComputedRef<BreakpointName>
  atLeast: (bp: BreakpointName) => boolean
  below: (bp: BreakpointName) => boolean
}

export function useBreakpoint(): BreakpointState {
  ensureListener()
  const width = computed(() => viewportWidth.value)
  const name = computed(() => breakpointFor(viewportWidth.value))
  const index = (bp: BreakpointName): number => BREAKPOINT_ORDER.indexOf(bp)
  return {
    width,
    name,
    atLeast: (bp) => index(name.value) >= index(bp),
    below: (bp) => index(name.value) < index(bp),
  }
}
