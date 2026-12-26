<script lang="ts">
import type { PackageRecord, PackagesSnapshot, PackageVersion } from './packageTypes'

export interface PinnedRollbackReview {
  packageId: string
  versionNumber: number
  reviewedRevision: number
  grantSignature: string
}

export interface PinnedEnableReview {
  packageId: string
  versionNumber: number
  reviewedRevision: number
  trialRunId: string
  grantSignature: string
}

export interface PinnedDisableReview {
  packageId: string
  activeVersion: number
  reviewedRevision: number
}

export function grantDiffSignature(
  ver: Pick<PackageVersion, 'permissions' | 'added' | 'removed'>,
): string {
  return JSON.stringify({
    p: ver.permissions,
    a: ver.added,
    r: ver.removed,
  })
}

export function createPinnedRollbackReview(
  packageId: string,
  version: PackageVersion,
  revision: number,
): PinnedRollbackReview {
  return {
    packageId,
    versionNumber: version.manifest.version,
    reviewedRevision: revision,
    grantSignature: grantDiffSignature(version),
  }
}

export function createPinnedEnableReview(
  packageId: string,
  version: PackageVersion,
  revision: number,
): PinnedEnableReview | null {
  if (!version.trialRunId) return null
  return {
    packageId,
    versionNumber: version.manifest.version,
    reviewedRevision: revision,
    trialRunId: version.trialRunId,
    grantSignature: grantDiffSignature(version),
  }
}

export function createPinnedDisableReview(
  pkg: PackageRecord,
  revision: number,
): PinnedDisableReview | null {
  if (pkg.activeVersion === null) return null
  return {
    packageId: pkg.id,
    activeVersion: pkg.activeVersion,
    reviewedRevision: revision,
  }
}

export function verifyPinnedRollback(
  review: PinnedRollbackReview | null,
  snapshot: Pick<PackagesSnapshot, 'revision' | 'packages'> | null,
  accepted: boolean,
): { ok: true; revision: number; version: PackageVersion } | { ok: false; stale: boolean; message: string } {
  if (!review || !snapshot) {
    return { ok: false, stale: true, message: '回退确认已失效，请重新打开核对最新权限差异。' }
  }
  const pkg = snapshot.packages.find((p) => p.id === review.packageId)
  const current = pkg?.versions.find((v) => v.manifest.version === review.versionNumber)
  if (
    snapshot.revision !== review.reviewedRevision ||
    !pkg ||
    !current ||
    !current.enabledBefore ||
    pkg.activeVersion === review.versionNumber ||
    grantDiffSignature(current) !== review.grantSignature
  ) {
    return {
      ok: false,
      stale: true,
      message: '功能包状态或权限差异已变更，已取消旧确认，请重新点击“回退到此版本”核对最新权限后再提交。',
    }
  }
  if (current.added.length > 0 && !accepted) {
    return { ok: false, stale: false, message: '请先勾选确认本次回退涉及的新增读取权限' }
  }
  return { ok: true, revision: review.reviewedRevision, version: current }
}

export function verifyPinnedEnable(
  review: PinnedEnableReview | null,
  snapshot: Pick<PackagesSnapshot, 'revision' | 'packages'> | null,
  accepted: boolean,
):
  | { ok: true; revision: number; trialRunId: string; version: PackageVersion }
  | { ok: false; stale: boolean; message: string } {
  if (!review || !snapshot) {
    return { ok: false, stale: true, message: '启用确认已失效，请重新核对最新权限差异后再启用。' }
  }
  const pkg = snapshot.packages.find((p) => p.id === review.packageId)
  const current = pkg?.versions.find((v) => v.manifest.version === review.versionNumber)
  if (
    snapshot.revision !== review.reviewedRevision ||
    !pkg ||
    !current ||
    !current.trialRunId ||
    current.trialRunId !== review.trialRunId ||
    grantDiffSignature(current) !== review.grantSignature
  ) {
    return {
      ok: false,
      stale: true,
      message: '功能包状态、试跑结果或权限差异已变更，已清除勾选，请重新核对最新权限后再启用。',
    }
  }
  if (!accepted) {
    return { ok: false, stale: false, message: '请先勾选确认以上读取权限与试跑报告' }
  }
  return { ok: true, revision: review.reviewedRevision, trialRunId: review.trialRunId, version: current }
}

export function verifyPinnedDisable(
  review: PinnedDisableReview | null,
  snapshot: Pick<PackagesSnapshot, 'revision' | 'packages'> | null,
): { ok: true; revision: number; pkg: PackageRecord } | { ok: false; stale: boolean; message: string } {
  if (!review || !snapshot) {
    return { ok: false, stale: true, message: '停用确认已失效，请重新操作。' }
  }
  const pkg = snapshot.packages.find((p) => p.id === review.packageId)
  if (
    snapshot.revision !== review.reviewedRevision ||
    !pkg ||
    pkg.activeVersion !== review.activeVersion
  ) {
    return {
      ok: false,
      stale: true,
      message: '功能包状态已变更，已取消旧停用确认，请核对最新状态后再操作。',
    }
  }
  return { ok: true, revision: review.reviewedRevision, pkg }
}
</script>

<script setup lang="ts">
import { computed, onBeforeUnmount, ref, watch } from 'vue'
import PackageRunPane from './PackageRunPane.vue'
import {
  parseManifestJsonText,
  type PackageManifest,
  type PackageRun,
  type PackageValidateResult,
} from './packageTypes'
import type { usePackageConsole } from './usePackageConsole'

type PackageConsoleHandle = ReturnType<typeof usePackageConsole>
type WizardStep = 1 | 2 | 3 | 4

const props = defineProps<{
  client: PackageConsoleHandle
}>()

const emit = defineEmits<{
  (e: 'close'): void
  (e: 'open-package', packageId: string): void
}>()

const MAX_FILE_READ_BYTES = 128 * 1024
const MAX_COMPACT_MANIFEST_BYTES = 15 * 1024

function utf8ByteLength(text: string): number {
  return new TextEncoder().encode(text).length
}

function checkCompactManifestSize(
  manifest: PackageManifest,
): { ok: true; bytes: number } | { ok: false; bytes: number; message: string } {
  const bytes = utf8ByteLength(JSON.stringify(manifest))
  if (bytes > MAX_COMPACT_MANIFEST_BYTES) {
    return {
      ok: false,
      bytes,
      message: `功能包内容压缩后约 ${(bytes / 1024).toFixed(1)} KB，超过 15 KB（15,360 字节）上传上限，请精简字段或说明后重试`,
    }
  }
  return { ok: true, bytes }
}

