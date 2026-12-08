// Task context (Skill-centric API §2): the visible investigation objective, an explicit Skill pin that stays for the task, and at most
// five trusted products used ONLY for knowledge matching. Nothing loads on construction; every write is an explicit, confirmed click,
// requires an idle conversation and the exact expected task id, and is never retried (409 keeps the local form for a reload).
// Product choices come from the original business options; the host validates them. dataAccess / businessScope never change here.
import { computed, reactive, ref, shallowRef, watch } from 'vue'
import { fetchBusinessOptions } from '../../api/agent'
import { fetchPackages, fetchTaskContext, writeTaskContext } from '../../api/agentAssets'
import { ApiError } from '../../api/http'
import { t } from '../../i18n'
import type { BusinessOptions, BusinessScope, Conversation, LibraryRef } from '../../types/agent'
import type { SkillPackage, TaskContext, TaskContextWrite } from '../../types/agentAssets'
import { emptyScopeDraft, isAborted, scopesEqual, validateScopeDraft, type ScopeDraft } from './agentModel'

export const TASK_PRODUCTS_MAX = 5
export type TaskAccess = 'nosession' | 'none' | 'asin' | 'workspace'
export const taskAccess = (session: Conversation | null): TaskAccess => !session ? 'nosession' : session.dataAccess === 'workspace' ? 'workspace' : session.businessScope ? 'asin' : 'none'
/** Adds one exact product (no duplicates, at most five). Returns null when refused, so the caller can say why. */
export function addTaskProduct(list: readonly BusinessScope[], scope: BusinessScope): BusinessScope[] | null {
  if (list.length >= TASK_PRODUCTS_MAX || list.some((item) => scopesEqual(item, scope))) return null
  return [...list, scope]
}
export const taskStatusText = (status: TaskContext['status']): string => ({ inProgress: '进行中', reviewable: '待人工核查', incomplete: '未完成', interrupted: '已中断', closed: '已结束' })[status]
/** Only enabled, published and runnable packages can be pinned (the host checks again). */
export const pinnableSkills = (items: readonly SkillPackage[]): SkillPackage[] => items.filter((item) => item.enabled && item.publishedVersion !== null && (item.publishedConfig === undefined ? item.config.runnable : item.publishedConfig?.runnable === true))

