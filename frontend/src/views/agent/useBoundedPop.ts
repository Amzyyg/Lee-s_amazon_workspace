import { onBeforeUnmount, type Ref } from 'vue'

/**
 * Presentation only: keeps an upward `.aas-pop` sheet (task panel / Skill mode) inside the space between the
 * workspace header and its anchor row above the composer. CSS alone cannot know how far above the composer the
 * sheet is anchored, so while the sheet is open this measures that gap and exposes it as `--aas-pop-max` on the
 * `<details>` element (the CSS cap is the fallback). It never reads, loads, saves or changes any state; listeners
 * and observers exist only while the sheet is open and are removed on close and unmount.
 */
export function useBoundedPop(root: Ref<HTMLDetailsElement | null>, options: { gap?: number; max?: number; min?: number } = {}): { onToggle: () => void } {
  const gap = options.gap ?? 8, max = options.max ?? 600, min = options.min ?? 96
  let observer: ResizeObserver | null = null
  let listening = false

  function measure(): void {
    const el = root.value
    if (!el || !el.open) return
    const body = el.querySelector<HTMLElement>('.aas-pop__body')
    // The sheet is positioned against its nearest positioned ancestor (the dock row); its top is where the sheet ends.
    const anchor = (body?.offsetParent as HTMLElement | null) ?? el
    const main = el.closest('main')
    const header = main?.querySelector(':scope > header') ?? null
    const limit = Math.max(0, header ? header.getBoundingClientRect().bottom : main ? main.getBoundingClientRect().top : 0)
    const available = Math.floor(anchor.getBoundingClientRect().top - gap - limit - gap)
    el.style.setProperty('--aas-pop-max', `${Math.max(min, Math.min(max, available))}px`)
  }

  function stop(): void {
    observer?.disconnect()
    observer = null
    if (listening && typeof window !== 'undefined') window.removeEventListener('resize', measure)
    listening = false
    root.value?.style.removeProperty('--aas-pop-max')
  }

  function onToggle(): void {
    const el = root.value
    if (!el || !el.open) { stop(); return }
    measure()
    if (!listening && typeof window !== 'undefined') { window.addEventListener('resize', measure); listening = true }
    if (!observer && typeof ResizeObserver !== 'undefined') {
      // The composer growing (autosize) or the chips wrapping moves the anchor row: re-measure.
      const anchor = (el.querySelector<HTMLElement>('.aas-pop__body')?.offsetParent as HTMLElement | null) ?? el
      observer = new ResizeObserver(measure)
      observer.observe(anchor)
      if (anchor.parentElement) observer.observe(anchor.parentElement)
    }
  }

  onBeforeUnmount(stop)
  return { onToggle }
}