const wizardStep = ref<WizardStep>(1)
const jsonText = ref('')
const uploadedFileName = ref('')
const localError = ref('')
const validating = ref(false)
const validated = ref<PackageValidateResult | null>(null)
const draftPackageId = ref<string | null>(null)
const draftVersionNum = ref<number | null>(null)
const acceptEnablePerms = ref(false)
const fileInputEl = ref<HTMLInputElement | null>(null)

const pendingDisable = ref<PinnedDisableReview | null>(null)
const pendingRollback = ref<PinnedRollbackReview | null>(null)
const pendingEnable = ref<PinnedEnableReview | null>(null)
const acceptRollbackPerms = ref(false)
const actionFeedback = ref('')

const isWritable = computed(() => props.client.writable.value && props.client.management.value === 'login')

const wizardPackage = computed<PackageRecord | null>(() => {
  if (!draftPackageId.value) return null
  return props.client.packages.value.find((p) => p.id === draftPackageId.value) ?? null
})

const wizardVersion = computed<PackageVersion | null>(() => {
  if (!wizardPackage.value || draftVersionNum.value === null) return null
  return (
    wizardPackage.value.versions.find((v) => v.manifest.version === draftVersionNum.value) ?? null
  )
})

const activeRollbackVersion = computed<PackageVersion | null>(() => {
  const check = verifyPinnedRollback(pendingRollback.value, props.client.snapshot.value, true)
  return check.ok ? check.version : null
})

const hasQualifyingTrial = computed(() => Boolean(wizardVersion.value?.trialRunId))

const canSubmitEnable = computed(() => {
  if (!isWritable.value || props.client.mutating.value) return false
  const check = verifyPinnedEnable(
    pendingEnable.value,
    props.client.snapshot.value,
    acceptEnablePerms.value,
  )
  return check.ok
})

function resetWizardToStep1(): void {
  wizardStep.value = 1
  localError.value = ''
  actionFeedback.value = ''
  validated.value = null
  pendingEnable.value = null
  acceptEnablePerms.value = false
  props.client.clearTrialRun()
}

function loadExample(example: PackageManifest): void {
  jsonText.value = JSON.stringify(example, null, 2)
  uploadedFileName.value = `示例：${example.title}`
  localError.value = ''
  actionFeedback.value = ''
  validated.value = null
  wizardStep.value = 1
}

async function onJsonFileSelected(event: Event): Promise<void> {
  const input = event.target as HTMLInputElement | null
  const file = input?.files?.[0]
  if (!file) return
  localError.value = ''
  actionFeedback.value = ''
  validated.value = null
  wizardStep.value = 1
  if (file.size > MAX_FILE_READ_BYTES) {
    localError.value = '所选文件超过 128 KB 读取上限（压缩后须不超过 15 KB），请精简后重新上传'
    if (input) input.value = ''
    return
  }
  try {
    const text = await file.text()
    jsonText.value = text
    uploadedFileName.value = file.name
    const parsed = parseManifestJsonText(text)
    if (parsed.ok) {
      const sized = checkCompactManifestSize(parsed.manifest)
      if (!sized.ok) localError.value = sized.message
    }
  } catch {
    localError.value = '读取本地文件失败，请重试或直接粘贴 JSON 内容'
  } finally {
    if (input) input.value = ''
  }
}

async function handleValidate(): Promise<void> {
  localError.value = ''
  actionFeedback.value = ''
  if (utf8ByteLength(jsonText.value) > MAX_FILE_READ_BYTES) {
    localError.value = '粘贴内容超过 128 KB 读取上限（压缩后须不超过 15 KB），请精简后重试'
    return
  }
  const parsed = parseManifestJsonText(jsonText.value)
  if (!parsed.ok) {
    localError.value = parsed.message
    return
  }
  const sized = checkCompactManifestSize(parsed.manifest)
  if (!sized.ok) {
    localError.value = sized.message
    return
  }
  validating.value = true
  try {
    const res = await props.client.validateManifest(parsed.manifest)
    if (!res.ok) {
      if (res.code !== 'aborted') localError.value = res.message
      return
    }
    validated.value = { revision: res.revision, version: res.version }
    wizardStep.value = 2
  } finally {
    validating.value = false
  }
}

async function handleCreateDraft(): Promise<void> {
  if (!validated.value || !isWritable.value) return
  localError.value = ''
  actionFeedback.value = ''
  const manifest = validated.value.version.manifest
  const sized = checkCompactManifestSize(manifest)
  if (!sized.ok) {
    localError.value = sized.message
    return
  }
  const res = await props.client.createDraft({
    revision: props.client.revision.value || validated.value.revision,
    manifest,
  })
  if (!res.ok) {
    localError.value = res.message
    return
  }
  draftPackageId.value = manifest.id
  draftVersionNum.value = manifest.version
  acceptEnablePerms.value = false
  props.client.clearTrialRun()
  actionFeedback.value = `已保存草稿「${manifest.title}」第 ${manifest.version} 版，请先完成试跑后再启用。`
  wizardStep.value = 3
}

function jumpToTrial(pkg: PackageRecord, ver: PackageVersion): void {
  localError.value = ''
  actionFeedback.value = ''
  pendingDisable.value = null
  pendingRollback.value = null
  pendingEnable.value = null
  draftPackageId.value = pkg.id
  draftVersionNum.value = ver.manifest.version
  acceptEnablePerms.value = false
  props.client.clearTrialRun()
  wizardStep.value = 3
}

function pinEnableReview(pkg: PackageRecord, ver: PackageVersion): void {
  pendingEnable.value = createPinnedEnableReview(pkg.id, ver, props.client.revision.value)
  acceptEnablePerms.value = false
}

function enterEnableStep(): void {
  if (!wizardPackage.value || !wizardVersion.value?.trialRunId) return
  localError.value = ''
  pinEnableReview(wizardPackage.value, wizardVersion.value)
  wizardStep.value = 4
}

function jumpToEnable(pkg: PackageRecord, ver: PackageVersion): void {
  localError.value = ''
  actionFeedback.value = ''
  pendingDisable.value = null
  pendingRollback.value = null
  draftPackageId.value = pkg.id
  draftVersionNum.value = ver.manifest.version
  pinEnableReview(pkg, ver)
  wizardStep.value = 4
}