export function useAgentTaskContext(deps: { session: () => Conversation | null; locked: () => boolean; onUpdated: (task: TaskContext | null) => void }) {
  /** undefined = not reported by this host / not read yet; null = no open task. */
  const task = shallowRef<TaskContext | null | undefined>(undefined)
  const busy = ref(false), error = ref(''), notice = ref(''), conflict = ref(false), confirmed = ref(false)
  const options = shallowRef<BusinessOptions | null>(null), skills = shallowRef<SkillPackage[] | null>(null)
  const form = reactive<{ objective: string; skillRef: LibraryRef | null; products: BusinessScope[] }>({ objective: '', skillRef: null, products: [] })
  const productDraft = reactive<ScopeDraft>(emptyScopeDraft())
  const productIssues = ref<string[]>([])
  let controller: AbortController | null = null, epoch = 0

  const access = computed(() => taskAccess(deps.session()))
  const writable = computed(() => { const s = deps.session(); return s !== null && s.state === 'idle' && !deps.locked() && !busy.value })
  function syncForm(value: TaskContext | null | undefined): void {
    form.objective = value?.objective ?? ''
    form.skillRef = value?.skillRef ? { ...value.skillRef } : null
    const s = deps.session()
    form.products = value ? value.products.map((item) => ({ ...item })) : s?.businessScope ? [{ ...s.businessScope }] : []
  }
  // Follows the conversation: a new/other session resets everything; the saved session's taskContext is the source of truth.
  watch(() => deps.session()?.id ?? null, () => { epoch++; controller?.abort(); busy.value = false; error.value = ''; notice.value = ''; conflict.value = false; confirmed.value = false; productIssues.value = []; task.value = deps.session()?.taskContext; syncForm(task.value) }, { immediate: true })
  watch(() => deps.session()?.taskContext, (value) => { if (value !== undefined && !busy.value) { task.value = value; if (!conflict.value) syncForm(value) } })

  async function run<T>(fn: (sid: string, signal: AbortSignal) => Promise<T>, write: boolean): Promise<T | undefined> {
    const s = deps.session(); if (!s || busy.value || (write && !writable.value)) return undefined
    const c = new AbortController(), token = ++epoch; controller = c; busy.value = true; error.value = ''; notice.value = ''
    try { const value = await fn(s.id, c.signal); return token === epoch && !c.signal.aborted ? value : undefined }
    catch (caught) {
      if (token === epoch && !isAborted(caught)) {
        if (caught instanceof ApiError && caught.status === 409) { conflict.value = true; error.value = '任务已在其他地方变化或会话正在运行；本地填写保留，未覆盖也未重试。请重新读取后再提交。' }
        else error.value = caught instanceof ApiError && caught.detail ? `${caught.message} ${caught.detail}` : caught instanceof Error ? caught.message : String(caught)
      }
      return undefined
    } finally { if (token === epoch) { busy.value = false; controller = null } }
  }
  /** Explicit read (GET). Also the recovery after a 409: replaces the shown task, keeps nothing else silently. */
  async function refresh(): Promise<void> {
    const value = await run((sid, signal) => fetchTaskContext(sid, signal), false)
    if (value !== undefined) { task.value = value; conflict.value = false; syncForm(value); deps.onUpdated(value) }
  }
  async function write(body: Omit<TaskContextWrite, 'expectedTaskId' | 'confirmed'>): Promise<boolean> {
    if (!confirmed.value) { error.value = '请先勾选确认本次任务操作。'; return false }
    const expectedTaskId = task.value?.id ?? null
    const value = await run((sid, signal) => writeTaskContext(sid, { ...body, expectedTaskId, confirmed: true }, signal), true)
    if (value === undefined) return false
    task.value = value; conflict.value = false; confirmed.value = false; syncForm(value); deps.onUpdated(value)
    notice.value = body.action === 'close' ? '任务已结束。之后的消息不再沿用该任务的目标、指定 Skill 与产品。' : body.action === 'start' ? '新任务已开始；旧任务（如有）已结束。' : '已更新：宿主结束旧任务并开始了可见的新任务（目标延续）。'
    return true
  }
  async function start(): Promise<boolean> {
    if (!form.objective.trim()) { error.value = '请填写本次调查目标。'; return false }
    return write({ action: 'start', objective: form.objective.trim(), skillRef: form.skillRef, ...(productsChanged() ? { products: form.products } : {}) })
  }
  /** Only the changed fields are sent; an untouched objective / product list continues unchanged on the host. */
  const update = (): Promise<boolean> => write({ action: 'update', ...(form.objective.trim() && form.objective.trim() !== task.value?.objective ? { objective: form.objective.trim() } : {}), skillRef: form.skillRef, ...(productsChanged() ? { products: form.products } : {}) })
  const close = (): Promise<boolean> => write({ action: 'close' })
  /** One-click clear of the sticky Skill (visible task boundary: the host closes the old task and opens a new one). */
  async function clearSkill(): Promise<boolean> { form.skillRef = null; return write({ action: 'update', skillRef: null }) }
  function productsChanged(): boolean {
    const before = task.value?.products ?? (deps.session()?.businessScope ? [deps.session()!.businessScope!] : [])
    return before.length !== form.products.length || before.some((item, index) => !scopesEqual(item, form.products[index] ?? null))
  }

  async function loadOptions(): Promise<void> {
    if (access.value !== 'workspace') return // none: no option reads for products; asin: only the bound scope is allowed
    const value = await run((_sid, signal) => fetchBusinessOptions(signal), false)
    if (value !== undefined) { options.value = value; Object.assign(productDraft, emptyScopeDraft(value)) }
  }
  async function loadSkills(): Promise<void> {
    const value = await run((_sid, signal) => fetchPackages(signal), false)
    if (value !== undefined) skills.value = pinnableSkills(value)
  }
  function addProduct(): void {
    const checked = validateScopeDraft(productDraft, options.value)
    productIssues.value = checked.issues.map((issue) => t(issue.key, issue.params))
    if (!checked.scope) return
    const next = addTaskProduct(form.products, checked.scope)
    if (!next) { productIssues.value = [form.products.length >= TASK_PRODUCTS_MAX ? `一个任务最多 ${TASK_PRODUCTS_MAX} 个产品。` : '该产品已在列表中。']; return }
    form.products = next; Object.assign(productDraft, { ...emptyScopeDraft(options.value), shopKey: productDraft.shopKey })
  }
  function useBoundScope(): void { const scope = deps.session()?.businessScope; if (scope) form.products = [{ ...scope }] }
  function removeProduct(index: number): void { form.products = form.products.filter((_item, i) => i !== index) }
  function dispose(): void { epoch++; controller?.abort(); controller = null; busy.value = false }

  return { task, busy, error, notice, conflict, confirmed, options, skills, form, productDraft, productIssues, access, writable, refresh, start, update, close, clearSkill, loadOptions, loadSkills, addProduct, useBoundScope, removeProduct, dispose }
}
export type AgentTaskContextState = ReturnType<typeof useAgentTaskContext>
