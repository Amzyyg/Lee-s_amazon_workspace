(() => {
  const s = (window.erpDraftScreens ||= {});
  const box = (el, cls, kids = []) => { const n = el('div', cls); n.append(...kids); return n; };
  const pill = (el, txt, tone = 'slate') => el('span', 'erp-pill tone-' + tone, txt);
  const card = (el, title, sub, bodyKids) => {
    const c = box(el, 'erp-card');
    const hd = box(el, 'erp-card-hd', [el('strong', '', title), pill(el, sub, 'slate')]);
    c.append(hd, ...bodyKids);
    return c;
  };
  const table = (el, cols, rows) => {
    const t = el('table', 'erp-table'), thead = el('thead'), trH = el('tr'), tbody = el('tbody');
    cols.forEach((c) => trH.append(el('th', '', c)));
    thead.append(trH);
    rows.forEach((r) => {
      const tr = el('tr');
      r.forEach((cell) => {
        const td = el('td');
        td.append(typeof cell === 'string' ? document.createTextNode(cell) : cell);
        tr.append(td);
      });
      tbody.append(tr);
    });
    t.append(thead, tbody);
    return t;
  };
  const kpiRow = (el, items) => {
    const kit = window.erpDraftKit, icons = ['star', 'sales', 'units', 'traffic'], tones = ['amber', 'blue', 'rose', 'teal'];
    return box(el, 'ov-kpis ov-kpis-' + Math.min(items.length, 4), items.map(([k, v, hint], i) => kit.kpiCard({ icon: icons[i % 4], tone: tones[i % 4], label: k, value: v, foot: [hint] })));
  };

  s['#ops-reviews-returns'] = ({ mainEl, el, makeMasthead }) => {
    mainEl.replaceChildren(
      makeMasthead('评论、评分与退货 VOC 分段看台', ['演示数据 · 未接入真实业务', '严格区分 0 与暂未采集 (—)']),
      kpiRow(el, [
        ['近30天新增评论', '42 条', '真实为 0 的单品单独标注 0'],
        ['星级加权均值', '4.38 ★', '仅汇总已同步快照站点'],
        ['FBA 退货率 (30D)', '3.4%', '含买家原因文本归因'],
        ['VOC 负面标签抓取', '— (未采集)', '示例：该字段未采集，显示为 — 而非 0'],
      ]),
      card(el, 'ASIN 评分 / 退货 / VOC 分段明细', '只读快照 · 区分 0 与未采集', [
        table(el, ['ASIN / MSKU', '站点 / 店铺', '星级与留评数', '近7天差评', '30天退货率 / 退货件数', 'VOC 买家痛点原因', '采集状态'], [
          ['B09X7K2M1P / HM-LED-01', 'US · NorthStar-US', '4.6 ★ (1,284)', pill(el, '0 条 (真实为零)', 'emerald'), '2.1% / 19 件', '包装盒边角挤压 (6) · 说明书字小 (4)', pill(el, '评论+退货已同步', 'indigo')],
          ['B0B4N8Q9L2 / KT-SCALE-04', 'DE · RhineHome-DE', '3.8 ★ (312)', pill(el, '5 条 (需跟进)', 'amber'), '6.8% / 41 件', '单位切换不直观 (18) · 电池仓松动 (9)', pill(el, '评论+退货已同步', 'indigo')],
          ['B0C9R1V5T8 / PT-FEED-09', 'JP · SakuraLife-JP', '4.9 ★ (18)', pill(el, '0 条 (真实为零)', 'emerald'), '0.0% / 0 件 (零退货)', '— (未采集)', pill(el, 'VOC 未采集', 'slate')],
        ]),
      ])
    );
  };

  s['#base-products'] = ({ mainEl, el, makeMasthead }) => {
    const thumb = (code) => window.erpDraftKit.thumb(code === 'SCL' ? 'scale' : 'strip', 38);
    mainEl.replaceChildren(
      makeMasthead('商品档案（Listing / ASIN / SKU / 父子层级）', ['演示数据 · 未接入真实业务', '本地占位图 · 静态档案']),
      card(el, 'Listing 父子体与店铺绑定主档', '共 3 条演示档案 · 无写库动作', [
        table(el, ['占位图', '父 ASIN / 子 ASIN', 'MSKU / 本地 SKU', '商品标题 (简称)', '所属店铺 · 站点', '层级角色', '在售状态'], [
          [thumb('LED'), 'P: B09X7K2M00 / C: B09X7K2M1P', 'HM-LED-01-US / SKU-10081', 'Under Cabinet Motion Sensor Closet Light 40cm Warm', 'NorthStar-US · US', pill(el, '变体子体 (Warm)', 'indigo'), pill(el, 'Active 在售', 'emerald')],
          [thumb('LED'), 'P: B09X7K2M00 / C: B09X7K2M2Q', 'HM-LED-02-US / SKU-10082', 'Under Cabinet Motion Sensor Closet Light 40cm Cool', 'NorthStar-US · US', pill(el, '变体子体 (Cool)', 'indigo'), pill(el, 'Active 在售', 'emerald')],
          [thumb('SCL'), 'P: B0B4N8Q900 / C: B0B4N8Q9L2', 'KT-SCALE-04-DE / SKU-20419', 'Digitale Küchenwaage Edelstahl 15kg USB-C', 'RhineHome-DE · DE', pill(el, '独立单品', 'slate'), pill(el, 'Suppressed (示例)', 'amber')],
        ]),
      ])
    );
  };

  s['#base-stores'] = ({ mainEl, el, makeMasthead }) => {
    mainEl.replaceChildren(
      makeMasthead('店铺档案（账号映射 / 站点范围 / 凭据隔离）', ['演示数据 · 未接入真实业务', '不包含任何真实密钥或 Token']),
      card(el, 'sourceAccount 与亚马逊站点映射表', '安全边界：仅展示逻辑代号与拉取范围，不存储明文凭据', [
        table(el, ['店铺内部编码', 'sourceAccount 映射键', '区域 / 站点 (Marketplace)', '数据同步范围 (Exact Scope)', '凭据托管方式', '店铺运营状态'], [
          ['STORE-NA-01', 'acct_northstar_na_prod', 'NA · US (ATVPDKIKX0DER), CA', 'Orders / Finances / FBA Inventory (只读)', '不展示 (示例)', pill(el, '正常映射', 'emerald')],
          ['STORE-EU-02', 'acct_rhine_eu_prod', 'EU · DE (A1PA6795UKMFR9), FR', 'Orders / Settlement Reports (只读)', '不展示 (示例)', pill(el, '正常映射', 'emerald')],
          ['STORE-FE-03', 'acct_sakura_jp_sandbox', 'FE · JP (A1VC38T7YXB528)', 'Catalog / Pricing Snapshot (受限只读)', '未配置 (示例)', pill(el, '沙盒待启用', 'amber')],
        ]),
      ])
    );
  };

  s['#base-assignees'] = ({ mainEl, el, makeMasthead }) => {
    mainEl.replaceChildren(
      makeMasthead('人员归属月度台账与原表映射复核', ['演示数据 · 未接入真实业务', '无真实导入 / 编辑 / 导出能力']),
      kpiRow(el, [
        ['核算月份版本', '2026-03 (示例)', '只读预览模式'],
        ['原表来源工作簿', '2026Q1_运营阿米巴归属表.xlsx', 'Sheet: 03月ASIN责任人'],
        ['待复核转岗交接', '1 条跨组移交', '示例状态'],
      ]),
      card(el, '月度 ASIN / 店铺人员归属台账与 XLSX 映射复核', '仅展示静态字段映射关系 · 页面按钮不触发任何写入', [
        table(el, ['生效月份', '店铺 · 站点', '绑定粒度 (ASIN / MSKU)', '主责运营 / 组别', '原表 XLSX 行号与原始列值', '交接 / 复核状态'], [
          ['2026-03', 'NorthStar-US · US', 'B09X7K2M1P / HM-LED-01-US', '林知夏 · 北美照明一组', 'Row #14 · [US-照明-林知夏-100%]', pill(el, '映射一致 · 已核对', 'emerald')],
          ['2026-03', 'RhineHome-DE · DE', 'B0B4N8Q9L2 / KT-SCALE-04-DE', '周牧野 → 陈宥维 (03-15交接)', 'Row #29 · [DE-厨具-周牧野(上半月)/陈宥维(下半月)]', pill(el, '月中转岗分摊 · 待人工复核', 'amber')],
          ['2026-03', 'SakuraLife-JP · JP', 'B0C9R1V5T8 / PT-FEED-09-JP', '许清如 · 日本新锐组', 'Row #42 · [JP-宠物-许清如-试用期]', pill(el, '映射一致 · 已核对', 'indigo')],
        ]),
      ])
    );
  };
})();