const DATASET_ZH_TITLES: Record<string, string> = {
  shops: '店铺清单',
  overview: '经营总览',
  sales: '商品销售',
  diagnostics: '店铺经营诊断',
  asin_diagnostics: '单品经营诊断',
  order_time: '出单时间',
  ads: '广告总览',
  ads_campaigns: '广告活动列表',
  ads_campaign_detail: '广告活动明细',
  domestic_inventory: '国内库存',
  domestic_inventory_skus: '国内库存按 SKU',
  fba_current: 'FBA 库存',
  inventory_aging: '库存库龄',
  inventory_evidence: '库存单据依据',
  inventory_reconciliation: '库存对账',
  fba_transit: 'FBA 头程时效',
  fba_daily_ledger: 'FBA 每日台账',
  fba_movements: 'FBA 库存流水',
  promotion_calendar: '促销活动日历',
  after_sales_returns: '售后退货',
  after_sales_reviews: '售后评论',
  after_sales_buyer_voice: '买家之声',
  domestic_inventory_daily: '国内库存每日留存',
  fba_inventory_age_daily: 'FBA 库龄每日留存',
  buyer_voice_daily: '买家之声每日留存',
}

const PARAM_ZH_LABELS: Record<string, string> = {
  shop: '店铺',
  region: '区域',
  weeks: '统计周数',
  periodMode: '统计周期',
  startDate: '开始日期',
  endDate: '结束日期',
  sourceAccount: '来源账号',
  marketId: '站点',
  compare: '对比方式',
  mode: '模式',
  scopeId: '范围编号',
}

const FIELD_ZH_LABELS: Record<string, string> = {
  'summary.sellingQuantity.value': '可售库存数量',
  'summary.over90Ratio': '超 90 天占比',
  'summary.over180Ratio': '超 180 天占比',
  'buckets[].key': '库龄区间',
  'buckets[].minDays': '最少天数',
  'buckets[].maxDays': '最多天数',
  'buckets[].quantity.value': '区间库存数量',
  'buckets[].quantity.missingRows': '数量缺失行数',
  'current.total.orders': '总订单数',
  'current.total.units': '总销量',
  'current.missingHour.orders': '小时未知订单数',
  'current.byHour[].orders': '各小时订单数',
  'current.byWeekday[].orders': '各星期订单数',
  'current.period.start': '开始日期',
  'current.period.end': '结束日期',
  'current.period.calendarDays': '纳入天数',
}

function formatDisplayTime(raw: string | null | undefined): string {
  if (!raw) return '未知'
  const text = raw.trim()
  if (!text) return '未知'
  if (/^\d{4}-\d{2}-\d{2}$/.test(text)) return text
  const ms = Date.parse(text)
  if (!Number.isFinite(ms)) return text
  return new Date(ms + 8 * 3600_000).toISOString().slice(0, 16).replace('T', ' ')
}

function formatDatasetName(id: string, version: number): string {
  const base = DATASET_ZH_TITLES[id] ?? id
  return version > 1 ? `${base}（第 ${version} 版）` : base
}

function formatDatasetKeyName(rawKey: string): string {
  const [id, ver] = rawKey.split('@')
  const num = Number(ver)
  if (!id) return rawKey
  return formatDatasetName(id, Number.isSafeInteger(num) && num > 0 ? num : 1)
}

function formatScalarText(v: unknown): string {
  if (v === 'all') return '全部'
  if (v === true) return '是'
  if (v === false) return '否'
  if (v === 'week') return '按周'
  if (v === 'month') return '按月'
  if (v === 'year') return '按年'
  if (v === 'previous') return '上一周期'
  if (v === 'lastYear') return '去年同期'
  if (v === null || v === undefined) return '未知'
  return String(v)
}

function formatFieldText(fieldId: string): string {
  if (FIELD_ZH_LABELS[fieldId]) return FIELD_ZH_LABELS[fieldId]
  return fieldId.replace(/\[\]/g, '').replace(/\.value$/, '').split('.').pop() || fieldId
}

interface StepPermissionView {
  stepTitle: string
  datasetLabel: string
  datasetRaw: string
  fieldsSummary: string
  paramsSummary: string
}

function summarizeManifestSteps(ver: PackageVersion): StepPermissionView[] {
  const inputMap = new Map(ver.manifest.inputs.map((inp) => [inp.id, inp]))
  return ver.manifest.steps.map((step) => {
    const fieldNames = step.fields.map(formatFieldText)
    const fieldsSummary =
      fieldNames.length <= 4
        ? fieldNames.join('、')
        : `${fieldNames.slice(0, 4).join('、')} 等 ${fieldNames.length} 项`
    const paramParts = Object.entries(step.params).map(([k, val]) => {
      const pLabel = PARAM_ZH_LABELS[k] ?? k
      if (val && typeof val === 'object' && !Array.isArray(val) && 'input' in val) {
        const inp = inputMap.get((val as { input: string }).input)
        if (!inp) return `${pLabel}：由输入项决定`
        const opts = inp.options ? `可选 ${inp.options.map(formatScalarText).join(' / ')}` : `由“${inp.label}”输入`
        const def = inp.default !== undefined ? `（默认 ${formatScalarText(inp.default)}）` : ''
        return `${inp.label}：${opts}${def}`
      }
      return `${pLabel}：固定 ${formatScalarText(val)}`
    })
    return {
      stepTitle: step.title || step.id,
      datasetLabel: formatDatasetName(step.dataset.id, step.dataset.version),
      datasetRaw: `${step.dataset.id}@${step.dataset.version}`,
      fieldsSummary: fieldsSummary || '无字段',
      paramsSummary: paramParts.length > 0 ? paramParts.join('；') : '无筛选参数',
    }
  })
}

function formatRawGrantSummary(grant: string): string {
  const firstSpace = grant.indexOf(' ')
  if (firstSpace < 0) return formatDatasetKeyName(grant)
  const dsKey = grant.slice(0, firstSpace)
  const rest = grant.slice(firstSpace + 1).trim()
  const dsLabel = formatDatasetKeyName(dsKey)
  const arrEnd = rest.indexOf(']')
  if (!rest.startsWith('[') || arrEnd < 0) return dsLabel
  let fieldText = ''
  try {
    const fields = JSON.parse(rest.slice(0, arrEnd + 1)) as unknown
    if (Array.isArray(fields)) {
      const names = fields.map((f) => formatFieldText(String(f)))
      fieldText = names.length <= 4 ? names.join('、') : `${names.slice(0, 4).join('、')} 等 ${names.length} 项`
    }
  } catch {
    fieldText = ''
  }
  let scopeText = ''
  const scopeRaw = rest.slice(arrEnd + 1).trim()
  if (scopeRaw.startsWith('{')) {
    try {
      const scope = JSON.parse(scopeRaw) as Record<string, unknown>
      const parts = Object.entries(scope).map(([k, v]) => {
        const label = PARAM_ZH_LABELS[k] ?? k
        if (v && typeof v === 'object' && !Array.isArray(v) && 'binding' in v) {
          const b = (v as { binding?: { options?: unknown[]; default?: unknown; type?: string } }).binding
          const opts = Array.isArray(b?.options) ? `可选 ${b.options.map(formatScalarText).join(' / ')}` : '按输入填写'
          const def = b?.default !== undefined ? `，默认 ${formatScalarText(b.default)}` : ''
          return `${label}（${opts}${def}）`
        }
        return `${label}：${formatScalarText(v)}`
      })
      scopeText = parts.join('；')
    } catch {
      scopeText = ''
    }
  }
  return [dsLabel, fieldText ? `字段：${fieldText}` : '', scopeText ? `范围：${scopeText}` : '']
    .filter(Boolean)
    .join(' · ')
}

