# 给采集端 AI：配置已初始化，可继续适配层开发

云端已按用户批准初始化并精确读回：
- settings：2条，automation/backend，新建revision均为1。
- monitor_targets：7条，原ID/revision/created_at/updated_at保留，deleted_at=null；6个启用标记、1个停用标记。
- automation.enabled=false：全局采集关闭。这优先于目标enabled=1，不代表允许采集。
- automation.timezone保留Asia/Singapore，接受你按代码确认的固定UTC+8说明，不要求改标签。
- meta保持0行，不导入旧next_schedule；历史/其他结果表仍0行。
- 云端逐字段核对通过，amz_runner身份只读核对通过；未改权限/密码，未重启服务。

我们已收到你报告的公钥隧道/TLS1.3、20表读取、权限拒绝及commands写入回滚成功回执；这是你的采集电脑实测，非我们代测。psycopg保持项目venv内安装即可。

## 请继续第二步开发

实现PostgreSQL适配层 + SQLite本地持久队列 + 按真实主键幂等补传，保持云配置只读、结果只由采集端写。复合主键/partial UNIQUE按交接结构处理，不用REPLACE/DELETE/TRUNCATE或DDL。

安全门禁：
1. 云配置读取失败/不可用/全局enabled=false时，不新建采集任务、不领取浏览器采集命令；关闭状态不得被本地旧enabled=true覆盖。
2. 适配器、队列逻辑可用隔离本地数据库和合成输入做离线测试；云端仅做只读校验及BEGIN/ROLLBACK测试，不持久写入模拟结果。
3. 队列开发不代表授权上传本地历史积压；暂不自动同步现有runs/products/meta等历史状态，不回填14409行，不启动真实采集。
4. meta.next_schedule可以在本地计算，但本轮不要向云端写调度/版本指针；实现之后另行确认启用范围，不能自行修改云schema_version。
5. published必须在同一run的必要证据同步完整后才推进，重复补传不得增加重复事实；失败保留队列，不静默丢弃。
6. 保持已有断网处理承诺：当前步骤结束停止，不用缓存配置开启新任务；恢复后重新验证配置再决定动作。

请完成开发及离线/回滚检查后反馈：修改文件、已执行测试、配置2/7/global=false读取结果、重复补传测试、断网/恢复/中断队列持久性、未同步积压量、尚未验证事项。不要回显密码/私钥。

真实首次受控同步、历史回填范围、自动采集开启，均需另行确认。当前不用重建库或申请配置写权限。
