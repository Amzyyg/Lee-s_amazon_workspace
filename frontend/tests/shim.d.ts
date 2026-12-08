// Minimal ambient surface for the Node built-ins actually used by offline tests.
// No runtime implementation and no new dependency; signatures follow Node's APIs.
declare module 'node:test' {
  interface TestContext {
    mock: { method<T extends object, K extends keyof T>(object: T, key: K, implementation?: T[K]): T[K] }
    after(fn: () => void | Promise<void>): void
  }
  type TestFn = (context: TestContext) => void | Promise<void>
  export function describe(name: string, fn: () => void): void
  export function it(name: string, fn: TestFn): void
  export function test(name: string, fn: TestFn): void
  export function before(fn: TestFn): void
  export function after(fn: TestFn): void
  export function beforeEach(fn: TestFn): void
  export function afterEach(fn: TestFn): void
}

declare module 'node:assert/strict' {
  type ErrorMatcher = RegExp | (new (...args: never[]) => Error) | ((error: any) => boolean) | Record<string, unknown>
  interface Assert {
    (value: unknown, message?: string): asserts value
    ok(value: unknown, message?: string): asserts value
    fail(message?: string): never
    equal(actual: unknown, expected: unknown, message?: string): void
    notEqual(actual: unknown, expected: unknown, message?: string): void
    deepEqual(actual: unknown, expected: unknown, message?: string): void
    match(actual: string, expected: RegExp, message?: string): void
    doesNotMatch(actual: string, expected: RegExp, message?: string): void
    doesNotThrow(fn: () => unknown, message?: string): void
    throws(fn: () => unknown, expected?: ErrorMatcher | string, message?: string): void
    rejects(fn: Promise<unknown> | (() => Promise<unknown>), expected?: ErrorMatcher | string, message?: string): Promise<void>
  }
  const assert: Assert
  export default assert
}

declare module 'node:fs' {
  export function readFileSync(path: string | URL, encoding: 'utf8' | 'utf-8'): string
}

declare const Buffer: { from(input: string, encoding?: 'base64' | 'utf8'): { toString(encoding: 'utf8' | 'base64'): string } }
