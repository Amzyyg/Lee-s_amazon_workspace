// The Agent's internal transport is plain JavaScript (agent/src/*.mjs) and owns its own tests. This is only the ambient
// shape the seam check needs to import it; the module is not bundled into the application.
declare module '*internal-service-fetch.mjs' {
  export const INTERNAL_SERVICE_ORIGIN: string
  export const INTERNAL_SERVICE_HEADER: string
  export function createInternalServiceFetch(internalKey: string, request?: typeof fetch): typeof fetch
}