function isFirstActivationDiff(ver: PackageVersion): boolean {
  return ver.removed.length === 0 && ver.added.length === ver.permissions.length
}

async function onTrialDone(run: PackageRun): Promise<void> {
  if (run.state === 'done' || run.state === 'partial') {
    actionFeedback.value = '试跑已结束，正在核对启用资格…'
  } else {
    actionFeedback.value = ''
  }
  await props.client.loadPackages()
  if (run.state !== 'done' && run.state !== 'partial') return
  if (wizardVersion.value?.trialRunId) {
    actionFeedback.value = `试跑已通过（修订 #${props.client.revision.value}），可点击“下一步：核对权限并启用”。`
  } else {
    actionFeedback.value = '试跑已同步最新状态，但本次未生成可启用的合格报告，请核对数据后重试。'
  }
}

async function handleEnable(): Promise<void> {
  if (!isWritable.value || props.client.mutating.value) return
  const check = verifyPinnedEnable(
    pendingEnable.value,
    props.client.snapshot.value,
    acceptEnablePerms.value,
  )
  if (!check.ok) {
    if (check.stale) {
      pendingEnable.value = null
      acceptEnablePerms.value = false
    }
    localError.value = check.message
    return
  }
  localError.value = ''
  actionFeedback.value = ''
  const pkgId = pendingEnable.value!.packageId
  const version = check.version.manifest.version
  const title = check.version.manifest.title
  const res = await props.client.enableVersion(pkgId, {
    revision: check.revision,
    version,
    trialRunId: check.trialRunId,
    acceptAdded: true,
  })
  if (!res.ok) {
    if (res.status === 409) {
      pendingEnable.value = null
      acceptEnablePerms.value = false
    }
    localError.value = res.message
    return
  }
  pendingEnable.value = null
  acceptEnablePerms.value = false
  actionFeedback.value = `已启用「${title}」第 ${version} 版，现在可在首页直接使用。`
  wizardStep.value = 1
}

function openDisableConfirm(pkg: PackageRecord): void {
  pendingRollback.value = null
  acceptRollbackPerms.value = false
  if (pendingDisable.value && pendingDisable.value.packageId === pkg.id) {
    pendingDisable.value = null
  } else {
    pendingDisable.value = createPinnedDisableReview(pkg, props.client.revision.value)
  }
  localError.value = ''
}

async function confirmDisable(): Promise<void> {
  if (!isWritable.value || props.client.mutating.value) return
  const check = verifyPinnedDisable(pendingDisable.value, props.client.snapshot.value)
  if (!check.ok) {
    pendingDisable.value = null
    localError.value = check.message
    return
  }
  localError.value = ''
  actionFeedback.value = ''
  const title = check.pkg.title
  const res = await props.client.disablePackage(check.pkg.id, {
    revision: check.revision,
  })
  if (!res.ok) {
    if (res.status === 409) pendingDisable.value = null
    localError.value = res.message
    return
  }
  pendingDisable.value = null
  actionFeedback.value = `已停用「${title}」，历史运行记录与已保存报告仍可正常查看。`
}

function openRollbackConfirm(packageId: string, version: PackageVersion): void {
  pendingDisable.value = null
  acceptRollbackPerms.value = false
  if (
    pendingRollback.value &&
    pendingRollback.value.packageId === packageId &&
    pendingRollback.value.versionNumber === version.manifest.version
  ) {
    pendingRollback.value = null
  } else {
    pendingRollback.value = createPinnedRollbackReview(packageId, version, props.client.revision.value)
  }
  localError.value = ''
}

async function confirmRollback(): Promise<void> {
  if (!isWritable.value || props.client.mutating.value) return
  const check = verifyPinnedRollback(
    pendingRollback.value,
    props.client.snapshot.value,
    acceptRollbackPerms.value,
  )
  if (!check.ok) {
    if (check.stale) {
      pendingRollback.value = null
      acceptRollbackPerms.value = false
    }
    localError.value = check.message
    return
  }
  localError.value = ''
  actionFeedback.value = ''
  const pkgId = pendingRollback.value!.packageId
  const title = check.version.manifest.title
  const versionNum = check.version.manifest.version
  const res = await props.client.rollbackVersion(pkgId, {
    revision: check.revision,
    version: versionNum,
    acceptAdded: true,
  })
  if (!res.ok) {
    if (res.status === 409) {
      pendingRollback.value = null
      acceptRollbackPerms.value = false
    }
    localError.value = res.message
    return
  }
  pendingRollback.value = null
  acceptRollbackPerms.value = false
  actionFeedback.value = `已回退至「${title}」第 ${versionNum} 版。`
}

function sortedVersions(pkg: PackageRecord): PackageVersion[] {
  return [...pkg.versions].sort((a, b) => b.manifest.version - a.manifest.version)
}

function versionBadge(pkg: PackageRecord, ver: PackageVersion): { text: string; cls: string } {
  if (pkg.activeVersion === ver.manifest.version) return { text: '✓ 当前启用', cls: 'chip-brand' }
  if (ver.enabledBefore) return { text: '曾启用（可回退）', cls: '' }
  if (ver.trialRunId) return { text: '已通过试跑', cls: '' }
  return { text: '草稿', cls: 'chip-warn' }
}

watch(
  () => jsonText.value,
  () => {
    validated.value = null
  },
)

watch(
  () => props.client.snapshot.value,
  (snap) => {
    if (pendingRollback.value) {
      const check = verifyPinnedRollback(pendingRollback.value, snap, true)
      if (!check.ok && check.stale) {
        pendingRollback.value = null
        acceptRollbackPerms.value = false
        localError.value = check.message
      }
    }
    if (pendingDisable.value) {
      const check = verifyPinnedDisable(pendingDisable.value, snap)
      if (!check.ok && check.stale) {
        pendingDisable.value = null
        localError.value = check.message
      }
    }
    if (pendingEnable.value) {
      const check = verifyPinnedEnable(pendingEnable.value, snap, true)
      if (!check.ok && check.stale) {
        pendingEnable.value = null
        acceptEnablePerms.value = false
        if (wizardStep.value === 4) localError.value = check.message
      }
    }
  },
)

