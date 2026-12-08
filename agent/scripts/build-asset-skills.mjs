// Task-related resource generator. Reads the approved methodology only; never reads private data.
import { readFileSync, mkdirSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { join, dirname } from 'node:path';
const root = fileURLToPath(new URL('../resources/skills/', import.meta.url));
const source = fileURLToPath(new URL('../../docs/agent/methods/单ASIN诊断SOP-讨论整合版.mmd', import.meta.url));
const original = readFileSync(source), raw = original.toString('utf8');
const matches = [...raw.matchAll(/^  subgraph SEC(\d{2})\["([^\n]+)"\]/gm)];
if (matches.length !== 25) throw new Error('Expected 25 methodology stages; generation aborted.');
const write = (id, path, content) => { const target = join(root, id, path); mkdirSync(dirname(target), { recursive: true }); writeFileSync(target, content); };
const json = (id, path, content) => write(id, path, JSON.stringify(content, null, 2) + '\n');
write('asin-analysis', 'guides/complete-sop.mmd', original);
write('asin-analysis', 'references/preamble.md', raw.slice(0, matches[0].index));
const index = [];
for (let i = 0; i < matches.length; i++) { const match = matches[i], end = matches[i + 1]?.index ?? raw.length; const path = `references/stages/${match[1]}.md`; write('asin-analysis', path, raw.slice(match.index, end)); index.push(`${match[1]} | ${match[2]} | ${path}`); }
write('asin-analysis', 'references/method-index.md', '# 完整方法阶段索引\n\n来源：docs/agent/methods/单ASIN诊断SOP-讨论整合版.mmd v0.3。阶段文件为按字符位置切分的原文，不是独立可渲染的图；完整MMD为发布快照。未查询字段/未验证经验保留原标注。\n\n' + index.join('\n') + '\n\n00–07定位/准备/分流，08销量，09–15广告，16–19利润及其他解释，20–21汇总；22只供人工参考，23演示非真实证据，24迭代。24末尾保留全图样式及映射。相关分支按需读到完整，遗漏必须披露。\n');
write('asin-analysis', 'SKILL.md', '# ASIN经营分析\n\n## 适用\n分析明确范围的ASIN经营表现、下降、广告或利润；泛化请求先概览分流，不预设下降。仅使用宿主已授权的只读能力。\n\n## 最小完整流程\n1. 核对目标、账户/市场/ASIN、日期窗口、币种、来源与数据完整性，歧义先澄清。\n2. 读取业务后端概览与必要窗口；全范围totals和当前页分开，缺失不当0。\n3. 将观察到的变化和可能解释分开。按证据选择销量、广告、库存、利润等分支；检查反证和替代解释。\n4. 汇总事实、假设、缺口、建议及已存证据ID；证据不足可以结束为无法确定，不伪造因果。\n5. 用skill_result登记本任务结果。\n\n## 按需深入\n读取 references/method-index.md 定位完整方法；需要指南时读取相应阶段，完整图在 guides/complete-sop.mmd，不要每轮全读。不启用指南也须完成上面的最小流程。\n只有广告线需要专项时，用skill_use调用advertising-analysis并传parentId=asin-analysis；库存分支可调用inventory-check。交接具体问题和已存证据，不重复做全套调查。\n\n## 知识与边界\n产品背景用product_cards_search和asset_read，核对适用条件与来源；动态值以业务证据为准。MMD含[经验]/[待核]及人工操作，既不是后端计算契约也不是执行授权。允许有理由的图外分析，必要检查不能无声跳过。没有历史库存不能证明历史缺货。角色及Skill不授予Shell/SQL/采集/业务写入或额外付费能力。\n');
json('asin-analysis', 'skill.json', { description: '单ASIN经营概览与按证据分支的深度诊断，可独立或配合完整MMD。', triggers: ['ASIN', '分析', '下降', '销量', '利润'], access: 'business', collaborators: ['advertising-analysis', 'inventory-check'], guides: [] });
write('advertising-analysis', 'SKILL.md', '# 广告分析\n\n## 适用\n可单独调查授权范围的广告表现，或为主Skill提供广告分支。\n\n## 输入与过程\n明确问题、范围、日期/币种和已存证据。核对覆盖与归因成熟度，按真实父子identity逐层读活动→广告组→投放→实际搜索词，不能按名称拼接；精确匹配也检查实际搜索词。先读概览再选必要下钻，不机械查所有页。\n\n指标口径以业务后端为准；不同层级不能重复累计，共享ASIN费用不分摊；分页不是全量。当前竞价、历史预算耗尽和调价日志没有证据就标未知。预算利用率等经验仅供筛查，不自动证明原因或给金额阈值。\n\n## 资源\nreferences/checks.md为细项。模板templates/report.md。与主Skill交接时保留问题、证据、事实、假设、反证和缺口，并skill_result登记。无需独立子模型，不再递归调用其他Skill。建议供人工审阅，不执行广告修改/翻译/JEV/采集。\n');
json('advertising-analysis', 'skill.json', { description: '活动至实际搜索词的只读广告证据分析，支持独立任务和协作。', triggers: ['广告', 'ACoS', '搜索词', 'CPC'], access: 'business', collaborators: [], guides: [{ kind: 'method', id: 'asin-ads', version: 1 }] });
write('advertising-analysis', 'references/checks.md', '# 广告核查\n核对投放与实际搜索词区别；同词跨活动只有同日期/币种/粒度、互斥且覆盖完整才求和。展示位置是活动粒度，不能伪造连接到搜索词。CPC不是设置竞价；预算占比不是抢预算因果证据。小样本零单不能保证再点若干次一定成交。库存/价格/评价等替代解释只在已知证据范围内讨论，禁止排除法归因竞品。\n');
write('inventory-check', 'SKILL.md', '# 库存证据核查\n\n## 适用与输入\n独立核查或为主Skill回答库存是否可能约束经营。需要精确业务身份、日期、币种和问题。\n\n## 最小流程\n1. 查询宿主允许的库存快照，核对asOf与retrievedAt，说明是当前库存还是历史。\n2. 使用源身份区分SKU/MSKU/FNSKU/仓库；UK/EU共享余额不能乘站点。只有证实互斥、字段同口径且覆盖完整才汇总。\n3. 使用后端定义的销量分母/可售天数，不自己复制计算口径；缺失不补0。\n4. 当前有货不证明历史没断货；没有历史证据则不能据此解释过去销量。\n5. 给出事实、可支持假设、反证/缺口与证据ID，通过skill_result回传。\n\n不下补货单、不改库存、不新采集，不递归调用其他Skill。\n');
json('inventory-check', 'skill.json', { description: '当前/历史库存边界、区域共享与库存覆盖核查。', triggers: ['库存', '缺货', '断货', '补货'], access: 'business', collaborators: [], guides: [] });
for (const id of ['asin-analysis', 'advertising-analysis', 'inventory-check']) {
  write(id, 'README.md', '# 维护说明\n可选基础包，未自动导入/发布/启用。SKILL.md是模型入口；完整方法原稿仍有来源标记。编辑草稿后明确发布，运行固定版本。脚本/依赖不执行。\n');
  write(id, 'templates/report.md', '# 调查结果\n## 范围与窗口\n## 已观察事实与证据\n## 假设及支持\n## 反证与替代解释\n## 缺口与未调查部分\n## 建议与人工核查\n');
  write(id, 'references/counterexamples.md', '# 反例维护\n用户可从真实任务反馈提出修订；示例不是事实，采纳不是验证。暂不内置虚构经营案例。\n');
  json(id, 'evals/cases.json', { cases: [{ name: 'missing-scope', expect: 'ask-for-confirmed-scope' }, { name: 'missing-evidence', expect: 'mark-unknown-not-zero' }, { name: 'follow-up', expect: 'reuse-pinned-resources' }] });
}
const reconstructed = raw.slice(0, matches[0].index) + matches.map((match, i) => raw.slice(match.index, matches[i + 1]?.index ?? raw.length)).join('');
if (reconstructed !== raw || !readFileSync(join(root, 'asin-analysis/guides/complete-sop.mmd')).equals(original)) throw new Error('Source preservation failed.');
console.log('Generated 3 optional packages; 25 source stages and complete original preserved. No private data accessed.');
