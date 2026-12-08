// 模型与翻译设置 (/models). Two purposes (translation / jev) with their credential rows, explicit reorder, explicit
// Qinglong key sync, and the translation-automation status/capabilities. Secrets are write-only: the list only shows the
// server's masked hint, an update sends a secret only when the user typed one, and no secret is ever kept in page state.
import { $, button, chip, confirmAction, count, empty, field, input, note, notice, panel, table, text, time, waiting } from './ui.js'
import { del, post, put, timeouts } from './api.js'
import { parseAutomation, parseAutomationRun, parseModelCredentialResponse, parseModelRemoved, parseModelSettings, parseSyncResult } from './parse.js'

const purposeLabels = { translation: '翻译', jev: 'JEV 判断' }
const syncLabels = { notConfigured: '未配置', pending: '待同步', synced: '已同步', failed: '失败' }
const runLabels = { running: '运行中', completed: '已完成', partial: '部分完成', failed: '失败' }

export function createModelsPage(main, read) {
  let settings = null, settingsError = '', busy = false
  let automation = null, automationError = '', automationBusy = false
  let form = null, formError = '', message = ''
  let ctrl = null, automationCtrl = null, writeCtrl = null
  let settingsRev = 0, automationRev = 0

  function stop() {
    ctrl?.abort(); automationCtrl?.abort(); writeCtrl?.abort()
    ctrl = automationCtrl = writeCtrl = null
    settingsRev += 1; automationRev += 1
    settings = null; automation = null; form = null
    main.replaceChildren()
  }

  async function loadSettings() {
    const id = ++settingsRev
    ctrl?.abort(); ctrl = new AbortController()
    busy = true; settingsError = ''; render()
    try {
      const raw = await read('/api/model-settings', null, ctrl.signal)
      if (id !== settingsRev) return
      settings = parseModelSettings(raw)
    } catch (caught) {
      if (id !== settingsRev || caught.name === 'AbortError') return
      settingsError = caught.message
    } finally {
      if (id === settingsRev) { busy = false; render() }
    }
  }

  async function loadAutomation() {
    const id = ++automationRev
    automationCtrl?.abort(); automationCtrl = new AbortController()
    automationBusy = true; automationError = ''
    try {
      const raw = await read('/api/translations/automation', null, automationCtrl.signal)
      if (id !== automationRev) return
      automation = parseAutomation(raw)
    } catch (caught) {
      if (id !== automationRev || caught.name === 'AbortError') return
      // 404 (older backend) and 503 (schema/storage missing) are unavailable, never zero counts.
      automationError = caught.message
      automation = null
    } finally {
      if (id === automationRev) { automationBusy = false; render() }
    }
  }

  function startAdd(purpose) {
    form = { purpose, id: null, channel: '', baseUrl: '', model: '', enabled: true, secret: '' }
    formError = ''
    render()
  }

  function startEdit(credential) {
    form = { purpose: credential.purpose, id: credential.id, channel: credential.channel, baseUrl: credential.baseUrl, model: credential.model, enabled: credential.enabled, secret: '' }
    formError = ''
    render()
  }

  function closeForm() { form = null; formError = ''; render() }

  async function save() {
    if (!form) return
    if (!form.channel.trim() || !form.baseUrl.trim() || !form.model.trim()) { formError = '渠道、接口地址与模型均为必填。'; render(); return }
    if (form.id === null && form.secret === '') { formError = '新增凭证必须填写密钥。'; render(); return }
    const body = { channel: form.channel.trim(), baseUrl: form.baseUrl.trim(), model: form.model.trim(), enabled: form.enabled }
    if (form.secret !== '') body.secret = form.secret
    const secretTyped = form.secret !== ''
    if (secretTyped) form.secret = ''
    writeCtrl?.abort(); writeCtrl = new AbortController()
    formError = ''
    render()
    try {
      const path = form.id === null ? '/api/model-settings/credentials' : `/api/model-settings/credentials/${encodeURIComponent(form.id)}`
      const payload = form.id === null ? { purpose: form.purpose, ...body } : body
      const raw = form.id === null ? await post(path, payload, writeCtrl.signal) : await put(path, payload, writeCtrl.signal)
      const saved = parseModelCredentialResponse(raw)
      if (saved.purpose !== form.purpose) throw new Error('响应校验失败：凭证用途与请求不一致')
      message = form.id === null ? '已新增模型凭证。' : '已更新模型凭证。'
      form = null
      await loadSettings()
      loadAutomation()
    } catch (caught) {
      formError = caught.message
      render()
    }
  }

  async function remove(credential) {
    if (!confirmAction(`删除 ${purposeLabels[credential.purpose]} 凭证 ${credential.channel} / ${credential.model}？`, '删除只移除该凭证；已缓存的翻译结果不受影响。删除最后一个翻译凭证会让自动翻译暂停。')) return
    writeCtrl?.abort(); writeCtrl = new AbortController()
    try {
      const raw = await del(`/api/model-settings/credentials/${encodeURIComponent(credential.id)}`, undefined, writeCtrl.signal)
      parseModelRemoved(raw)
      message = '已删除模型凭证。'
      await loadSettings()
      loadAutomation()
    } catch (caught) { message = `删除未成功：${caught.message}`; render() }
  }

  async function reorder(purpose, ids) {
    writeCtrl?.abort(); writeCtrl = new AbortController()
    try {
      // The backend requires EVERY id of the purpose (including disabled ones), in the new order.
      const raw = await put('/api/model-settings/order', { purpose, ids }, writeCtrl.signal)
      settings = parseModelSettings(raw)
      message = '已更新优先级顺序。'
    } catch (caught) { message = `排序未成功：${caught.message}` }
    render()
  }

  async function syncKeys() {
    if (!confirmAction('立即同步翻译密钥到青龙？', '该操作会把当前已保存的翻译凭证推送到既有青龙任务；不会新增排程，也不会调用模型。')) return
    writeCtrl?.abort(); writeCtrl = new AbortController()
    message = '正在同步…'
    render()
    try {
      const raw = await post('/api/model-settings/sync', {}, writeCtrl.signal, timeouts.modelSync)
      const result = parseSyncResult(raw)
      message = `同步成功：状态 ${syncLabels[result.sync.state] || result.sync.state}，应用修订 ${text(result.sync.appliedRevision)}。`
      loadAutomation()
    } catch (caught) {
      message = caught.timedOut ? '同步超时：结果未知，请重新读取状态后决定，不要自动重复提交。' : `同步未成功：${caught.message}`
    }
    render()
  }

  async function runAutomation() {
    if (!automation?.enabled) return
    if (!confirmAction('立即运行翻译自动化？', '会派发既有青龙任务（每 10 分钟固定任务）；可能消耗模型调用费用。不会新建排程，未知结果不自动重试。')) return
    writeCtrl?.abort(); writeCtrl = new AbortController()
    message = '正在派发自动化任务…'
    render()
    try {
      const raw = await post('/api/translations/automation/run', {}, writeCtrl.signal, timeouts.automationRun)
      const result = parseAutomationRun(raw)
      message = result.accepted ? `已派发任务${result.requestId ? `（${result.requestId}）` : ''}。` : '已有运行中的自动化任务，未重复派发。'
      loadAutomation()
    } catch (caught) {
      message = caught.timedOut ? '派发超时：结果未知，请重新读取状态确认，不要自动重复提交。' : `派发未成功：${caught.message}`
    }
    render()
  }

  function credentialTable(purpose) {
    const rows = settings ? settings[purpose] : []
    if (rows.length === 0) return empty('该用途尚未配置凭证。')
    const ids = rows.map((row) => row.id)
    return table(['优先级', '渠道', '模型', '接口地址', '密钥', '启用', '操作'], rows.map((row) => {
      const index = ids.indexOf(row.id)
      const up = button('上移', () => reorder(purpose, move(ids, index, -1)), 'btn')
      up.disabled = index === 0
      const down = button('下移', () => reorder(purpose, move(ids, index, 1)), 'btn')
      down.disabled = index === ids.length - 1
      const actions = $('span', 'adm-row')
      actions.append(up, down, button('编辑', () => startEdit(row), 'btn'), button('删除', () => remove(row), 'btn'))
      return [String(row.priority), row.channel, row.model, $('code', 'adm-mono', row.baseUrl), $('code', 'adm-mono', row.secretHint), row.enabled ? chip('已启用', 'ok') : chip('已停用', 'muted'), actions]
    }))
  }

  function move(ids, index, delta) {
    const next = [...ids]
    const target = index + delta
    if (target < 0 || target >= next.length) return next
    const [item] = next.splice(index, 1)
    next.splice(target, 0, item)
    return next
  }

  function formPanel() {
    if (!form) return null
    const box = panel(form.id === null ? `新增${purposeLabels[form.purpose]}凭证` : `编辑${purposeLabels[form.purpose]}凭证`, form.id === null ? '用途创建后不可更改' : `凭证 ID ${form.id} · 用途不可变`)
    const channel = input(form.channel)
    const baseUrl = input(form.baseUrl)
    const model = input(form.model)
    const secret = input('', 'password')
    secret.autocomplete = 'new-password'
    secret.placeholder = form.id === null ? '必须填写密钥' : '留空表示不修改现有密钥'
    const enabled = input('', 'checkbox')
    enabled.checked = form.enabled
    const secretField = field('密钥（只写）', secret)
    box.body.append(field('渠道', channel), field('接口地址', baseUrl), field('模型', model), secretField)
    const enableField = $('label', 'field')
    enableField.append($('span', '', '启用'), enabled)
    box.body.append(enableField)
    const saveButton = button('保存', () => {
      form.channel = channel.value; form.baseUrl = baseUrl.value; form.model = model.value; form.enabled = enabled.checked
      form.secret = secret.value
      secret.value = ''
      save()
    }, 'btn primary')
    const actions = $('div', 'adm-row')
    actions.append(saveButton, button('取消', closeForm))
    box.body.append(actions)
    box.body.append(note('密钥只写入一次请求体；页面不保存、不记录、不回显，也不做联网校验。'))
    if (formError) box.body.append(notice(formError, true))
    return box
  }

  function syncPanel() {
    const box = panel('翻译密钥同步（青龙）', '修复路径：不改变任何凭证')
    box.body.append(note('同步只把当前已保存的翻译凭证推送到既有青龙任务；权威状态以自动化状态为准。'))
    box.body.append(button('立即同步', syncKeys))
    return box
  }

  function automationPanel() {
    const box = panel('翻译自动化状态', '只读状态 + 显式派发')
    if (automationError) { box.body.append(notice(`自动化状态不可用：${automationError}（不显示为 0）`, true), button('重试状态', loadAutomation)); return box }
    if (!automation) { box.body.append(automationBusy ? waiting('正在读取自动化状态…') : empty('尚未读取自动化状态。'), button('读取状态', loadAutomation)); return box }
    const a = automation
    box.body.append($('p', 'subtitle', `自动化${a.enabled ? '已启用' : '未启用'} · 间隔 ${a.intervalMinutes} 分钟 · 同步状态 ${syncLabels[a.sync.state] || a.sync.state}`))
    box.body.append($('p', 'hint', `期望修订 ${text(a.sync.desiredRevision)} · 已应用修订 ${text(a.sync.appliedRevision)} · 最近同步 ${time(a.sync.lastSyncedAt)} · 错误码 ${text(a.sync.errorCode)}`))
    box.body.append(table(['可翻译词条', '已缓存', '待处理', '失败', '已排除'], [[count(a.counts.total), count(a.counts.cached), count(a.counts.pending), count(a.counts.failed), count(a.counts.excluded)]], 'adm-facts'))
    if (a.lastRun === null) box.body.append(empty('没有运行记录（已启用前不会读取运行表）。'))
    else {
      box.body.append(table(['最近运行', '值'], [
        ['状态', chip(runLabels[a.lastRun.status] || a.lastRun.status, a.lastRun.status === 'completed' ? 'ok' : a.lastRun.status === 'failed' ? 'bad' : 'warn')],
        ['开始', time(a.lastRun.startedAt)],
        ['结束', time(a.lastRun.finishedAt)],
        ['翻译 / 失败', `${a.lastRun.translated} / ${a.lastRun.failed}`],
      ], 'adm-facts'))
      if (a.lastRun.channels.length) box.body.append(table(['渠道', '模型', '翻译', '失败', '错误码'], a.lastRun.channels.map((channel) => [channel.channel, text(channel.model), channel.translated, channel.failed, text(channel.errorCode)])))
    }
    box.body.append($('p', 'hint', `排程：${a.schedule.configured ? '已配置' : '未配置'} · ${a.schedule.enabled ? '已启用' : '未启用'} · cron ${text(a.schedule.cron)}${a.schedule.reason ? ` · ${a.schedule.reason}` : ''}`))
    const runButton = button('立即运行自动化', runAutomation, 'btn primary')
    runButton.disabled = !a.enabled
    box.body.append($('p', 'hint', a.enabled ? '运行会派发既有青龙任务，可能产生模型费用；仅在明确确认后派发。' : '自动化未启用（TranslationAutomation:Enabled 为 false）：不派发任务。'), runButton, button('刷新状态', loadAutomation))
    return box
  }

  function render() {
    main.replaceChildren()
    if (message) main.append($('div', 'state', message))
    if (settingsError) {
      const box = panel('模型与翻译设置', '读取失败')
      box.body.append(notice(settingsError, true), button('重试', loadSettings))
      main.append(box.node)
      return
    }
    if (settings === null) { main.append(waiting('正在读取模型凭证设置…')); return }
    const head = panel('模型与翻译设置', `JEV 协议：${settings.jevStatus === 'implemented' ? '源码已实现' : '旧后端未实现（pending）'} · 两者都不等于“已就绪”`)
    head.body.append($('p', 'hint', `翻译凭证 ${settings.translation.length} 条 · JEV 凭证 ${settings.jev.length} 条 · 顺序由服务端 priority 决定，可显式上下移动。`))
    head.body.append(button('重新读取', loadSettings))
    main.append(head.node)
    for (const purpose of ['translation', 'jev']) {
      const box = panel(`${purposeLabels[purpose]}凭证`, purpose === 'translation' ? '同时用于自动翻译与词翻译缓存' : '仅用于显式 JEV 判断')
      box.body.append(credentialTable(purpose))
      box.body.append(button('新增凭证', () => startAdd(purpose)))
      main.append(box.node)
    }
    const form_ = formPanel()
    if (form_) main.append(form_.node)
    const grid = $('div', 'adm-split')
    grid.append(syncPanel().node, automationPanel().node)
    main.append(grid)
  }

  return {
    enter() {
      settings = null; settingsError = ''; automation = null; automationError = ''
      form = null; formError = ''; message = ''
      render()
      loadSettings()
      loadAutomation()
    },
    stop,
  }
}