watch(
  () => wizardStep.value,
  (nextStep) => {
    localError.value = ''
    if (nextStep !== 4) {
      pendingEnable.value = null
      acceptEnablePerms.value = false
    }
  },
)

onBeforeUnmount(() => {
  props.client.clearTrialRun()
})
</script>

<template>
  <section class="settings-stage pm-stage" aria-label="功能包管理">
    <div class="pm-box">
      <div class="sec-hd">
        <div class="sec-hd-left">
          <h2 class="sec-title">功能包管理</h2>
          <p class="pm-sub">
            通过导入 JSON、校验权限、草稿试跑后显式启用；所有版本不可修改，停用或回退不影响已保存报告。
          </p>
        </div>
        <div class="ctl-grp">
          <button
            type="button"
            class="btn"
            :disabled="client.packagesLoading.value"
            @click="client.loadPackages()"
          >
            {{ client.packagesLoading.value ? '刷新中…' : '刷新列表' }}
          </button>
          <button type="button" class="btn btn-ghost" @click="emit('close')">返回</button>
        </div>
      </div>

      <div v-if="client.packagesError.value" class="inline-banner is-err" role="alert">
        <span>{{ client.packagesError.value }}</span>
      </div>
      <div v-if="!isWritable" class="inline-banner is-info" role="status">
        <span>当前服务未开放功能包写入管理，仅可查看已有功能包和版本状态。</span>
      </div>
      <div v-if="localError" class="inline-banner is-err" role="alert">
        <span>{{ localError }}</span>
      </div>
      <div v-if="actionFeedback" class="inline-banner is-info" role="status">
        <span>{{ actionFeedback }}</span>
      </div>

      <section v-if="isWritable" class="pm-card" aria-label="导入与启用流程">
        <header class="pm-card-hd">
          <h3>新增或升级版本</h3>
          <ol class="pm-stepper" aria-label="四步流程">
            <li :class="{ 'is-cur': wizardStep === 1, 'is-done': wizardStep > 1 }">1. 导入 JSON</li>
            <li :class="{ 'is-cur': wizardStep === 2, 'is-done': wizardStep > 2 }">2. 校验与草稿</li>
            <li :class="{ 'is-cur': wizardStep === 3, 'is-done': wizardStep > 3 }">3. 草稿试跑</li>
            <li :class="{ 'is-cur': wizardStep === 4 }">4. 确认启用</li>
          </ol>
        </header>

        <div v-if="wizardStep === 1" class="pm-step-body">
          <div v-if="client.examples.value.length > 0" class="pm-examples">
            <span class="pm-lbl">内置示例：</span>
            <button
              v-for="ex in client.examples.value"
              :key="`${ex.id}@${ex.version}`"
              type="button"
              class="btn btn-sm"
              @click="loadExample(ex)"
            >
              载入「{{ ex.title }}」
            </button>
          </div>

          <div class="pm-upload-row">
            <input
              ref="fileInputEl"
              type="file"
              accept=".json,application/json"
              class="sr-only"
              @change="onJsonFileSelected"
            />
            <button type="button" class="btn" @click="fileInputEl?.click()">
              选择单个 JSON 文件
            </button>
            <span class="pm-file-name">{{ uploadedFileName || '支持上传单个 .json 文件或粘贴内容（压缩后不超过 15 KB）' }}</span>
          </div>

          <textarea
            v-model="jsonText"
            class="pm-json-ta mono"
            rows="6"
            placeholder="在此粘贴功能包 JSON 内容，或点击上方载入内置示例 / 上传文件"
            aria-label="功能包 JSON 内容"
          ></textarea>

          <div class="pm-acts">
            <button
              type="button"
              class="btn btn-primary"
              :disabled="validating || !jsonText.trim()"
              @click="handleValidate"
            >
              {{ validating ? '正在校验…' : '下一步：校验与核对权限' }}
            </button>
          </div>
        </div>

        <div v-else-if="wizardStep === 2 && validated" class="pm-step-body">
          <div class="pm-summary-grid">
            <div><span class="pm-k">名称：</span><strong>{{ validated.version.manifest.title }}</strong></div>
            <div><span class="pm-k">标识与版本：</span><span class="mono">{{ validated.version.manifest.id }} · 第 {{ validated.version.manifest.version }} 版</span></div>
            <div><span class="pm-k">付费调用：</span><strong>0 次（仅只读内部数据）</strong></div>
            <div><span class="pm-k">结构：</span><span>{{ validated.version.manifest.inputs.length }} 项输入 · {{ validated.version.manifest.steps.length }} 步取数 · {{ validated.version.manifest.blocks.length }} 个报告块</span></div>
          </div>

          <div class="pm-perm-box">
            <div class="pm-perm-hd">
              <span>读取数据范围摘要（共 {{ validated.version.manifest.steps.length }} 步 · 付费调用 0 次）</span>
              <span v-if="isFirstActivationDiff(validated.version)" class="chip chip-warn">首次启用 · 全部为新增范围</span>
            </div>
            <ul class="pm-step-perm-list">
              <li
                v-for="(item, idx) in summarizeManifestSteps(validated.version)"
                :key="idx"
                class="pm-step-perm-item"
              >
                <div class="pm-step-perm-top">
                  <strong>{{ item.stepTitle }}</strong>
                  <span class="tag" :title="item.datasetRaw">{{ item.datasetLabel }}</span>
                </div>
                <div class="pm-step-perm-line"><b>读取指标：</b><span>{{ item.fieldsSummary }}</span></div>
                <div class="pm-step-perm-line"><b>参数范围：</b><span>{{ item.paramsSummary }}</span></div>
              </li>
            </ul>
            <div
              v-if="!isFirstActivationDiff(validated.version) && validated.version.added.length > 0"
              class="pm-diff-box is-add"
            >
              <strong>较当前启用版本新增读取权限（{{ validated.version.added.length }} 项）：</strong>
              <ul class="pm-perm-list">
                <li v-for="(grant, idx) in validated.version.added" :key="idx">
                  + {{ formatRawGrantSummary(grant) }}
                </li>
              </ul>
            </div>
            <div v-if="validated.version.removed.length > 0" class="pm-diff-box is-rem">
              <strong>较当前启用版本移除权限（{{ validated.version.removed.length }} 项）：</strong>
              <ul class="pm-perm-list">
                <li v-for="(grant, idx) in validated.version.removed" :key="idx">
                  - {{ formatRawGrantSummary(grant) }}
                </li>
              </ul>
            </div>
            <details class="pm-raw-det">
              <summary>查看原始授权明细（{{ validated.version.permissions.length }} 项，供核对留痕）</summary>
              <ul class="pm-perm-list pm-raw-list">
                <li v-for="(grant, idx) in validated.version.permissions" :key="idx" class="mono">{{ grant }}</li>
              </ul>
            </details>
          </div>

          <div v-if="validated.version.delayed.length > 0" class="inline-banner" role="status">
            <span>注意：该版本涉及的数据来源近期有延迟记录（{{ validated.version.delayed.map(formatDatasetKeyName).join('、') }}）。</span>
          </div>

          <div class="pm-acts">
            <button type="button" class="btn" @click="wizardStep = 1">返回修改</button>
            <button
              type="button"
              class="btn btn-primary"
              :disabled="client.mutating.value"
              @click="handleCreateDraft"
            >
              {{ client.mutating.value ? '正在保存…' : '保存不可变草稿并进入试跑' }}
            </button>
          </div>
        </div>

        <div v-else-if="wizardStep === 3" class="pm-step-body">
          <div v-if="!wizardPackage || !wizardVersion" class="inline-banner is-err" role="alert">
            <span>未找到对应草稿版本，请刷新列表或重新导入。</span>
          </div>
          <template v-else>
            <div class="pm-trial-bar">
              <span>当前试跑对象：<strong>{{ wizardVersion.manifest.title }}</strong>（第 {{ wizardVersion.manifest.version }} 版）</span>
              <span v-if="hasQualifyingTrial" class="chip">✓ 已通过试跑（可进入启用）</span>
              <span v-else class="chip chip-warn">需完成一次合格试跑后才可启用</span>
            </div>

            <PackageRunPane
              mode="trial"
              :client="client"
              :package-record="wizardPackage"
              :version-record="wizardVersion"
              @trial-done="onTrialDone"
            />

            <div class="pm-acts">
              <button type="button" class="btn" @click="resetWizardToStep1">返回第 1 步</button>
              <button
                type="button"
                class="btn btn-primary"
                :disabled="!hasQualifyingTrial"
                @click="enterEnableStep"
              >
                下一步：核对权限并启用
              </button>
            </div>
          </template>
        </div>

        <div v-else-if="wizardStep === 4" class="pm-step-body">
          <div v-if="!wizardPackage || !wizardVersion || !wizardVersion.trialRunId" class="inline-banner is-err" role="alert">
            <span>当前版本尚未完成合格试跑，无法启用。请先返回第 3 步试跑。</span>
          </div>
          <div v-else-if="!pendingEnable" class="inline-banner is-err" role="alert">
            <span>功能包状态或权限差异已刷新，请点击下方按钮重新加载并核对最新权限后再启用。</span>
            <div class="ctl-grp">
              <button type="button" class="btn btn-sm btn-primary" @click="enterEnableStep">
                重新核对当前版本权限
              </button>
              <button type="button" class="btn btn-sm" @click="wizardStep = 3">返回试跑</button>
            </div>
          </div>
          <template v-else>
            <div class="pm-summary-grid">
              <div><span class="pm-k">启用版本：</span><strong>{{ wizardVersion.manifest.title }} · 第 {{ wizardVersion.manifest.version }} 版</strong></div>
              <div><span class="pm-k">合格试跑编号：</span><span class="mono">{{ pendingEnable.trialRunId }}</span></div>
              <div><span class="pm-k">付费调用：</span><strong>0 次</strong></div>
              <div><span class="pm-k">已核对修订号：</span><span class="num">#{{ pendingEnable.reviewedRevision }}</span></div>
            </div>

            <div class="pm-perm-box">
              <div class="pm-perm-hd">
                <span>启用后将读取的数据范围（共 {{ wizardVersion.manifest.steps.length }} 步 · 付费调用 0 次）</span>
                <span v-if="isFirstActivationDiff(wizardVersion)" class="chip chip-warn">首次启用 · 全部为新增范围</span>
              </div>
              <ul class="pm-step-perm-list">
                <li
                  v-for="(item, idx) in summarizeManifestSteps(wizardVersion)"
                  :key="idx"
                  class="pm-step-perm-item"
                >
                  <div class="pm-step-perm-top">
                    <strong>{{ item.stepTitle }}</strong>
                    <span class="tag" :title="item.datasetRaw">{{ item.datasetLabel }}</span>
                  </div>
                  <div class="pm-step-perm-line"><b>读取指标：</b><span>{{ item.fieldsSummary }}</span></div>
                  <div class="pm-step-perm-line"><b>参数范围：</b><span>{{ item.paramsSummary }}</span></div>
                </li>
              </ul>
              <div
                v-if="!isFirstActivationDiff(wizardVersion) && wizardVersion.added.length > 0"
                class="pm-diff-box is-add"
              >
                <strong>较当前启用版本新增权限（{{ wizardVersion.added.length }} 项，须人工确认）：</strong>
                <ul class="pm-perm-list">
                  <li v-for="(grant, idx) in wizardVersion.added" :key="idx">
                    + {{ formatRawGrantSummary(grant) }}
                  </li>
                </ul>
              </div>
              <div v-if="wizardVersion.removed.length > 0" class="pm-diff-box is-rem">
                <strong>移除权限（{{ wizardVersion.removed.length }} 项）：</strong>
                <ul class="pm-perm-list">
                  <li v-for="(grant, idx) in wizardVersion.removed" :key="idx">
                    - {{ formatRawGrantSummary(grant) }}
                  </li>
                </ul>
              </div>
              <details class="pm-raw-det">
                <summary>查看原始授权明细（{{ wizardVersion.permissions.length }} 项，供核对留痕）</summary>
                <ul class="pm-perm-list pm-raw-list">
                  <li v-for="(grant, idx) in wizardVersion.permissions" :key="idx" class="mono">{{ grant }}</li>
                </ul>
              </details>
            </div>

            <label class="chk pm-confirm-chk">
              <input v-model="acceptEnablePerms" type="checkbox" />
              <span>我已核对以上读取权限与试跑报告，确认正式启用第 {{ wizardVersion.manifest.version }} 版</span>
            </label>

            <div class="pm-acts">
              <button type="button" class="btn" @click="wizardStep = 3">返回试跑</button>
              <button
                type="button"
                class="btn btn-primary"
                :disabled="!canSubmitEnable"
                @click="handleEnable"
              >
                {{ client.mutating.value ? '正在启用…' : `确认启用第 ${wizardVersion.manifest.version} 版` }}
              </button>
            </div>
          </template>
        </div>
      </section>

      <section class="pm-list-sec" aria-label="已有功能包列表">
        <header class="pm-sec-hd">
          <h3>已有功能包（{{ client.packages.value.length }}）</h3>
          <span class="pm-sub num">修订 #{{ client.revision.value }}</span>
        </header>

        <div v-if="client.packagesLoading.value && client.packages.value.length === 0" class="pm-empty" role="status">
          正在加载功能包列表…
        </div>
        <div v-else-if="client.packages.value.length === 0" class="pm-empty" role="status">
          尚未导入功能包；可在上方载入内置示例或上传 JSON 文件体验四步上线流程。
        </div>

        <div v-else class="pm-pkg-list">
          <article v-for="pkg in client.packages.value" :key="pkg.id" class="pm-card">
            <header class="pm-pkg-hd">
              <div class="pm-pkg-title-wrap">
                <strong>{{ pkg.title }}</strong>
                <span class="tag mono">{{ pkg.id }}</span>
                <span v-if="pkg.activeVersion !== null" class="chip chip-brand">
                  ✓ 已启用 第 {{ pkg.activeVersion }} 版
                </span>
                <span v-else class="chip">未启用</span>
              </div>
              <div class="ctl-grp">
                <button
                  v-if="pkg.activeVersion !== null"
                  type="button"
                  class="btn btn-sm btn-primary"
                  @click="emit('open-package', pkg.id)"
                >
                  去运行
                </button>
                <button
                  v-if="isWritable && pkg.activeVersion !== null"
                  type="button"
                  class="btn btn-sm btn-danger-outline"
                  :disabled="client.mutating.value"
                  @click="openDisableConfirm(pkg)"
                >
                  停用
                </button>
              </div>
            </header>

            <div
              v-if="pendingDisable && pendingDisable.packageId === pkg.id"
              class="inline-banner is-err pm-confirm-box"
              role="alert"
            >
              <span>确认停用「{{ pkg.title }}」（已核对修订 #{{ pendingDisable.reviewedRevision }}）？停用后首页不再展示该功能包，但历史报告仍可正常打开。</span>
              <div class="ctl-grp">
                <button
                  type="button"
                  class="btn btn-sm btn-danger"
                  :disabled="client.mutating.value"
                  @click="confirmDisable"
                >
                  {{ client.mutating.value ? '处理中…' : '确认停用' }}
                </button>
                <button type="button" class="btn btn-sm" @click="pendingDisable = null">取消</button>
              </div>
            </div>

            <ul class="pm-ver-list">
              <li v-for="ver in sortedVersions(pkg)" :key="ver.manifest.version" class="pm-ver-row">
                <div class="pm-ver-main">
                  <div class="pm-pkg-title-wrap">
                    <span class="pm-ver-num">第 {{ ver.manifest.version }} 版</span>
                    <span class="chip" :class="versionBadge(pkg, ver).cls">{{ versionBadge(pkg, ver).text }}</span>
                    <span class="tag">读取 {{ ver.permissions.length }} 项 · 付费 0 次</span>
                    <span v-if="ver.delayed.length > 0" class="chip chip-warn">数据延迟</span>
                  </div>
                  <span v-if="ver.createdAt" class="pm-sub num" :title="ver.createdAt">
                    创建：{{ formatDisplayTime(ver.createdAt) }}
                  </span>
                </div>

                <div v-if="isWritable" class="ctl-grp">
                  <button
                    v-if="pkg.activeVersion !== ver.manifest.version && !ver.trialRunId && !ver.enabledBefore"
                    type="button"
                    class="btn btn-sm"
                    @click="jumpToTrial(pkg, ver)"
                  >
                    去试跑
                  </button>
                  <button
                    v-if="pkg.activeVersion !== ver.manifest.version && ver.trialRunId"
                    type="button"
                    class="btn btn-sm btn-primary"
                    @click="jumpToEnable(pkg, ver)"
                  >
                    去启用
                  </button>
                  <button
                    v-if="pkg.activeVersion !== ver.manifest.version && ver.enabledBefore"
                    type="button"
                    class="btn btn-sm"
                    :disabled="client.mutating.value"
                    @click="openRollbackConfirm(pkg.id, ver)"
                  >
                    回退到此版本
                  </button>
                </div>
              </li>
            </ul>

            <div
              v-if="pendingRollback && pendingRollback.packageId === pkg.id && activeRollbackVersion"
              class="inline-banner pm-confirm-box"
              role="region"
              aria-label="确认回退版本"
            >
              <strong>确认回退至第 {{ activeRollbackVersion.manifest.version }} 版（付费调用 0 次 · 核对修订 #{{ pendingRollback.reviewedRevision }}）</strong>
              <div v-if="activeRollbackVersion.added.length > 0" class="pm-diff-box is-add">
                <strong>新增读取权限（{{ activeRollbackVersion.added.length }} 项）：</strong>
                <ul class="pm-perm-list">
                  <li v-for="(grant, idx) in activeRollbackVersion.added" :key="idx">
                    + {{ formatRawGrantSummary(grant) }}
                  </li>
                </ul>
              </div>
              <div v-if="activeRollbackVersion.removed.length > 0" class="pm-diff-box is-rem">
                <strong>移除读取权限（{{ activeRollbackVersion.removed.length }} 项）：</strong>
                <ul class="pm-perm-list">
                  <li v-for="(grant, idx) in activeRollbackVersion.removed" :key="idx">
                    - {{ formatRawGrantSummary(grant) }}
                  </li>
                </ul>
              </div>
              <details class="pm-raw-det">
                <summary>查看回退版本原始授权明细（{{ activeRollbackVersion.permissions.length }} 项）</summary>
                <ul class="pm-perm-list pm-raw-list">
                  <li v-for="(grant, idx) in activeRollbackVersion.permissions" :key="idx" class="mono">{{ grant }}</li>
                </ul>
              </details>
              <label v-if="activeRollbackVersion.added.length > 0" class="chk">
                <input v-model="acceptRollbackPerms" type="checkbox" />
                <span>我已确认本次回退涉及的新增读取权限</span>
              </label>
              <div class="ctl-grp">
                <button
                  type="button"
                  class="btn btn-sm btn-primary"
                  :disabled="client.mutating.value || (activeRollbackVersion.added.length > 0 && !acceptRollbackPerms)"
                  @click="confirmRollback"
                >
                  {{ client.mutating.value ? '回退中…' : '确认回退' }}
                </button>
                <button
                  type="button"
                  class="btn btn-sm"
                  @click="pendingRollback = null; acceptRollbackPerms = false"
                >
                  取消
                </button>
              </div>
            </div>
          </article>
        </div>
      </section>
    </div>
  </section>
