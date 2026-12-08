// Inventory group entry point. The shared shell calls createPages(main, read) and routes the six existing nav ids
// to their own page object; every page owns its requests and dialogs, so stop() both aborts and clears them.
// Read-only: none of these contracts has a write action, so no write gate exists in this group.
import { createDomestic } from './domestic.js'
import { createFba } from './fba.js'
import { createAging } from './aging.js'
import { createTransit } from './transit.js'
import { createPromotions } from './promotions.js'
import { createReviews } from './reviews.js'

export const ROUTES = ['domestic', 'fba', 'aging', 'transit', 'promotions', 'reviews']

let styleLoaded = false

/** The group stylesheet is scoped to .next-inventory and injected once; the shell may also link it directly. */
function ensureStyle() {
  if (styleLoaded || typeof document === 'undefined' || !document.head || typeof import.meta === 'undefined') return
  styleLoaded = true
  try {
    const link = document.createElement('link')
    link.setAttribute('rel', 'stylesheet')
    link.setAttribute('href', new URL('./inventory.css', import.meta.url).href)
    document.head.append(link)
  } catch {
    styleLoaded = false
  }
}

export function createPages(main, read) {
  ensureStyle()
  return {
    domestic: createDomestic(main, read),
    fba: createFba(main, read),
    aging: createAging(main, read),
    transit: createTransit(main, read),
    promotions: createPromotions(main, read),
    reviews: createReviews(main, read),
  }
}

export { createDomestic, createFba, createAging, createTransit, createPromotions, createReviews }
