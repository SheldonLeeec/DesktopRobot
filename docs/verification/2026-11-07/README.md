# 2026-11-07 · 好友与联机面板改版

## 为什么改

原来的联机塞在「设置 → 联机」一个子栏里：房间、成员、聊天入口、恶作剧、网络、自动更新
全挤在一起；想发句话得右键 → 联机 → 对朋友说，三步。

参考 Discord / Steam 好友窗的做法：**左边是人，右边是对话，输入在底部，设置收进面板**。
未进房时右栏直接变成引导页，不需要先去别处配置。

## 截图

| # | 文件 | 验收点 |
|---|---|---|
| 1 | `01-panel-offline.png` | 未连接：昵称、创建房间、邀请码、加入，一屏放下 |
| 2 | `02-panel-chat.png` | 已连接（假数据）：左栏 4 人 + 状态点，右侧系统消息 / 他人 / 自己 / 表情 |
| 3 | `03-panel-play.png` | 互动：4 个一起玩 + 6 个恶作剧，注明授权等级 |
| 4 | `04-panel-settings.png` | 设置：房间 / 显示 / 授权 / 网络 / 更新，底部保存 |
| 5 | `05-panel-two-instances.png` | 真机：B 的面板收到 A 发的「面板联机测试」 |
| 6 | `06-panel-self-echo.png` | 真机：A 自己右侧蓝色气泡显示刚发的消息 |
| 7 | `07-chat-self-bubble.png` | 真机：A 发言后**自己桌宠头顶**也冒出同样的气泡 |
| 8 | `08-panel-self-echo.png` | 真机：A 面板里同时有系统消息 + 自己的蓝色气泡 |
| 9 | `09-panel-peer-received.png` | 真机：B 的面板左侧收到 A 那条，带昵称和时间 |
| 10 | `10-join-host-view.png` | 房主视角：新人进来后，面板播报「甲乙 加入了房间」 |
| 11 | `11-join-newcomer-view.png` | 新人视角：只显示「你加入了房间」，不再刷房里原有成员的「加入」 |
| 12 | `12-performance-sync.png` | 远端桌宠在演「火箭升空」：骑火箭 + 烟柱（史诗动画已同步） |
| 13 | `13-reminder-bell.png` | 「🔔 有提醒」气泡：只报有提醒，不带标题 |

## 复现命令

```bash
# 未连接引导
PANEL_SHOT=out.png ./node_modules/.bin/electron .

# 已连接（假数据）
PEER_FAKE=1 PANEL_SHOT=out.png ./node_modules/.bin/electron .
PEER_FAKE=1 PANEL_TAB=play PANEL_SHOT=out.png ./node_modules/.bin/electron .
PEER_FAKE=1 PANEL_TAB=set  PANEL_SHOT=out.png ./node_modules/.bin/electron .

# 双实例 + 自动发一条（PANEL_ECHO_CHECK 会读主窗气泡状态并打印）
PET_TMP_PROFILE=panelB PANEL_SHOT_MS=13000 PANEL_SHOT=b.png ./node_modules/.bin/electron .
PET_TMP_PROFILE=panelA PANEL_SEND=你好 PANEL_ECHO_CHECK=1 \
  PANEL_MAIN_SHOT=main.png PANEL_SHOT_MS=9000 PANEL_SHOT=a.png ./node_modules/.bin/electron .
```

两个档案的 `config.json` 预置同一个邀请码、`peerAutoJoin: true`、`peerMaxPeople: 4`。

## 这一轮踩到的坑

1. **引导页只占一半高度**：`.log` 自己写了 `display:flex`，把 `hidden` 属性自带的
   `display:none` 盖掉了，空聊天区和引导页各分一半。加全局
   `[hidden]{display:none!important}` 后正常。
2. **发完消息自己看不到**：主进程每 60ms 合并一帧，发送成功立刻拉状态拿到的还是旧快照。
   改为 250ms 后再同步。
3. **单实例发不出消息**：没有其他成员时输入框按设计禁用，但空状态文案还写着
   「说句话试试」，容易误判。改成「等朋友进来就能聊天」。

