# 提醒开关全量核对（2026-11-22）

用户报的现象：「晚饭记录这种提醒怎么关不掉」。要求是——**所有便签式的自动提醒都要能关**，
但自己用「明天九点提醒我交报告」设的待办提醒不在范围内（那些必须照常响）。

## 1. 根因

`diet-engine.js` 的 `dueDietReminders()` 里，饭点记录提醒（早餐 9:30 / 午餐 13:30 / 晚餐 20:00）
**根本没读 `settings.remindLog`**。设置页有「记录提醒」开关，保存也写进了 `diet-state.json`，
但引擎从来没看过这个字段 —— 于是关了照样催，表现为「怎么都关不掉」。

另外有两类字段只存在于默认值里，**设置页连开关都没有**：

- `remindEmptyCalorie`（空热量提醒，18:30 后）
- `remindMicro`（微量营养提醒，21:00 后）

还有一条「营养日报」（20:30，`kind: daily`）**连配置字段都没有**，写死在代码里。

## 2. 全量核对表

| 提醒 | 触发点 | 开关 | 修复前 | 现在 |
| --- | --- | --- | --- | --- |
| 喝水 | `diet-engine` `water` | `remindWater` | 有效 | 有效 |
| 水果 | `diet-engine` `fruit` | `remindFruit` | 有效 | 有效 |
| 蔬菜 | `diet-engine` `veg` | `remindVeg` | 有效 | 有效 |
| 蛋白质 | `diet-engine` `protein` | `remindProtein` | 有效 | 有效 |
| 饭点记录（早/午/晚） | `diet-engine` `log-*` | `remindLog` | **开关无效** | 有效 |
| 空热量 | `diet-engine` `empty` | `remindEmptyCalorie` | **没有 UI** | 有开关 |
| 营养日报 | `diet-engine` `daily` | `remindDaily`（新增） | **没有字段** | 有开关 |
| 微量营养 | `diet-engine` `micro` | `remindMicro` | **没有 UI** | 有开关 |
| 16:8 窗口快关 / 已关 | `diet-engine` `fast-*` | `fastPlan`（关掉 16:8 即无） | 有效 | 有效 |
| 饮食提醒（一键静音） | 以上全部 | `remindDiet`（新增） | 无 | 有总开关 |
| 每晚待办回顾 22:30 | `focus-engine` `dueDailyReview` | `eveningReview`（新增） | **没有开关** | 有开关 |
| 专注 / 休息结束通知 | `focus-engine.tick()` + `Notification` | `focusNotice`（新增） | **没有开关** | 有开关 |
| 自己设的待办到点 / 错过 | `focus-engine` `dueReminders` | 无（**故意不提供**） | 永远响 | 永远响 |
| 好友申请 | `peer-*` | `peerAcceptRequests` | 有效 | 有效 |
| 火花 21:00 续火花 | `peer-spark` `remindOn()` | `peerSparkRemind`（火花弹层底部开关） | 有效 | 有效 |
| 关系纪念日 | `peer-bond` `remindOn()` | `peerBondRemind`（关系弹层开关） | 有效 | 有效 |

说明：

- 「自己设的待办提醒」和「错过的提醒」不在这次范围内，它们是用户显式设置的动作，不提供静音。
- 火花 / 关系的开关留在各自的弹层里（「和某人的火花」「和某人的关系」），没有搬进设置页，
  避免同一份状态出现在两个地方、互相覆盖。

## 3. 改法

1. `diet-engine.js`
   - `DEF_SETTINGS` 增加 `remindDiet`、`remindDaily`（老 `diet-state.json` 没有这两个字段，
     `{ ...DEF_SETTINGS, ...saved.settings }` 会补上默认 `true`，升级后仍然照常提醒）。
   - `dueDietReminders()` 开头：`if (st.remindDiet === false) return []`。
   - 饭点循环整体放进 `if (st.remindLog !== false) { … }`。
   - 营养日报加 `st.remindDaily !== false` 条件。
2. `renderer/settings.html`（生活助手页）
   - 饮食组顶部加「饮食提醒」总开关；补「空热量」「营养日报」「微量营养」三行；
     「记录提醒」改名「饭点记录提醒」，文案写清三个时间点。
   - 新增「提醒」分组：每晚待办回顾、专注 / 休息结束通知，并注明自设待办不受影响。
   - `.swrow.mute`：总开关关掉时子项半透明、`pointer-events:none`，避免「点了没反应」。
3. `renderer/settings.js`
   - `DIET_SWITCHES` 表：开关 id ↔ 配置字段一一对应；`loadDiet` / `saveDietFields` 都从这张表取值，
     以后加提醒只需要补一行（这次的 bug 就是「加字段忘了加读取」）。
   - 提醒开关**点了立刻写盘**（`saveDietSwitches`），不再依赖底部「保存」——
     不然关了没保存，晚上照样被催，用户看到的就是「关不掉」。
   - 待办回顾 / 专注通知同样点了就写（`settings:save` 支持局部字段，主进程用旧配置兜底合并）。
4. `main.js`
   - `DEFAULT_CONFIG` 增加 `eveningReview`、`focusNotice`（默认 `true`）。
   - `settings:save` 把这两个字段强制成布尔。
   - 专注结束通知、`fireDailyReview` 各自按开关判断；回顾即使关掉也照常「消费」当天，
     避免第二天补发一串。

## 4. 验收

- `tests/diet-engine.test.js` 新增 7 例：饭点记录开关（早/午/晚三档）、总开关、空热量、营养日报、
  微量营养、老 `diet-state` 缺字段时的默认值、`settings` 命令写入新字段。
- `tests/settings-ui.cjs` 新增两步：九个提醒开关必须存在且默认开；点一下立刻写盘、总开关关掉子项变灰。
- `npm test` 931 全过；`tests/settings-ui.cjs` 14 项 PASS；`tools/audit-ui.js` 无新增低对比度文本。
- 截图：`docs/settings-reminders-bottom.png`（全部开关）、`docs/settings-reminders-muted.png`（总开关关闭态）。
