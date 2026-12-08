/// <reference types="vite/client" />

interface ImportMetaEnv {
  /** API base path. Parent-owned. Defaults to "/api" when absent. */
  readonly VITE_API_BASE?: string
}

interface ImportMeta {
  readonly env: ImportMetaEnv
}