</template>

<style scoped>
.pm-box {
  max-width: 960px;
  margin: 0 auto;
  display: flex;
  flex-direction: column;
  gap: 14px;
}

.pm-sub {
  margin: 2px 0 0;
  font-size: var(--yfn-fs-xs);
  color: var(--yfn-text-secondary);
}

.pm-card {
  padding: 12px 14px;
  border: 1px solid var(--yfn-border);
  border-radius: var(--yfn-radius-panel);
  background: var(--yfn-surface-pure);
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.pm-card-hd,
.pm-pkg-hd,
.pm-sec-hd,
.pm-trial-bar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  flex-wrap: wrap;
  gap: 8px 12px;
}

.pm-card-hd h3,
.pm-sec-hd h3 {
  margin: 0;
  font-size: var(--yfn-fs-md);
  font-weight: var(--yfn-fw-bold);
  color: var(--yfn-text-primary);
}

.pm-stepper {
  margin: 0;
  padding: 0;
  list-style: none;
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
  font-size: var(--yfn-fs-xs);
}

.pm-stepper li {
  padding: 2px 8px;
  border-radius: var(--yfn-radius-sm);
  border: 1px solid var(--yfn-border);
  background: var(--yfn-surface-head);
  color: var(--yfn-text-muted);
}

.pm-stepper li.is-cur {
  border-color: var(--yfn-brand-600);
  background: var(--yfn-brand-50);
  color: var(--yfn-brand-700);
  font-weight: var(--yfn-fw-bold);
}

