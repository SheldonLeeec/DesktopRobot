# 联机 2.0 方案评估与落地核对（2026-11-12）

> 评估对象：`docs/peer-online-plan.md`（107KB，含 2026-11-06 原始方案 + 2026-11-12 小房间修订 A—I）
> 评估对象代码：`desktop-pet/` 0.28.0，联机相关模块合计约 16k 行（含 `main.js` 5.5k）
> 本次产出：**9 处代码修复 + 11 条新测试**；准入协调层（票据/预约/成员 revision）**没有**实现，理由见 §6
> 结论一句话：**方案方向对、判断准；但它描述的不是「待实现的新功能」，而是「一半已经落地、一半还没落地」的混合体。真正危险的不是没做的那半，而是已经做了的那半与方案假设不一致的地方。**

---

## 0. 先给结论

| 问题 | 结论 |
| --- | --- |
| 技术选型能不能用 | 能。Trystero 0.26 + 公共 Nostr + WebRTC mesh 与「无自建服务器、拷文件夹就能跑」的产品前提一致；代价（NAT 失败、中继在境外、16KB 分片线）方案已经写清楚，代码也按这些约束做了。 |
| 实现方法对不对 | 大体对。身份、协议、展示、系统效果四层分得干净；渲染层持有网络、主进程持有身份和系统权限，是这套架构里合理的选择。 |
| 有没有空中楼阁 | 有，但不在技术层，在**状态机层**。方案要求「房主签票、预约席位、成员 revision、切房可取消」，代码里连 `RoomContext` 都没有；现在的小房间是「共享 secret 就能进」。按方案直接开写会推翻现有 4 个模块的假设，必须先做 §6 的阶段一。 |
| 和现有项目冲突吗 | 有。方案 H2 的 13 条里，7 条本次修掉、4 条现状已经符合、2 条未修（1 条是产品语义、1 条要动数据模型）。另有 A5/A6/A8 三处确认存在：A5 已修，A6/A8 要改数据结构，本次只记录。 |
| 会不会把现有功能弄坏 | 本次改动全部有回归：`npm test` 377 → 389 全绿；面板/好友/访客层/设置页 10 个 Electron UI 测试通过。 |

> UI 层另做了一轮「房间层级」改造：侧栏从「好友 → 成员」变成「房间卡 → 入房申请 → 好友 → 留言 → 成员」，补了房主标识、本机人数和离开确认。设计依据与真实边界见 `docs/peer-room-ui-spec.md`。

---

## 1. 评估范围、方法与被排除的结论

### 1.1 实际读过并对照的代码

| 层 | 文件 | 行数 | 本次是否改动 |
| --- | --- | ---: | --- |
| 协议/身份 | `peer-proto.js`、`peer-identity.js`、`peer-schema.js` | 560 / 340 / 193 | schema 改 |
| 房间传输 | `renderer/peer-net.js` | 1782 | 改 |
| 发现/重连 | `peer-discovery.js` | 101 | 否 |
| 好友通道 | `peer-friends.js`、`renderer/friend-net.js` | 248 / 78 | friends 改 |
| 私聊 | `peer-dm.js` | 984 | 否 |
| 房间记录 | `peer-room-chat.js` | 224 | 否 |
| 访客层 | `peer-hub.js`、`peer-snapshot.js` | 536 / 51 | hub 改 |
| 系统效果 | `peer-prank.js` | 361 | 改 |
| 更新 | `peer-update.js` | 617 | 否 |
| 面板 | `renderer/peer-panel.js` + `.html` | 2899 / 1470 | panel 改 |
| 主进程 | `main.js` | 5502 | 改 |

### 1.2 跑过的验证

```bash
cd desktop-pet
npm test                                             # 377 → 389，全绿
env -u ELECTRON_RUN_AS_NODE ./node_modules/electron/dist/electron.exe tests/settings-ui.cjs
env -u ELECTRON_RUN_AS_NODE ./node_modules/electron/dist/electron.exe tests/peer-settings-ui.cjs
env -u ELECTRON_RUN_AS_NODE ./node_modules/electron/dist/electron.exe tests/peer-friends-ui.cjs
env -u ELECTRON_RUN_AS_NODE ./node_modules/electron/dist/electron.exe tests/peer-join-ui.cjs
env -u ELECTRON_RUN_AS_NODE ./node_modules/electron/dist/electron.exe tests/peer-room-chat-ui.cjs
env -u ELECTRON_RUN_AS_NODE ./node_modules/electron/dist/electron.exe tests/peer-look-ui.cjs
env -u ELECTRON_RUN_AS_NODE ./node_modules/electron/dist/electron.exe tests/peer-layout-ui.cjs
env -u ELECTRON_RUN_AS_NODE ./node_modules/electron/dist/electron.exe tests/peer-social-overlay-ui.cjs
env -u ELECTRON_RUN_AS_NODE ./node_modules/electron/dist/electron.exe tests/peer-chat-scroll-ui.cjs
env -u ELECTRON_RUN_AS_NODE ./node_modules/electron/dist/electron.exe tests/peer-heartbeat-ui.cjs
```

> 注意：当前 shell 里带着 `ELECTRON_RUN_AS_NODE=1`，直接跑 electron 会把测试当 Node 脚本执行并报 `app.setPath` undefined。必须 `env -u` 去掉。这与 AGENTS.md 第 4 节第 7 条记的是同一个坑。

