# 青龙采集入口（新增原始层任务已部署但禁用）

文件：yfn_collect.py为青龙入口，调用独立venv；collect.py执行采集与发布；contracts.py显式映射10接口；tunnel.py管理任务生命周期内的B→A受限SSH隧道；config.example.json默认禁用且无秘密。

- 只在青龙Linux环境执行，不另建.NET或本机采集通道。定时与手动调用同一入口。
- Python 3.11及以上；依赖固定在requirements.txt。真实配置与运行状态放青龙私有目录，不放源码或环境回显。
- ERP凭证已选择性迁入本地private/erp.local.json与B私有collector.json，原文件未改；只迁API字段，不搬旧数据库配置。用户确认20站点与固定日期后，B配置已enabled=true。
- 必须填写明确market_ids和enabled=true；日报使用显式起止日期（按单日顺序执行），基础资料不带日期。首批30天窗口与时区在运行前确认。
- 全量产品表现接口不支持站点请求过滤，raw保留完整返回；core只发布授权market_ids。若不允许获取账号内其他站点原始数据，必须先确认上游权限/过滤方案，不能静默丢弃raw字段伪装完整。

## 命令形态（示例，不代表已执行）

```sh
python yfn_collect.py --dataset shops
python yfn_collect.py --dataset listings
python yfn_collect.py --dataset sp_campaign --start YYYY-MM-DD --end YYYY-MM-DD
python yfn_collect.py --dataset product_performance --start YYYY-MM-DD --end YYYY-MM-DD
```

B环境和原51/52保持不改不跑。当前105只读业务＋1认证=106独立任务，全部禁用/0实例/runtime=false；34原业务记录排除后保留，53废弃不支持all。全部ERP操作类禁止。详见RAW_README与当前排程CSV。

## 写入行为

1. 同一配置目录文件锁＋账号级数据库锁阻止新任务互相重叠；这些锁不覆盖旧项目其他数据库上的采集，仍需协调同账号限流。
2. 全响应以Decimal保持数值精度；认证值脱敏、业务字段不裁剪，raw记录脱敏路径。认证响应不入业务raw。
3. page分页核对total；SP沿extObj前进至空页；异常明确失败，不盲重试或发布半批数据。
4. core转换与生效指针在同一事务；失败保留原始页和先前成功结果。按快照整份替换的接口，发布新批次时删除上一批原始页；107、057 要等[每日留存](../docs/每日留存-contract.md)成功后才删。
5. 源日/站点不一致、唯一键冲突、未知结构会阻止本批发布，不以空值或去重掩盖问题。

## 已核对与尚未完成

已完成一次关键离线契约检查、一次新库合成事务核对，以及B青龙通过实际隧道用采集账号登录A读取结构版本1。隧道仅转发至A的127.0.0.1:5432，严格核对主机公钥；不提供shell/密码登录，任务结束关闭连接。

店铺total实际统计内层站点而不是外层卖家组，已修正；店铺20站点和Listing4095条实采已完成。日报尚未启动，不能称全部上线。首版core仅映射当前所需列，其余列在页面实施时补齐；完整业务字段保留raw。

用户已确认01/12两组20启用站点、Asia/Shanghai、2026-09-23至2026-10-22；基础资料取当前。后续日报需要协调原同账号任务限流；产品表现接口无站点请求过滤，原始返回范围按模型说明处理。长任务后台执行时推进独立开发，不频繁轮询或修改在途脚本。
