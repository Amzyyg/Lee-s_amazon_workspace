// Standalone Agent workspace: routing bypass, single workbench entry, history-coherent exits and the key UI controls.
// Offline source/helper evidence only (no browser, no network); it does not prove visual layout or live behaviour.
import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { NAVIGATION, isNavSubgroup } from '../src/config/navigation'
import { AGENT_ROUTE_NAMES, isAgentChatPath, isAgentPath, planChatReturn, planWorkbenchReturn } from '../src/views/agent/agentWorkspace'

const sources = import.meta.glob(['../src/App.vue', '../src/router/index.ts', '../src/views/agent/*.vue', '../src/views/agent/*.css', '../src/views/agent/useBoundedPop.ts', '../src/views/agent/agentNextModel.ts'], { query: '?raw', import: 'default', eager: true }) as Record<string, string>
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
    assert.match(app, /<AppShell v-else>/)
    assert.equal((app.match(/<AppShell\b/g) ?? []).length, 1, 'the ERP shell is still used exactly once for all other routes')
  })

  it('only the Agent routes (chat, settings, workflow library) are flagged standalone', () => {
    const router = src('router/index.ts')
    assert.equal((router.match(/standalone: true/g) ?? []).length, 3)
    for (const name of AGENT_ROUTE_NAMES) {
      const block = router.slice(router.indexOf(`name: '${name}'`))
      assert.match(block.slice(0, block.indexOf('},')), /standalone: true/, name)
    }
    assert.deepEqual([...AGENT_ROUTE_NAMES], ['agent-chat', 'agent-settings', 'agent-workflows'])
  })

  it('the workbench rail has one Agent link and no Agent settings entry', () => {
    const items = NAVIGATION.flatMap((group) => group.entries.flatMap((entry) => (isNavSubgroup(entry) ? entry.items : [entry])))
    assert.deepEqual(items.filter((item) => item.routeName.startsWith('agent')).map((item) => item.routeName), ['agent-chat'])
  })

  it('neither Agent view uses the ERP frame, banners or global ERP stylesheet classes', () => {
    for (const name of ['AgentChatView', 'AgentSettingsView', 'AgentTopBar']) {
      const text = src(`views/agent/${name}.vue`)
      assert.doesNotMatch(text, /PageFrame|AppShell/, name)
    }
    assert.doesNotMatch(src('views/agent/AgentChatView.vue'), /StateNotice/)
  })
})

describe('Agent workspace history-coherent exits (pure helpers)', () => {
  it('recognises Agent paths only', () => {
    assert.equal(isAgentPath('/agent'), true)
    assert.equal(isAgentPath('/agent/settings'), true)
    assert.equal(isAgentPath('/agent?x=1'), true)
    assert.equal(isAgentPath('/agents'), false)
    assert.equal(isAgentPath('/sales'), false)
    assert.equal(isAgentPath(null), false)
    assert.equal(isAgentChatPath('/agent'), true)
    assert.equal(isAgentChatPath('/agent/settings'), false)
  })

  it('returns to the workbench by stepping back only when the previous entry is an ERP page', () => {
    assert.deepEqual(planWorkbenchReturn('/sales'), { kind: 'back' })
    assert.deepEqual(planWorkbenchReturn('/advertising/campaigns?x=1'), { kind: 'back' })
    assert.deepEqual(planWorkbenchReturn('/agent'), { kind: 'push' }, 'from settings after chat: do not bounce between Agent screens')
    assert.deepEqual(planWorkbenchReturn('/agent/settings'), { kind: 'push' })
    assert.deepEqual(planWorkbenchReturn(null), { kind: 'push' }, 'direct open / reload')
    assert.deepEqual(planWorkbenchReturn(undefined), { kind: 'push' })
    assert.deepEqual(planWorkbenchReturn('//evil.example/x'), { kind: 'push' })
    assert.deepEqual(planWorkbenchReturn('https://evil.example/x'), { kind: 'push' })
  })

  it('returns from settings to the conversation by stepping back only when it is the previous entry', () => {
    assert.deepEqual(planChatReturn('/agent'), { kind: 'back' })
    assert.deepEqual(planChatReturn('/sales'), { kind: 'push' })
    assert.deepEqual(planChatReturn(null), { kind: 'push' })
    assert.deepEqual(planChatReturn('/agent/settings'), { kind: 'push' })
  })
})