### 1.3 明确没有验证的（不要在发布说明里写成已验证）

- 两台真实 Windows、家庭 Wi-Fi / 手机热点跨 NAT
- TURN-only、公共中继全部不可达
- 4 人房连续 10 分钟、8 人房
- 睡眠/锁屏恢复后的重握手
- 新旧版本客户端互通（Trystero 线协议这一层）
- L2/L3 系统效果在真实前台窗口上的行为（只用脚本自身的回读结果判断）

**方案 §16 要求「未完成的跨网验证明确标记未验证」，这份文档遵守同一条规矩。**

---

## 2. 技术选型评估

### 2.1 传输：Trystero 0.26.0 + 公共 Nostr + WebRTC mesh

| 项 | 方案判断 | 代码事实 | 评价 |
| --- | --- | --- | --- |
| 版本 | 钉死 0.26.0 | `renderer/vendor/trystero.js` 文件头写着 0.26.0，sha256 `272d37ca…`，`package.json` devDep `^0.26.0` | ✅ 一致 |
| 打包形态 | 必须预打包 IIFE | 76KB 单文件 IIFE，`window.Trystero`，`file://` 下无 CORS 问题 | ✅ 方案里这条是硬前提，做对了 |
| appId | 显式、不带版本号 | `APP_ID='quizcopilot-pet'`（房间）、`'quizcopilot-friends-v1'`（好友） | ✅ 两个域分开是对的 |
| 定向发送 | 必须用库的 `target` | vendor 的 `send(msg, {target})` 确实存在；`peer-net.send()` 用 `{target}` | ✅ 不是 UI 层假私聊 |
| 分片线 | 16KB 附近会改走文件提案 | 图片 12000 字符/片、语音 10000 字符/片、私聊 4600/6800 | ✅ 都留了余量 |
| 线协议兼容 | 0.26 改过 action 线格式，必须双方升级 | 代码里**没有**传输层版本协商；`validateEnvelope` 只检查业务信封 `v:2` | ⚠️ 最大兼容风险，见 §6 P1-1 |

**评价**：选型是这套产品约束下的合理答案。它换来的是「没有我们要维护的服务器」，代价是「连不上时你无法修，只能让用户配 TURN」。方案把这笔账写清楚了，代码也没有偷偷依赖自建服务。

**一个容易忽略的细节**：`peer-net.js` 的注释说「trystero 在 16KB 附近切文件提案，而访客层只接了 onMessage」。这个约束是真的，而且它同时约束了**所有**走 `qc` action 的消息类型。以后加新消息类型（比如小房间的票据）时，必须同时更新 `MAX_BYTES`，否则新消息会在某个尺寸上静默丢失。方案 §6 的预算表应该被视为硬约束，不是建议。

### 2.2 身份：Ed25519 安装身份 + 指纹

代码事实：

- `peer-identity.js` 用 `crypto.generateKeyPairSync('ed25519')`，私钥只在主进程。
- 落盘优先 `safeStorage`；**不可用时生成临时身份，绝不写明文私钥**（`_create` 的 `catch` 分支把 `persistent` 置 false）。
- 指纹 = `base64url(sha256(pub))[0..21]`，约 128 bit。
- hello 的签名输入是 `['QC2-HELLO', roomEpoch, sessionId, pub].join('\n')`。

**它做到了什么**：同房间内区分「同一个安装」，重装/换机变成新访客，好友关系绑定指纹而不是昵称。

**它没做到什么（方案说对了，代码也确实没有）**：

1. **签名没有绑定传输 peerId**。同房间的恶意成员可以把别人的 hello 原样转发，让第三个人把「受害者」的 peerId 映射到转发者身上。本次用「同一指纹只允许一个活动端点」做了兼容性收口（见 §5-2），但没有改签名格式——改格式会切断与 0.27.x 的互通。
2. **邀请里的 `coordinatorFp` 只被解析、从未被使用**。`parseInvite()` 返回它，`joinRoom()` 直接丢掉。这意味着「邀请里写了房主是谁」目前只是装饰，没有任何授权含义。这正是方案 A 节第一条要修的东西。
3. **`deriveEpoch(roomKey)` 是确定性的**，同一把钥匙永远算出同一个 epoch。方案 B 节要求「关闭/重开换 epoch」，当前实现做不到；`peer-identity.js` 的注释也诚实写了「真要轮换就建新房间」。

### 2.3 发现与重连：6 个内置中继 + 6/12/24 秒排期

- `peer-discovery.js` 内置 6 个中继，用户填了就一票否决（不混默认），行为可预测。
- 房间发现慢时按 6/12/24 秒重建信令，最多 3 次；有人进来就停。
- hello 在 2/5.5/10 秒补发三次，解决「onPeerJoin 只触发一次」导致的永久失联。

**评价**：这一段是整套联机里最扎实的部分。`createRejoinPlan` 是纯函数，有单测，`peer-net` 只负责定时器。方案 H4 担心「RoomSession 和 peer-discovery 各自按秒重建」——目前只有 discovery 一套，没有重复。

