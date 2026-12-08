// v-table-viewport: lets the PRIMARY data table of a page use the workspace height that is still free below it.
//
// Why a script helper: Element Plus (and the native scroll boxes) bound their body with `max-height`, and a CSS-only value
// cannot know how tall the page header, filter panel, info line and pager above/below the table really are (they wrap and
// differ per page). The directive measures that once per layout change and publishes the result as the CSS custom property
// `--yfn-table-max-h` on the host element. Every table below the host keeps its unchanged `max-height="var(--yfn-table-max-h)"`
// binding, so a short table stays short (max-height, never height), a long one fills the viewport with its header, fixed
// columns and the pager still visible, and rows scroll inside the table.
//
// Scope: it only writes one custom property on the element it is bound to. Nothing is fetched or changed in the data; there is
// no global observer: one ResizeObserver per host watches the host, its page frame and the scrolling workspace (<main>).
import type { Directive } from 'vue'

/** Smallest table height. Below it the workspace scrolls instead (small windows, wrapped mobile filters). */
const MIN_HEIGHT = 280
/** Ignore sub-pixel flapping so a measured value that settles can never re-trigger itself. */
const EPSILON = 2
const PROPERTY = '--yfn-table-max-h'
const DEFAULT_SELECTOR = '.el-table'

interface Bound {
  /** CSS selector of the table box inside the host; null = disabled (the inherited default stays in force). */
  selector: string | null
  last: number
  frame: number
  observer: ResizeObserver | null
}

const bound = new WeakMap<HTMLElement, Bound>()

function measure(host: HTMLElement, state: Bound): void {
  state.frame = 0
  if (state.selector === null) {
    if (state.last !== -1) host.style.removeProperty(PROPERTY)
    state.last = -1
    return
  }
  const table = host.querySelector<HTMLElement>(state.selector)
  if (!table) return
  const box = host.getBoundingClientRect()
  if (box.width === 0 && box.height === 0) return
  const scroller = host.closest('main')
  const frame = host.closest<HTMLElement>('.frame')

  let room: number
  if (scroller) {
    const edge = scroller.getBoundingClientRect()
    room = scroller.clientHeight - (box.top - edge.top + scroller.scrollTop)
  } else {
    room = window.innerHeight - (box.top + window.scrollY)
  }
  const below = frame ? parseFloat(getComputedStyle(frame).paddingBottom) || 0 : 12
  const chrome = box.height - table.getBoundingClientRect().height
  const next = Math.max(MIN_HEIGHT, Math.floor(room - below - chrome))
  if (Math.abs(next - state.last) < EPSILON) return
  state.last = next
  host.style.setProperty(PROPERTY, `${next}px`)
}

function schedule(host: HTMLElement, state: Bound): void {
  if (state.frame !== 0) return
  state.frame = requestAnimationFrame(() => measure(host, state))
}

/** Binding value: a selector for the table box (default `.el-table`), or `false` to switch the measuring off. */
function selectorOf(value: string | false | undefined): string | null {
  return value === false ? null : value || DEFAULT_SELECTOR
}

export const vTableViewport: Directive<HTMLElement, string | false | undefined> = {
  mounted(host, binding) {
    if (typeof ResizeObserver === 'undefined' || typeof requestAnimationFrame === 'undefined') return
    const state: Bound = { selector: selectorOf(binding.value), last: -1, frame: 0, observer: null }
    state.observer = new ResizeObserver(() => schedule(host, state))
    state.observer.observe(host)
    const frame = host.closest('.frame')
    if (frame) state.observer.observe(frame)
    const scroller = host.closest('main')
    if (scroller) state.observer.observe(scroller)
    bound.set(host, state)
    schedule(host, state)
  },
  updated(host, binding) {
    const state = bound.get(host)
    if (!state) return
    state.selector = selectorOf(binding.value)
    schedule(host, state)
  },
  unmounted(host) {
    const state = bound.get(host)
    if (!state) return
    state.observer?.disconnect()
    if (state.frame !== 0) cancelAnimationFrame(state.frame)
    bound.delete(host)
  },
}
