// Offline test runner. No network, no browser, no extra dependency.
// 1) Bundles every tests/**/*.test.ts with the installed Vite (SSR/node target) into .test-build/.
// 2) Runs the bundles with Node's built-in test runner (node:test).
// All fixtures are synthetic values (tests/fixtures.ts). Passing tests do NOT prove real API or data readiness.
import { spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, readdirSync, rmSync, statSync } from 'node:fs'
import { dirname, join, relative, resolve } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { build } from 'vite'
// Already a devDependency (used by vite.config.ts). It only lets the test bundle compile `.vue` single-file components so a
// test can execute a real component's setup(); it adds no dependency and changes nothing for tests that import no `.vue`.
import vue from '@vitejs/plugin-vue'

// The bundle is built with `ssr: true` only so Node can load it. Components must still be compiled as CLIENT components
// (plain `render`), otherwise they get an SSR-only `ssrRender` + a `useSSRContext()` shim and cannot be mounted. The plugin
// reads `ssr` from each hook's options argument, so force it to false for `.vue` modules.
function clientVue() {
  const plugin = vue()
  return {
    ...plugin,
    // load(id, options)
    load: { ...plugin.load, handler: function (id, opt) { return plugin.load.handler.call(this, id, { ...opt, ssr: false }) } },
    // transform(code, id, options)
    transform: { ...plugin.transform, handler: function (code, id, opt) { return plugin.transform.handler.call(this, code, id, { ...opt, ssr: false }) } },
  }
}

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const testsDir = join(root, 'tests')
const outDir = join(root, '.test-build')

function collect(dir) {
  const found = []
  for (const name of readdirSync(dir)) {
    const full = join(dir, name)
    if (statSync(full).isDirectory()) found.push(...collect(full))
    else if (name.endsWith('.test.ts')) found.push(full)
  }
  return found
}

// Optional narrow run: `node tests/run.mjs --only <substring>` keeps the test files whose relative path contains it.
// Without the flag every test file runs, exactly as before.
const onlyIndex = process.argv.indexOf('--only')
const only = onlyIndex >= 0 ? process.argv[onlyIndex + 1] : null
const files = collect(testsDir)
  .filter((file) => only === null || only === undefined || relative(testsDir, file).includes(only))
  .sort()
if (files.length === 0) {
  console.error('No test files found under tests/.')
  process.exit(1)
}

const input = Object.fromEntries(files.map((file) => [relative(testsDir, file).replace(/\.test\.ts$/, '').replace(/[\\/]/g, '__'), file]))
// Test-only dictionary bootstrap (see the run at the bottom): not a suite, so it is not part of `bundles`.
input['i18n-bootstrap'] = join(testsDir, 'i18n-fixture.ts')

if (existsSync(outDir)) rmSync(outDir, { recursive: true, force: true })
mkdirSync(outDir, { recursive: true })

await build({
  root,
  configFile: false,
  logLevel: 'warn',
  plugins: [clientVue()],
  build: {
    ssr: true,
    outDir,
    emptyOutDir: true,
    minify: false,
    sourcemap: false,
    target: 'es2022',
    rollupOptions: {
      input,
      output: { format: 'es', entryFileNames: '[name].mjs', chunkFileNames: 'chunks/[name]-[hash].mjs' },
    },
  },
})

const bootstrap = join(outDir, 'i18n-bootstrap.mjs')
const bundles = Object.keys(input).filter((name) => name !== 'i18n-bootstrap').map((name) => join(outDir, `${name}.mjs`))
// Every suite but route-i18n starts with the on-demand dictionaries registered (tests/i18n-fixture.ts). The route suite
// runs WITHOUT it: it proves the router's own mapping loads what each route renders.
const routeBundles = bundles.filter((bundle) => bundle.includes('route-i18n'))
const otherBundles = bundles.filter((bundle) => !bundle.includes('route-i18n'))
const run = (files, args) => spawnSync(process.execPath, ['--test', '--test-reporter=spec', ...args, ...files], { stdio: 'inherit', cwd: root })
let status = 0
if (otherBundles.length > 0) {
  const result = run(otherBundles, ['--import', pathToFileURL(bootstrap).href])
  status = result.status ?? 1
}
if (status === 0 && routeBundles.length > 0) {
  const result = run(routeBundles, [])
  status = result.status ?? 1
}

if (!process.env.KEEP_TEST_BUILD) rmSync(outDir, { recursive: true, force: true })
process.exit(status)