**风险**：`signalRejoin` 里 `S.netGen++` 之后重建传输，但**不换 sessionId、不重置 seq**。这是对的（否则对方会把你的消息全当旧序号丢掉）。但也意味着「重连」和「换房」在传输层只差一个 sessionId，任何新加的异步逻辑都必须同时核对 `roomId + sessionId`，只核对 `netGen` 会把重连误判成换房。

### 2.4 展示层：全屏覆盖层 + WAAPI + 独立场景表

- `peer-hub.js` 每显示器一个透明 BrowserWindow，`setContentProtection` 按设置实时切换。
- 访客节点复用 `Q.mascot.BOT_INNER` 和 `Q.mascot.CSS`，所以远端桌宠和本地长得一样。
- `scene-registry.js` 只存元信息（时长/优先级/fallback），`scene-director.js` 管演员锁和取消，`peer-scenes.js` 管逐拍。

**评价**：把「场景数据 / 导演 / 绘制」拆成三层是对的。方案 §8 要求「每个演员同一时刻只归一个导演」「finished 即使取消也 resolve」，代码里 `scene-director.js` 确实按这个形状写了。后续加小房间场景时，应该继续往这三层加，而不是往 `peer-panel.js` 里塞。

### 2.5 系统效果：PowerShell，不引原生模块

- `peer-prank.js` 用 `execFile('powershell.exe', [...])` + 静态 `.ps1`，参数只接受枚举和有限数字。
- 脚本自己回读窗口位置，`restored=False` 时不算成功。
- 用户接管鼠标就放弃归位（`taken` 分支）。
- 落盘带 UTF-8 BOM——中文 Windows 上 PowerShell 5.1 会按 GBK 读无 BOM 脚本，这是踩过的真坑。

**评价**：安全边界写得比功能本身认真，符合方案 §11 的要求。代价也真实：管理员权限窗口改不动、全屏独占游戏可能闪、杀软可能报可疑。这些都应该留在文档里，不要承诺「一定能晃」。

### 2.6 更新：自建增量包 + Ed25519 分离签名

- `peer-update.js` 有 `crypto.verify(null, …)` 验签、`zipSha256` 校验、`verifyManifest` 的路径/平台/Electron 版本检查。
- 发布脚本 `tools/release-pet.js` 生成 `.zip/.json/.sig`，站点 `releases.json` 由脚本写。

**评价**：方案 §14 要求「不能只靠哈希，必须独立签名」——这一点已经落地，而且比方案里「M7 先不做签名」的建议更严格。这是好事。

### 2.7 存储：safeStorage，失败时明文降级

- `peer-room-chat.js` 和 `peer-dm.js` 都在 `canEncrypt=false` 时写**明文 JSON**。
- 好友列表 `peer-friends.js` 相反：无法加密时直接抛错，拒绝保存。

**评价**：这是方案 C 节指出的真实不一致。三种模块三种策略，而且房间聊天/私聊的降级是静默的。Windows 上 `safeStorage` 基本总是可用，所以线上暴露面很小；但「模块头写着加密存到 userData」和实际行为不一致，属于必须记录的技术债（§6 P2-2）。

---

## 3. 架构评估：它现在到底长什么样

```
┌─ 主窗 renderer/index.html ────────────────────────────────┐
│ pet.js / motion*.js / 80-mascot.js                        │
│ peer-net.js  ← 唯一持有 WebRTC 连接                        │
│   ├─ 出站：state 10Hz / appearance 400ms / hello 重试       │
│   ├─ 入站：validateEnvelope → 表检查 → seq → 去重 → 限流    │
│   └─ 事件：chat / img / voice / duo / prank / ack          │
└───────────────┬───────────────────────────▲───────────────┘
    peer:frame  │ 60ms latest-wins          │ pet:cmd {type:'peer'}
                ▼                           │
┌─ 主进程 main.js ──────────────────────────────────────────┐
│ peer-identity  身份/签名/验签（私钥不出主进程）             │
│ peer-friends   好友关系 + 入房审批（走独立好友通道）        │
│ peer-dm        私聊队列/回执/分片                           │
│ peer-room-chat 按 roomId 的房间记录（默认关）               │
│ peer-hub       覆盖层窗口 + 快照节流 + 显示器重定位         │
│ peer-prank     L2/L3 执行器 + 频控 + 紧急停止               │
│ peer-update    检查/下载/验签/替换/回滚                     │
└───────────────┬───────────────────────────▲───────────────┘
    peer:data   │ 50ms                      │ peer:command
                ▼                           │
┌─ 访客层 peers.html ──────┐   ┌─ 面板 peer-panel.html ─────┐
│ peers.js  N 个远端节点    │   │ 房间/好友/私聊/设置/外观    │
│ peer-scenes + director    │   │ 轮询 status（1s 级）        │
└───────────────────────────┘   └────────────────────────────┘
```

### 3.1 与方案 §15 模块表的对照

