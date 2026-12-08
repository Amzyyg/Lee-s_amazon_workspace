// Master-data group entry: goals / listings / shops / personnel.
// createPages(main, read, transport?) -> { goals, listings, shops, personnel }, each { enter(), stop() }
// plus an optional async canLeave() (resolves boolean) where real unsaved edits or in-flight writes exist.
// The shell awaits canLeave() before stop() and before undoing a declined hash/query navigation.
// `read` is the shell reader (GET when the payload is null, POST otherwise); the optional `transport.request`
// supplies PUT/PATCH/DELETE, multipart uploads and binary downloads for the exact documented endpoints.
import { createClient } from './net.js'
import { createGoalsPage } from './goals.js'
import { createListingsPage } from './listings.js'
import { createShopsPage } from './shops.js'
import { createPersonnelPage } from './personnel.js'

export function createPages(main, read, transport = null) {
  if (typeof read !== 'function') throw new TypeError('createPages(main, read) requires the shell reader function')
  const client = createClient(read, transport)
  return {
    goals: createGoalsPage(main, client),
    listings: createListingsPage(main, client),
    shops: createShopsPage(main, client),
    personnel: createPersonnelPage(main, client),
  }
}

export default createPages