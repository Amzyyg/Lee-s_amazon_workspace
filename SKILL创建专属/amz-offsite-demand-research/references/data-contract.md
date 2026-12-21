# 站外需求调研：数据约定（data-contract）

本文件规定命令、运行文件夹里的文件和每个字段。字段名以本文件为准，脚本按同一份约定校验。

## 1. 命令一览

全部命令形如 `python <skill_dir>/scripts/run.py <命令> [参数]`，可在任意目录运行。成功退出码为 0；失败时输出一行中文说明（出了什么问题、该怎么做），退出码非 0。

| 命令 | 作用 | 关键参数 |
| :--- | :--- | :--- |
| `doctor` | 检查 Python 版本、密钥来源（只显示「环境变量 / 输出目录的 .env / 未设置」，不打印密钥）、输出目录是否可写；不联网 | `--out-root` |
| `init` | 建运行文件夹和 `plan.json`；有已确认的同国家同产品计划时载入复用 | `--country` `--product` `--slug` `--focus` `--out-root` |
| `probe` | 两个平台各轻量试探，写 `probe.json` 并给出主力平台建议 | `--run` |
| `confirm` | 校验计划，记录用户确认和主力平台，保存计划副本供复用 | `--run` `--primary reddit\|youtube` |
| `collect` | 按已确认的计划抓取；未确认会拒绝执行 | `--run` `--offline-input` |
| `prepare` | 去重、去噪、分离博主回复、预筛候选、分配证据编号 | `--run` `--max-candidates` |
| `diagnose` | 校验 `labels.jsonl`，计算 `facts.json` | `--run` |
| `render` | 校验 `judgment.json`，生成一页 HTML 和证据表 | `--run` |
| `verify` | 离线核对编号、原文、链接格式、页面数字、隐私 | `--run` |

- 国家代码：GB、DE、FR、IT、ES、NL（见 `assets/markets/`）。
- 默认输出根目录：当前目录下的 `offsite-research-output`。不允许设在 Skill 文件夹里面。
- 运行文件夹：`<输出根目录>/<国家>-<slug>-<YYYYMMDD>[-序号]/`；已确认的计划副本在 `<输出根目录>/_plans/<国家>-<slug>.json`。
- 密钥：先读环境变量 `YOUTUBE_API_KEY`；没有时读输出根目录（`--out-root`，默认 `./offsite-research-output`）里的 `.env`，只认一行 `YOUTUBE_API_KEY=...`；技能文件夹里不放密钥。两处都没有时 YouTube 记为 `no_key`。
- 进度：`probe` 和 `collect` 边跑边往 stderr 输出简短中文进度（平台、第 i/N 个查询或视频、已抓到的讨论串或评论数、YouTube 已用额度），限流等待前输出「接口重试等待 N 秒，第 k 次重试」，都立即刷新；stdout 只有一行最终摘要（含总用时），出错时一行中文原因走 stderr 并以非 0 退出。
- 时限：`probe` 总预算 120 秒，`collect` 总预算 600 秒（全量和补样共用，搜索、重试、空页等待、评论请求都算在内）。到点停止发请求：没有数据记 `unavailable`，已有数据记 `ok` 加 `partial: true` 和 `stop_reason`。

## 2. 运行文件夹里的文件

| 文件 | 谁写 | 内容 |
| :--- | :--- | :--- |
| `plan.json` | `init` 建立，AI 补全，`confirm` 确认 | 调研计划 |
| `probe.json` | `probe` | 试探预估与主力平台建议 |
| `collect_report.json` | `collect` | 各平台状态、补样门禁前后结果 |
| `raw/*.jsonl` | `collect` | 抓取原档（只含允许字段） |
| `author_replies.jsonl` | `prepare` | 视频博主本人回复（不计入观众统计） |
| `candidates.jsonl` / `prep_stats.json` | `prepare` | 待贴标签的讨论、清洗统计 |
| `labels.jsonl` | AI | 每条候选的标签 |
| `label_errors.json` | `diagnose` | 标签错误清单（有错时出现） |
| `facts.json` | `diagnose` | 全部计数与门禁结果，带事实编号 |
| `judgment.json` | AI | 页面文字，只引用事实和证据编号 |
| `<国家>-<slug>_one_pager.html` | `render` | 一页报告 |
| `<国家>-<slug>_evidence.csv` | `render` | 原话证据表 |
| `verify_report.json` | `verify` | 核对结果 PASS / FAIL 及原因 |