| 方案要求的模块 | 现状 | 判断 |
| --- | --- | --- |
| `peer-schema.js` | 有，且是字段/校验/默认值的唯一来源 | ✅ |
| `peer-identity.js` | 有，只在主进程 | ✅ |
| `peer-proto.js` | 有；`SeqWindow/EventDeduper/PeerTable/RateLimiter` 都在 | ✅ |
| `renderer/peer-net.js` | 有；Trystero 适配、重连、分片 | ✅ |
| `peer-hub.js` | 有；覆盖层/锚点/快照 | ✅ |
| `renderer/scene-registry.js` / `scene-director.js` | 有 | ✅ |
| `renderer/peers.js` / `peer-scenes.js` | 有 | ✅ |
| `peer-prank.js` | 有 | ✅ |
| `peer-update.js` | 有 | ✅ |
| **`RoomAdmission`（票据/席位/成员 revision）** | **不存在** | ❌ |
| **`RoomSession`（加入意图/取消/成功提交）** | **不存在**；`peer-net.connect/leave` 直接承担 | ❌ |

### 3.2 状态归属评价

- **渲染层持有网络**：好处是不用跨进程搬 10Hz 的位置；坏处是页面 reload 等于重建连接，而且任何「操作代次」都只能在渲染层做。方案 §6 接受这个取舍，代码也按这个取舍写了 `netGen`。
- **主进程持有身份和系统权限**：正确。访客层即使被注入也拿不到私钥、不能执行系统命令（IPC 有 `OVERLAY_ALLOWED` 白名单）。
- **面板只读**：面板通过 1 秒轮询 `status` 拿快照，不直接碰网络。这是对的，避免两个窗口同时改状态。

### 3.3 一个结构性问题

`renderer/peer-panel.js` 已经 2899 行，承担了房间、好友、私聊、设置、外观、背景上传、语音录制。方案 G 节说「不要把状态机继续堆进 peer-panel.js」——这句判断是对的，而且现在已经到了该拆的临界点。小房间的准入 UI（申请列表、审批、预约状态、切房进度）如果继续加在这个文件里，会变成第二个 `main.js`。

---

## 4. 逐条核对：方案要求 vs 当前代码

判定说明：✅ 已实现 · 🟡 部分实现 · ❌ 未实现 · ⚠️ 与代码冲突（本次已修） · 🔶 与代码冲突（未修，需改数据模型）

### 4.1 A—G：小房间修订

| # | 方案要求 | 代码证据 | 判定 |
| --- | --- | --- | --- |
| A1 | 审批必须是接收业务消息的门槛，不能只隐藏 UI | 房间准入 = 知道 `secret`；`hello` 验签只证明「同一个安装」，不证明「房主同意」 | ❌ |
| A2 | 主进程校验邀请，把固定房主指纹纳入房间上下文 | `parseInvite` 解析出 `coordinatorFp`；`joinRoom` 只用 `roomId/secret/deriveEpoch`，指纹被丢弃 | ❌ |
| A3 | 房主串行预留名额，再签发票据 | `PeerTable` 是每端本地表；`friends.room()` 用 `status.peers.length+1 >= peerMaxPeople` 判断房满 | ❌ |
| A4 | 申请携带 `requestId/targetRoomId/targetEpoch` | `requestId` 有；`roomId` 本次补上；`epoch` 没有（请求方也拿不到） | 🟡 |
| A5 | `cancelPending` 清理双向申请及预约 | 原来只 `outgoing.clear()`；**本次改为双向清理** | ⚠️ 已修 |
| A6 | `joinRoom` 不要提前写 `peerLastRoom` | `joinRoom()` 在发连接指令前就 `saveConfig` | 🔶 见 §6 P2-1 |
| A7 | `activeRoomId` 不要回退上次房间做网络动作 | `status` 在 `roomId` 为空时用 `activeRoomId()` 回填；只用于持久化开关和面板展示，没有触发网络动作 | 🟡 可接受，但要固定语义 |
| A8 | 外观按 `rooms[roomId]` 隔离 | `peer-chat-look-v1.json` 只有 `{ room, friends }` 两个槽；两个房间共用同一份房间外观 | 🔶 见 §6 P2-3 |
| B1 | 邀请 v3 绑定 roomId/epoch/ownerFp | 邀请是 `QC2.roomKey.secret.coordinatorFp`，没有 roomId/epoch | ❌ |
| B2 | 重开房间显式换 epoch | `deriveEpoch` 确定性；没有「重开」概念 | ❌ |
| C1 | 票据 + 预约 + 成员 revision | 全部不存在 | ❌ |
| D1 | 房主离线保留成员、暂停加入 | 房主离线时其他成员仍可互动（P2P mesh 不依赖房主转发）；但「暂停加入」没有实现，因为加入本来就不需要房主 | 🟡 语义不同 |
| D2 | 关闭房间广播签名事件 | 没有关闭事件；`leave` 只断自己的传输 | ❌ |
| E1 | 切房状态机 `idle→preparing→…→active` | 没有；`connect()` 同步发指令，`reportConnect` 只报「指令已发/失败」 | ❌ |
| E2 | 每次尝试递增 `joinGeneration`，异步回调核对 | 有 `netGen`（传输代次），没有业务 `operationId/generation` | 🟡 |
| F1 | 记录/未读/草稿按 roomId | `RoomChat` 按 roomId；未读只有当前房间一份内存；草稿只在面板内存 | 🟡 |
| G1 | 分四阶段落地 | 阶段一（模型/迁移）未开始 | ❌ |

### 4.2 H2：跨功能冲突（这一段是方案里最有价值的部分）

