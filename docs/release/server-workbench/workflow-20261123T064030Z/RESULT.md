# 报告原生提交契约最小发布（2026-11-23）

## 当前结果
- 已发布 `workflow-20261123T064030Z`；Luna#10因空对象审核持续伪进展，由coding agent通过真实UI停止，终态cancelled，完整/语义报告验收未过。
- 授权：#8后“修复并最小发布，用Luna验收”，最多2个新增付费根；#9失败、#10已取消，现2/2，当前空闲，不再新增或自动换模型。

## 事实与最小修复
- 上一版#9 run`54175e77-1ae2-4e61-a8fd-064d7fa55f64`，377.766秒、19模型请求，13章/60正文行已收；随后conclusions重复被拒，0全检/0正式报告。最后1次工具参数1626字节，小于64000字符阈值，结合接收器分支可确认data/content共存，未保存其字段值。见[安全证据](../../../diagnostics/WORKFLOW-REPORT-20261123-LUNA-54175e77.json)。
- 仅生产 `agent/src/workflow-model.mjs`：报告schema只声明必填原生data，不再暴露content；选择阶段不变。旧receiver兼容保留，混传和超限反馈拆开，宿主说明同步。不放松精确引文/完整性/安全/容量/无进展/Stop/同一步timeout恢复，不改方法hash、输入或全局模型。
- B20旧实现红测有效；修复后真实SDK native/Responses出站与真实Python渲染通过。首次受影响全组39/40，旧B11模拟仍发content，与新契约冲突；只同步模拟为原生data后，最终两组40/40、生产语法通过。未重复独立retry13项，无真实模型离线调用。

## 发布回执
- 01只读基线→本地差量prepare→02上传→03安装→04仅Agent切换→05正式Host验证均成功。
- 差量16391字节，SHA256 `d053c858c0a625de335fa86211565fb907aa1e1af8e6b214aab89110a1851c86`；实际清单只有一个生产文件，private/前端/测试/依赖上传0。
- 保全262公共文件、15372依赖布局/锁、124私有文件，模型revision9/2渠道/13普通会话。14:41:40 CST只Agent重启；API/Web和3容器身份/启动时间保持，本机未重启。
- 05在06:42:08Z通过，4静态资源正式Host、匿名工作流401、报告模块/受限Python可用；发布模型/业务/采集调用0。服务器第4步实际文件为`04-activate.txt`，当时消息链接文件名误写，执行命令与回执正确，未重放。

## 本次真实验收：已取消、目标未达
- [操作边界](./06-luna-acceptance.txt)。06:43:26Z任务空闲、原market/own/question_set仍ready，期限约08:53–08:54Z未变；revision9/defaultSelection=null/global三限null。
- 真实UI费用确认后Start一次202：#10 run`58f04e57-52f2-416e-b335-82f03e92620a`，06:43:42.543Z开始。AgentRun`ce289d78-19b1-4368-a4a8-51eaa13edbb2`。
- 自用Pro_gpt/gpt-6-luna/auto，原输出16384/上下文272000，Settings PUT0；同54条原始输入与方法hash `13b4f3f4c9362db8c8fca5b6baa0b50261b6b24278bbcb60a986194af7d76edd`。
- 06:59:59.706Z终态cancelled，977.163秒，159模型请求/155assistant（安全回执省略123条）、60次自然续办、4次timeout恢复、0全量校验。record_reviews已接收79个块仍未推进，为避免持续无效计费按UI Stop及确认各一次，操作边界见[停止与取证](./07-stop-inspect.txt)。不是provider失败或模型完成。
- 完整60384字节invalid稿有13章40行/95精确正文引用，108原始字段一致；但conclusions=[{}]，record_reviews为10个空对象，真实来源覆盖0/54。无正式MD/HTML及四矩阵，未执行完整成果验收函数，不能声称其技术/语义通过。见[#10安全证据](../../../diagnostics/WORKFLOW-REPORT-20261123-LUNA-58f04e57.json)及[终态截图](../../../diagnostics/WORKFLOW-REPORT-20261123-LUNA-58f04e57.jpg)。

## 后续源码修复，不属于本批已部署文件
- 证实泛型对象数组与receiver允许空对象、变化空行数组增加version而被当作进展。真实上游空对象成因未记录，不归因于SDK/供应商/模型身份。
- 后续仅本地补全原生报告行schema及字段早拒、审核来源身份/丢失保护、按来源覆盖判缺项；新增4项定点、受影响两组44/44与生产语法通过，含真实SDK Responses离线合成54来源→原Python完整渲染。
- **新空对象修复未发布，云端仍本批064030；未再启动任何付费根运行。** 本批发布成功不等于#10报告合格；旧#3/#6不替代新验收。准确修复与剩余边界见[根因记录](../../../diagnostics/WORKFLOW-REPORT-20261123-ROOT-CAUSE.md)。
