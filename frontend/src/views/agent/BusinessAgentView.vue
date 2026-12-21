<script setup lang="ts">
import { useRouter } from 'vue-router'
import SessionControl from '../../components/auth/SessionControl.vue'
import InventoryEvidenceDrawer from '../inventory/InventoryEvidenceDrawer.vue'
import { planWorkbenchReturn, WORKBENCH_PATH } from './agentWorkspace'
import {
  BusinessMarkdown,
  formatElapsedMs,
  formatTimestamp,
  renderToolCard,
  TURN_STATUS_LABELS,
  useBusinessAgent,
  type ProbePhase,
  type RenderedEvidenceRow,
  type RenderedToolCard,
  type SheetTab,
  type V2SessionMessage,
  type V2ToolRecord,
} from './useBusinessAgent'

const router = useRouter()
const agent = useBusinessAgent()
const {
  modelsLoading,
  modelsError,
  toolsCatalog,
  toolsLoading,
  toolsError,
  sessionsLoading,
  sessionsError,
  sessionSearch,
  currentSession,
  sessionLoading,
  sessionError,
  creatingSession,
  selectedChannel,
  selectedModel,
  starterSku,
  composerInput,
  composerFocused,
  sending,
  stopping,
  streamResumed,
  streamDisconnected,
  actionError,
  httpNoticeVisible,
  mobileSidebarOpen,
  activeSheet,
  expandedTools,
  copiedKey,
  evidenceTarget,
  probes,
  probing,
  probeError,
  channels,
  currentChannelModels,
  selectedModelItem,
  hasAnyReadyModel,
  runningCount,
  atTurnLimit,
  currentRunning,
  filteredSessionGroups,
  starterTemplates,
  activeDividers,
  showLiveBubble,
  liveRenderedTools,
  inspectedCard,
  sendBlockReason,
  canSend,
  loadBootstrap,
  refreshSessions,
  createNewSession,
  selectSession,
  jumpToRunningSession,
  sendPrompt,
  stopCurrentTurn,
  reconnectFromCursor,
  onChannelChange,
  onModelChange,
  pickChannelModel,
  applyStarterPrompt,
  refillPrompt,
  handleCopy,
  toggleToolExpand,
  openToolInspector,
  openInventoryEvidence,
  clearEvidenceTarget,
  onComposerFocus,
  onComposerBlur,
  runProbes,
  stopProbes,
} = agent

function returnToWorkbench(): void {
  const prev = router.options.history.state?.back
  if (planWorkbenchReturn(prev).kind === 'back') router.back()
  else void router.push(WORKBENCH_PATH)
}

function openSheet(tab: SheetTab): void {
  mobileSidebarOpen.value = false
  activeSheet.value = activeSheet.value === tab ? null : tab
}

function closeOverlays(): void {
  mobileSidebarOpen.value = false
  activeSheet.value = null
}

function dividersAfter(messageCount: number): string[] {
  return activeDividers.value.filter((d) => d.afterMessageCount === messageCount).map((d) => d.text)
}

function cardsOfMessage(tools: readonly V2ToolRecord[]): RenderedToolCard[] {
  return tools.map((tool, idx) => renderToolCard(tool, idx))
}

function isToolExpanded(prefix: string, card: RenderedToolCard): boolean {
  const key = `${prefix}-${card.index}`
  if (key in expandedTools) return Boolean(expandedTools[key])
  return card.rows.length > 0
}

function onToggleTool(prefix: string, card: RenderedToolCard): void {
  toggleToolExpand(`${prefix}-${card.index}`, !isToolExpanded(prefix, card))
}

function prevUserText(messages: readonly V2SessionMessage[], assistantIdx: number): string {
  for (let i = assistantIdx - 1; i >= 0; i--) {
    const m = messages[i]
    if (m && m.role === 'user') return m.content
  }
  return ''
}

function onEvidenceRowClick(row: RenderedEvidenceRow): void {
  if (row.rowTarget) openInventoryEvidence(row.rowTarget)
}

function onSelectChannel(e: Event): void {
  onChannelChange((e.target as HTMLSelectElement).value)
}

function onSelectModel(e: Event): void {
  onModelChange((e.target as HTMLSelectElement).value)
}

function onComposerKeydown(e: KeyboardEvent): void {
  if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) {
    e.preventDefault()
    if (canSend.value) void sendPrompt()
  }
}

function probeBadgeClass(phase: ProbePhase): string {
  if (phase === 'pass') return 'ba-badge--blue'
  if (phase === 'fail') return 'ba-badge--rose'
  if (phase === 'running' || phase === 'unsupported') return 'ba-badge--amber'
  return 'ba-badge--slate'
}

function probeBadgeText(phase: ProbePhase): string {
  const map: Record<ProbePhase, string> = {
    idle: '未测试',
    running: '测试中',
    pass: '通过',
    fail: '未通过',
    unsupported: '不支持',
    stopped: '已停止',
  }
  return map[phase]
}
</script>