| # | 冲突 | 代码证据 | 判定 |
| --- | --- | --- | --- |
| 1 | 阅读心跳 × 切房 | `chat-reading` 不带 roomId；`peer-net` 收到就 `markAllRead()` | ⚠️ 已修（带 roomId + 对不上忽略） |
| 2 | 私聊阅读 × 房间阅读 | `syncReading()` 在「房间不在读且没变化」时提前 return，`syncDmReading()` 在 return 之后 | ⚠️ 已修（私聊心跳提前） |
| 3 | 未读徽标 × 离房 | `leave()` 直接 `chatLog.length=0; setUnread(0)` | 🔶 产品语义待定，见 §6 P2-4 |
| 4 | panic × 邀请迟到 | 热键路径只 `prank.panic()+peerSend(leave)`，不清加入意图、不清入房申请 | ⚠️ 已修（统一 `panicAll()`） |
| 5 | 手动退出 × 开机/页面重载 | `leave` 不写任何「别再自动进」的状态；`did-start-loading` 又把 `bootJoin.fired` 复位 | ⚠️ 已修（`peerJoinIntent`） |
| 6 | 系统效果 × 切房 | `leave` 不碰 `PrankRunner.children`；正在跑的晃窗脚本会继续 | ⚠️ 已修（`prank.cancel()`） |
| 7 | 双人动画 × 成员切换 | `peers.js` 在离开/取消时 `ghost {on:false}`；`pet.js` 还有 ms 级租约兜底 | ✅ 已有 |
| 8 | 好友删除/屏蔽 × 同房 | `remove()` 只删好友关系，不踢房 | ✅ 符合方案「三个动作分开」 |
| 9 | 图片/语音 × 清历史/离房 | 收图聚合行在 `leave/connect` 时清空；但落盘回调回来后会 `pushChat` 到**当前**房间 | ⚠️ 已修（房间凭据） |
| 10 | 上次房间 × 当前状态 | `status` 回填 `activeRoomId()` | 🟡 同 A7 |
| 11 | 房主容量 × 本机设置 | 每端用自己的 `peerMaxPeople` 建表；超了静默 `log('room-full')` | ⚠️ 已修（提示一次） |
| 12 | 开机身份 × 房主恢复 | `friends-boot` 有退避重试，身份未就绪不会新建身份接管 | ✅ 已有 |
| 13 | UI 隐私 × 房间发现 | presence 只带 `ver/nick`，不带 secret/邀请码；`act` 只发软件名不发标题 | ✅ 已有 |

### 4.3 H3—H5

| # | 要求 | 现状 |
| --- | --- | --- |
| H3-1 | 候审通道与准入不能互相等待 | 未实现（没有候审通道） |
| H3-2 | 名册先于业务授权生效 | 未实现（没有签名名册） |
| H3-3 | 席位不等于连接数 | 本次做了「同一指纹只允许一个活动端点」，但没有席位/revision 概念 |
| H4 | 所有入口先进入 RoomSession | 没有 RoomSession；`createRoom/joinRoom/leave/panic/resume` 各自调 `peer-net`，本次把「退出」统一到了 `panicAll/stopSystemEffects`，但没有统一成状态机 |
| H5 | 10 个必测联动场景 | 本次补了 5 条（序号隔离、单端点、容量提示、跨房已读、跨房图片）；其余 5 条未覆盖 |

---

## 5. 本次修掉的 9 个问题

每条都写：现象 → 根因 → 改法 → 测试。全部有回归，全部不改变正常路径的行为。

### 5.1 同房间的成员可以借别人的 sessionId 挤掉对方的消息

- **现象**：两个正常客户端通信正常；一旦房间里有第三个恶意/异常客户端，某个人的状态会突然「卡住」，之后再也收不到他的位置和聊天。
- **根因**：`peer-net.onMessage` 用 `(sessionId, type)` 做序号窗口的键，而 `sessionId` 是发送方在信封里**自己声明**的。任何人抄一个已验证成员的 sessionId，发一条 `seq=100` 的消息，就能把对方的窗口顶到 100，之后对方的 `seq=2,3,4…` 全部被 `drop-seq`。
- **改法**：序号窗口的键改成 `transport peerId + '|' + sessionId`，并且把「连接是否在成员表里」的检查提前到记账之前。未认证连接连窗口都碰不到；每个连接一条独立单调线。
- **测试**：`tests/peer-net-guard.test.js` 第 1 条。恶意连接发 `seq=100` 后，受害者的 `seq=2` 仍然进表。

### 5.2 转发别人的 hello 可以顶替他的身份

- **现象**：理论上，房间里的成员把别人的 hello 原样转发，其他人会把「受害者」的 peerId 映射到转发者，之后定向消息（私聊、摸头、叮）会发给错的人。
- **根因**：hello 的签名只绑 `roomEpoch/sessionId/pub`，没有绑传输 peerId；验签通过后直接 `S.peerIds.set(fp, peerId)` 覆盖旧映射。
- **改法**：在写入映射前检查「同一指纹是否已有活动端点」。旧端点 8 秒内还在发消息（`state` 最多 3 秒一条）就判定为活跃，拒绝新连接；旧端点确实静默超过 8 秒，才允许新连接原子接管，并静默清掉旧条目（不刷「离开了房间」）。
- **为什么是 8 秒**：小于 12 秒的 suspect 阈值，大于 state 的 3 秒 keepalive。取一个既能挡住重放、又不会把正常重连挡在门外的值。
- **局限**：这是兼容性收口，不是协议修复。真正的修法是把 `Trystero.selfId` 写进签名（vendor 里有这个导出），但那会切断与旧版客户端的互通，必须单独发版并标注最低可互通版本。
- **测试**：第 2 条。活跃端点不让位；静默 9 秒后新连接接管，旧条目清干净。

