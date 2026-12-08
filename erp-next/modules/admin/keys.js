// 服务密钥 (/keys). One GLOBAL ordered key ring per provider, shared by every project, site and module: no project or
// site appears here. Reads are masked (a response carrying `secret` is rejected by the parser); writes are explicit
// add / replace / disable / delete only. A typed secret exists only in the password field and that one request body: it
// is cleared before the response is awaited, never stored, logged, announced in a URL or kept in page state.
import { $, button, chip, confirmAction, empty, field, input, moduleLabel, notice, panel, text, unitLabel, waiting } from './ui.js'
import { del, patch, send } from './api.js'
import { parseCredentialResponse, parseDeleted, parseSharedOptions } from './parse.js'

export function createKeysPage(main, read) {
  let options = null, error = '', busy = false
  let writeError = '', savedHint = '', unavailable = ''
  let editingId = null, editing = null
  let ctrl = null, rev = 0

  function stop() {
    ctrl?.abort(); ctrl = null; rev += 1
    options = null; editing = null; editingId = null
    main.replaceChildren()
  }

  async function load() {
    const id = ++rev
    ctrl?.abort(); ctrl = new AbortController()
    busy = true; error = ''; render()
    try {
      const raw = await read('/api/shared-services/options', null, ctrl.signal)
      if (id !== rev) return
      options = parseSharedOptions(raw)
    } catch (caught) {
      if (id !== rev || caught.name === 'AbortError') return
      error = caught.message
    } finally {
      if (id === rev) { busy = false; render() }
    }
  }

  function failure(caught) {
    if (caught.reason) unavailable = caught.reason
    writeError = caught.message
  }

  async function run(action, ok) {
    writeError = ''
    try {
      const raw = await action()
      if (ok) ok(raw)
      await load()
    } catch (caught) {
      failure(caught)
      render()
    }
  }

  function createForm(provider) {
    const form = $('form', 'adm-form')
    const secret = input('', 'password')
    secret.autocomplete = 'new-password'
    secret.placeholder = '粘贴供应商密钥（提交后立即清空）'
    const priority = input('', 'text')
    priority.placeholder = '优先级（可选，正整数）'
    const hint = $('p', 'hint')
    hint.textContent = '密钥只在此表单与那一次请求体中出现；页面不保留、不记录、不回显，也不做联网校验。'
    const submit = $('button', 'btn primary', '添加密钥')
    submit.type = 'submit'
    form.append(field('密钥', secret), field('优先级', priority), submit, hint)
    form.addEventListener('submit', (event) => {
      event.preventDefault()
      const value = secret.value
      const priorityText = priority.value.trim()
      if (value === '') { hint.textContent = '密钥不能为空。'; return }
      if (priorityText !== '' && !/^[1-9]\d*$/.test(priorityText)) { hint.textContent = '优先级必须是不小于 1 的整数。'; return }
      secret.value = ''
      hint.textContent = '正在提交…'
      run(() => send('POST', '/api/shared-services/credentials', { providerId: provider.providerId, secret: value, ...(priorityText === '' ? {} : { priority: Number(priorityText) }) }, ctrl.signal), (raw) => {
        const credential = parseCredentialResponse(raw)
        if (credential.providerId !== provider.providerId) throw new Error('响应校验失败：credential.providerId 与请求不一致')
        savedHint = `已添加 ${credential.maskedHint}`
        priority.value = ''
      })
    })
    return form
  }

  function editForm(provider, credential) {
    const form = $('form', 'adm-form')
    const secret = input('', 'password')
    secret.autocomplete = 'new-password'
    secret.placeholder = `替换 ${credential.maskedHint} 的密钥`
    const save = $('button', 'btn primary', '保存替换')
    save.type = 'submit'
    const hint = $('p', 'hint')
    hint.textContent = '替换只写入新密钥；凭据 ID 与优先级保持不变。'
    form.append(field('新密钥', secret), save, button('取消', () => { editingId = null; editing = null; render() }), hint)
    form.addEventListener('submit', (event) => {
      event.preventDefault()
      const value = secret.value
      if (value === '') { hint.textContent = '新密钥不能为空。'; return }
      if (!confirmAction(`替换 ${provider.name} 的密钥 ${credential.maskedHint}？`, '轮换会立即影响使用该数据源的所有项目、站点与模块。')) return
      secret.value = ''
      hint.textContent = '正在提交…'
      run(() => patch(`/api/shared-services/credentials/${encodeURIComponent(credential.credentialId)}`, { secret: value }, ctrl.signal), (raw) => {
        const updated = parseCredentialResponse(raw)
        if (updated.credentialId !== credential.credentialId) throw new Error('响应校验失败：credentialId 与请求不一致')
        savedHint = `已替换 ${updated.maskedHint}`
        editingId = null; editing = null
      })
    })
    return form
  }

  function credentialRow(provider, credential, retired) {
    const row = $('li', 'adm-key')
    row.append($('span', 'adm-chip is-muted', `优先级 ${credential.priority}`))
    row.append($('code', 'adm-mono', credential.maskedHint))
    row.append(chip(credential.state === 'active' ? '可用' : credential.state === 'invalid' ? '已失效' : '已停用', credential.state === 'active' ? 'ok' : credential.state === 'invalid' ? 'bad' : 'muted'))
    row.append($('span', 'hint', credential.state === 'invalid' && credential.lastInvalidAt ? `失效于 ${text(credential.lastInvalidAt)}` : `添加于 ${text(credential.createdAt)}`))
    const actions = $('span', 'adm-row')
    actions.append(button('替换', () => { editingId = credential.credentialId; editing = credential; render() }, 'btn'))
    if (!retired) actions.append(button('停用', () => {
      if (!confirmAction(`停用 ${credential.maskedHint}？`, '停用会软禁用该密钥，保留其身份以便历史运行与用量仍可追溯。')) return
      run(() => send('POST', `/api/shared-services/credentials/${encodeURIComponent(credential.credentialId)}/disable`, {}, ctrl.signal), (raw) => {
        const updated = parseCredentialResponse(raw)
        if (updated.state !== 'disabled') throw new Error('响应校验失败：停用后状态不是 disabled')
        savedHint = `已停用 ${updated.maskedHint}`
      })
    }, 'btn'))
    actions.append(button('删除', () => {
      if (!confirmAction(`删除 ${credential.maskedHint}？`, '删除只移除该密钥本身，不影响历史运行与用量记录；不可恢复。')) return
      run(() => del(`/api/shared-services/credentials/${encodeURIComponent(credential.credentialId)}`, undefined, ctrl.signal), (raw) => {
        parseDeleted(raw, credential.credentialId)
        savedHint = `已删除 ${credential.maskedHint}`
      })
    }, 'btn'))
    row.append(actions)
    return row
  }

  function providerCard(provider) {
    const box = panel(provider.name, `${provider.providerId} · 全局密钥环`)
    box.body.append($('p', 'hint', `接口 ${provider.interfaceId} · 原生单位 ${unitLabel[provider.unit] || provider.unitLabel} · 计费口径 ${text(provider.countingRule)}`))
    if (provider.state === 'schemaUnconfirmed') box.body.append(notice(`契约状态：Schema 未确认。${text(provider.unavailableReason)}`, false))
    box.body.append($('p', 'hint', `使用该密钥环的已实现模块：${provider.consumers.length ? provider.consumers.map((item) => `${moduleLabel[item.moduleKey] || item.moduleKey}（${item.label}）`).join('、') : '服务端未列出'}`))
    box.body.append($('p', 'hint', `密钥环统计：active ${provider.ring.active} · invalid ${provider.ring.invalid} · disabled ${provider.ring.disabled} · 合计 ${provider.ring.total}`))
    const ring = provider.credentials.filter((item) => item.state !== 'disabled')
    const retired = provider.credentials.filter((item) => item.state === 'disabled')
    if (provider.credentials.length === 0) box.body.append(empty('该数据源尚未配置密钥。'))
    if (ring.length) {
      const list = $('ol', 'adm-keys')
      for (const credential of ring) {
        const row = credentialRow(provider, credential, false)
        if (editingId === credential.credentialId) row.append(editForm(provider, credential))
        list.append(row)
      }
      box.body.append(list)
    }
    if (retired.length) {
      const details = $('details', 'adm-retired')
      details.append($('summary', '', `已停用 ${retired.length} 条`))
      const list = $('ol', 'adm-keys')
      for (const credential of retired) list.append(credentialRow(provider, credential, true))
      details.append(list)
      box.body.append(details)
    }
    if (editingId !== null && editing && provider.credentials.some((item) => item.credentialId === editingId)) {
      // The edit form is rendered inline inside the active row (see credentialRowWrap).
      box.body.append($('p', 'hint', '正在替换上方选中的密钥。'))
    }
    box.body.append(createForm(provider))
    box.body.append($('p', 'hint', '环内顺序由服务端按优先级决定；密钥只能在添加时给出优先级，后端没有重排接口，本页不伪造顺序调整。'))
    return box
  }

  function render() {
    main.replaceChildren()
    if (unavailable) main.append(notice(`写入不可用：${unavailable}`, true))
    if (writeError) main.append(notice(writeError, true))
    if (savedHint) main.append($('div', 'state', savedHint))
    const header = panel('服务密钥', '全局密钥环 · 无项目/站点维度 · 掩码读取')
    header.body.append($('p', 'hint', '页面只显示服务端返回的掩码提示；不会向浏览器返回明文密钥，也不会把密钥写入浏览器存储或日志。'))
    header.body.append(button('重新读取', load))
    main.append(header.node)
    if (error) { const box = panel('服务密钥', '读取失败'); box.body.append(notice(error, true), button('重试', load)); main.append(box.node); return }
    if (!options) { if (busy) main.append(waiting('正在读取服务密钥配置…')); return }
    for (const provider of options.providers) main.append(providerCard(provider).node)
    if (options.providers.length === 0) main.append(empty('服务端未返回任何数据源。'))
  }

  return {
    enter() {
      options = null; error = ''; writeError = ''; savedHint = ''; unavailable = ''
      editingId = null; editing = null
      render()
      load()
    },
    stop,
  }
}
