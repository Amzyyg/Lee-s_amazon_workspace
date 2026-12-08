import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { defineConfig } from 'vite'
import vue from '@vitejs/plugin-vue'
import { createAuthGate, createBackendSessionVerifier, readAgentServiceKey } from './server/auth-gate.ts'

export default defineConfig(({ command }) => {
  // Read only in the Node dev server; never export credentials through VITE_* or define.
  const key: string | undefined = command === 'serve'
    ? JSON.parse(readFileSync(fileURLToPath(new URL('../private/backend.local.json', import.meta.url)), 'utf8')).LocalPreview.Key
    : undefined
  return {
    plugins: [vue(), {
      // The browser gate (frontend/server/auth-gate.ts) runs before Vite's proxy, so an unauthenticated request is refused
      // before any transport key is injected and before it reaches the API or the Agent. See docs/admin-login.md.
      name: 'local-api-auth-gate',
      configureServer(server) {
        if (!key) return
        const agentRuntime = fileURLToPath(new URL('../private/agent/runtime.json', import.meta.url))
        const gate = createAuthGate({
          localKey: key,
          // Read only this subproject's internal transport secret; it never reaches the browser or the API.
          readServiceKey: () => readAgentServiceKey(agentRuntime),
          verifySession: createBackendSessionVerifier(key),
        })
        server.middlewares.use((req, res, next) => { void gate(req, res, next) })
      },
    }],
    server: {
      host: '127.0.0.1', port: 5174, strictPort: true, cors: false,
      proxy: {
        '^/api/agent(?:/|$)': {
          target: 'http://127.0.0.1:5091', changeOrigin: true,
          configure(proxy) {
            proxy.on('proxyReq', req => {
              // Read only this subproject's internal transport key; never expose it to the browser.
              let agentKey = ''
              try {
                const runtime = JSON.parse(readFileSync(fileURLToPath(new URL('../private/agent/runtime.json', import.meta.url)), 'utf8'))
                if (typeof runtime.internalKey === 'string') agentKey = runtime.internalKey
              } catch { /* An unprepared Agent remains unauthorized, without affecting the workbench. */ }
              req.setHeader('X-Yfn-Agent-Key', agentKey)
              req.removeHeader('X-Yfn-Local-Key')
              req.removeHeader('X-Yfn-Internal-Service')
            })
          },
        },
        '/api': { target: 'http://127.0.0.1:5080',
          configure(proxy) {
            proxy.on('proxyReq', (req) => {
              // The API key is a transport key added by this gateway after the gate accepted the request.
              if (key) req.setHeader('X-Yfn-Local-Key', key)
            })
          },
        },
      },
    },
    preview: { host: '127.0.0.1', port: 4173, strictPort: true },
  }
})
