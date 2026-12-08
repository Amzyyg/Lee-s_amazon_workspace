// Plain-object Vue host support only. Tests must expose lifecycle errors instead of swallowing them.
import assert from 'node:assert/strict'
import { after, before } from 'node:test'
class HostDocument { activeElement = null }
export function nativeHostGlobals() {
  const previous = Object.getOwnPropertyDescriptor(globalThis, 'Document'), errors: unknown[] = []
  before(() => { Object.defineProperty(globalThis, 'Document', { value: HostDocument, configurable: true }) })
  after(() => { if (previous) Object.defineProperty(globalThis, 'Document', previous); else Reflect.deleteProperty(globalThis, 'Document'); assert.deepEqual(errors, [], 'render and lifecycle errors') })
  return (error: unknown) => { errors.push(error) }
}
export function nativeHostNode<T extends object>(node: T): T & { getRootNode: () => HostDocument; open: boolean; showModal: () => void; close: () => void } {
  return Object.assign(node, { getRootNode: () => new HostDocument(), open: false, showModal() { this.open = true }, close() { this.open = false } })
}
