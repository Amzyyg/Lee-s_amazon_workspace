# R01 Vega（只读回信，由主会话代存）

I judged the draft as a daily user would. It only draws the happy path: nothing shows a failed step or a dropped connection, and several buttons promise things the page doesn't do.

1. **Failure state is missing (运行中).** Add a step state "读取失败" with the reason in plain words ("广告活动 读取超时，已用时 30 秒") and two buttons, 重试这一步 and 跳过并标成未知. The page-level state stays "出错". The earlier approved draft had an error state and this one dropped it.
2. **Reconnect state is missing.** Add a banner under the top bar: "连接断开，正在重连… 分析仍在服务器上运行，不会丢". When it recovers it shows "已恢复，补回 2 步". The reconnect behaviour already exists in `task-events.mjs`, so the UI should show it.
3. **The paid card can scroll out of sight.** Pin it directly above the composer while it is waiting. Add the line "不确认就不会查；已发出的查询不能撤回，结果不明也算已用". While it is open, follow-ups are held with the note "先确认或取消上面的付费查询".
4. **Stop has no consequence text.** Make 停止 an outlined button, not a solid red one. During a paid step it needs a one-line confirmation: "已发出的查询可能已计费，计入本月次数". After stopping, show "重新开始" and "保留已读数据继续" instead of only text.
5. **The queued follow-up promises 改/删 but has no controls (`drawChat`, queued note).** Add 改 and 删 on each queued bubble, 24 px high, with Enter to save and Esc to cancel.
6. **The step list is always fully expanded.** When the analysis is done, collapse it to one line "读了 3 项数据 · 1 次外部查询 · 共 7.9 秒 ▸". This matches the approved rule that steps collapse to one line. While it runs, show a live elapsed timer on the current step.
7. **Step state is carried by colour only.** Give each state a shape and a word (完成 / 进行中 / 等你 / 失败). Put the step list in `role="log"` with `aria-live="polite"`.
8. **The demo can't show the missing states.** Add a small "演示状态" switch in the top demo bar (正常 / 失败 / 断线) so the user can see them.

**Keep unchanged:** the wording of the paid card (max calls, monthly use, "不点就一直停在这里"); 未知 shown in warning colour, not as 0; the single model button with "这次只管这一次".

**Expected disagreement:** I expect Neon or Orion to want the paid confirmation kept inline in the chat flow. My position is that it must be pinned, because a missed confirmation silently stalls the whole analysis.

**New, user decides:** an auto-cancel for a confirmation left unanswered, say after 24 hours.

AGREE: the conversational layout, report on the right, and the "未知" convention / DISAGREE: leaving the paid confirmation inline and scrollable