.pm-stepper li.is-done {
  color: var(--yfn-text-primary);
}

.pm-step-body {
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.pm-examples,
.pm-upload-row,
.pm-acts,
.pm-pkg-title-wrap {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 6px 8px;
}

.pm-lbl,
.pm-k {
  font-size: var(--yfn-fs-xs);
  font-weight: var(--yfn-fw-semibold);
  color: var(--yfn-text-secondary);
}

.pm-file-name {
  font-size: var(--yfn-fs-xs);
  color: var(--yfn-text-secondary);
}

.pm-json-ta {
  width: 100%;
  min-height: 150px;
  padding: 8px 10px;
  border: 1px solid var(--yfn-border-control);
  border-radius: var(--yfn-radius-md);
  background: var(--yfn-surface-panel);
  color: var(--yfn-text-primary);
  resize: vertical;
}

.pm-summary-grid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 8px 12px;
  padding: 9px 11px;
  border: 1px solid var(--yfn-border-subtle);
  border-radius: var(--yfn-radius-md);
  background: var(--yfn-surface-head);
  font-size: var(--yfn-fs-base);
}

.pm-perm-box {
  padding: 9px 11px;
  border: 1px solid var(--yfn-border);
  border-radius: var(--yfn-radius-md);
  background: var(--yfn-surface-panel);
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.pm-perm-hd {
  display: flex;
  align-items: center;
  justify-content: space-between;
  flex-wrap: wrap;
  gap: 6px;
  font-size: var(--yfn-fs-xs);
  font-weight: var(--yfn-fw-bold);
  color: var(--yfn-text-primary);
}

.pm-step-perm-list {
  margin: 0;
  padding: 0;
  list-style: none;
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.pm-step-perm-item {
  padding: 7px 9px;
  border: 1px solid var(--yfn-border-subtle);
  border-radius: var(--yfn-radius-sm);
  background: var(--yfn-surface-pure);
  display: flex;
  flex-direction: column;
  gap: 3px;
  font-size: var(--yfn-fs-xs);
}

.pm-step-perm-top {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 6px;
  color: var(--yfn-text-primary);
}

.pm-step-perm-line {
  display: flex;
  gap: 4px;
  color: var(--yfn-text-secondary);
}

.pm-step-perm-line b {
  flex: none;
  color: var(--yfn-text-primary);
  font-weight: var(--yfn-fw-semibold);
}

.pm-raw-det {
  font-size: var(--yfn-fs-xs);
  color: var(--yfn-text-secondary);
}

.pm-raw-det summary {
  cursor: pointer;
  user-select: none;
  font-weight: var(--yfn-fw-medium);
}

.pm-raw-list {
  margin-top: 5px;
  overflow-x: auto;
  word-break: break-all;
}

.pm-perm-list {
  margin: 0;
  padding-left: 18px;
  display: flex;
  flex-direction: column;
  gap: 3px;
  font-size: var(--yfn-fs-xs);
  color: var(--yfn-text-body);
}

.pm-diff-box {
  padding: 7px 9px;
  border-radius: var(--yfn-radius-sm);
  font-size: var(--yfn-fs-xs);
  display: flex;
  flex-direction: column;
  gap: 4px;
}

.pm-diff-box.is-add {
  border-left: 3px solid var(--yfn-warning-600);
  background: var(--yfn-warning-50);
  color: var(--yfn-text-primary);
}

.pm-diff-box.is-rem {
  border-left: 3px solid var(--yfn-border-strong);
  background: var(--yfn-surface-sunken);
  color: var(--yfn-text-secondary);
}

.pm-confirm-chk {
  padding: 8px 10px;
  border: 1px solid var(--yfn-border);
  border-radius: var(--yfn-radius-sm);
  background: var(--yfn-surface-head);
  font-size: var(--yfn-fs-base);
}

.pm-list-sec,
.pm-pkg-list {
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.pm-empty {
  padding: 24px 16px;
  text-align: center;
  border: 1px solid var(--yfn-border);
  border-radius: var(--yfn-radius-panel);
  background: var(--yfn-surface-pure);
  color: var(--yfn-text-secondary);
}

.pm-ver-list {
  margin: 0;
  padding: 0;
  list-style: none;
  border-top: 1px solid var(--yfn-border-subtle);
}

.pm-ver-row {
  padding: 8px 0;
  border-bottom: 1px solid var(--yfn-border-subtle);
  display: flex;
  align-items: center;
  justify-content: space-between;
  flex-wrap: wrap;
  gap: 6px 10px;
}

.pm-ver-row:last-child { border-bottom: 0; padding-bottom: 0; }
.pm-ver-main { display: flex; flex-direction: column; gap: 2px; min-width: 0; }
.pm-ver-num { font-weight: var(--yfn-fw-bold); color: var(--yfn-text-primary); font-size: var(--yfn-fs-base); }
.pm-confirm-box { gap: 8px; }
@media (max-width: 720px) { .pm-summary-grid { grid-template-columns: minmax(0, 1fr); } }
</style>
