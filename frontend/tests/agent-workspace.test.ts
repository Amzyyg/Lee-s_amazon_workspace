// Standalone Agent workspace: routing bypass, single workbench entry and history-coherent exits.
// Offline source/helper evidence only (no browser, no network); it does not prove visual layout or live behaviour.
import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { NAVIGATION, isNavSubgroup } from '../src/config/navigation'
import { AGENT_ROUTE_NAMES, isAgentPath, planWorkbenchReturn } from '../src/views/agent/agentWorkspace'

const sources = import.meta.glob(['../src/App.vue', '../src/router/index.ts', '../src/views/agent/*.vue', '../src/views/agent/*.css'], { query: '?raw', import: 'default', eager: true }) as Record<string, string>
const src = (path: string): string => {
  const value = sources[`../src/${path}`]
  assert.ok(value !== undefined, path)
  return value
}

describe('Agent workspace bypasses the ERP shell', () => {
  it('App.vue renders standalone routes without AppShell and everything else inside it', () => {
    const app = src('App.vue')
    assert.match(app, /route\.meta\.standalone === true/)
    assert.match(app, /<RouterView v-if="standalone"/)
    assert.match(app, /<component :is="workbenchShell" v-else-if="workbenchShell !== null">/)
    assert.equal((app.match(/:is="workbenchShell"/g) ?? []).length, 1, 'the ERP shell is still used exactly once for all other routes')
  })

  it('only the Agent workspace routes are flagged standalone', () => {
    const router = src('router/index.ts')
    assert.equal((router.match(/standalone: true/g) ?? []).length, 2)
    for (const name of AGENT_ROUTE_NAMES) {
      const block = router.slice(router.indexOf(`name: '${name}'`))
      assert.match(block.slice(0, block.indexOf('},')), /standalone: true/, name)
    }
    assert.deepEqual([...AGENT_ROUTE_NAMES], ['business-agent', 'agent-console'])
  })

  it('the old research and VOC addresses redirect to the matching agent in agent-console', () => {
    const router = src('router/index.ts')
    assert.match(router, /path: '\/agent\/console\/:agent\?',\s*\n\s*name: 'agent-console'/)
    assert.match(router, /path: '\/agent\/category-research',\s*\n\s*name: 'category-research',\s*\n\s*redirect:[\s\S]*?agent: 'category'/)
    assert.match(router, /path: '\/agent\/product-research',\s*\n\s*name: 'product-research',\s*\n\s*redirect:[\s\S]*?agent: 'product'/)
    assert.match(router, /path: '\/agent\/voc-analysis',\s*\n\s*name: 'voc-analysis',\s*\n\s*redirect:[\s\S]*?agent: 'voc'/)
  })

  it('the workbench rail has business-agent and agent-console and no Agent settings entry', () => {
    const items = NAVIGATION.flatMap((group) => group.entries.flatMap((entry) => (isNavSubgroup(entry) ? entry.items : [entry])))
    assert.deepEqual(items.filter((item) => item.routeName.includes('agent')).map((item) => item.routeName), ['business-agent', 'agent-console'])
    const agentIndex = items.findIndex((item) => item.routeName === 'business-agent')
    assert.deepEqual(items.slice(agentIndex, agentIndex + 2).map((item) => item.routeName), ['business-agent', 'agent-console'])
  })

  it('the Agent view does not use the ERP frame, banners or global ERP stylesheet classes', () => {
    const text = src('views/agent/BusinessAgentView.vue')
    assert.doesNotMatch(text, /PageFrame|AppShell/)
  })
})

describe('Agent workspace history-coherent exits (pure helpers)', () => {
  it('recognises Agent paths only', () => {
    assert.equal(isAgentPath('/agent/business'), true)
    assert.equal(isAgentPath('/agent/business/settings'), true)
    assert.equal(isAgentPath('/agent/business?x=1'), true)
    assert.equal(isAgentPath('/agents'), false)
    assert.equal(isAgentPath('/sales'), false)
    assert.equal(isAgentPath(null), false)
  })

  it('returns to the workbench by stepping back only when the previous entry is an ERP page', () => {
    assert.deepEqual(planWorkbenchReturn('/sales'), { kind: 'back' })
    assert.deepEqual(planWorkbenchReturn('/advertising/campaigns?x=1'), { kind: 'back' })
    assert.deepEqual(planWorkbenchReturn('/agent/business'), { kind: 'push' }, 'from another Agent screen: do not bounce between Agent screens')
    assert.deepEqual(planWorkbenchReturn('/agent/business/settings'), { kind: 'push' })
    assert.deepEqual(planWorkbenchReturn(null), { kind: 'push' }, 'direct open / reload')
    assert.deepEqual(planWorkbenchReturn(undefined), { kind: 'push' })
    assert.deepEqual(planWorkbenchReturn('//evil.example/x'), { kind: 'push' })
    assert.deepEqual(planWorkbenchReturn('https://evil.example/x'), { kind: 'push' })
  })
})
