# 联机功能测试矩阵（2026-11-14）

> 目的：把「测了什么、怎么测、哪些没测」写死，避免下次只跑一遍 `npm test` 就以为覆盖完了。
> 范围：M1 自习室、M2/M3 小游戏、M4 火花、M5 亲密关系，以及它们共用的协议与面板。
> 结论先说：`npm test` 868 项全过；面板 UI 6 套全过；多场景布局验收 1 套全过。

## 1. 分层策略

别人做这类纯 P2P 功能测试，通常分四层，越往下越便宜，越往上越接近真实：

| 层 | 做法 | 我们对应 | 能抓什么 | 抓不到什么 |
| --- | --- | --- | --- | --- |
| L1 纯逻辑 | 注入时钟和 rng，只调纯函数 | `tests/*.edge.test.js` + 原有单测 | 边界、溢出、状态机错乱 | IPC、网络、渲染 |
| L2 载荷 | 把最坏情况拼成信封，量字节、量深度 | `tests/ledger-proto.edge.test.js` | 协议限额、原型污染、脏字段 | 业务语义 |
| L3 服务 | 假总线把 2–3 个服务接起来，零延迟 | `tests/peer-services.edge.test.js` | 权威、重放、并发、掉线 | 真实 NAT / 渲染 |
| L4 UI | 真 Electron 窗口 + mock IPC，量几何 | `tests/peer-*-ui.cjs`、`peer-layout-scenarios-ui.cjs` | 溢出、重叠、层级、窄窗 | 真机字体差异、缩放 |

原则：**能用 L1 断言的，不要留到 L4 才发现**；L4 只测「布局和交互」，不重复算业务规则。

## 2. 新增测试资产

| 文件 | 数量 | 主要覆盖 |
| --- | --- | --- |
| `tests/study-session.edge.test.js` | 23 | 模式/轮数钳制、5/25/120 分钟达标线、8 人配对下标、成员进出后位图重排、baseAt=0、时间跳变、暂停/跳过、脏载荷、8 人最坏字节数 |
| `tests/game-rules.edge.test.js` | 30 | 猜拳承诺/揭晓/超时/三局两胜、五子棋四方向与边角、画猜选词/猜词/计分/离场、会话骨架 rev、词库归一、笔迹截断与快照分片 |
| `tests/spark-calc.edge.test.js` | 18 | 不存在的日期、闰日、400 天窗口、连续段、等级卡边、保护卡、冻结、发卡、日历、同步载荷 |
| `tests/bond-calc.edge.test.js` | 13 | 字素截断、02-29/02-30、纪念日跨年、额度不含来信、7 天冷却、同款、记录归一化、载荷清洗 |
| `tests/ledger-proto.edge.test.js` | 19 | 事件去重、未来时间不剪账本、容量、日确认、信封深度/键数/数组/字符串、原型污染、study/game/draw 字节预算、令牌桶、去重窗口、成员表、语音波形、坐标、版本 |
| `tests/peer-services.edge.test.js` | 39 | 自习室并发发起/满员/换房/广播失败/主机离线；游戏同步探针/旧帧/离场/掉线/观战/快照；火花非好友/冻结/未来时间戳/重启；关系伪造摘要/过期/墓碑/额度/亲密度/持久化 |
| `tests/peer-layout-scenarios-ui.cjs` | 1 套 40+ 断言 | 两条活动条、8 人详情、8 人画猜、叠层、600×480 最小窗口、12 位好友、30 天日历、长称呼、深色主题 |

## 3. 边界用例清单（挑最容易漏的）

| 输入 | 期望 | 落在哪 |
| --- | --- | --- |
| `mode: [1, 999]` | 钳到 5 / 30 | study-session.edge |
| `now = 0` 创建会话 | 计时能走，不被当成暂停 | study-session.edge |
| 8 人全部完成 + 其中一人离开 | 完成标记跟人走，不跟下标走 | study-session.edge |
| 第 9 人 join | 明确回 `full`，不静默忽略 | peer-services.edge |
| 两人同时点开始 | 指纹大的一方让位，房间只有一份会话 | peer-services.edge |
| host 收到 `sync` | 不抛异常，回 state + 快照 | peer-services.edge |
| 旧 `rev` 的 state | 棋盘不回退 | game-rules.edge / peer-services.edge |
| 猜拳承诺与揭晓不一致 | 判 void，双方都不加分 | game-rules.edge |
| 画猜 1 人 / 9 人 | 不成局 / 封顶 8 人 | game-rules.edge |
| 笔迹 50 点 | 只收 30 点；单笔封顶 2048 点 | game-rules.edge |
| 快照分片乱序 + 缺片 | 后面的点不被挤走，不画 undefined | game-rules.edge |
| `2026-02-30` | 拒绝，不能归一成 03-02 | spark-calc.edge |
| 对端私聊 `at` = 10 年后 | 不剪历史账本 | ledger-proto.edge |
| 冻结 7 天 | 冻结日接上连续段，但不加火花值 | spark-calc.edge |
| 收到 cp 邀请但还没同意 | 不占 cp 名额，仍可邀请别人 | bond-calc.edge / peer-services.edge |
| 解除后收到旧 `commit` | 不复活 | peer-services.edge |
| 30 天后旧 `bondId` 再发 offer | 墓碑挡住 | peer-services.edge |
| 24 字昵称 × 8 人 | 详情行换行/省略，不出卡片 | layout UI |
| 600×480 最小窗口 | 无横向滚动、卡片不超出、按钮可滚到 | layout UI |