<template>
  <div class="ba-page" data-agent="business-agent">
    <header class="ba-topbar">
      <button
        type="button"
        class="ba-menu-toggle"
        aria-label="打开对话记录"
        @click="mobileSidebarOpen = !mobileSidebarOpen"
      >
        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true">
          <path d="M4 6h16M4 12h16M4 18h16" />
        </svg>
      </button>

      <a :href="WORKBENCH_PATH" class="ba-btn" data-agent="return-workbench" @click.prevent="returnToWorkbench">
        <span>← 返回</span><span class="ba-hide-mobile">工作台</span>
      </a>

      <h1 class="ba-title">经营 Agent</h1>

      <button
        type="button"
        class="ba-concurrency"
        :class="{ 'is-busy': runningCount > 0, 'is-full': atTurnLimit }"
        :disabled="runningCount === 0"
        :title="runningCount > 0 ? '点击定位运行中的对话' : '当前无运行中的任务（上限 2 条）'"
        @click="jumpToRunningSession"
      >
        <span class="ba-concurrency__dot" aria-hidden="true"></span>
        <span class="ba-num">{{ atTurnLimit ? '并发已满 2/2' : `运行中 ${runningCount}/2` }}</span>
      </button>

      <div class="ba-spacer"></div>

      <button
        type="button"
        class="ba-btn"
        :class="{ 'is-active': activeSheet === 'models' }"
        @click="openSheet('models')"
      >
        <span>渠道与探针</span>
        <span v-if="selectedModelItem" class="ba-btn__sub ba-hide-tablet ba-mono">
          {{ selectedChannel }}/{{ selectedModel }}
        </span>
      </button>

      <button
        type="button"
        class="ba-btn"
        :class="{ 'is-active': activeSheet === 'tools' }"
        @click="openSheet('tools')"
      >
        <span>只读工具</span>
        <span v-if="toolsCatalog.length > 0" class="ba-pill-cnt ba-num">{{ toolsCatalog.length }}</span>
      </button>

      <SessionControl variant="agent" />
    </header>

    <div class="ba-body">
      <aside class="ba-sidebar" :class="{ 'is-mobile-open': mobileSidebarOpen }" aria-label="对话列表">
        <div class="ba-sidebar__mhead">
          <strong>经营 Agent · 对话</strong>
          <button type="button" class="ba-icon-close" aria-label="关闭对话列表" @click="mobileSidebarOpen = false">×</button>
        </div>

        <div class="ba-sidebar__actions">
          <button type="button" class="ba-new-btn" :disabled="creatingSession" @click="createNewSession()">
            <span>{{ creatingSession ? '正在新建…' : '+ 新建对话' }}</span>
          </button>
          <button
            type="button"
            class="ba-btn ba-btn--icon"
            :disabled="sessionsLoading"
            title="刷新对话列表"
            aria-label="刷新对话列表"
            @click="refreshSessions()"
          >
            ↻
          </button>
        </div>

        <input
          v-model="sessionSearch"
          type="search"
          class="ba-search-input"
          placeholder="搜索对话标题…"
          aria-label="搜索对话标题"
        />

        <div v-if="sessionsError" class="ba-side-alert" role="alert">
          <span>{{ sessionsError }}</span>
          <button type="button" class="ba-link-btn" @click="refreshSessions()">重试</button>
        </div>

        <div v-else-if="sessionsLoading && filteredSessionGroups.length === 0" class="ba-side-empty">
          正在读取会话列表…
        </div>

        <div v-else-if="filteredSessionGroups.length === 0" class="ba-side-empty">
          {{ sessionSearch.trim() ? '无匹配标题的对话' : '暂无对话记录，直接提问即可创建' }}
        </div>

        <div v-else class="ba-session-groups">
          <div v-for="group in filteredSessionGroups" :key="group.label" class="ba-session-group">
            <div class="ba-sidebar__title">{{ group.label }}</div>
            <button
              v-for="item in group.items"
              :key="item.id"
              type="button"
              class="ba-session-item"
              :class="{ 'is-active': currentSession?.id === item.id }"
              @click="selectSession(item.id)"
            >
              <span class="ba-session-item__top">
                <span v-if="item.status === 'running'" class="ba-pulse-dot" aria-label="运行中"></span>
                <span class="ba-session-item__name">{{ item.title || '新对话' }}</span>
              </span>
              <span class="ba-session-item__meta">
                <span>{{ TURN_STATUS_LABELS[item.status] ?? item.status }}</span>
                <span v-if="item.updatedAt" class="ba-num">· {{ formatTimestamp(item.updatedAt) }}</span>
              </span>
            </button>
          </div>
        </div>

        <div class="ba-sidebar__foot">
          <div class="ba-sidebar__note">会话存服务端内存（最多 32 条）</div>
          <a :href="WORKBENCH_PATH" class="ba-m-back" @click.prevent="returnToWorkbench">← 返回工作台</a>
        </div>
      </aside>

      <section class="ba-chat-col">
        <div class="ba-notices">
          <div v-if="httpNoticeVisible" class="ba-notice ba-notice--amber">
            <span>当前为浏览器网页访问，所有渠道地址、模型与密钥仅存于服务端私有配置；请避免在公共网络登录操作。</span>
            <button type="button" class="ba-btn-mini" @click="httpNoticeVisible = false">收起</button>
          </div>

          <div v-if="modelsError || (!modelsLoading && !hasAnyReadyModel)" class="ba-notice ba-notice--amber" role="status">
            <span>
              {{ modelsError || '服务端暂未配置就绪的渠道与模型。界面与只读说明可正常浏览，配置并启动服务后重新加载即可提问。' }}
            </span>
            <button type="button" class="ba-btn-mini" :disabled="modelsLoading" @click="loadBootstrap()">
              {{ modelsLoading ? '加载中…' : '重新加载' }}
            </button>
          </div>

          <div v-if="streamResumed && currentRunning" class="ba-notice ba-notice--blue" role="status">
            <span>已按游标（#{{ currentSession?.cursor ?? 0 }}）恢复进行中的回答，保留已生成内容。</span>
            <div class="ba-notice__acts">
              <button
                v-if="currentSession"
                type="button"
                class="ba-btn-mini"
                @click="selectSession(currentSession.id, { force: true })"
              >
                同步快照
              </button>
            </div>
          </div>

          <div v-if="streamDisconnected" class="ba-notice ba-notice--amber" role="alert">
            <span>流式连接已中断（已保留游标 #{{ currentSession?.cursor ?? 0 }} 与当前已生成内容）。</span>
            <div class="ba-notice__acts">
              <button type="button" class="ba-btn-mini ba-btn-mini--primary" @click="reconnectFromCursor()">
                从游标续连
              </button>
              <button
                v-if="currentSession"
                type="button"
                class="ba-btn-mini"
                @click="selectSession(currentSession.id, { force: true })"
              >
                刷新快照
              </button>
            </div>
          </div>

          <div v-if="actionError || sessionError" class="ba-notice ba-notice--rose" role="alert">
            <span>{{ actionError || sessionError }}</span>
            <div class="ba-notice__acts">
              <button
                v-if="sessionError && currentSession"
                type="button"
                class="ba-btn-mini"
                @click="selectSession(currentSession.id, { force: true })"
              >
                重试
              </button>
              <button type="button" class="ba-btn-mini" @click="actionError = ''; sessionError = ''">关闭</button>
            </div>
          </div>
        </div>

        <div :ref="agent.messagesEl" class="ba-messages">
          <div v-if="sessionLoading && !currentSession" class="ba-empty-state">正在读取对话内容…</div>

          <div
            v-else-if="!currentSession || (currentSession.messages.length === 0 && !showLiveBubble)"
            class="ba-welcome"
          >
            <div class="ba-welcome__head">
              <span class="ba-badge ba-badge--blue">只读查数 · 零写库</span>
              <h2 class="ba-welcome__title">经营与库存分析对话</h2>
              <p class="ba-welcome__desc">
                基于工作台已发布数据只读核对店铺总览、单品诊断、国内仓采购计划/订单/分批交货与 FBA 授权仓（21 / 22 / 37 / 38）在途货件。缺失值如实标为「未知」，点击返回依据可直接打开库存明细抽屉。
              </p>
            </div>

            <div class="ba-sku-bar">
              <label class="ba-sku-bar__label" for="baStarterSku">单品编码（SKU / ASIN）</label>
              <div class="ba-sku-bar__row">
                <input
                  id="baStarterSku"
                  v-model="starterSku"
                  type="text"
                  maxlength="120"
                  class="ba-sku-input ba-mono"
                  placeholder="输入要核对的 SKU 或 ASIN（留空则生成全局提问）"
                />
                <button v-if="starterSku.trim()" type="button" class="ba-btn" @click="starterSku = ''">清空</button>
              </div>
              <span class="ba-sku-bar__hint">点击下方提问模板将填入底部输入框，可继续编辑后再发送</span>
            </div>

            <div class="ba-starter-grid">
              <button
                v-for="tpl in starterTemplates"
                :key="tpl.id"
                type="button"
                class="ba-starter-card"
                @click="applyStarterPrompt(tpl.prompt)"
              >
                <span class="ba-starter-card__tag">{{ tpl.tag }}</span>
                <strong class="ba-starter-card__title">{{ tpl.title }}</strong>
                <span class="ba-starter-card__body">{{ tpl.prompt }}</span>
                <span class="ba-starter-card__cue">填入输入框 →</span>
              </button>
            </div>
          </div>

          <template v-else-if="currentSession">
            <div v-for="(divText, d0) in dividersAfter(0)" :key="`div-0-${d0}`" class="ba-msg-divider">
              {{ divText }}
            </div>

            <template v-for="(msg, mIdx) in currentSession.messages" :key="`msg-${mIdx}-${msg.timestamp}`">
              <div v-if="msg.role === 'user'" class="ba-msg-row ba-msg-row--user">
                <div class="ba-msg-meta">
                  <span v-if="msg.timestamp" class="ba-num">{{ formatTimestamp(msg.timestamp) }} · </span>
                  <span class="ba-mono">{{ msg.model }} @ {{ msg.channel }}</span>
                </div>
                <div class="ba-bubble ba-bubble--user">{{ msg.content }}</div>
              </div>

              <div v-else class="ba-msg-row ba-msg-row--bot">
                <div class="ba-msg-meta">
                  <strong>经营 Agent</strong>
                  <span v-if="msg.timestamp" class="ba-num"> · {{ formatTimestamp(msg.timestamp) }}</span>
                  <span class="ba-mono"> · {{ msg.channel }} / {{ msg.model }}</span>
                  <span v-if="msg.elapsedMs > 0" class="ba-num"> · 耗时 {{ formatElapsedMs(msg.elapsedMs) }}</span>
                  <span
                    v-if="msg.status !== 'done'"
                    class="ba-badge"
                    :class="msg.status === 'failed' ? 'ba-badge--rose' : 'ba-badge--amber'"
                  >
                    {{ TURN_STATUS_LABELS[msg.status] ?? msg.status }}
                  </span>
                </div>

                <div class="ba-bubble ba-bubble--bot">
                  <BusinessMarkdown v-if="msg.content" :source="msg.content" />
                  <p v-else class="ba-empty-reply">
                    {{ msg.status === 'stopped' ? '已手动停止，停止前尚未输出正文内容。' : '本轮未返回文本回复。' }}
                  </p>

                  <div v-if="msg.tools.length > 0" class="ba-tool-stack">
                    <div
                      v-for="card in cardsOfMessage(msg.tools)"
                      :key="`m-${mIdx}-t-${card.index}`"
                      class="ba-tool-card"
                    >
                      <div class="ba-tool-card__bar">
                        <div class="ba-tool-card__info">
                          <span class="ba-badge ba-badge--blue">{{ card.title }}</span>
                          <code class="ba-mono ba-tool-code">{{ card.name }}</code>
                          <span class="ba-tool-query">{{ card.querySummary }}</span>
                        </div>
                        <div class="ba-tool-card__meta">
                          <span v-if="card.truncated" class="ba-badge ba-badge--amber">摘要截断</span>
                          <span v-if="card.missingEvidence" class="ba-badge ba-badge--amber">含缺口/未知</span>
                          <span class="ba-badge ba-badge--slate">
                            {{ card.statusLabel }}{{ card.durationText ? ` · ${card.durationText}` : '' }}
                          </span>
                          <button
                            v-if="card.headerAction"
                            type="button"
                            class="ba-evidence-btn"
                            @click="openInventoryEvidence(card.headerAction.target)"
                          >
                            {{ card.headerAction.label }} →
                          </button>
                          <button
                            type="button"
                            class="ba-btn-mini"
                            @click="onToggleTool(`m-${mIdx}`, card)"
                          >
                            {{ isToolExpanded(`m-${mIdx}`, card) ? '收起' : '展开' }}
                          </button>
                          <button
                            type="button"
                            class="ba-btn-mini"
                            @click="openToolInspector(msg.tools[card.index]!, card.index)"
                          >
                            侧栏详情
                          </button>
                        </div>
                      </div>

                      <div v-if="card.metaNotes.length > 0" class="ba-tool-notes">
                        <span v-for="(note, nIdx) in card.metaNotes" :key="nIdx" class="ba-tool-note">{{ note }}</span>
                      </div>

                      <div v-if="isToolExpanded(`m-${mIdx}`, card) && card.rows.length > 0" class="ba-evidence-list">
                        <div
                          v-for="row in card.rows"
                          :key="row.key"
                          class="ba-evidence-card"
                          :class="{ 'is-clickable': row.rowTarget !== null }"
                          :role="row.rowTarget ? 'button' : undefined"
                          :tabindex="row.rowTarget ? 0 : undefined"
                          @click="onEvidenceRowClick(row)"
                          @keydown.enter.prevent="onEvidenceRowClick(row)"
                        >
                          <div class="ba-evidence-card__top">
                            <strong class="ba-mono">{{ row.headline }}</strong>
                            <span v-if="row.rowTarget" class="ba-drill-cue">点击下钻明细 →</span>
                          </div>
                          <div v-if="row.subline" class="ba-evidence-card__sub">{{ row.subline }}</div>
                          <div v-if="row.cells.length > 0" class="ba-cell-grid">
                            <div v-for="(cell, cIdx) in row.cells" :key="cIdx" class="ba-cell-box">
                              <span class="ba-cell-box__lbl">{{ cell.label }}</span>
                              <strong
                                class="ba-num"
                                :class="{
                                  'is-missing': cell.missing,
                                  'is-indigo': cell.accent === 'indigo',
                                  'is-rose': cell.accent === 'rose',
                                  'is-blue': cell.accent === 'blue' && !cell.missing,
                                }"
                              >
                                {{ cell.value }}
                              </strong>
                            </div>
                          </div>
                          <div v-if="row.actions.length > 0" class="ba-evidence-card__acts">
                            <button
                              v-for="(act, aIdx) in row.actions"
                              :key="aIdx"
                              type="button"
                              class="ba-evidence-btn"
                              :class="{ 'is-primary': act.primary }"
                              @click.stop="openInventoryEvidence(act.target)"
                            >
                              {{ act.label }} →
                            </button>
                          </div>
                        </div>
                      </div>
                    </div>
                  </div>

                  <div class="ba-bubble__foot">
                    <button
                      v-if="msg.content"
                      type="button"
                      class="ba-btn-mini"
                      @click="handleCopy(`msg-${mIdx}`, msg.content)"
                    >
                      {{ copiedKey === `msg-${mIdx}` ? '已复制' : '复制回答' }}
                    </button>
                    <button
                      v-if="msg.status !== 'done' && prevUserText(currentSession.messages, mIdx)"
                      type="button"
                      class="ba-btn-mini"
                      @click="refillPrompt(prevUserText(currentSession.messages, mIdx))"
                    >
                      将原问题填回输入框
                    </button>
                    <button
                      v-if="msg.status === 'failed'"
                      type="button"
                      class="ba-btn-mini"
                      @click="openSheet('models')"
                    >
                      手动切换渠道/模型
                    </button>
                  </div>
                </div>
              </div>

              <div
                v-for="(divText, dIdx) in dividersAfter(mIdx + 1)"
                :key="`div-${mIdx + 1}-${dIdx}`"
                class="ba-msg-divider"
              >
                {{ divText }}
              </div>
            </template>

            <div v-if="showLiveBubble" class="ba-msg-row ba-msg-row--bot">
              <div class="ba-msg-meta">
                <span v-if="currentRunning" class="ba-pulse-dot" aria-hidden="true"></span>
                <strong>{{ currentRunning ? '经营 Agent 正在回复…' : '流式已中断（已保留部分回复）' }}</strong>
                <span class="ba-num"> · 游标 #{{ currentSession.cursor }}</span>
              </div>

              <div class="ba-bubble ba-bubble--bot">
                <BusinessMarkdown v-if="currentSession.partial" :source="currentSession.partial" :streaming="currentRunning" />
                <div v-else class="ba-thinking-line">
                  <span class="ba-pulse-dot" aria-hidden="true"></span>
                  <span>正在查询只读经营数据或等待模型输出…</span>
                </div>

                <div v-if="liveRenderedTools.length > 0" class="ba-tool-stack">
                  <div v-for="card in liveRenderedTools" :key="`live-t-${card.index}`" class="ba-tool-card">
                    <div class="ba-tool-card__bar">
                      <div class="ba-tool-card__info">
                        <span class="ba-badge ba-badge--blue">{{ card.title }}</span>
                        <code class="ba-mono ba-tool-code">{{ card.name }}</code>
                        <span class="ba-tool-query">{{ card.querySummary }}</span>
                      </div>
                      <div class="ba-tool-card__meta">
                        <span class="ba-badge" :class="card.status === 'start' ? 'ba-badge--amber' : 'ba-badge--slate'">
                          {{ card.statusLabel }}
                        </span>
                        <button
                          v-if="card.headerAction"
                          type="button"
                          class="ba-evidence-btn"
                          @click="openInventoryEvidence(card.headerAction.target)"
                        >
                          {{ card.headerAction.label }} →
                        </button>
                        <button
                          v-if="currentSession.tools[card.index]"
                          type="button"
                          class="ba-btn-mini"
                          @click="openToolInspector(currentSession.tools[card.index]!, card.index)"
                        >
                          侧栏详情
                        </button>
                      </div>
                    </div>

                    <div v-if="card.rows.length > 0" class="ba-evidence-list">
                      <div
                        v-for="row in card.rows"
                        :key="row.key"
                        class="ba-evidence-card"
                        :class="{ 'is-clickable': row.rowTarget !== null }"
                        :role="row.rowTarget ? 'button' : undefined"
                        :tabindex="row.rowTarget ? 0 : undefined"
                        @click="onEvidenceRowClick(row)"
                        @keydown.enter.prevent="onEvidenceRowClick(row)"
                      >
                        <div class="ba-evidence-card__top">
                          <strong class="ba-mono">{{ row.headline }}</strong>
                          <span v-if="row.rowTarget" class="ba-drill-cue">点击下钻明细 →</span>
                        </div>
                        <div v-if="row.subline" class="ba-evidence-card__sub">{{ row.subline }}</div>
                        <div v-if="row.cells.length > 0" class="ba-cell-grid">
                          <div v-for="(cell, cIdx) in row.cells" :key="cIdx" class="ba-cell-box">
                            <span class="ba-cell-box__lbl">{{ cell.label }}</span>
                            <strong class="ba-num" :class="{ 'is-missing': cell.missing }">{{ cell.value }}</strong>
                          </div>
                        </div>
                      </div>
                    </div>
                  </div>
                </div>
              </div>
            </div>
          </template>
        </div>

        <footer class="ba-composer" :class="{ 'is-input-focused': composerFocused }">
          <div class="ba-composer__inner">
            <div class="ba-controls-row">
              <div class="ba-selects">
                <label class="ba-select-group">
                  <span>渠道</span>
                  <select
                    class="ba-select"
                    :value="selectedChannel"
                    :disabled="channels.length === 0"
                    aria-label="选择渠道"
                    @change="onSelectChannel"
                  >
                    <option v-if="channels.length === 0" value="">暂无可用渠道</option>
                    <option v-for="ch in channels" :key="ch.id" :value="ch.id">
                      {{ ch.id }}{{ ch.ready ? '' : '（未就绪）' }}
                    </option>
                  </select>
                </label>

                <label class="ba-select-group">
                  <span>模型</span>
                  <select
                    class="ba-select"
                    :value="selectedModel"
                    :disabled="currentChannelModels.length === 0"
                    aria-label="选择模型"
                    @change="onSelectModel"
                  >
                    <option v-if="currentChannelModels.length === 0" value="">暂无可用模型</option>
                    <option v-for="m in currentChannelModels" :key="m.model" :value="m.model">
                      {{ m.model }}{{ m.ready ? '' : '（未就绪）' }}
                    </option>
                  </select>
                </label>

                <span v-if="selectedModelItem?.reasoning" class="ba-badge ba-badge--blue">支持推理</span>
                <span class="ba-select-note">仅下一轮生效，不自动切渠道</span>
              </div>

              <div class="ba-quick-chips">
                <button
                  v-for="tpl in starterTemplates.slice(0, 2)"
                  :key="`chip-${tpl.id}`"
                  type="button"
                  class="ba-quick-chip"
                  @click="applyStarterPrompt(tpl.prompt)"
                >
                  {{ tpl.title }}
                </button>
              </div>
            </div>

            <div class="ba-composer-box">
              <textarea
                :ref="agent.composerEl"
                v-model="composerInput"
                rows="1"
                maxlength="8200"
                class="ba-composer-input"
                placeholder="输入要核对的经营或库存问题（Enter 发送，Shift+Enter 换行）…"
                @focus="onComposerFocus"
                @blur="onComposerBlur"
                @keydown="onComposerKeydown"
              ></textarea>

              <button
                v-if="currentRunning"
                type="button"
                class="ba-btn-stop"
                :disabled="stopping"
                @click="stopCurrentTurn()"
              >
                {{ stopping ? '停止中…' : '停止' }}
              </button>

              <button
                v-else
                type="button"
                class="ba-btn-send"
                :disabled="!canSend"
                :title="sendBlockReason || '发送提问'"
                @click="sendPrompt()"
              >
                {{ sending || creatingSession ? '提交中…' : '发送' }}
              </button>
            </div>

            <div v-if="atTurnLimit && !currentRunning" class="ba-composer-hint ba-composer-hint--warn">
              当前已有 2 条任务并行运行，请等待运行中的对话结束或点击顶栏定位后手动停止。
            </div>
            <div v-else-if="composerInput.length > 7600" class="ba-composer-hint">
              当前字数 <span class="ba-num">{{ composerInput.length }} / 8192</span>
            </div>
          </div>
        </footer>
      </section>
    </div>

    <div
      class="ba-backdrop"
      :class="{ 'is-open': mobileSidebarOpen || activeSheet !== null }"
      @click="closeOverlays"
    ></div>

    <aside
      class="ba-sheet"
      :class="{ 'is-open': activeSheet !== null }"
      role="dialog"
      aria-modal="true"
      aria-label="经营 Agent 状态与查数详情"
    >
      <div class="ba-sheet__head">
        <div class="ba-sheet__tabs" role="tablist">
          <button
            type="button"
            class="ba-sheet-tab"
            :class="{ 'is-active': activeSheet === 'models' }"
            @click="activeSheet = 'models'"
          >
            渠道与探针
          </button>
          <button
            type="button"
            class="ba-sheet-tab"
            :class="{ 'is-active': activeSheet === 'tools' }"
            @click="activeSheet = 'tools'"
          >
            只读工具 <span class="ba-sheet-tab__cnt ba-num">{{ toolsCatalog.length }}</span>
          </button>
          <button
            v-if="inspectedCard"
            type="button"
            class="ba-sheet-tab"
            :class="{ 'is-active': activeSheet === 'inspector' }"
            @click="activeSheet = 'inspector'"
          >
            查数详情
          </button>
        </div>
        <button type="button" class="ba-icon-close" aria-label="关闭抽屉" @click="activeSheet = null">×</button>
      </div>

      <div class="ba-sheet__body">
        <template v-if="activeSheet === 'models'">
          <div class="ba-notice ba-notice--amber">
            <span>安全说明：渠道地址、协议、模型与凭据均仅在服务端私有配置中维护；本页只读查看与手动测试，不录入或回显任何密钥与主机地址。</span>
          </div>

          <div v-if="modelsLoading" class="ba-side-empty">正在读取服务端渠道与模型配置…</div>
          <div v-else-if="channels.length === 0" class="ba-side-empty">
            <div>{{ modelsError || '暂无已加载的服务端渠道配置' }}</div>
            <button type="button" class="ba-btn" @click="loadBootstrap()">重新加载</button>
          </div>

          <template v-else>
            <div v-for="ch in channels" :key="ch.id" class="ba-drawer-card">
              <div class="ba-drawer-card__top">
                <div>
                  <strong class="ba-mono">{{ ch.id }}</strong>
                  <span class="ba-drawer-card__sub"> · 协议：{{ ch.protocolLabel }}</span>
                </div>
                <span class="ba-badge" :class="ch.ready ? 'ba-badge--blue' : 'ba-badge--slate'">
                  {{ ch.ready ? '服务端已配置' : '配置未就绪' }}
                </span>
              </div>

              <div class="ba-model-list">
                <div v-for="m in ch.models" :key="`${ch.id}-${m.model}`" class="ba-model-row">
                  <div class="ba-model-row__main">
                    <span class="ba-mono ba-model-row__id">{{ m.model }}</span>
                    <span class="ba-badge" :class="m.ready ? 'ba-badge--blue' : 'ba-badge--slate'">
                      {{ m.ready ? '已就绪' : '不可用' }}
                    </span>
                    <span v-if="m.reasoning" class="ba-badge ba-badge--blue">支持推理</span>
                  </div>
                  <button
                    type="button"
                    class="ba-btn-mini"
                    :class="{ 'ba-btn-mini--primary': selectedChannel === m.channel && selectedModel === m.model }"
                    :disabled="!m.ready"
                    @click="pickChannelModel(m.channel, m.model)"
                  >
                    {{ selectedChannel === m.channel && selectedModel === m.model ? '当前使用' : '选用' }}
                  </button>
                </div>
              </div>
            </div>

            <div class="ba-drawer-card">
              <div class="ba-drawer-card__top">
                <div>
                  <strong>手动连通探针</strong>
                  <div class="ba-drawer-card__sub ba-mono">
                    目标：{{ selectedModelItem ? `${selectedChannel} / ${selectedModel}` : '未选择就绪模型' }}
                  </div>
                </div>
                <div class="ba-notice__acts">
                  <button
                    v-if="probing"
                    type="button"
                    class="ba-btn-stop ba-btn-stop--sm"
                    @click="stopProbes()"
                  >
                    停止测试
                  </button>
                  <button
                    v-else
                    type="button"
                    class="ba-btn ba-btn--primary"
                    :disabled="!selectedModelItem?.ready || atTurnLimit"
                    @click="runProbes()"
                  >
                    运行探针测试
                  </button>
                </div>
              </div>

              <div v-if="probeError" class="ba-notice ba-notice--rose" role="alert">{{ probeError }}</div>

              <div class="ba-probe-list">
                <div v-for="p in probes" :key="p.kind" class="ba-probe-row">
                  <div class="ba-probe-row__info">
                    <div class="ba-probe-row__title">
                      <strong>{{ p.title }}</strong>
                      <span class="ba-badge" :class="probeBadgeClass(p.phase)">{{ probeBadgeText(p.phase) }}</span>
                      <span v-if="p.latencyMs !== null" class="ba-mono ba-probe-ms">{{ p.latencyMs }} ms</span>
                    </div>
                    <div class="ba-probe-row__sub">{{ p.subtitle }}</div>
                    <div class="ba-probe-row__detail">{{ p.detail }}</div>
                  </div>
                  <button
                    type="button"
                    class="ba-btn-mini"
                    :disabled="probing || !selectedModelItem?.ready || atTurnLimit"
                    @click="runProbes(p.kind)"
                  >
                    单测
                  </button>
                </div>
              </div>
            </div>
          </template>
        </template>

        <template v-else-if="activeSheet === 'tools'">
          <div class="ba-notice ba-notice--amber">
            <span>内置工具仅通过服务端受控访问工作台只读查询接口，不向模型暴露数据库账号或自由 SQL。</span>
          </div>

          <div class="ba-drawer-card">
            <div class="ba-drawer-card__top">
              <strong>内置经营数据工具</strong>
              <span class="ba-badge ba-badge--blue">只读开启 · {{ toolsCatalog.length }} 项</span>
            </div>
            <div v-if="toolsLoading" class="ba-side-empty">正在读取工具清单…</div>
            <div v-else-if="toolsError" class="ba-side-alert" role="alert">
              <span>{{ toolsError }}</span>
              <button type="button" class="ba-link-btn" @click="loadBootstrap()">重试</button>
            </div>
            <div v-else-if="toolsCatalog.length === 0" class="ba-side-empty">服务未返回工具目录</div>
            <div v-else class="ba-catalog-list">
              <div v-for="tool in toolsCatalog" :key="tool.name" class="ba-catalog-item">
                <div class="ba-catalog-item__head">
                  <strong>{{ tool.title }}</strong>
                  <code class="ba-mono ba-tool-code">{{ tool.name }}</code>
                </div>
                <div class="ba-catalog-item__desc">{{ tool.description }}</div>
              </div>
            </div>
          </div>

          <div class="ba-drawer-card">
            <div class="ba-drawer-card__top">
              <strong>外部 MCP 工具连接</strong>
              <span class="ba-badge ba-badge--slate">默认关闭</span>
            </div>
            <p class="ba-drawer-card__p">
              外部 MCP 默认关闭，连接与凭据仅限服务端配置；网页不提供地址编辑、密钥录入或回显、开关控制及安装包入口。
            </p>
          </div>
        </template>

        <template v-else-if="activeSheet === 'inspector' && inspectedCard">
          <div class="ba-drawer-card">
            <div class="ba-drawer-card__top">
              <div>
                <strong>{{ inspectedCard.title }}</strong>
                <code class="ba-mono ba-tool-code"> {{ inspectedCard.name }}</code>
              </div>
              <span class="ba-badge ba-badge--blue">
                {{ inspectedCard.statusLabel }}{{ inspectedCard.durationText ? ` · ${inspectedCard.durationText}` : '' }}
              </span>
            </div>

            <div v-if="inspectedCard.truncated || inspectedCard.missingEvidence" class="ba-notice ba-notice--amber">
              <span>
                {{ inspectedCard.truncated ? '会话记录仅保留摘要行以控制存储体积；' : '' }}
                {{ inspectedCard.missingEvidence ? '返回数据中存在未覆盖或未知字段，页面原样标注不填 0。' : '' }}
              </span>
            </div>

            <div class="ba-kv-section">
              <div class="ba-sidebar__title">查询入参</div>
              <div v-if="inspectedCard.queryPairs.length === 0" class="ba-drawer-card__sub">默认全量参数（或入参摘要已截断）</div>
              <div v-else class="ba-kv-grid">
                <div v-for="(pair, pIdx) in inspectedCard.queryPairs" :key="pIdx" class="ba-kv-item">
                  <span>{{ pair.label }}</span>
                  <strong class="ba-mono">{{ pair.value }}</strong>
                </div>
              </div>
            </div>

            <div v-if="inspectedCard.metaNotes.length > 0" class="ba-tool-notes">
              <span v-for="(note, nIdx) in inspectedCard.metaNotes" :key="nIdx" class="ba-tool-note">{{ note }}</span>
            </div>

            <div v-if="inspectedCard.headerAction" class="ba-evidence-card__acts">
              <button
                type="button"
                class="ba-evidence-btn is-primary"
                @click="openInventoryEvidence(inspectedCard.headerAction.target)"
              >
                {{ inspectedCard.headerAction.label }} →
              </button>
            </div>
          </div>

          <div v-if="inspectedCard.rows.length === 0" class="ba-side-empty">
            当前工具调用暂无可展示的明细行（如为单据截断，可点击上方按钮打开完整单据抽屉）。
          </div>

          <div v-else class="ba-inspector-rows">
            <div
              v-for="row in inspectedCard.rows"
              :key="`insp-${row.key}`"
              class="ba-evidence-card"
              :class="{ 'is-clickable': row.rowTarget !== null }"
              :role="row.rowTarget ? 'button' : undefined"
              :tabindex="row.rowTarget ? 0 : undefined"
              @click="onEvidenceRowClick(row)"
              @keydown.enter.prevent="onEvidenceRowClick(row)"
            >
              <div class="ba-evidence-card__top">
                <strong class="ba-mono">{{ row.headline }}</strong>
                <span v-if="row.rowTarget" class="ba-drill-cue">点击下钻明细 →</span>
              </div>
              <div v-if="row.subline" class="ba-evidence-card__sub">{{ row.subline }}</div>
              <div v-if="row.cells.length > 0" class="ba-cell-grid">
                <div v-for="(cell, cIdx) in row.cells" :key="cIdx" class="ba-cell-box">
                  <span class="ba-cell-box__lbl">{{ cell.label }}</span>
                  <strong class="ba-num" :class="{ 'is-missing': cell.missing }">{{ cell.value }}</strong>
                </div>
              </div>
              <div v-if="row.actions.length > 0" class="ba-evidence-card__acts">
                <button
                  v-for="(act, aIdx) in row.actions"
                  :key="aIdx"
                  type="button"
                  class="ba-evidence-btn"
                  :class="{ 'is-primary': act.primary }"
                  @click.stop="openInventoryEvidence(act.target)"
                >
                  {{ act.label }} →
                </button>
              </div>
            </div>
          </div>
        </template>
      </div>
    </aside>

    <InventoryEvidenceDrawer
      v-if="evidenceTarget"
      :source-account="evidenceTarget.sourceAccount"
      :warehouse-id="evidenceTarget.warehouseId"
      :sku="evidenceTarget.sku"
      :kind="evidenceTarget.kind"
      :original-quantity="evidenceTarget.originalQuantity"
      :document-code="evidenceTarget.documentCode"
      @close="clearEvidenceTarget"
    />
  </div>
</template>

<style scoped src="./businessAgent.css"></style>