### 5.3 本地人数上限比房间小的时候，静默丢人

- **现象**：房主设 8 人，你设 4 人；第 5 个人进房后，对方看得见你、你看不见对方，界面上没有任何解释。
- **根因**：`PeerTable` 是每端本地表，`add()` 满了返回 false，`onJoin` 只写一行 `log('room-full')`，日志默认不落盘。
- **改法**：第一次因为本地容量拒绝成员时，推一条系统消息：「房间人数超过你在设置里的上限（N 人）……调到更大后重新进房」。一次会话只提示一次。
- **测试**：第 3 条。提示只出现一次，且带上了实际上限。

### 5.4 切房后迟到的「我在看聊天」会清掉新房间的未读

- **现象**：在 A 房点开聊天，马上切到 B 房；B 房刚收到的消息红点会莫名消失。
- **根因**：面板每 900ms 发一次 `chat-reading {on:true}`，不带房间号；`peer-net` 收到就 `markAllRead()`。
- **改法**：面板带上 `roomId`，主进程透传，`peer-net` 在「已进房且房间号对不上」时返回 `stale-room` 并忽略。面板没带（旧面板）或还没进房时保持原行为。
- **测试**：第 4 条。旧房间的心跳被拒，未读保持 1；带对房间号才清零。

### 5.5 私聊已读在「没进房间」时永远发不出去

- **现象**：只开私聊、没进任何房间时，对方一直看到「已送达」，永远不变成「已读」。
- **根因**：`peer-panel.syncReading()` 里，`syncDmReading()` 写在提前 return **之后**。`on=false && readingSent=false` 时直接返回，私聊心跳根本没发。
- **改法**：把 `syncDmReading()` 移到函数第一行。房间已读和私聊已读是两套状态，必须各自更新。
- **测试**：这条是纯面板行为，靠既有 `peer-friends-ui` / `peer-dm-ui` 回归（都通过）。没有新增单测，因为面板逻辑没有可注入的纯函数。

### 5.6 主动退房后，重启/页面重载又被拉回原房间

- **现象**：点了「离开房间」，关掉桌宠再开，或者在面板里刷新页面，又自动进了同一间房。
- **根因**：`leave` 只断传输，不写任何「别再自动进」的状态；开机流程只判断 `peerAutoJoin !== false && peerLastRoom`，页面重载还会把 `bootJoin.fired` 复位。
- **改法**：
  - schema 新增 `peerJoinIntent`（默认 true），语义是「我上次不是主动退出的」。
  - `setJoinIntent(false)`：主动退房、紧急停止。
  - `setJoinIntent(true)`：建房、手动进房、用户把「开机自动进房」从关切回开。
  - 唯一判定 `shouldAutoJoin(cfg)`：总开关 + 意图 + 邀请码，三个都满足才进。
  - `maybeBootJoin` 在真正发指令前再查一次，覆盖「排队期间用户已退房」。
  - 设置页在「启动时回到上次的房间」下面加一行说明：主动退房后开关还是开的，但这次不会进；手动进一次或把开关关掉再打开即可恢复。**不说明的话，用户会以为开关坏了。**
- **测试**：`peer-schema.test.js` 的 `shouldAutoJoin` 四种组合。

### 5.7 退房不停止正在跑的系统效果

- **现象**：对方发来晃窗，你正好退房；窗口还在晃，脚本继续跑完。如果脚本被杀，窗口可能停在偏移位置。
- **根因**：`PrankRunner` 只有 `panic()`，它顺带写 30 分钟拒绝期；没有人敢在普通退房时调它。
- **改法**：拆出 `cancel(reason)`：杀子进程 + 按状态文件归位，**不**写 `panicUntil`。`panic()` 变成 `panicUntil = now+30min` + `cancel('panic')`。退房、切房、紧急停止都走它。
- **测试**：`peer-prank.test.js` 两条。`cancel` 后 `panicUntil` 仍为 0；子进程被 kill 且表清空。

### 5.8 好友入房审批可能把客人带进另一间房

- **现象**：房主收到「申请加入房间」，还没点同意就切到了另一间房；点同意后，客人被邀请进了**新**房间。
- **根因**：`Friends.receive('join')` 只存 `requestId/fp/expires`；`decideJoin` 无条件调用 `this.room()`，而 `room()` 可能是「当前房间」「上次房间」或「新建房间」。
- **改法**：
  - 收到申请时记下当时的 `room`（房主当前 roomId，可能为空）。
  - 审批时如果「当时有房间、现在有房间、两者不同」→ 拒绝并回 `room-changed`。
  - 自己还没进房 → 拒绝并回 `no-room`，**不替用户建房**。
  - 申请方收到失败原因时给出可行动的文案（房间已满 / 换了房间 / 还没进房）。