describe('Agent workspace key controls and preserved semantics (source)', () => {
  const chat = src('views/agent/AgentChatView.vue')
  const bar = src('views/agent/AgentTopBar.vue')

  it('the standalone settings route keeps the top bar (workbench exit + back to chat); the chat uses ONE left navigation with the workbench exit, the WORKSPACE group and an EMBEDDED Model Settings entry', () => {
    assert.match(bar, /data-agent="back-workbench"/)
    assert.match(bar, /:to="\{name:'agent-settings'\}"/)
    assert.match(bar, /data-agent="to-chat"/)
    assert.match(src('views/agent/AgentSettingsView.vue'), /:is="embedded \? 'section' : AgentTopBar"[^>]*current="settings"/)
    assert.doesNotMatch(chat, /<AgentTopBar/, 'the chat has its own header; the top bar is not nested in it')
    assert.match(chat, /<aside id="agent-sessions" class="nav"/)
    assert.match(chat, /data-agent="section-nav"/)
    assert.doesNotMatch(chat, /agc-apprail/, 'the separate 60px app rail is gone')
    assert.match(chat, /data-agent="back-workbench"[^>]*@click="returnWorkbench"/, 'the navigation keeps the history-coherent workbench exit')
    assert.match(chat, /data-agent="side-settings"[^>]*@click="openView\('settings'\)"/, 'Model Settings opens the embedded view, not a route')
    assert.match(chat, /<AgentSettingsView v-if="settingsVisited" v-show="hub==='models'" embedded/)
    assert.match(chat, /<SessionControl variant="agent"\s*\/>/, 'logout stays in the navigation')
  })

  it('has the session list, new conversation, empty state, scope access, anchored composer with inline model controls, stop and the on-demand evidence list', () => {
    for (const marker of ['new-conversation', 'session-list', 'empty-state', 'model-chip', 'scope-chip', 'composer', 'stop', 'send', 'progress', 'evidence', 'compaction', 'scope-panel']) {
      assert.match(chat, new RegExp(`data-agent="${marker}"`), marker)
    }
    assert.doesNotMatch(chat, /data-agent="model-panel"/, 'the header model popup is gone: the model is chosen inline in the composer')
    assert.match(chat, /<details v-if="evidenceItems\.length"[^>]*:open="evidenceListOpen" @toggle="onEvidenceListToggle"/)
    assert.doesNotMatch(chat, /<details v-if="evidenceItems\.length" open /)
  })

  it('keeps the explicit scope loading, the lock after the first message and the isolation / privacy notices', () => {
    assert.match(chat, /@click="loadScopeOptions"/)
    assert.match(chat, /scopeLocked/)
    assert.match(chat, /agent\.scope\.lockedBound/)
    assert.match(chat, /agent\.scope\.lockedNone/)
    assert.match(chat, /agent\.scope\.dataWarn/)
    assert.match(chat, /agent\.scope\.isolation/)
    assert.doesNotMatch(chat, /data-agent="privacy-notice"|agent\.chat\.m1Title|agent\.chat\.m1Detail|agent\.chat\.m2BoundTitle|agent\.chat\.m2BoundDetail/, 'no bottom composer prose')
    // The scope options are fetched only by the explicit button: the mount hook must not call loadScopeOptions.
    const mounted = chat.slice(chat.indexOf('onMounted(async'), chat.indexOf('onBeforeUnmount'))
    assert.doesNotMatch(mounted, /loadScopeOptions/)
  })
})

