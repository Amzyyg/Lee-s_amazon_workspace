// Offline presentation regression gates. These structural assertions do NOT claim screenshot or real-provider acceptance.
import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { createSSRApp, h } from 'vue'
import { renderToString } from 'vue/server-renderer'
import AgentAssetDialog from '../src/views/agent/AgentAssetDialog.vue'
import { reconcileSwitch } from '../src/views/agent/agentPresentationSwitch'
const view = (name: string): string => readFileSync(`src/views/agent/${name}`, 'utf8')

describe('approved prototype page grammar', () => {
  it('replaces default role/MCP/text-Skill master-detail managers with cards and explicit dialogs', () => {
    for (const name of ['AgentRoleManager.vue', 'AgentMcpManager.vue', 'AgentLibraryManager.vue']) {
      const text = view(name)
      assert.match(text, /grid-cards/, name)
      assert.match(text, /<AgentAssetDialog/, name)
      assert.doesNotMatch(text, /alm-masterdetail|alm-listcol|alm-detailcol|class="alm-split"/, name)
    }
    assert.match(view('AgentLibraryManager.vue'), /mem-list/)
    assert.match(view('AgentLibraryManager.vue'), /<AgentAssetDialog v-if="state.list.value"/, 'unloaded resources have no editor')
  })
  it('keeps document/product/scoped knowledge tables and separate editors, rather than an always-present form', () => {
    assert.match(view('AgentProductCards.vue'), /data-agent="product-card-list"/)
    assert.doesNotMatch(view('AgentProductCards.vue'), /class="aas-work"|aas-pane--list/)
    assert.match(view('AgentKnowledgeManager.vue'), /class="tbl-card" data-agent="knowledge-list"/)
    assert.doesNotMatch(view('AgentKnowledgeManager.vue'), /alm-listcol|alm-detailcol/)
    const docs = view('AgentDocLibrary.vue')
    assert.match(docs, /aria-label="按知识库筛选"/)
    assert.match(docs, /aria-label="按状态筛选"/)
    assert.match(docs, /<AgentAssetDialog :open="libForm.open"/)
    assert.ok(docs.indexOf('data-agent="kb-dropzone"') > docs.indexOf('<table class="tbl">'))
  })
  it('provides a file-tree/editor/preview package workspace and retains save/release/enable and explicit migration gates', () => {
    const text = view('AgentSkillPackages.vue')
    for (const marker of ['skill-cards','skill-editor','skill-tree','skill-release','skill-releases','skill-legacy','skill-ai']) assert.ok(text.includes(`data-agent="${marker}"`), marker)
    for (const cls of ['pkg-tree','pkg-pane','class="preview"']) assert.ok(text.includes(cls), cls)
    assert.match(text, /function guard\([\s\S]*?if \(dirty\.value\) leave\.value/)
    assert.match(text, /!item\.enabled && \(!item\.publishedVersion \|\| !publishedRunnable\(item\)\)/)
    assert.match(text, /configureSkill\(item\.id,\s*item\.version,\s*enabled,\s*item\.auto,\s*signal\)/)
    assert.match(text, /@click="migrateToSchema2"/)
    assert.doesNotMatch(text, /onMounted\([^)]*migrateToSchema2|class="aas-work"/)
  })
  it('separates channel and model cards, current/default identities, and explicit paid-test confirmation', () => {
    const text = view('AgentSettingsView.vue')
    for (const marker of ['channel-cards','model-cards','settings-current-pick','model-test-confirm']) assert.ok(text.includes(`data-agent="${marker}"`), marker)
    assert.match(text, /currentDefault\?\.channelId===channel.id/)
    assert.match(text, /current\?\.channelId===channel.id/)
    assert.match(text, /@click="testTarget=\{channel,model\}"/)
    assert.match(text, /@click="testTarget && runTest\(testTarget.channel,testTarget.model\)"/)
    assert.match(view('AgentChannelDrawer.vue'), /<AgentAssetDialog/)
    assert.match(view('AgentChannelDrawer.vue'), /focusModelId/)
  })
  it('preserves prototype implementation as a reference rather than importing its demo runtime', () => {
    for (const name of ['AgentChatView.vue','AgentSkillPackages.vue','AgentSettingsView.vue','AgentDocLibrary.vue','AgentRoleManager.vue']) assert.doesNotMatch(view(name), /prototype-data|prototype-assets|visual-fixtures|prototype-reference|localStorage\.setItem/, name)
    const css = view('agentPrototype.css')
    // Superseded centred 1180px / 24px page and 244px / 230px grids: the Amazon-reference rebuild keeps the same page grammar
    // (asset page, card grid, three-pane package workspace) but full width and compact.
    for (const rule of ['.asset-inner{max-width:none;margin:0;padding:12px 14px 32px}','.grid-cards{display:grid;grid-template-columns:repeat(auto-fill,minmax(260px,1fr));gap:10px}','.pkg{flex:1;min-height:0;display:grid;grid-template-columns:232px minmax(0,1fr) minmax(0,1fr);']) assert.ok(css.includes(rule), rule)
    assert.doesNotMatch(css, /max-width:1180px/, 'management pages are no longer capped to a centred column')
  })
  it('renders a closed, labelled native dialog without interpreting untrusted titles or saving on close', async () => {
    const html = await renderToString(createSSRApp({ render: () => h(AgentAssetDialog, { open: false, title: '<b>plain title</b>' }, () => 'preserved draft') }))
    assert.match(html, /<dialog[^>]*aria-labelledby=/)
    assert.doesNotMatch(html, /<dialog[^>]*\sopen(?:\s|>)/)
    assert.ok(html.includes('&lt;b&gt;plain title&lt;/b&gt;'))
    assert.ok(html.includes('preserved draft'))
    assert.match(view('AgentAssetDialog.vue'), /if \(!props.busy\) emit\('close'\)/)
    assert.doesNotMatch(view('AgentAssetDialog.vue'), /fetch\(|save\(|localStorage|innerHTML/)
  })
})

describe('authoritative native switch display', () => {
  it('waits for the actual result instead of retaining the browser optimistic toggle', async () => {
    const input = { checked: true, isConnected: true }; let stored = false; let calls = 0
    await reconcileSwitch({ currentTarget: input } as unknown as Event, () => stored, async requested => {
      calls++; assert.equal(requested, true); assert.equal(input.checked, false)
      stored = true
    })
    assert.equal(input.checked, true); assert.equal(calls, 1)
  })
  it('returns to the unchanged authoritative state on a rejected revision, without retrying', async () => {
    const input = { checked: true, isConnected: true }; let calls = 0
    await reconcileSwitch({ target: input } as unknown as Event, () => false, async () => { calls++ })
    assert.equal(input.checked, false); assert.equal(calls, 1)
  })
  it('restores the DOM but propagates a real failure instead of swallowing it', async () => {
    const input = { checked: false, isConnected: true }
    await assert.rejects(reconcileSwitch({ currentTarget: input } as unknown as Event, () => true, async () => { throw new Error('rejected') }), /rejected/)
    assert.equal(input.checked, true)
  })
  it('does not update a detached control after awaiting its result', async () => {
    const input = { checked: true, isConnected: true }; let stored = false
    await reconcileSwitch({ currentTarget: input } as unknown as Event, () => stored, async () => { input.isConnected = false; stored = true })
    assert.equal(input.checked, false)
  })
})
