# Hozelock 采购订单生成器（独立小工具）

与工作台、数据库、青龙无任何接线。后端 FastAPI + sqlite，前端 Vue 3 + Vite（前端不算钱，金额全由后端算）。

| 位置 | 内容 |
|---|---|
| `backend/` | `main.py` 入口；`auth.py` 访问/管理密码与锁定；`catalog.py` 价格表、配件、设置；`orders.py` 生成、预览、保存、订单记录；`po.py` 金额与公式；`excel.py` 按 HZ 采购模板导出（保留公式并写入缓存值）；`seed.py` 从价格表 xlsx 生成初始库；`flowchart.html` 流程图页面 |
| `frontend/` | `npm run build` 产出 `dist/`，由后端挂在 `/` |
| `../../deploy/hozelock-po/` | 服务器步骤：`01-只读检查.txt`、`02-安装与上线.txt`、`run.cjs`（probe / preflight / apt / install / verify） |
| `private/hozelock-po.local.json` | 访问密码、管理密码（只在打包时转成哈希，不出本机） |

金额口径：单价 = 采购 USD + 授权费，授权费默认取「精确值」和「四舍五入两位」中较小者；管理员可在价格表逐个 SKU 手填授权费（最多两位小数，原样使用，改采购价或费率都不变，点「恢复比例」回到按费率算；接口 `PUT /api/products/{id}/license-fee`，存在 `products.manual_license_fee_usd`，空 = 按比例）；金额 = 单价 × 数量（两位）；箱数按精确分数汇总后显示两位；箱单价 = 单价 × 箱规。PO 号 `Y` + 年月 + `-` + 两位批次，保存时才分配。保存时比对预览指纹，价格、配件或表头在预览后变过就拒绝保存（409）并刷新预览。

图片：产品图和配件格图都在数据目录 `pics/`，统一经 `/api/pics/<文件名>` 读取（需登录）。配件图按「产品 × 配件」每格一张（原表同一配件在不同产品上款式不同），文件名 `acc-<内容哈希>.jpg`，多格共用、不删除；价格表里可逐格上传或清除，配件页只读汇总各款。生成器选中 SKU 即显示缩略图（悬停放大）和 Pack Configuration 等 5 列；价格表可行内改箱规、采购价 RMB/USD，管理员可行内改授权费。

流程图：顶部第 4 个标签「流程图」用 iframe 显示 `backend/flowchart.html`（欧洲站点 HZ 采购及出货全流程图，原样照搬，工具不改其内容），经 `GET /api/flowchart` 读取（需登录，未登录 401）。更新流程图 = 替换这个文件后重新发布。登录过期时 iframe 里会显示 401 文字，刷新页面重新登录即可。

本地运行：`backend/.venv` 装 `requirements.txt`；环境变量 `ACCESS_PASSWORD_HASH`、`ADMIN_PASSWORD_HASH`、`SESSION_SECRET`（env 文件里用单引号包住，值里有 `$`）、`HOZELOCK_DATA_DIR`；在 `backend/` 下 `python -m uvicorn main:app --port 6985`。

线上：`http://42.194.143.38:6985`（明文 HTTP），systemd 服务 `hozelock-po`，程序 `/opt/hozelock-po/app`，数据 `/opt/hozelock-po/data`，重装只做一次性迁移：老库缺「配件格图」列时，按 SKU + 配件名从新种子补上图片（已有改价、勾选不动；之后清掉的格不会被再补）；服务启动时 `init_db` 给老库补 `products.manual_license_fee_usd` 列（全部为空，即照旧按比例）。2026-12-15 已上线，同日发布第二版（图片与行内改价）、第三版（管理员手填授权费），12-16 发布第四版（流程图标签）、第五版（付款期改为 14 个日历日）；往版回执另存为 `-v3`、`-v4`，最新回执 `tmp/hozelock-po-20261215/server/04-install.json`、`05-verify.json`。服务器 pip 访问 pypi.org 超时，安装脚本用腾讯镜像。
