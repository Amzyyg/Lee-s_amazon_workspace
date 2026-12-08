// Same-document router shared by every migrated page.
//
// One page object is active at a time: { enter(), stop(), canLeave?() }. The router
//   - stops the previous page before entering the next one, so its requests, dialogs and timers are released;
//   - awaits an optional async canLeave() *before* stop(); a resolved `false` cancels the leave, restores the
//     previously accepted URL and keeps the page (and its draft) untouched;
//   - fails closed when canLeave() throws or rejects: the page, its draft and the accepted URL are kept and
//     `onLeaveBlocked` is told, so the shell can show the refusal instead of losing the page silently;
//   - commits the location that is current *after* the guard resolved, never the one it started with, so a
//     further navigation during the wait enters exactly the final target once and page/URL cannot disagree;
//   - treats a `#hash` + query change as a page restart when the accepted search changed, and ignores the
//     second event of a popstate/hashchange pair for the same location, so no page is started twice;
//   - follows URLs written by the page itself through history.pushState/replaceState (see anchorHistory), so a
//     declined leave returns to the last URL the page actually accepted, not a stale snapshot.
//
// It is DOM-free: readUrl/writeUrl/subscribe, the entry hooks and the optional onLeaveBlocked reporter are
// injected, which also makes the routing rules testable without a browser.

/** URL identity used for "did anything that concerns the pages change": the hash only carries the route id. */
const keyOf = url => {
  const text = String(url ?? '')
  const hash = text.indexOf('#')
  return hash === -1 ? text : text.slice(0, hash)
}

export function createRouter({ pages, resolve, readUrl, writeUrl, subscribe, beforeEnter, afterEnter, onLeaveBlocked }) {
  let active = null
  let activeUrl = null
  let accepted = readUrl()
  let inFlight = null
  let queued = false

  const pageOf = id => (id === null ? null : pages[id] ?? null)

  function teardown(id) {
    const page = pageOf(id)
    if (page && typeof page.stop === 'function') {
      try { page.stop() } catch { /* a page must not break the routing loop */ }
    }
  }

  /** Tells the shell that a page could not confirm leaving; a throwing reporter must not break the loop. */
  function reportBlocked(previous, target, error) {
    if (typeof onLeaveBlocked === 'function') {
      try { onLeaveBlocked(previous, target, error) } catch { /* routing continues regardless */ }
      return
    }
    console.error('Leaving the page was refused:', previous, '->', target, error instanceof Error ? error.message : error)
  }

  /** Commits the current location. Returns false when the leave was refused and the page and URL were kept. */
  async function transition() {
    const current = pageOf(active)
    if (current && typeof current.canLeave === 'function') {
      let allowed
      try {
        allowed = await current.canLeave()
      } catch (error) {
        // Fail closed: a guard that cannot answer is never permission to leave; keep page, draft and anchor.
        const refused = resolve(readUrl())
        if (readUrl() !== accepted) writeUrl(accepted)
        reportBlocked(active, refused, error)
        return false
      }
      if (allowed === false) {
        if (readUrl() !== accepted) writeUrl(accepted)
        return false
      }
    }
    // The URL may have moved while the guard was pending: only its final value is committed.
    const target = readUrl()
    const next = resolve(target)
    if (next === active && keyOf(target) === keyOf(activeUrl)) {
      // The accepted page again (the navigation was undone while the guard waited): restart nothing.
      if (target !== activeUrl) { activeUrl = target; accepted = target }
      return true
    }
    const previous = active
    teardown(previous)
    active = next
    activeUrl = target
    if (typeof beforeEnter === 'function') beforeEnter(previous, next)
    const page = pageOf(next)
    // A page that fails to render must not leave the shell without a usable navigation loop.
    if (page && typeof page.enter === 'function') {
      try { page.enter() } catch (error) { console.error('Page failed to start:', next, error instanceof Error ? error.message : '') }
    }
    // The page may normalise its own URL (replaceState) or push a state during enter(); follow it.
    activeUrl = readUrl()
    accepted = activeUrl
    if (typeof afterEnter === 'function') afterEnter(previous, next)
    return true
  }

  /** Brings the active page in line with the current URL. Coalesces overlapping events into one run. */
  function sync() {
    if (inFlight !== null) { queued = true; return inFlight }
    inFlight = (async () => {
      try {
        do {
          queued = false
          const url = readUrl()
          const id = resolve(url)
          if (id === active && keyOf(url) === keyOf(activeUrl)) {
            // Same page and same search: adopt a cosmetic URL change (e.g. #overview on a hashless entry) only.
            if (url !== activeUrl) { activeUrl = url; accepted = url }
            continue
          }
          await transition()
        } while (queued)
      } finally {
        inFlight = null
      }
    })()
    return inFlight
  }

  /** History written by the page itself: the URL it just set becomes the anchor for a later declined leave. */
  function anchor(url = readUrl()) {
    accepted = url
    if (resolve(url) === active) activeUrl = url
  }

  function start() {
    if (typeof subscribe === 'function') subscribe(() => { void sync() })
    return sync()
  }

  return {
    start,
    sync,
    anchor,
    get active() { return active },
    get accepted() { return accepted },
    get activeUrl() { return activeUrl },
  }
}

/** Lets a page-called history.pushState/replaceState update the router's accepted anchor without an event. */
export function anchorHistory(history, router) {
  for (const name of ['pushState', 'replaceState']) {
    const original = history?.[name]
    if (typeof original !== 'function') continue
    history[name] = function patched(...args) {
      const result = original.apply(this, args)
      router.anchor()
      return result
    }
  }
  return history
}