## 还没验证

- 面板在 150% / 200% 缩放下是否仍不裁切（只在本机 150% 下截图）
- 8 人时成员列表的滚动与聊天高频刷新（目前 900ms 轮询）

## 2026-11-07 补记：自己发言的本地回显

之前只有「面板记录 + 对方看到」，自己那半没做。现在补上：
`peer-net.js` 在 `send('chat')` 成功后调 `api.sayLocal(text, 4200)`，
主进程 `peer:say-local` 校验发送方后转成 `pet:cmd { type:'say' }` 给主窗。

同时修了一个时序问题：自己发的消息不走收包路径，不会触发 `flushFrame()`，
面板最长要等 3 秒才看到刚说的话（看起来像「发了没反应」）。现在发送成功后主动推一帧。

验证输出：`say-bubble: {"show":"1","txt":"我这边也要冒泡"}`。

## 2026-11-07 补记：成员进房时，两边看到的不一样

这是设计上的不对称，不是 bug：

| 谁 | 看到什么 |
|---|---|
| 已在房里的人 | 新来的那只**从传送门/门/屏幕边缘进来**，播完入场后互相打招呼 |
| 刚进来的人 | 房里原有的人在各自位置**淡入**——他们本来就站在那儿，不该再「走进来」 |

原来有个真问题：判断「他是不是本来就在」用的是「我自己启动了几秒 > 5 秒」，
而 WebRTC 握手本身要 3～5 秒，于是**两人同时开机时，双方都被判成「老成员」，两边都不播入场**。
现在改成在 hello 里带各自的进房时刻（`joinedAt`）互相比较，8 秒容差：

```
peerJoinedAt < myJoinedAt - 8s  → 他本来就在，不播入场
否则                            → 新来的 / 同时到，播入场
```

同时修掉：新人进多人房时，面板会把房里每个人各播一条「X 加入了房间」（8 人房刷 7 条，
而且对新人来说是反的）。现在新人只看到一条「你加入了房间」。

新人进房时，房里最先出现的那只会朝他挥一下手（自己的桌宠也回一下），
避免「我进来了但没人理我」。

验证输出：
```
先后进房 · 房主 A：[enter] 甲乙 entering=true
先后进房 · 新人 B：[enter] 阿满 entering=false
同时开机   · A：[enter] 甲乙 entering=true
同时开机   · B：[enter] 阿满 entering=true
```

## 2026-11-07 补记：表演与提醒的跨端可见性

**表演**：发送端一直有发，但访客层页面没加载 `motion-epic.js`，
`Q.motion.preview()` 查不到这些 id，直接 `return false` ——
对面看到的是「你的桌宠站着不动」。现在把动画库也加载进访客层，
史诗场景在覆盖层里按 `--stage-*` 的默认值（90/210px）缩放，不申请扩窗。

顺带补上「随便来一个」：它没有 id，从 `el.dataset.performance` 读实际抽中的那个再上行。

**提醒**：以前完全不过网。现在只发一个 `effect{k:'notice'}` 信号，
对方那只冒「🔔 有提醒」2.6 秒 —— **标题一个字都不发**。

复现命令：
```bash
# 远端演火箭
PEER_FAKE=1 PEER_FAKE_ACT=rocket PEER_FAKE_ENTRANCE=entrance_fade \
  PEERS_SHOT=out.png PEERS_SHOT_MS=4500 ./node_modules/.bin/electron .

# 提醒铃铛
PEER_FAKE=1 PEER_FAKE_NOTICE=1 PEER_FAKE_ENTRANCE=entrance_fade \
  PEERS_SHOT=out.png PEERS_SHOT_MS=3400 ./node_modules/.bin/electron .

# 真机：A 触发提醒信号，B 收（B 侧日志会打 [notice] <fp>）
PET_TMP_PROFILE=seqA PEER_NOTICE_TEST=1 ./node_modules/.bin/electron .
PET_TMP_PROFILE=seqB ./node_modules/.bin/electron .
```

顺带修掉：「允许摸头 / 跟我说话」这个开关从上线起就没被读取过，现在真的会拦。