- **测试**：`peer-friends.test.js` 三条。换房作废、没进房不建房、`cancelPending` 双向清理。

### 5.9 图片/语音落盘回来时已经换了房间

- **现象**：在 A 房收一张图，图还没存完就进了 B 房；图片出现在 B 房的聊天记录里。
- **根因**：`finishImage/finishVoice` 在 `await api.peerCommand('image-in')` 之后直接 `pushChat`，没有核对当前房间。
- **改法**：进入异步前取「房间号 + sessionId」凭据，回来后 `sameRoom()` 不成立就丢弃。发送侧同样处理：分片循环每一轮都核对，切房后不再往新房间继续发；返回 `left` 时给「已经离开房间」的文案，而不是「检查连接」。
- **为什么用 roomId + sessionId**：只比 `netGen` 会把「信令重连」误判成切房；只比 `roomId` 又分不清「退出后重进同一间」。两者一起比，重连不误伤、切房必命中。
- **测试**：第 5 条。落盘卡住 → 切房 → 放行，B 房没有这张图。

### 5.10 附带的一处性能修复

`peer-hub._flush()` 每 50ms 把最多 500 条聊天记录序列化后发给访客层，而访客层 `peers.js` 根本不读 `data.chat`。有图片/语音记录时这是几百 KB × 20Hz 的纯浪费。已从 `peer:data` 载荷里移除；面板要历史走 `status()`，读的是 `lastSnap`，不经过这条 IPC。

---

## 6. 确认存在、但本次没有硬改的问题

按「会不会让用户看到错的东西」排序。每条给出建议的落点和前置条件。

### P0：小房间要落地，必须先做这三件

**P0-1 准入协调层（方案 C 节）**

没有它，小房间就只是「共享密码的群聊」。建议按方案 G 的阶段一/二做，但**不要**新建 `peer-room-admission.js` 之外的第四套状态：

```
peer-room-admission.js  纯逻辑：票据签发/验证、预约表、成员 revision
peer-room-session.js    纯逻辑：加入意图、operationId、generation、取消
peer-net                只负责：连/断/收发，不判断「该不该进」
peer-friends            只负责：把申请和回复放进已有的签名通道
```

前置条件：邀请格式升到 v3（带 `roomId/epoch/ownerFp`），否则票据没有可绑定的目标。这会切断旧邀请码，必须单独发版并在 UI 里明确提示「旧式邀请码房，无房主审批」。

**P0-2 房主身份真正参与授权（A1/A2）**

现在 `coordinatorFp` 是装饰品。最低限度：`joinRoom` 把 `coordinatorFp` 带进 `RoomContext`，`hello` 里带 `owner` 声明，成员表显示「房主」，恶作剧/踢人等操作校验「发送者 == ownerFp」。不要一步做到票据，先把「谁是房主」变成可验证的事实。

**P0-3 epoch 语义（B）**

`deriveEpoch(roomKey)` 不能承担「同一房间重开」。建议保留它作为「房间身份」，另加显式的 `roomRunId`（`newEpoch()` 生成、随邀请/hello 传递），重开就换 `roomRunId`。`newEpoch()` 当前 8 字节，方案要求 128bit，升级时同时改测试。

### P1：会直接影响线上体验

**P1-1 传输层版本没有协商**

代码里只有业务信封 `v:2`；Trystero 0.26 改过 action 线格式。建议：

- 发布说明强制「双方都升级」；
- 建一张矩阵：桌宠版本 × vendor 版本 × 协议版本；
- 面板在「连上了但一直看不到人」时提示「可能版本不一致」，不要只说「等待朋友」。

**P1-2 「送达」不等于「落盘」**

`peer-dm.receiveText()` 先 `push` 到内存、`save()` 静默吞错，然后无条件 `ack(true)`。模块头写「对端落库后回执」是不准确的。建议把回执拆成两级：`received`（已进内存）和 `saved`（已落盘），或者在 `save()` 返回 false 时把消息标成「仅本次运行有效」。**不要**在关闭持久化时拒绝回执，那会破坏无痕聊天。

**P1-3 加密存储的降级不一致**

`RoomChat`/`Dm` 在 `canEncrypt=false` 时写明文；`Friends` 直接抛错。建议统一为「允许明文，但文件里写 `enc:0`，设置页显示『本机加密不可用，记录以明文保存』」。直接改成「拒绝保存」会丢用户以为已经保存的聊天，不能当无影响重构。

### P2：结构性/体验性

**P2-1 `peerLastRoom` 同时承担「尝试目标」和「最后成功房间」**

现在 `joinRoom` 在连接前就写盘。结果是：粘错邀请码 → 下次开机还去连那间不存在的房。建议加 `peerLastRoomOk`（最近一次真正连上的），`peerLastRoom` 只作为「尝试目标」；开机优先用 `Ok`，失败时提示而不是死循环。

**P2-2 房间外观只有一个槽**

`peer-chat-look-v1.json` 是 `{room, friends}`。小房间落地后，A/B 两间房的背景/皮肤会互相覆盖。建议迁到 `{rooms:{roomId:…}, friends:{fp:…}}`，旧 `room` 作为首次读取的回落值，不要反复写回所有房间。

**P2-3 离房清空未读的语义没定**

