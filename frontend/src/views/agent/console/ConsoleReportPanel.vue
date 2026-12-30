<script setup lang="ts">
import { computed, nextTick, ref } from 'vue'
import ResearchReport from '../research/ResearchReport.vue'
import '../research/research.css'
import type { ResearchSession } from '../research/useResearchAgent'
import VocReport from '../voc/VocReport.vue'
import type { Session as VocSession } from '../voc/useVocAgent'
import type { AgentId, ExportFormat } from './useAgentConsole'
import './consoleChat.css'

const props = defineProps<{
  agentId: AgentId
  researchSession: ResearchSession | null
  vocSession: VocSession | null
  tab: 'onepage' | 'full'
  full: boolean
  onePageHtml: string
  onePageLoading: boolean
  onePageError: string
  downloading: boolean
}>()

const emit = defineEmits<{
  (e: 'update:tab', value: 'onepage' | 'full'): void
  (e: 'toggle-full'): void
  (e: 'close'): void
  (e: 'download', format: ExportFormat): void
  (e: 'reload-onepage'): void
}>()

const tabRefs = ref<Record<'onepage' | 'full', HTMLButtonElement | null>>({
  onepage: null,
  full: null,
})

const isVoc = computed(() => props.agentId === 'voc')

const hasReport = computed(() => {
  if (isVoc.value) return Boolean(props.vocSession?.report)
  return Boolean(props.researchSession?.report)
})

const reportTitle = computed(() => {
  if (isVoc.value) {
    return props.vocSession?.report?.scope?.title || props.vocSession?.scope?.title || 'VOC 分析报告'
  }
  return props.researchSession?.report?.title || props.researchSession?.title || '调研报告'
})

const iframeTitle = computed(() => `${reportTitle.value} 一页纸报告`)

function selectTab(next: 'onepage' | 'full'): void {
  if (props.tab !== next) emit('update:tab', next)
}

async function onTabKeydown(event: KeyboardEvent): Promise<void> {
  let next: 'onepage' | 'full' | null = null
  if (event.key === 'ArrowRight' || event.key === 'ArrowLeft') {
    next = props.tab === 'onepage' ? 'full' : 'onepage'
  } else if (event.key === 'Home') {
    next = 'onepage'
  } else if (event.key === 'End') {
    next = 'full'
  }
  if (!next) return
  event.preventDefault()
  selectTab(next)
  await nextTick()
  tabRefs.value[next]?.focus()
}
</script>

<template>
  <section class="report-area rp-panel" data-console-chat aria-label="报告面板">
    <header class="rep-head">
      <div class="ctl-grp">
        <button
          type="button"
          class="btn narrow-back-btn"
          aria-label="返回对话"
          @click="emit('close')"
        >
          ← 对话
        </button>

        <div
          class="seg"
          role="tablist"
          aria-label="报告视图切换"
          @keydown="onTabKeydown"
        >
          <button
            :ref="(el) => { tabRefs.onepage = el as HTMLButtonElement | null }"
            id="acRepTabOnePage"
            type="button"
            role="tab"
            class="seg-item"
            :aria-selected="tab === 'onepage' ? 'true' : 'false'"
            :tabindex="tab === 'onepage' ? 0 : -1"
            aria-controls="acRepPanelOnePage"
            @click="selectTab('onepage')"
          >
            一页纸
          </button>
          <button
            :ref="(el) => { tabRefs.full = el as HTMLButtonElement | null }"
            id="acRepTabFull"
            type="button"
            role="tab"
            class="seg-item"
            :aria-selected="tab === 'full' ? 'true' : 'false'"
            :tabindex="tab === 'full' ? 0 : -1"
            aria-controls="acRepPanelFull"
            @click="selectTab('full')"
          >
            完整报告
          </button>
        </div>
      </div>

      <div class="ctl-grp">
        <button
          type="button"
          class="btn"
          :disabled="!hasReport || downloading"
          @click="emit('download', 'md')"
        >
          下载 MD
        </button>
        <button
          type="button"
          class="btn"
          :disabled="!hasReport || downloading"
          @click="emit('download', 'html')"
        >
          下载 HTML
        </button>
        <button
          type="button"
          class="btn btn-sm"
          data-expand-btn="true"
          :aria-pressed="full ? 'true' : 'false'"
          :aria-label="full ? '还原窄栏' : '一键放大'"
          @click="emit('toggle-full')"
        >
          {{ full ? '还原窄栏' : '一键放大' }}
        </button>
        <button
          type="button"
          class="btn btn-sm"
          aria-label="收起报告面板"
          title="收起报告面板"
          @click="emit('close')"
        >
          收起
        </button>
      </div>
    </header>

    <div v-if="!hasReport" class="rep-scroll">
      <div class="rep-state-box" role="status">
        <strong class="rep-state-title">暂无可查看的报告</strong>
        <p class="rep-state-sub">当前会话还没有生成报告；运行完成后可在此查看一页纸和完整报告。</p>
      </div>
    </div>

    <div
      v-else-if="tab === 'onepage'"
      id="acRepPanelOnePage"
      role="tabpanel"
      aria-labelledby="acRepTabOnePage"
      class="rep-panel-body"
    >
      <div v-if="onePageLoading" class="rep-scroll">
        <div class="rep-state-box" role="status" aria-live="polite">
          <strong class="rep-state-title">正在加载一页纸报告…</strong>
          <p class="rep-state-sub">请稍候，正在获取同源生成的 HTML 一页纸。</p>
        </div>
      </div>

      <div v-else-if="onePageError" class="rep-scroll">
        <div class="inline-banner is-err" role="alert">
          <div>{{ onePageError }}</div>
          <div>
            <button type="button" class="btn btn-sm" @click="emit('reload-onepage')">
              重试
            </button>
          </div>
        </div>
      </div>

      <div v-else-if="onePageHtml" class="rep-iframe-wrap rep-paper-stage">
        <div class="rep-paper-bar">
          <span>一页纸摘要（与导出 HTML 同版）</span>
          <span class="tag">浅色打印版</span>
        </div>
        <iframe
          class="rep-iframe rep-paper-sheet"
          sandbox=""
          :srcdoc="onePageHtml"
          :title="iframeTitle"
        />
      </div>

      <div v-else class="rep-scroll">
        <div class="rep-state-box" role="status">
          <strong class="rep-state-title">暂未获取到一页纸内容</strong>
          <p class="rep-state-sub">可点击下方按钮重新加载一页纸预览。</p>
          <div>
            <button type="button" class="btn btn-sm" @click="emit('reload-onepage')">
              重新加载
            </button>
          </div>
        </div>
      </div>
    </div>

    <div
      v-else
      id="acRepPanelFull"
      role="tabpanel"
      aria-labelledby="acRepTabFull"
      class="rep-scroll"
    >
      <VocReport v-if="isVoc && vocSession?.report" :session="vocSession" />
      <div
        v-else-if="!isVoc && researchSession?.report && (agentId === 'category' || agentId === 'product')"
        class="ra-page ac-ra-host"
      >
        <ResearchReport :report="researchSession.report" :entry="agentId" />
      </div>
    </div>
  </section>