## 3. plan.json

`country`、`product`、`product_slug`、`focus`、`created_at`、`reused`、`confirmed`、`confirmed_at`、`primary`（reddit / youtube）、`window_days`、`window_reason`、`synonyms`（3 到 6 个）、`subreddits`、`youtube_queries`、`form_buckets`（每项 `key`、`label_zh`、`patterns`）、`themes`（每项 `key`、`label_zh`）、`locality_clues`（`places`、`retailers`、`regulations`、`units`、`plugs`、`strong_phrases`、`industry`）、`category_pack`、`notes`。

`confirm` 要求：当地叫法 3 到 6 个；至少 1 个 Reddit 社区或 YouTube 查询词；至少 1 个形态分桶；至少 1 个主题；当地线索不为空。

## 4. 来源状态

每个平台的状态只能是：`ok`（正常）、`unavailable`（不可用）、`no_key`（没有密钥）、`quota_exceeded`（额度用尽）。非 `ok` 的平台不产生任何数量，报告显示"不可用"，不显示 0。

- 状态为非 `ok` 的平台，原档里不应有任何数据；如果出现，`diagnose` 判为输入不一致并停止。
- 采集途中额度用尽或被中断、但已抓到部分数据时，状态记为 `ok`，同时标 `partial: true` 和 `stop_reason`（如 `quota_exceeded`）。这部分数据照常计数、参与门禁，报告注明"部分数据"及原因。
- 试探或采集因为限流、等待到上限而停下时：一条数据都没有记 `unavailable`；已经抓到数据记 `ok` 加 `partial: true` 和 `stop_reason`（如 `quota_exceeded`，或限流、超时对应的原因），照常计数、参与门禁。

## 5. candidates.jsonl（每行一条）

`id`（Reddit 为 `R-00001` 格式，YouTube 为 `Y-00001` 格式）、`platform`、`window`（full / supplement）、`thread_id`、`thread_title`、`community_or_channel`、`parent_excerpt`、`text`、`url`、`created_date`。不含用户名或作者编号。

## 6. labels.jsonl（AI 写，每条候选一行）

| 字段 | 取值 | 说明 |
| :--- | :--- | :--- |
| `id` | 候选编号 | 必须存在于 candidates |
| `relevant` | true / false | 是否在讨论目标产品或同类产品 |
| `locality` | `L1_explicit` / `L1_context` / `L2_language` / `not_local` / `unknown` | 规则见工作规则第 3 节 |
| `locality_quote` | 原文片段 | `L1_explicit` 时必填，必须一字不差 |
| `brands` | 列表：`name`、`quote`、`basis`（`explicit` / `inferred_video_subject`） | `quote` 必须一字不差 |
| `stance` | `positive` / `negative` / `mixed` / `neutral` | 态度 |
| `themes` | 主题 key 列表 | 只能用 `plan.json` 里定义的 key |
| `consequence` | `critical` / `major` / `minor` / `none` | 致命 / 影响使用 / 小毛病 / 无 |
| `consequence_quote` | 原文片段 | 非 `none` 时必填，必须一字不差 |
| `scene` | `who`、`where`、`task`、`concern`，或 null | 只写原文能看出来的 |
| `battery_platform` | 文本或空 | 明说在用的电池平台 |
| `translation_zh` | 中文 | 原文的中文翻译 |

每条候选都必须有标签；对不上原文、编号不存在、取值不合法、主题 key 未定义，都会被 `diagnose` 写进 `label_errors.json` 并打回。

## 7. facts.json（由 diagnose 生成，AI 只读）

