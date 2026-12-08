// Minimal ambient surface for the Node built-ins used by the local API gate and its offline checks. Signatures follow
// Node's APIs; there is no runtime implementation and no new dependency. `node:fs` merges with tests/shim.d.ts.
declare module 'node:crypto' {
  export function timingSafeEqual(left: Uint8Array, right: Uint8Array): boolean
}

declare module 'node:fs' {
  export function mkdtempSync(prefix: string): string
  export function rmSync(path: string, options?: { recursive?: boolean; force?: boolean }): void
  export function writeFileSync(path: string, data: string): void
}

declare module 'node:os' {
  export function tmpdir(): string
}

declare module 'node:path' {
  export function join(...parts: string[]): string
}
