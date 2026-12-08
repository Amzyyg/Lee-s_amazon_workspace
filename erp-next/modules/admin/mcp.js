// MCP 接口目录 (/mcp). The documentation browser of the published static catalogue `mcp/catalog.json`: provider tabs
// (汇总 + one per provider), category and keyword filters, the entry list and the full document detail (request/response
// field tables with evidence and sources, related REST reference, billing rule, gaps and monitoring notes).
// It is deliberately NOT a generic JSON viewer and NOT a live integration: no tools/list, no tools/call, no provider
// request, and nothing here claims that a listed interface was verified online.
import { $, button, chip, empty, field, input, notice, panel, select, table, text, waiting } from './ui.js'
import {
  availabilityLabel, catalogTabs, countOfficialTools, evidenceLabel, filterCatalogTools, interfaceLabel, jsonText, parseMcpCatalog,
} from './mcp-catalog.js'


/** The published catalogue path, resolved relative to this module (served as a static file, not by the API proxy). */
export const catalogUrl = () => String(new URL('./mcp/catalog.json', import.meta.url))

/** Static asset read of this module's own published catalogue (a file, not an API and not a proxy route). */
async function fetchCatalog(signal) {
  const response = await fetch(catalogUrl(), { signal, credentials: 'same-origin', headers: { Accept: 'application/json' } })
  if (!response.ok) throw new Error(`HTTP ${response.status}：无法读取本站 mcp/catalog.json`)
  let raw
  try { raw = await response.json() } catch { throw new Error('mcp/catalog.json 不是有效 JSON') }
  return parseMcpCatalog(raw)
}