- `meta`：国家、产品、时间窗、主力平台、生成时间、各平台状态、清洗统计、补样门禁前后结果。
- `counts`：平台 × 窗口 × 当地等级的讨论串数和评论数（只算相关的）。
- `themes`：事实编号 `F-T01` 起。每个主题按平台给出：全量窗口的 L1-明说、L1-上下文讨论串数，以及去重后的当地合计 n；同平台全量窗口的当地相关讨论串总数 N；补样中的当地合计（只证明存在，不进比例）；L2 讨论串（单列）；各后果等级数量；代表证据编号；趋势（`up` / `flat` / `down` / `not_assessed`）。
- `brands`：事实编号 `F-B` 起。原话点名的讨论串数及态度分布；"推定"单列。
- `battery_platforms`：事实编号 `F-P` 起（品类包启用时）。
- `scenes`：事实编号 `F-S` 起。每个场景带当地等级；只有依据全部为 `L1_explicit` 时 `listing_ready` 为 true。
- `local_terms`：事实编号 `F-K` 起。计划里的当地叫法在各平台的命中数。
- `gates`：各平台是否单边、当地讨论串合计（全量与补样合并、同一讨论串只算一次）、`sample_level`（`ok` / `insufficient`）、`mode`（`full` / `quote_list`）。

每条事实都带 `evidence_ids`。

## 8. judgment.json（AI 写）

```json
{
  "headline": "一句话核心发现，不写做或不做",
  "dev": {
    "pain_points": [{"fact_id": "F-T01", "title": "", "what_to_test": ""}],
    "battery_platform_note": {"fact_ids": [], "text": ""},
    "competitors": [{"fact_ids": [], "text": ""}]
  },
  "ops": {
    "scene_cards": [{"title": "", "evidence_ids": [], "who": "", "where": "", "task": "", "concern": "", "listing_use": "", "anti_return_tip": "", "tier": "listing"}],
    "local_terms": [{"term": "", "meaning_zh": "", "fact_id": "F-K01"}],
    "anti_return": [{"text": "", "evidence_ids": []}]
  },
  "actions": [{"type": "test", "text": "", "basis": ["F-T01"]}],
  "leads": [{"text": "", "evidence_ids": []}],
  "limitations": [""]
}
```

- `battery_platform_note` 没有时写 null。`tier` 只能是 `listing` 或 `inspiration`；`listing` 要求全部证据为 `L1_explicit`。
- `actions` 最多 3 条，`type` 为 `test` / `listing` / `risk`。
- 文字字段里不能出现手写的比例（如"9/41"）或百分比，否则 `render` 打回。
- `quote_list` 模式下只需写 `headline`、`leads`、`limitations`。

## 9. 原话证据表（CSV，UTF-8 带 BOM，Excel 可直接打开）

每一条被标为相关的讨论都会进表（不只是被引用的那些），所以页面上的计数都能从表里数出来。

列：`evidence_id`、`platform`、`window`、`thread_id`、`thread_url`、`published_date`（原帖或评论的发布日期，趋势按它计算）、`collected_date`（抓取日期）、`original_text`、`translation_zh`、`locality`、`locality_quote`、`brands_named`、`themes`、`stance`、`consequence`、`consequence_quote`、`battery_platform`、`scene_tier`、`scene_who`、`scene_where`、`scene_task`、`scene_concern`、`supports_facts`。

- `brands_named` 写成 `品牌|explicit; 品牌|inferred_video_subject`，保留"原话点名"和"推定"的区别。
- `themes`、`supports_facts` 用分号分隔。
- `scene_tier` 是有场景时该条证据的当地等级，没有场景时留空；场景四要素分列保存。
- 页面上的每个计数都能只用这张表重新算出来。

## 10. verify 核对什么

- 页面和判断里引用的编号都存在。
- 证据表的原文和抓取原档完全一致。
- 链接格式正确：Reddit 为 `https://www.reddit.com/r/<社区>/comments/<编号>/...`，YouTube 为 `https://www.youtube.com/watch?v=<视频>&lc=<评论>`。 <!-- check-ignore[link] 链接格式说明 -->
- 页面上与证据相关的数字由证据表重算；清洗统计（原始、去重、噪声、博主回复、候选、截断）由抓取原档按同一清洗规则重算；两者都要和页面内嵌的数字一致。平台状态与 `collect_report.json` 一致。
- 输出文件里没有作者字段，也没有密钥。
- 链接能否打开属于人工抽查范围，`verify` 不联网。

## 11. 离线输入（用户自带文件）

放在一个文件夹里，用 `collect --offline-input <文件夹>` 读取：`reddit_posts.jsonl`、`reddit_comments.jsonl`、`youtube_comments.jsonl`，可以只有其中一部分。字段要求见 `assets/offline-input-schema.json`。缺少的平台记为 `unavailable`。
