// Follow-the-latest behaviour of ONE scroll container (the task timeline list). Following is on by default: new or growing
// content keeps the list pinned to its bottom. A reader who scrolls up pauses following (no yank on the next poll) until they
// scroll back near the bottom or explicitly resume ("回到最新"). Only this container's scrollTop is written — never the page,
// window or any ancestor. No timers, observers or global listeners: the caller binds onScroll / onWheel on the element itself,
// so nothing outlives the component; dispose() only makes late calls no-ops.
import { ref, type Ref } from 'vue'

export interface ScrollBox {
  scrollTop: number
  readonly scrollHeight: number
  readonly clientHeight: number
}

/** Distance (px) from the bottom still treated as "at the latest" (same order as the ordinary chat's 120 px rule). */
export const FOLLOW_SLACK_PX = 80

export const distanceFromBottom = (box: ScrollBox): number => Math.max(0, box.scrollHeight - box.scrollTop - box.clientHeight)

export function useFollowScroll(box: Ref<ScrollBox | null>) {
  const following = ref(true)
  /** Content changed while following was paused (shown on the resume control). */
  const unseen = ref(false)
  let active = true
  /** Last reader position while the list was visible; restored when a hidden (display:none) panel is shown again. */
  let lastTop = 0

  const visible = (el: ScrollBox): boolean => el.clientHeight > 0

  function stick(): void {
    const el = box.value
    if (!active || !el) return
    el.scrollTop = el.scrollHeight
    if (visible(el)) lastTop = el.scrollTop
  }

  /** Scroll event of the container: follow again near the bottom, pause when the reader moved away from it. */
  function onScroll(): void {
    const el = box.value
    if (!active || !el || !visible(el)) return
    lastTop = el.scrollTop
    const near = distanceFromBottom(el) <= FOLLOW_SLACK_PX
    following.value = near
    if (near) unseen.value = false
  }

  /** An upward wheel gesture pauses immediately (before the scroll event), so a concurrent update cannot pull the reader back. */
  function onWheel(event: { deltaY: number }): void {
    const el = box.value
    if (!active || !el || event.deltaY >= 0 || el.scrollHeight <= el.clientHeight || el.scrollTop <= 0) return
    following.value = false
  }

  /** Call after the DOM reflects new/grown content: pins to the bottom while following, otherwise only marks unseen content. */
  function contentChanged(): void {
    if (!active) return
    if (following.value) stick()
    else unseen.value = true
  }

  /** Re-evaluates after a local layout change (e.g. a process detail expanded) without moving the reader. */
  function measure(): void {
    const el = box.value
    if (!active || !el || !visible(el)) return
    if (distanceFromBottom(el) > FOLLOW_SLACK_PX) following.value = false
  }

  /** The panel became visible again: following lands on the latest, a paused reader gets their position back. */
  function shown(): void {
    const el = box.value
    if (!active || !el) return
    if (following.value) stick()
    else el.scrollTop = lastTop
  }

  /** Explicit "回到最新" (and a task change): follow again and jump to the bottom. */
  function resume(): void {
    following.value = true
    unseen.value = false
    stick()
  }

  function dispose(): void {
    active = false
  }

  return { following, unseen, onScroll, onWheel, contentChanged, measure, shown, resume, dispose }
}
