import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { defineConfig } from 'vite'
import vue from '@vitejs/plugin-vue'
import { createAuthGate, createBackendSessionVerifier } from './server/auth-gate.ts'

export default defineConfig(({ command }) => {
  // Read only in the Node dev server; never export credentials through VITE_* or define.
  const key: string | undefined = command === 'serve'
    ? JSON.parse(readFileSync(fileURLToPath(new URL('../private/backend.local.json', import.meta.url)), 'utf8')).LocalPreview.Key
    : undefined
  return {
    plugins: [vue(), {
      // The browser gate (frontend/server/auth-gate.ts) runs before Vite's proxy, so an unauthenticated request is refused
      // before any transport key is injected and before it reaches the API. See docs/admin-login.md.
      name: 'local-api-auth-gate',
      configureServer(server) {
        if (!key) return
        const gate = createAuthGate({
          localKey: key,
          verifySession: createBackendSessionVerifier(key),
        })
        server.middlewares.use((req, res, next) => { void gate(req, res, next) })
      },
    }],
    server: {
      host: '127.0.0.1', port: 5174, strictPort: true, cors: false,
      proxy: {
        // Business Agent v2 has its own loopback service; the browser session gate still runs first.
        // No transport key is injected: keep Origin and Cookie, clear Authorization and every inbound X-Yfn-* header.
        '^/api/agent/v2/': {
          target: 'http://127.0.0.1:5092', changeOrigin: true,
          configure(proxy) {
            proxy.on('proxyReq', req => {
              req.removeHeader('Authorization')
              for (const name of req.getHeaderNames()) {
                if (name.toLowerCase().startsWith('x-yfn-')) req.removeHeader(name)
              }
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
    // Stable vendor chunk for the core Vue framework; Element Plus, ECharts/ZRender (src/components/metrics/chartEngineBundle.ts)
    // and app code split by static reachability so route-local Element Plus widgets and MessageBox never join startup chunks.
    build: {
      rollupOptions: {
        output: {
          manualChunks(id: string) {
            if (!id.includes('node_modules')) return null
            if (/[\\/]node_modules[\\/](vue|@vue|vue-router|pinia)[\\/]/.test(id)) return 'vendor-vue'
            return null
          },
        },
      },
    },
    preview: { host: '127.0.0.1', port: 4173, strictPort: true },
  }
})