## 4. 这轮测出来并修掉的缺陷（13 个）

| # | 缺陷 | 后果 | 修法 |
| --- | --- | --- | --- |
| 1 | `peer-game.onRemote` 的 sync 分支在 `const kind` 之前引用 `kind` | host 收到重连探针必抛 `ReferenceError`，重连路径从未生效 | 提前取 `syncKind` |
| 2 | 旧 `rev` 的 state 虽被 `applyState` 挡住，随后仍执行 `session.state = wire.state` | 棋盘可能回退一步 | 旧帧直接 `stale` 返回 |
| 3 | 账本 `prune` 用事件时间当「现在」 | 对端一条 10 年后的 `at` 会剪掉全部历史 | 参考时间封顶到真实 now+1 天 |
| 4 | `validDay` 只 `Date.parse` | `2026-02-30` 被当成 03-02，活跃日集合错位 | 回环比对 `toISOString` |
| 5 | 关系 `limits.used` 把收到的邀请算进名额 | UI 把本可发起的类型显示成「已满」 | 与 `canOffer` 同口径 |
| 6 | 成员进出后不重排 `validMask/pairMask` | 「完成」勾选挂到别人身上 | 按旧指纹顺序 remap |
| 7 | `isRunning` 依赖 `baseAt > 0` | 假时钟从 0 开始时会话永远不动 | 只看阶段 |
| 8 | 火花冻结只挡记账，不保连续段 | 冻结三天后连续天数掉到 0 | 结算 `frozenDays`，只进连续段 |
| 9 | 猜错列表渲染读 `state.guesses`，服务放 `view.guesses` | 真机永远不显示猜错 | 两个都认 |
| 10 | 自习弹层每秒重画 `innerHTML` | 滚动位置每秒回顶、输入中的数字被冲掉 | 保住滚动容器、输入时跳过、input 同步 |
| 11 | 自习卡片没有高度上限 | 420 高窗口里底部按钮被裁到屏外 | `max-height` + 内部滚动 |
| 12 | 成员行昵称不省略；模式块/输入行/日历/关系数据列不换行 | 最小窗口横向溢出 4–20px | 省略、换行、`minmax(0,1fr)`、窄窗媒体查询 |
| 13 | 面板下限 460×420，聊天区只剩 134px | 两条活动条标题被压成单个字，输入区挤成一团 | 下限提到 600×480，主进程与拖拽手柄同步 |

## 5. UI 场景的不变量

`peer-layout-scenarios-ui.cjs` 不截图比对，直接量 `getBoundingClientRect`，断言这五类不变量：

1. **不横向滚动**：`#tab-chat.scrollWidth <= clientWidth + 1`；`#qsBody` 同理。
2. **不越界**：弹层/卡片/按钮/成员行/分数行/日历格子的右边界不超过父容器。
3. **不重叠**：同一组控件两两求矩形交集；两条活动条、三个成员按钮、9 个工具按钮、8 个分数行、4 个数据块、合影与解除按钮都逐一检查。
4. **不被裁掉**：卡片高度不超过聊天区；8 人详情必须能滚到底，滚到底后「结束」按钮完整露出。
5. **层级正确**：`自习 60 < 游戏舞台 61 < 游戏邀请 62 < 火花 63 < 关系 64`，且 `elementFromPoint` 命中最上层。

场景覆盖：标准 760×820、最小 600×480、深色变量、24 字昵称、8 人、12 位好友、30 天日历、6 条猜错、观战 2 人。

## 6. 仍然没测到的

| 项 | 原因 | 风险 |
| --- | --- | --- |
| 真机双实例 / 8 人压测 | 本机 443 出网被挡，只有假总线和单窗口 | NAT 下的送达、丢包、乱序没有实测数字 |
| 不同 DPI / 系统缩放 | 只跑了 dpr=1 | 125%/150% 缩放下 1px 级溢出可能不同 |
| 真实字体差异 | 测试机只有系统字体 | 用户装了大字号/特殊字体可能换行不同 |
| 长时间运行 | 没有跑满 25 分钟 × 多轮 | 定时器漂移、内存增长只有估算 |
| 13 寸以下屏幕 | 窗口最小 600×480，已覆盖 | 更小的外接屏不在支持范围 |

## 7. 怎么跑

```bash
cd desktop-pet
npm test                                                          # 868 项逻辑
unset ELECTRON_RUN_AS_NODE
./node_modules/electron/dist/electron.exe tests/peer-study-ui.cjs
./node_modules/electron/dist/electron.exe tests/peer-game-ui.cjs
./node_modules/electron/dist/electron.exe tests/peer-spark-ui.cjs
./node_modules/electron/dist/electron.exe tests/peer-bond-ui.cjs
./node_modules/electron/dist/electron.exe tests/peer-layout-scenarios-ui.cjs
```

> Windows 上跑 Electron 测试前必须 `unset ELECTRON_RUN_AS_NODE`，否则会崩在 `app.on`。