</template>

<style scoped>
.report-area.rp-panel { background: var(--chat-rp); }
.rp-panel .rep-head { min-height: 48px; padding: 6px 10px; background: var(--chat-panel); border-bottom: 1px solid var(--chat-line); }
.rp-panel .rep-head .seg { border: 0; background: transparent; padding: 0; gap: 2px; }
.rp-panel .rep-head .seg-item {
  height: 32px; padding: 0 12px; border: 1px solid transparent; border-radius: 8px; background: transparent;
  color: var(--chat-ink2); font-size: 13px; white-space: nowrap;
}
.rp-panel .rep-head .seg-item[aria-selected='true'] { border-color: var(--chat-line); background: var(--chat-tab); color: var(--chat-ink); font-weight: 500; }
.rp-panel .rep-head .btn:not(.narrow-back-btn) { height: 30px; border: 0; border-radius: 8px; background: transparent; color: var(--chat-ink2); font-size: 13px; }
.rp-panel .rep-head .narrow-back-btn { border-color: var(--chat-line2); border-radius: 8px; background: transparent; color: var(--chat-ink2); font-size: 13px; }
.rp-panel .rep-head .btn:hover:not(:disabled) { background: var(--chat-hover); color: var(--chat-ink); }
.rp-panel .rep-head .btn:disabled { opacity: 0.48; }

.rep-panel-body {
  flex: 1 1 auto;
  min-height: 0;
  display: flex;
  flex-direction: column;
}

.rep-paper-stage {
  background: var(--chat-rp);
  gap: 8px;
}

.rep-paper-bar {
  flex: none;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  font-size: 12px;
  color: var(--chat-muted);
}

.rp-panel .rep-paper-bar .tag { font-size: 12px; }

.rep-iframe,
.rep-paper-sheet {
  color-scheme: light;
  background: var(--yfn-text-inverse);
  box-shadow: var(--chat-shadow-panel);
}

.rep-state-box {
  max-width: 520px;
  margin: 28px auto;
  padding: 18px 20px;
  border: 1px solid var(--chat-line);
  border-radius: 12px;
  background: var(--chat-card);
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.rep-state-title {
  font-size: 15px;
  color: var(--chat-ink);
}

.rep-state-sub {
  margin: 0;
  font-size: 13px;
  color: var(--chat-muted);
}

@media (max-width: 760px) {
  .rp-panel .rep-head .seg-item,
  .rp-panel .rep-head .btn,
  .rp-panel .rep-head .btn:not(.narrow-back-btn),
  .rp-panel .inline-banner .btn,
  .rep-state-box .btn { height: 36px; }
}
</style>