/** A source id with its public documentation link; an unresolved id is shown as text, never invented as a link. */
function sourceNode(catalog, id) {
  const source = catalog.sources.find((item) => item.id === id)
  if (!source) return $('span', 'adm-src', id)
  if (!/^https?:\/\//.test(source.url)) return $('span', 'adm-src', `${id}（${source.url || '无链接'}）`)
  const anchor = $('a', 'adm-src', id)
  anchor.href = source.url
  anchor.target = '_blank'
  anchor.rel = 'noopener noreferrer'
  anchor.title = `${source.title} · ${source.url}`
  return anchor
}

function sourceLine(catalog, label, ids) {
  const box = $('div', 'adm-row')
  box.append($('span', 'hint', label))
  const list = $('span', 'adm-srcs')
  if (ids.length === 0) list.append($('span', 'hint', '未提供'))
  for (const id of ids) list.append(sourceNode(catalog, id))
  box.append(list)
  return box
}

function requiredLabel(field) {
  return field.required === null ? '未说明' : field.required ? '必填' : '可选'
}

function typeCell(field) {
  const cell = $('div', '')
  cell.append($('code', 'adm-mono', field.path), $('div', 'hint', field.type === null ? '类型未说明' : field.type))
  if (field.nullable !== null) cell.append($('div', 'hint', `允许 null：${field.nullable ? '是' : '否'}`))
  return cell
}

function extrasCell(field) {
  const cell = $('div', '')
  const parts = [['枚举', field.enum], ['示例', field.example], ['默认值', field.default]].filter(([, value]) => value !== undefined)
  if (parts.length === 0) { cell.append($('span', 'hint', '未提供')); return cell }
  for (const [label, value] of parts) cell.append($('strong', '', label), $('pre', 'adm-pre', jsonText(value)))
  return cell
}

function evidenceCell(field, catalog) {
  const cell = $('div', '')
  cell.append($('div', '', `证据：${evidenceLabel(field.evidence)}`), sourceLine(catalog, '来源', field.sourceIds))
  return cell
}

/** One direction of a field table; an empty list states the gap instead of implying "no parameters". */
function fieldTable(title, fields, catalog) {
  const box = $('section', 'adm-group')
  box.append($('h3', '', `${title}（${fields.length} 条字段记录）`))
  if (fields.length === 0) { box.append(empty('未提供字段资料，不表示无参数或无响应。')); return box }
  box.append(table(
    ['字段路径 / 类型', '必填', '说明', '枚举 / 示例 / 默认值', '证据 / 来源'],
    fields.map((item) => [typeCell(item), requiredLabel(item), item.description || '未说明', extrasCell(item), evidenceCell(item, catalog)]),
  ))
  return box
}

function fold(summary, nodes) {
  const details = $('details', 'adm-fold')
  details.append($('summary', '', summary))
  for (const node of nodes) details.append(node)
  return details
}

export function createMcpPage(main, read, options = {}) {
  const loadCatalog = options.loadCatalog || fetchCatalog
  let catalog = null, error = '', busy = false
  let providerId = '', categoryId = '', keyword = '', selectedId = ''
  let ctrl = null, rev = 0

  function stop() {
    ctrl?.abort(); ctrl = null; rev += 1
    catalog = null
    main.replaceChildren()
  }

  async function load() {
    const id = ++rev
    ctrl?.abort(); ctrl = new AbortController()
    busy = true; error = ''; render()
    try {
      const parsed = await loadCatalog(ctrl.signal)
      if (id !== rev) return
      catalog = parsed
      const tabs = catalogTabs(catalog)
      if (!tabs.includes(providerId)) providerId = catalog.providers[0]?.id || 'summary'
    } catch (caught) {
      if (id !== rev || caught.name === 'AbortError') return
      error = caught.message
    } finally {
      if (id === rev) { busy = false; render() }
    }
  }

  const filtered = () => filterCatalogTools(catalog, providerId, categoryId, keyword)

  function tabs() {
    const row = $('div', 'adm-tabs')
    for (const id of catalogTabs(catalog)) {
      const label = id === 'summary' ? '汇总' : catalog.providers.find((item) => item.id === id)?.name || id
      const tab = button(label, () => { providerId = id; selectedId = ''; render() }, `adm-tab${id === providerId ? ' is-current' : ''}`)
      row.append(tab)
    }
    return row
  }

  function filters() {
    const form = $('form', 'adm-form adm-filters')
    const category = select(
      [['', '全部分类'], ...catalog.categories.map((item) => [item.id, item.name])],
      categoryId,
      () => { categoryId = category.value; selectedId = ''; render() },
    )
    const search = input(keyword)
    search.placeholder = '工具名称、描述、字段路径（含 REST）'
    const submit = $('button', 'btn', '筛选')
    submit.type = 'submit'
    form.append(field('分类', category), field('关键词', search), submit)
    form.addEventListener('submit', (event) => { event.preventDefault(); keyword = search.value; selectedId = ''; render() })
    return form
  }

  function entries() {
    const rows = filtered()
    const box = panel('条目', `${rows.length} 条`)
    box.body.append(filters())
    if (rows.length === 0) { box.body.append(empty('当前筛选没有目录记录。')); return box }
    const list = $('div', 'adm-list')
    for (const tool of rows) {
      const item = $('button', `adm-list__item${tool.id === selectedId ? ' is-current' : ''}`)
      item.type = 'button'
      const head = $('span', 'adm-list__head')
      head.append($('strong', '', tool.title), chip(availabilityLabel(tool.availability), tool.availability === 'partial' ? 'warn' : 'info'))
      item.append(head, $('code', 'adm-mono', tool.name))
      item.append($('span', 'hint', `${interfaceLabel(tool.interfaceKind)} · ${tool.requestFields.length + tool.responseFields.length} 条字段记录`))
      item.addEventListener('click', () => { selectedId = tool.id; render() })
      list.append(item)
    }
    box.body.append(list)
    return box
  }

  /** 汇总 tab: the cross-provider comparison sheet of the original browser (no "lowest price" ranking is implied). */
  function summaryTable(tools) {
    const box = panel('跨提供方接口比较', `${tools.length} 条记录`)
    box.body.append(notice('计费单位与返回数据集不同，消耗不可直接比较，不代表最低价排名。', false))
    box.body.append(table(
      ['提供方 / 接口', '用途 / 资料边界', 'MCP 请求字段', 'MCP 响应字段', '消耗点数 / 计费规则'],
      tools.map((tool) => {
        const provider = catalog.providers.find((item) => item.id === tool.providerId)
        const identity = $('div', '')
        identity.append(
          $('strong', '', provider?.name || tool.providerId),
          $('div', '', tool.title),
          $('code', 'adm-mono', tool.name),
          $('div', 'hint', tool.id),
          $('div', 'hint', `${interfaceLabel(tool.interfaceKind)} · ${availabilityLabel(tool.availability)}`),
        )
        const purpose = $('div', '')
        purpose.append($('p', '', tool.description || '未提供说明'))
        const gapList = $('ul', 'adm-gaps')
        if (tool.gaps.length === 0) gapList.append($('li', '', '目录未列出额外缺口；不表示已验证在线契约。'))
        for (const gap of tool.gaps) gapList.append($('li', '', gap))
        const folds = [gapList, sourceLine(catalog, '条目来源', tool.sourceIds)]
        if (provider?.fieldContract) folds.unshift($('p', 'hint', provider.fieldContract))
        if (tool.relatedRest) folds.push($('p', 'hint', '关联 REST 仅供参考，不补作 MCP 字段；可在提供方页签查看。'))
        purpose.append(fold('缺口与来源', folds))
        const fieldsCell = (fields) => {
          const cell = $('div', '')
          if (fields.length === 0) { cell.append($('p', 'hint', '官方未提供字段资料，不表示无参数或无响应。')); return cell }
          cell.append($('p', 'hint', `${fields.length} 条字段记录`))
          const list = $('div', 'adm-fields')
          for (const item of fields) {
            const entry = $('div', 'adm-field')
            entry.append($('code', 'adm-mono', item.path))
            entry.append($('div', '', `类型：${item.type === null ? '未说明' : item.type} · 必填：${item.required === null ? '未说明' : item.required ? '是' : '否（可选）'}`))
            entry.append($('p', '', item.description || '说明未提供'))
            entry.append(fold(`字段来源 / 补充（证据：${evidenceLabel(item.evidence)}）`, [
              sourceLine(catalog, '来源', item.sourceIds),
              ...(item.nullable === null ? [] : [$('div', 'hint', `允许 null：${item.nullable ? '是' : '否'}`)]),
              ...(item.enum === undefined ? [] : [$('div', '', `枚举：${jsonText(item.enum)}`)]),
              ...(item.example === undefined ? [] : [$('div', '', `示例：${jsonText(item.example)}`)]),
              ...(item.default === undefined ? [] : [$('div', '', `默认值：${jsonText(item.default)}`)]),
            ]))
            list.append(entry)
          }
          cell.append(list)
          return cell
        }
        const billing = $('div', '')
        billing.append(
          $('p', '', tool.creditRule || '计费规则未提供，消耗未知'),
          $('p', 'hint', tool.costNote || '计费说明未提供'),
          sourceLine(catalog, '计费来源', tool.billingSourceIds),
        )
        return [identity, purpose, fieldsCell(tool.requestFields), fieldsCell(tool.responseFields), billing]
      }),
    ))
    return box
  }

  function detail() {
    const tool = filtered().find((item) => item.id === selectedId) || null
    const box = panel('接口详情', tool ? tool.name : '未选择')
    if (!tool) { box.body.append(empty('请选择左侧目录条目。')); return box }
    const provider = catalog.providers.find((item) => item.id === tool.providerId)
    const badges = $('div', 'adm-row')
    badges.append(
      chip(interfaceLabel(tool.interfaceKind), 'info'),
      chip(`${availabilityLabel(tool.availability)} · ${tool.availability}`, tool.availability === 'partial' ? 'warn' : 'info'),
    )
    box.body.append(
      $('h2', '', tool.title),
      $('code', 'adm-mono', tool.name),
      $('p', 'hint', tool.id),
      badges,
      $('p', '', tool.description || '未提供说明'),
      $('p', '', `单次调用计费：${tool.creditRule || '计费规则未提供，消耗未知'}`),
      $('p', 'hint', tool.costNote || '计费说明未提供'),
      sourceLine(catalog, '计费来源', tool.billingSourceIds),
    )
    if (tool.gaps.length) {
      const boxed = notice('未解决的资料缺口：', false)
      const gaps = $('ul', 'adm-gaps')
      for (const gap of tool.gaps) gaps.append($('li', '', gap))
      boxed.append(gaps)
      box.body.append(boxed)
    } else box.body.append($('p', 'hint', '目录未列出额外缺口；不表示已验证在线契约。'))
    if (provider) {
      const section = $('section', 'adm-group')
      section.append($('h3', '', provider.name), $('p', '', provider.fieldContract || '未提供字段口径说明'))
      section.append(fold('连接元数据（仅参考，不连接）', [
        $('p', '', `端点：${provider.endpoint || '未提供'}`),
        $('p', '', `鉴权说明（仅占位符）：${provider.authDescription || '未提供'}`),
        $('p', 'hint', provider.notes || '未提供备注'),
      ]))
      box.body.append(section)
    }
    box.body.append(sourceLine(catalog, '条目来源', tool.sourceIds))
    box.body.append(fieldTable('MCP 请求字段（按来源记录）', tool.requestFields, catalog))
    box.body.append(fieldTable('MCP 响应字段（按来源记录）', tool.responseFields, catalog))
    if (tool.requestEndpoint || tool.requestExample !== null) {
      const section = $('section', 'adm-group')
      section.append($('h3', '', '文档补充参考（非已验证 MCP 契约）'))
      if (tool.requestEndpoint) section.append($('p', '', `文档请求端点：${tool.requestEndpoint}`))
      if (tool.requestExample !== null) section.append(fold('来源请求示例（不保证为 MCP 报文）', [$('pre', 'adm-pre', typeof tool.requestExample === 'string' ? tool.requestExample : jsonText(tool.requestExample))]))
      box.body.append(section)
    }
    if (tool.responseExample !== null) {
      box.body.append(fold('官方摘录返回示例（原文；不代表完整 Schema）', [
        $('pre', 'adm-pre', typeof tool.responseExample === 'string' ? tool.responseExample : jsonText(tool.responseExample)),
      ]))
    }
    if (tool.relatedRest) {
      const rest = tool.relatedRest
      const section = $('section', 'adm-group')
      section.append($('h3', '', '关联 REST 参考（非 MCP 契约）'), $('p', '', rest.notes || '未提供说明'), $('p', '', `REST 端点：${rest.endpoint}`))
      section.append(sourceLine(catalog, '来源', rest.sourceIds))
      section.append(fieldTable('REST 请求字段', rest.requestFields, catalog), fieldTable('REST 响应字段', rest.responseFields, catalog))
      for (const [label, value] of [['REST 请求 Schema', rest.requestSchema], ['REST 响应 Schema', rest.responseSchema], ['REST 请求示例', rest.requestExample], ['REST 响应示例', rest.responseExample]]) {
        if (value !== null) section.append(fold(label, [$('pre', 'adm-pre', jsonText(value))]))
      }
      box.body.append(section)
    }
    const monitoring = $('section', 'adm-group')
    monitoring.append($('h3', '', '监控建议（未实施排程）'), $('p', '', tool.monitoringNotes || '未提供建议'))
    box.body.append(monitoring)
    return box
  }

  function notesPanel() {
    const box = panel('字段口径与证据边界', `目录采集时间 ${text(catalog.collectedAt)}`)
    const details = $('details', 'adm-fold')
    details.append($('summary', '', '展开说明'))
    details.append($('p', '', catalog.notes.fieldContract))
    details.append($('p', '', '必填“未说明”表示 required = null，不等于可选；重复路径按来源逐行保留。'))
    for (const key of ['scope', 'interfaceKindMeaning', 'requiredSemantics', 'evidenceSemantics']) {
      if (catalog.notes[key]) details.append($('p', '', `${key}：${catalog.notes[key]}`))
    }
    details.append($('p', 'hint', '来源链接指向官方公开文档；点击是普通浏览器跳转，本页不会在后台请求供应商。'))
    box.body.append(details)
    return box
  }

  function render() {
    main.replaceChildren()
    if (error) {
      const box = panel('MCP 接口目录', '目录读取失败')
      box.body.append(notice(error, true), button('重新读取目录', load))
      box.body.append($('p', 'hint', '本页读取本站发布的静态文档目录 mcp/catalog.json；未调用 tools/list 或 tools/call，也没有回退数据。'))
      main.append(box.node)
      return
    }
    if (!catalog) { main.append(busy ? waiting('正在读取本地文档目录…') : empty('尚未读取文档目录。')); return }
    main.append(notice('仅文档目录，未连接服务，不是实时监控：未调用 tools/list 或 tools/call；官方工具名称不代表字段已在线验证。监控备注仅为建议，未创建任何排程。', false))
    const rows = filtered()
    if (rows.length > 0 && !rows.some((item) => item.id === selectedId)) selectedId = ''
    const head = panel('MCP 接口目录', '接口文档目录 · 字段、证据与缺口')
    head.body.append(tabs())
    head.body.append($('p', 'subtitle', `${catalog.tools.length} 条目录记录 · ${countOfficialTools(catalog)} 条当前官方工具文档 · 筛选结果 ${rows.length} 条`))
    head.body.append(notesPanel().node)
    main.append(head.node)
    if (rows.length === 0) { main.append(empty('没有匹配的目录记录：请调整提供方、分类或关键词。')); return }
    if (providerId === 'summary') { main.append(summaryTable(rows).node); return }
    if (selectedId === '') selectedId = rows[0].id
    const split = $('div', 'adm-split')
    split.append(entries().node, detail().node)
    main.append(split)
  }

  return {
    enter() {
      catalog = null; error = ''; selectedId = ''; keyword = ''; categoryId = ''; providerId = ''
      render()
      load()
    },
    stop,
  }
}