describe('Agent workbench redesign: one sidebar, bounded asset workbenches, structured records (source)', () => {
  const chat = src('views/agent/AgentChatView.vue')
  const asset = (name: string): string => src(`views/agent/${name}`)

  it('puts the five approved hubs in the collapsible WORKSPACE group as in-page buttons; every older section is a secondary tab', () => {
    for (const name of ['chat', 'packages', 'documents', 'roles', 'mcp']) assert.match(chat, new RegExp(`\\{ name: '${name}', hub: '`), name)
    const model = src('views/agent/agentNextModel.ts')
    for (const name of ['packages', 'skills', 'methods', 'documents', 'cards', 'memory', 'knowledge', 'embedding', 'authoring', 'settings', 'models-embedding']) assert.match(model, new RegExp(`\\{ name: '${name}', label:`), `${name} is a reachable secondary tab`)
    const navStart=chat.indexOf('<nav id="agent-ws-list"'),nav=chat.slice(navStart,chat.indexOf('</nav>',navStart))
    assert.match(nav, /v-for="group in navGroups"/)
    assert.match(nav, /@click="openView\(item\.name\)"/)
    assert.doesNotMatch(nav, /router-link|router\.push/)
    assert.match(chat, /data-agent="workspace-toggle" aria-controls="agent-ws-list" :aria-expanded="!wsCollapsed"/, 'the WORKSPACE group is collapsible')
    assert.ok(navStart < chat.indexOf('data-agent="session-list"'), 'navigation above recent conversations')
    assert.match(chat, /data-agent="toggle-sessions-manage"[^>]*@click="sideOpen=!sideOpen"/)
    assert.match(chat, /data-agent="collapse-sessions"[^>]*@click="toggleRail"/)
    assert.match(chat, /<span class="cnt" :title="item\.hint">\{\{ item\.count \}\}<\/span>/)
  })

  it('puts task and Skill mode in explicit advanced controls and bounded native dialogs that retain state on close', () => {
    const start=chat.indexOf('id="agent-composer-advanced"'),bar=chat.slice(start,chat.indexOf('class="comp-foot"',start))
    assert.match(bar, /<AgentTaskPanel /);assert.match(bar, /<AgentAssetRuntime /)
    assert.match(chat,/data-agent="more-toggle"[^>]*:aria-expanded="moreOpen"/)
    for(const name of ['AgentTaskPanel.vue','AgentAssetRuntime.vue']){
      const text=asset(name);assert.match(text,/<AgentAssetDialog :open="panelOpen"/);assert.match(text,/function close\(\):void\{panelOpen.value=false\}/)
      assert.doesNotMatch(text.slice(text.indexOf('function close'),text.indexOf('onBeforeUnmount')),/fetch|save|load\(/)
    }
    const dialog=asset('AgentAssetDialog.vue'),css=asset('agentPrototype.css')
    assert.match(dialog,/@cancel.prevent="close"/);assert.match(dialog,/if \(!props.busy\) emit\('close'\)/)
    assert.match(css,/\.dlg\{[^}]*max-height:/);assert.match(css,/\.dlg-b\{[^}]*overflow-y:auto/)
  })

  it('replaces primary raw JSON with structured records; raw stored data stays an explicit secondary inspection', () => {
    assert.doesNotMatch(asset('AgentAssetAuthoring.vue'), /JSON\.stringify/, 'AI candidates are compared field by field / file by file')
    assert.doesNotMatch(asset('AgentRoleConfiguration.vue'), /JSON\.stringify/)
    assert.doesNotMatch(asset('AgentTaskPanel.vue'), /\{\{\s*detail\.(runs|skills|candidates|scope|budget|selection|role|evidenceIds)\s*\}\}|\{\{\s*item\s*\}\}/, 'no raw object interpolation in the task panel')
    const cards = asset('AgentProductCards.vue')
    assert.match(cards, /<table class="tbl">/)
    assert.match(cards, /<details class="advanced"><summary>\{\{ a\('rawInspect'\) \}\}<\/summary>/)
    assert.doesNotMatch(cards, /\{\{\s*draft\s*\}\}/)
    const roles = asset('AgentRoleManager.vue')
    assert.match(roles, /data-agent="role-config-compare"/)
    assert.match(roles, /<details class="advanced"><summary>\{\{a\('rawInspect'\)\}\}<\/summary>/)
  })

  it('gives cards and Skills explicit not-loaded / read / edit / dirty states and a hierarchical file navigator', () => {
    const cards = asset('AgentProductCards.vue')
    for (const marker of ['card-read', 'card-editor', 'card-dirty', 'card-history']) assert.match(cards, new RegExp(`data-agent="${marker}"`), marker)
    assert.match(cards, /a\('notLoaded'\)/)
    assert.match(cards, /function discard\(\): void \{ select\(current\.value\) \}/, 'discarding edits reuses the unsaved-draft guard')
    const skills = asset('AgentSkillPackages.vue')
    for (const marker of ['skill-tree', 'skill-editor', 'skill-start', 'skill-release', 'skill-releases', 'skill-dirty', 'skill-io']) assert.match(skills, new RegExp(`data-agent="${marker}"`), marker)
    assert.match(skills, /const treeRows = computed/)
    assert.match(skills, /webkitdirectory/)
    assert.match(skills, /@change="importFiles\(\$event,true\)"/)
    assert.match(skills, /defineExpose\(\{openResource:select\}\)/)
    const css = asset('agentPrototype.css')
    assert.match(css, /\.asset-scroll\{[^}]*overflow-y:auto/)
    assert.match(css, /\.dlg-form\{[^}]*display:flex;flex-direction:column/);assert.match(css,/\.dlg-b\{[^}]*overflow-y:auto/)
  })
})

describe('Agent workbench correction pass: on-demand inspector, honest save state, assembled labels, explicit panes (source + i18n)', () => {
  const chat = src('views/agent/AgentChatView.vue')
  const view = (name: string): string => src(`views/agent/${name}`)

  it('opens the right panel on Status and keeps only explicit entries that switch it to evidence or a tool', () => {
    assert.match(chat, /const panel = ref<PanelName \| null>\('status'\)/)
    for (const marker of ['header-evidence', 'toggle-tools', 'scope-chip', 'tab-status', 'tab-context']) assert.match(chat, new RegExp(`data-agent="${marker}"`), marker)
  })

  it('never shows a "saved" claim next to an unsaved draft', () => {
    const cards = view('AgentProductCards.vue')
    const footer = cards.slice(cards.indexOf('data-agent="card-save-state"'), cards.indexOf('</div>', cards.indexOf('data-agent="card-save-state"')))
    assert.match(footer, /dirty \? a\('stateUnsaved'\) : !current \? a\('stateNew'\) : a\('stateClean'\)/)
    assert.doesNotMatch(footer, /a\('saved'\)/)
  })

  it('assembles the new shell labels into the active dictionary (not only a source module)', async () => {
    const { t } = await import('../src/i18n')
    for (const key of ['agent.workspace.brand', 'agent.workspace.groupAssets', 'agent.workspace.groupAgent', 'agent.workspace.settingsChannels', 'agent.workspace.paneRead', 'agent.workspace.mcpReserved', 'agent.assets.stateUnsaved'] as const) {
      assert.equal(typeof t(key), 'string', key)
      assert.ok(t(key).length > 0, key)
    }
  })

  it('splits text Skills / memories / knowledge into explicit read and draft panes that both stay mounted', () => {
    for (const name of ['AgentLibraryManager.vue', 'AgentKnowledgeManager.vue']) {
      const text = view(name)
      assert.match(text, /const pane = ref<'read' \| 'form'>\('read'\)/, name)
      assert.match(text, /<form v-show="pane\s*===\s*'form'"/, name)
      assert.match(text, /<article v-if="active" v-show="pane\s*===\s*'read'"/, name)
      assert.ok(text.includes('<AgentAssetDialog') && (text.includes('v-if="state.list.value"') || text.includes('v-if="scope!==null && state.list.value"')),name)
      assert.doesNotMatch(text, /@click="pane\s*=\s*'(?:read|form)'[^"\n]*(?:save|cancelEdit|discard)\(/, `${name}: pane switches never save or discard`)
    }
    assert.match(view('AgentLibraryManager.vue'), /:data-agent="`\$\{family\}-manage-load`"/)
    assert.match(view('AgentKnowledgeManager.vue'), /data-agent="knowledge-manage-load"/)
  })

  it('gives Settings separate channel/model cards and on-demand dialogs, keeps MCP honestly reserved and wraps Methods quick prompts', () => {
    const settings = view('AgentSettingsView.vue')
    for (const marker of ['channel-cards', 'model-cards']) assert.match(settings, new RegExp(`data-agent="${marker}"`), marker)
    for (const panel of ['default', 'limits']) assert.ok(settings.includes(`@click="settingsPanel='${panel}'"`), `${panel}: opening only changes presentation state`)
    assert.doesNotMatch(settings, /ags-secnav|ags-top-grid/, 'the old settings manager is not the default presentation')
    assert.match(view('AgentMcpManager.vue'), /data-agent="mcp-reserved-banner"/)
    assert.match(view('AgentAuthoringPanel.vue'), /data-agent="authoring-steps"/)
    assert.match(view('AgentMethodAssistant.vue'),/class="actions" data-agent="method-ai-caps"/);assert.match(src('views/agent/agentPrototype.css'),/\.actions\{[^}]*flex-wrap:wrap/)
  })
})