`leave()` 清 `chatLog` 和 `unread`。如果房间开了持久化，重进能看到历史，但未读归零。建议明确：离房 = 这个房间的未读作废（当前行为），或者把未读按 roomId 存在 `RoomChat` 里。两种都能接受，但要写进产品说明，并在测试里锁住。

**P2-4 面板已经太大**

2899 行的 `peer-panel.js` 不适合再接准入 UI。建议先把「好友」「私聊」「房间」拆成三个渲染模块，`peer-panel.js` 只做壳和轮询。

**P2-5 `status` 回填 `activeRoomId()`**

用于持久化开关是合理的（本地开关不该被连接状态卡住），但它让「未连接时的 roomId」和「当前会话 roomId」共用一个字段。建议拆成 `activeRoomId` 和 `historyRoomId`，UI 明确区分，避免以后某个网络动作误用。

---

## 7. 对方案文档本身的意见

这部分不是代码问题，但会直接影响下一个接手的人。

1. **文档是三层叠起来的**：2026-11-12 修订（A—I）→ 2026-11-06 修订（§1—§19）→ 原始方案附录。开头写「现有 0.17.0、未实现联机」，而实际是 0.28.0、联机已上线。新读者按顺序读，会先读到「22 个快速动作、18 个配置键、M0—M8 里程碑」，再读到 A 节说这些已经实现了。
   **建议**：把 §1—§19 整体移进「历史附录」，正文只留 A—I + 一张「已实现/未实现」对照表（本文 §4 可以直接用）。

2. **旧附录里有两套互相矛盾的架构**：uid 当身份 vs Ed25519；300ms 一起开始 vs prepare/ready/commit；默认 8 人 vs 默认 4 人；「进房即同意」vs「房主审批」。文档自己写了「禁止与修订混合实现」，但两套内容在同一文件里，靠读者自觉区分风险太高。

3. **缺少「当前版本」这一节**。方案应该有一张表：协议版本 2、邀请 QC2、Trystero 0.26.0、最低可互通版本、vendor sha256。否则每次排查都要去翻代码。

4. **验收矩阵很好，但没有归属**。§16 的 10 条自动化要求，哪些已有测试、哪些没有，应该直接标在条目后面。本文 §4.3 补了一部分。

---

## 8. 本次改动的文件清单

| 文件 | 改动 |
| --- | --- |
| `desktop-pet/peer-schema.js` | 新增 `peerJoinIntent`；新增 `shouldAutoJoin()` |
| `desktop-pet/main.js` | `setJoinIntent` / `stopSystemEffects` / `panicAll`；`createRoom`/`joinRoom` 置意图；`leave` 清意图 + 收效果；`panic` 与热键统一；`maybeBootJoin` 查意图；`set` 里「关→开」重置意图；`getFriends` 注入 `currentRoom`；`chat-reading` 透传 roomId |
| `desktop-pet/peer-friends.js` | `currentRoom` 注入；申请记录房间；`decideJoin` 拒绝换房/未进房；`cancelPending` 双向清理；失败原因文案 |
| `desktop-pet/peer-prank.js` | 拆出 `cancel(reason)`；`panic()` 复用它 |
| `desktop-pet/peer-hub.js` | `peer:data` 载荷移除 `chat` |
| `desktop-pet/renderer/peer-net.js` | 序号窗口按连接隔离；单端点校验；容量提示；`chat-reading` 房间校验；媒体跨房凭据；`left` 文案 |
| `desktop-pet/renderer/peer-panel.js` | `syncReading` 先同步私聊；带 roomId |
| `desktop-pet/renderer/settings.html` / `settings.js` | 「启动时回到上次的房间」下增加主动退出后的说明 |
| `desktop-pet/tests/peer-net-guard.test.js` | 新增 5 条 |
| `desktop-pet/tests/peer-friends.test.js` | 新增 3 条 |
| `desktop-pet/tests/peer-prank.test.js` | 新增 2 条 |
| `desktop-pet/tests/peer-schema.test.js` | 新增 1 条 |

---

## 9. 发布前建议的实网验收（按优先级）

1. **两台真实机器、家庭 Wi-Fi + 手机热点**：A 建房 → B 加入 → 互见 → A 拖桌宠 → B 屏跟随 → A 关掉 → B 12 秒内变灰、20 秒内消失。
2. **主动退房后重启**：退出 → 关桌宠 → 再开，必须**不**自动进房；手动粘邀请码能进；进完再重启，必须自动进。
3. **私聊已读**：不进任何房间，只开私聊，发一条；对方窗口打开后应在一轮轮询内变「已读」。
4. **切房**：A 在房间里收到图片的瞬间切到 B；B 的聊天里不能出现这张图。
5. **容量**：一端设 4、一端设 8，第 5 人进房；设 4 的那端必须看到「人数超过上限」的系统提示，而不是静默少一个人。
6. **紧急停止**：按 `Ctrl+Alt+Shift+X`；确认正在跑的晃窗停止、窗口归位、连接断开；重启后不自动进房。
7. **版本不一致**：用 0.27.x 和 0.28.0 各开一台，确认现象并在发布说明里写清「必须双方升级」。

前 6 条都能在本次改动的范围内验证；第 7 条需要旧版本安装包，属于发布前必须补的证据。
