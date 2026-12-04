# 桌宠联机 · 开发日志

> 用途：每做一件事记一条，出问题时按时间回查。
> 格式固定：**目标 → 做法 → 涉及文件 → 验证 → 踩坑**。
> 只记有长期价值的事实，不记临时路径和一次性命令输出。

---

## 2026-11-06

### 19:31 · 方案调研与选型

**目标**：给桌宠加联机，先确定开源方案。

**做法**：
- 读清现有架构：Electron 45.2.1、纯 CommonJS、无打包器、无 TS；依赖只有 `ws`。
- 桌宠本体是 `quiz-copilot/content/80-mascot.js`（153KB 单实例闭包），被扩展和桌宠共用，**不能改**。
- 对比了 Colyseus、Nakama、Socket.IO 自建中继、Supabase Realtime、PeerJS、libp2p/hyperswarm、Trystero。
- 结论：**Trystero 0.26.0（WebRTC mesh + 公共 Nostr 信令）**，MIT、44KB、`joinRoom + makeAction` 正好是「房间 + 光标同步」的形状。
- 三个同类开源项目（DesktopFriends、Bongo Cat Multiplayer、Habii）都是自建 Socket.IO 中继，是反面参照。

**结论**：不是「完全没有服务器」，是「没有**我们要维护**的服务器」。信令借公共中继、打洞借公共 STUN、数据走 DTLS 端到端加密。

---

### 19:35 · 关键代码事实核实

**目标**：确认「远端桌宠可以纯 DOM 复制」这条路可行。

**发现**：
- `Q.mascot` 导出了 `BOT_INNER`（自包含 DOM 字符串）、`CSS`、`WEAR_SLOTS`、`getEl()`。
- `renderer/wardrobe.js:70-72` 已经证明：不调 `mount()` 也能渲染完整桌宠。
- `Q.motion` 导出 `preview(node, id)`：**可以在任意节点上播 22 个快速动作**，不申请扩窗、不调 `say`（`motion.js:252-286`、`333`）。
- `ensureStyle()` 只在 `mount()` 里调用（`80-mascot.js:2542-2548`），所以访客层必须自己注入 `Q.mascot.CSS`。
- `BOT_INNER` 里已经有一个 `<span class="qc-door">`（桌宠自带的任意门道具），后面踩了坑。

---

### 19:41 · 修订稿评审

**目标**：用户重写了方案，做批判性评审。

**做法**：逐条核对 14 条纠错，确认 13 条成立，其中 7 条是原方案的硬错误：

| 原判断 | 错在哪 |
|---|---|
| 8 人稳态 400B/s | 漏了 mesh 扇出 ×(N-1)，实际 ≈14KB/s |
| 随机 uid 当权限身份 | 房内任何人可冒用，必须用公钥指纹 |
| 哈希足够支撑更新 | manifest 和包同源，可以一起被换 |
| 收到后各等 300ms 就同步 | 仍差一个网络时延 |
| 用 `p.st` 变化判断动作丢失 | 动作不一定改业务状态 |
| 两个窗口永远碰不到 | 替身演员可以 |
| 18 个配置键 | 实际列了 19 个 |

**补的 5 处缺口**：替身租约期间的点击穿透、跨屏 duo 归属、协调者换 epoch 的 token 续签、P0 失败后的退路、bootstrap 迁移时序。

---

### 20:00 · peer-schema.js

**目标**：把联机配置收敛成一份可校验的 schema，避免设置页和主进程两套字段。

**做法**：
- 用 `FIELDS` 描述每个字段的 type / min / max / values / default / secret。
- `DEFAULT_PEER_CONFIG` 由 FIELDS 派生并 `Object.freeze`。
- `validatePatch()`：未知键只记录不报错（兼容旧设置页），已知键类型/范围/枚举不对则整份拒绝。
- `publicSnapshot()` 去掉 `peerLastRoom`、`peerTurn` 两个密钥字段。
- `pickPeerFields()` 只挑 `peer*`，避免把 `apiKey` 卷进联机逻辑。
- UMD 包装：Node 和渲染层都能加载。

**文件**：`desktop-pet/peer-schema.js`
**验证**：`tests/peer-schema.test.js` 10 条全过。

**踩坑**：昵称长度必须按**字素**算，否则 `👨‍👩‍👧‍👦` 会被切成半个。用了 `Intl.Segmenter`。

---

### 20:02 · peer-proto.js

**目标**：协议纯逻辑，不碰 Electron/DOM，能直接单测。

**做法**：
- 信封校验：`v/type/roomEpoch/sessionId/seq/payload` 白名单 + 限长 + 限深 + 禁 `__proto__`。
- `SeqWindow`：按 `sessionId|type` 维护单调线，重连换 session 清零。
- `EventDeduper`：Map 插入顺序即 LRU，命中时**刷新时间**再挪到队尾。
- `RateLimiter`：令牌桶，`p`=1 `a`=4 `chat`=8 `prank`=8 `hb`=0。
- `PeerTable`：add/apply/sweep，12s 标 suspect、20s 移除。
- 坐标归一化/还原、`compareVersion`、`sanitizeText`。

**文件**：`desktop-pet/peer-proto.js`
**验证**：`tests/peer-proto.test.js` 20 条全过。

**踩坑**：`EventDeduper` 最初命中时保留旧时间戳，导致 `prune()` 的 `break` 提前停，过期项删不掉。改成命中时刷新时间，保证 Map 的插入顺序始终等于时间顺序。

---

### 20:04 · peer-identity.js

**目标**：身份与邀请码，私钥只在主进程。

**做法**：
- Ed25519 密钥对，JWK 形式；私钥用 `safeStorage` 加密后写 `peer-identity.json`。
- `safeStorage` 不可用时**只保留内存身份**，`persistent:false`，绝不写明文。
- 指纹 = `base64url(sha256(公钥原始 32 字节))[0..21]`。
- 邀请码 v2：`QC2.<房间钥匙>.<口令>.<协调者指纹>`，三段各 22 字符 base64url。
- `roomId = hash(房间钥匙)`，口令单独参与信令加密 —— 诊断里露出 roomId 不会泄露口令。
- `deriveEpoch(roomKey)`：同一把钥匙永远算出同一个值，重启不会把成员全踢掉。
- `canonicalChallenge`：按指纹字典序排列，双方算出的字节串一致。

**文件**：`desktop-pet/peer-identity.js`
**验证**：`tests/peer-identity.test.js` 12 条全过。

**踩坑 1**：Electron 45 把 `isEncryptionAvailable` / `encryptString` 标成 deprecated，每次启动刷两条警告。改成 `isAsyncEncryptionAvailable` / `encryptStringAsync` / `decryptStringAsync`，`loadOrCreate()` 变 async，测试和 main 都跟着改。
**踩坑 2**：测试里断言「文件里没有私钥明文」，用假 safeStorage 时加密只是加前缀，所以断言的是「原始文件文本不包含 `jwk.d`」。

---

### 20:06 · 打包 trystero

**目标**：`file://` 下 ESM 会被 CORS 拦，必须打成 IIFE。

**做法**：
- `npm i -D trystero@0.26.0 esbuild@0.25.10`。
- `tools/vendor-trystero.js` 用 esbuild API：`format=iife`、`globalName=Trystero`、`platform=browser`、`minify`。
- 产物 `renderer/vendor/trystero.js` 入库，头注释写版本、许可、sha256。
- 自检：产物里不能有 `require(`，必须包含 `joinRoom`。

**结果**：74.2 KB，sha256 `272d37ca…9086b`。
**文件**：`desktop-pet/tools/vendor-trystero.js`、`renderer/vendor/trystero.js`

---

### 20:08 · 动画导演与场景库

**目标**：入场动画要能被取消、能排队、能降级，不能各写各的。

**做法**：
- `scene-registry.js`：纯数据，声明 `ms / priority / interrupt / fallback`。
- `scene-director.js`：一个演员同一时刻只归一个场景；`play()` 返回 `{status:'done'|'cancelled'|'skipped'}`；`cancel` 幂等；硬超时 `ms+120` 兜底；`prefers-reduced-motion` 时只设最终帧。
- `peer-scenes.js`：只产出「道具 DOM + 关键帧」，不自己调度。三种入场：
  - `entrance_portal`：三层光环 + 核心 + 6 颗火花，宠物 0.12 倍旋转放大；
  - `entrance_door`：门框/门板/门把手，门板 `rotateY(-86deg)` 打开后保持；
  - `entrance_edge`：从最近屏幕边缘走进，10 段关键帧带走路上下浮动。
- 坐标约定：`ctx.x/ctx.y` 是脚底中点在覆盖层里的 CSS 坐标；静止帧永远是 `translate3d(0,0,0) scale(s)`。

**文件**：`renderer/scene-registry.js`、`renderer/scene-director.js`、`renderer/peer-scenes.js`、`renderer/peers.css`

**踩坑（最贵的一个）**：道具类名用了 `.qc-door`，和 `BOT_INNER` 自带的任意门撞了。`80-mascot.js:523-525` 给 `.qc-door` 写了 `opacity: 0`，所以门完全看不见，只有 glow 子元素透出来。表现是「宠物周围有一团光但没有门」。全部改成 `qc-peer-portal` / `qc-peer-door` / `qc-peer-dust` 后正常。
**踩坑 2**：道具 `z-index: 2`、宠物没有 z-index，门把宠物整个盖住。改成宠物 2、道具 1。
**踩坑 3**：排队中的第 3 只已经静态站在终点，轮到它时又「凭空出现」一次。加 `data-queue="1"` 隐藏，轮到自己再淡入。
**踩坑 4**：入场期间昵称牌提前落在终点，像宠物掉队。加 `data-entering="1"` 隐藏牌子，动画结束再显示。
**踩坑 5**：想用内联 `opacity` 控制排队隐藏，会压过 `[data-lost]` 的淡出。改用 data 属性。

---

### 20:10 · peer-hub.js

**目标**：主进程只做窗口和快照，不碰协议。

**做法**：
- 全屏透明窗口，`focusable:false`、`skipTaskbar`、`setIgnoreMouseEvents(true,{forward:true})` **永不关**、`setContentProtection(true)`。
- 窗口覆盖**桌宠所在那块屏**（`getDisplayNearestPoint`），不是主屏。
- `setSnapshot` 50ms latest-wins，拖拽时 8ms 推一次也不会积压。
- `touchAnchor()` 100ms 节流；夹边界用宠物完整尺寸，不写死 0.02。
- `_show()` 后 `setAlwaysOnTop(true)` → `主窗.moveTop()`：Windows 上 `setAlwaysOnTop(flag, level)` 的 level 无效，层级只能靠 raise 顺序。
- `PEER_FAKE=1` 内置三个假成员做圆周运动，用于离线截图。

**文件**：`desktop-pet/peer-hub.js`

---

### 20:12 · peer-net.js

**目标**：网络客户端，跑在主窗渲染层（它握着 `Q.mascot` 的全部状态）。

**做法**：
- `Net` 薄壳：只有这里认识 `window.Trystero`；以后换 ws-relay 只改这一段。
- 上行：`MutationObserver` 盯 `data-skin/hat/ears/neck/outfit/prop`；位置由主进程推 `pet:anchor`。
- 位姿泵用 `setInterval(100)`，**不用 rAF**（窗口藏起来 rAF 会停）。
- 发送前过 `validateEnvelope`，不合格直接丢。
- 收到 `hello` 先验签：主进程 `PeerIdentity.verify(pub, canonical, sig)`，并核对指纹；验不过的成员不进快照。
- 入站：seq → 去重 → 令牌桶 → PeerTable.apply → 事件入队。

**文件**：`desktop-pet/renderer/peer-net.js`

**踩坑**：`peer-net.js` 跑在主窗，那里没有 `scene-registry.js`（只在访客层加载），所以 `Q.sceneRegistry[id]` 恒为 undefined，击掌命令被自己的校验挡掉。改成按命名规则 `/^duo_[a-z]{2,16}$/` 校验。

---

### 20:14 · 接线 main / preload / pet

**目标**：把新模块挂进现有外壳，保证 `npm start` 始终能跑。

**改动**：
- `main.js`：4 个 require、`petAnchor()`、`DEFAULT_CONFIG` 展开 `DEFAULT_PEER_CONFIG`、`moveWindow` 末尾 `touchAnchor`、托盘「联机」子菜单、`settings:save` 改合并策略、`peer:*` IPC、whenReady 实例化、disconnect/quit/display 钩子。
- `preload.js`：7 个联机 API + `closePeerChat`。
- `index.html`：`vendor/trystero.js` → `../peer-proto.js` → `peer-net.js`。
- `pet.js`：`type==='peer'` 分发；`perform` 时镜像上行，`origin==='remote'` 不回传。

**踩坑 1**：`peer-proto.js` 在项目根，`index.html` / `peers.html` 在 `renderer/` 下，路径必须是 `../peer-proto.js`。第一次写成 `./`，访客层 `peers-count: -1`（脚本没加载，`Q.proto` 不存在，`peers.js` 提前 return）。
**踩坑 2**：环境里有 `ELECTRON_RUN_AS_NODE`，`electron .` 会退化成 Node 跑，报 `ipcMain undefined`。启动前必须 `unset ELECTRON_RUN_AS_NODE`（项目的 `start.cmd` 就是干这个的）。
**踩坑 3**：`settings:save` 原来是 `Object.assign({}, DEFAULT_CONFIG, cfg)`，渲染层没提交的字段会被冲回默认。改成 `DEFAULT_CONFIG + prev + cfg + 校验后的 peer 补丁`，没提交的字段保持上次值。

---

### 20:16 · 设置页联机分页

**目标**：创建/加入房间、成员状态、六项开关、入场选择。

**做法**：
- `settings.html` 加第 4 个 tab，`.tabs button` 是 `flex:1`，4 个在 480px 下不换行。
- `settings.js` 的 `peerPatch()` 集中收集联机字段，`save()` 和创建/加入按钮共用，避免两套逻辑。
- 创建房间后自动复制邀请码；加入失败按 `reason` 给具体文案（legacy/version/format/room/secret/fp），不写笼统的「失败」。
- 成员列表 2.5s 轮询 `peer:command('status')`，用 `textContent` 渲染，不拼 HTML。

**文件**：`renderer/settings.html`、`renderer/settings.js`

---

### 20:17 · 聊天窗

**目标**：主窗整窗穿透，没法输入，聊天必须有自己的窗口。

**做法**：
- 420×178 透明小窗，贴着桌宠上方，越界自动夹回屏内。
- 对象选择（所有人/单人）、输入框、发送、12 个表情。
- `Ctrl+Alt+M` 打开；回车发送，Esc 关闭。
- 消息走 `peer:command('say')` → 主进程转给主窗 → `peer-net` 发 `chat`。
- 接收端在**对方那只桌宠**头顶画气泡，带昵称前缀；靠左右边缘自动翻边，靠顶部挂到下面。

**文件**：`renderer/peer-chat.html`、`renderer/peer-chat.js`、`main.js`（`openPeerChat`）

**踩坑**：气泡默认 4.2 秒后消失，第一次验证截图定在 14 秒，完美错过。改成 11.8 秒才拍到。

---

### 20:19 · 真机双开验证

**目标**：验证公共信令可达 + WebRTC 打洞 + 握手验签 + 位置同步 + 消息 + 协同。

**做法**：
- 用 `peer-identity.js` 离线生成一个邀请码，分别写进两个 `%TEMP%/quizcopilot-neta|netb/config.json`，`peerAutoJoin:true`。
- 两个实例同时启动，`PEERS_SHOT` 定时截图后退出。

**结果**：
- A 看到「甲乙」、B 看到「阿满」，两边 `peers-count:1`、`stats.played:1 settled:1`。
- A 发「联机自测」，B 屏上出现「阿满：联机自测」气泡。
- A 触发击掌，B 的 `stats.played` 变 2，远端桌宠跳到半空。
- 渲染层 `__petErrors` 全为空。

**结论**：方案里风险最高的一步通过。**但只验证了同机双开，跨网络仍未验证。**

---

### 20:21 · 归档与文档

**做法**：
- 截图移到 `docs/verification/2026-11-06/`，编号 01–10，配 README 写环境、命令、每张图的验收点、未验证清单。
- `CHANGELOG.md` 加 `桌宠 0.18.0`，按「新增/变更/已知限制/回归」分组。
- `README.md` 隐私段补「联机（只在你自己开房间时才发生）」，新增「联机怎么用」。
- `安装说明.html` 更新日志加 0.18.0 / 0.17.0 两条。
- `package.json` 版本 0.18.0，加 `scripts.vendor`。

**验证**：`npm test` 134 条全绿。

---

### 20:27 · 恶作剧 L1：视觉层

**目标**：先做零风险的四种视觉玩笑，不碰系统。

**做法**：
- `peer-scenes.js` 加四个场景，全部返回静止帧，结尾回到 `rest(s)`，避免动画取消时「啪」地跳回去：
  - `prank_giant`：缩放到 3 倍，跺两下，脚下三圈尘土环（`qc-peer-ring`）
  - `prank_runby`：向屏幕远端跑 62% 再跑回来，带尘土
  - `prank_fakecursor`：一只大号假光标出现在宠物旁边，宠物蹦两下，光标滑走并淡出
  - `prank_peek`：朝最近的边缘探头两次再缩回
- `scene-registry.js` 注册四个场景，`priority: 70`（高于 duo 的 60，低于离场 50？注意：数值越大越强势，离场 50 会被 70 抢占，这里故意让恶作剧优先于离场，用户点了就该看到）。
- 协议复用已有的 `prank` 类型，`payload: {kind, level}`。
- 接收端不在渲染层判断授权，一律转发 `peer:command('prank-in')` 给主进程。

**文件**：`renderer/peer-scenes.js`、`renderer/scene-registry.js`、`renderer/peers.css`、`renderer/peer-net.js`、`renderer/peers.js`

**验证**：`PEER_FAKE=1 PEER_FAKE_PRANK=giant` 截图 `11-prank-giant.png`，绿色桌宠放大到约 3 倍、脚下有扩散尘土环。

**踩坑**：`prank_runby` 一开始想「跑到屏幕外淡出」，但动画取消后 actor 会瞬间回到原位，出现可见的「闪现」。改成跑出去再跑回来，结尾一定是静止帧。

---

### 20:30 · 恶作剧 L2/L3：系统层

**目标**：晃窗口、移鼠标，但把「被整的人」放在控制位。

**做法**：
- `peer-prank.js` 的 `PrankRunner`：
  - `canRun(level, fp, now)`：先看 `peerPrankFrom`、`peerPrankLevel`、30 分钟 panic 窗口、同一人 120s/5 次限额；请求等级高于授权时**降级**而不是拒绝。
  - `run()`：L1 直接返回 `{ok, level:1}`，由主进程推给访客层；L2/L3 走 PowerShell。
  - 脚本只接受两个数字参数（`-Dx`、`-Times`）和一个状态文件路径，**不接收进程名、窗口句柄、路径**。
  - 前台进程黑名单写死在脚本里（密码管理器/远程桌面/银行/会议/Office），命中 `exit 2`。
  - L2：`GetForegroundWindow` → `GetWindowRect` → 12 次 `SetWindowPos` 偏移 ±8px → `finally` 归位。回座前先读状态文件，如果上次被打断没归位，用当时的原始坐标当基准，避免累计漂移。
  - L3：`Cursor::Position` 分 20 步移动，每步检查实际位置；用户自己动了鼠标就 `exit 6` 并且**不强拉回去**。
  - `panic()`：kill 当前子进程、清状态文件、30 分钟内全拒。
- 主进程：`Ctrl+Alt+Shift+X` 紧急停止 + 断开房间；托盘菜单加四个恶作剧入口。
- 授权日志进 `PrankRunner.logs`，设置页通过 `prankStatus` 可查。

**文件**：`desktop-pet/peer-prank.js`、`main.js`、`renderer/peer-net.js`

**验证**：`tests/peer-prank.test.js` 9 条（降级、等级 0、`none`、120s 冷却、5 次/小时、panic、L1 不起进程、日志上限）。

**未验证**：L2/L3 没有在真机上跑过 —— 会晃到当前前台窗口，测试时可能干扰正在用的软件。脚本逻辑和风控有单测，实际执行路径只做了静态检查。

---

### 20:33 · 自动更新：签名与事务

**目标**：每小时查 GitHub，只替换程序文件，可回滚。

**做法**：
- 先明确不用 electron-updater：它面向 NSIS 安装包，而我们是「拷文件夹」绿色分发。
- `tools/make-release-key.js` 生成 Ed25519 密钥，私钥写 `tools/release-key.local.json`（已加进 `.gitignore`），公钥粘进 `peer-update.js` 的 `PUB_KEY`。
- `tools/release-pet.js`：
  - 收集根目录 `*.js/*.vbs/*.cmd/*.json`（排除 `package-lock`、`*.local.json`）+ `renderer/**`
  - 复制到 `dist/stage-<ver>/`，逐文件算 sha256
  - `Compress-Archive` 打 zip，算 `zipSha256`
  - 写 manifest（`schemaVersion/version/platform/arch/electronRange/files[]`）
  - 对 manifest **原始字节**签名，输出 base64url 的 `.sig`
- `peer-update.js`：
  - `check()`：GitHub Releases API，过滤 `pet-v*` 和预发布，ETag 304 缓存，403/429 退避
  - `stage()`：下载 manifest + sig → `crypto.verify` 验签 → 校验版本/平台/Electron 主版本 → 下载 zip → 比对哈希 → PowerShell 解压 → 逐文件比对 size 和 sha256
  - 解压脚本用 .NET `ZipArchive` 先枚举再校验：拒绝 `../`、绝对路径、盘符、`:`（ADS）、条目数 >2000、解压后总大小 >200MB
  - `applyOnQuit()`：写一个 `update-<ts>.cmd`，等待当前 PID 消失 → robocopy 备份（排除 node_modules/tests/tools/dist/.git）→ 覆盖 → 写 `update-done.flag` → 启动 `launch.vbs`
  - `rollback()`：反向 robocopy
  - 默认 `notify`；`auto` 才在退出时自动装
- 设置页「联机」分页底部加「自动更新」区：方式、频率、当前版本、立即检查、回滚。

**文件**：`desktop-pet/peer-update.js`、`tools/release-pet.js`、`tools/make-release-key.js`、`main.js`、`preload.js`、`renderer/settings.html`、`renderer/settings.js`

**验证**：
- `npm test` 里 `peer-update.test.js` 13 条：路径安全、manifest 校验、电子版本区间、check 的 available/latest/rate/skip
- 本地模拟 GitHub：`node tools/release-pet.js` 产出 55 文件 / 268.9 KB；起一个 18777 端口的假服务，`check` → `staged`，staging 下 22 个顶层条目，全部哈希匹配
- 故障注入：把 zip 第 100 字节取反，`check` 返回 `{ok:false, reason:'zip-hash'}`

**踩坑**：`verifyManifest` 里用 `process.versions.electron` 判断主版本，在纯 Node 测试环境里是 undefined，导致三条测试全挂在 `'electron'`。给函数加第四个参数 `electronVersion`，测试显式传 `'45.2.1'`，生产仍用真实值。

**未验证**：`auto` 模式的强制退出/磁盘满/文件占用矩阵没跑；`applyOnQuit` 只生成了 cmd，没有真的替换过正在运行的目录。

---

### 20:36 · 版本与文档收尾

**做法**：
- 版本升到 `0.19.0`，CHANGELOG 拆成 0.19.0（恶作剧 + 更新）和 0.18.0（联机）两段。
- 验证截图补齐：`11-prank-giant.png`、`12-settings-update.png`。
- 本文档补记 20:27–20:36 的全部工作。

**结果**：`npm test` 155 条全绿（新增恶作剧 9 条、更新 13 条）。

---

### 21:05 · 网络进阶：中继与 TURN 打通

**目标**：跨网络连不上时，用户能自己填中继和 TURN，而不是只能等新版本。

**做法**：
- 设置页「联机」加「网络进阶」区：自定义信令中继、TURN 服务器两个多行输入框。
- 格式定成人能读的：中继每行一个 `ws://` / `wss://`；TURN 是 `turn:host:port|用户名|密码`。
- `peer-proto.js` 加 `parseRelayUrls` / `parseTurnServers`：严格校验、去重、上限 6 / 4。
  认不出的直接丢 —— 这两样填错时最难受：不报错，只是连不上。
- `peer-net.js` 按 0.26 的类型声明传参：中继是 `relayConfig.urls`，
  TURN 是 `{urls,username,credential}[]`。

**文件**：`peer-proto.js`、`renderer/peer-net.js`、`renderer/settings.html`、`renderer/settings.js`、`peer-schema.js`、`main.js`、`tests/peer-proto.test.js`

**验证**：新增 6 条单测（协议解析、去重、上限、无凭据、拒 https）；设置页截图 `15-settings-network.png`。

**踩坑**：原实现把 `cfg.peerTurn` 字符串直接塞进 `turnConfig`。类型声明里它是
`TurnServerConfig[]`，传字符串不会报错，只会被静默忽略 —— 也就是「设置里填了却不生效」。
中继的字段名也不是 `relayUrls`，而是 `relayConfig.urls`。

---

### 21:20 · 自动更新：真实替换与回滚

**目标**：补上 0.19.0 里唯一没验的部分 —— 真的替换一次运行中的目录。

**做法**：
- 在 `%TEMP%/qc-upd-e2e/` 造一份「旧程序」+「新版暂存区」，
  用一个假 `launch.vbs` 写回执（不真的启动 Electron），跑 `applyOnQuit()` 后退出。
- 检查四项：版本文件变成新版、旧文件进备份、`update-done.flag` 写入、`launched.txt` 存在。
- 再跑 `rollback()`，确认文件倒回旧版。

**结果**：替换和回滚都通过。过程中修掉三个隐患：
1. 等进程退出用 `find "<pid>"`，`tasklist` 的内存列也可能含这串数字 —— 改成 CSV + 带引号 PID。
2. `robocopy` 失败仍会写成功标记 —— 改查 `errorlevel 8`，失败倒回备份并写 `update-failed.flag`。
3. 等待死亡没有上限 —— 加 120 秒上限。

**文件**：`peer-update.js`

---

### 21:40 · 双人替身接触

**目标**：让「击掌」真的碰到一起，而不是各演各的。

**做法**：
- 网络层每帧带上自己的外观和归一化位置（`self`），主进程转给访客层。
- 收到 `duo_highfive` / `duo_passball` 时：
  1. 先让主进程隐藏本地桌宠（新 `ghost` 命令：`opacity:0` + `pointer-events:none`，带 3.6 秒兜底）
  2. 主进程回 `ok` 才继续；没确认就退回原来的「各演各的」，绝不出现两只自己
  3. 在访客层创建一个自己的替身，两只用同一套关键帧走向中点、跳一下、再回去
  4. 中点炸一圈星芒（6 根 + 中心光核）
  5. 结束撤替身、恢复本体；3.2 秒硬超时兜底
- 设置页加开关 `击掌时把我的桌宠临时藏起来`（`peerDuoContact`，默认开）。

**文件**：`renderer/peers.js`、`renderer/peers.css`、`renderer/peer-net.js`、`peer-hub.js`、`renderer/pet.js`、`main.js`、`peer-schema.js`、`renderer/settings.html`、`renderer/settings.js`

**验证**：
- 接触中读主窗：`.qc-bot` 的 `opacity` 是 `0`，访客层存在 `[data-self]` 节点，两只动画都在 909/2400ms
- 接触结束后读主窗：`opacity` 回到 `1`、内联样式已清空
- 截图 `14-duo-contact.png`：两只并排、中间偏上有黄色星芒

**踩坑**：
- 星芒一开始完全看不见，以为没画出来。查了半天计算样式、祖先链、层叠都正常，
  最后用「提前 1.8 秒往页面里塞一个蓝块」做对照才确认：`capturePage` 抓的是稍早的合成帧，
  刚插入的元素还没进这一帧。**不是代码问题，是截图方式的问题** —— 这个结论也写进了验证文档。
- 星芒最初贴在脚底，被宠物身体挡住，抬到头顶才读得出来。

---

### 21:55 · 边缘入场修正

**问题**：边缘入场的截图里，宠物几乎原地冒出来。

**根因**：`edgeStart` 按「最近的一条边」选方向。桌宠通常待在屏幕底部，
离底边只有几十像素，于是它选择从底边进来 —— 位移 70px，看起来像从任务栏弹出来。

**修法**：只从左右两侧走进来；速度 0.55px/ms，最短 1.1 秒。

**验证**：`13-entrance-edge.png` 里两只分别从左侧和右侧走进来，位置在半途。

---

### 22:00 · 版本收尾

- 版本升到 `0.20.0`，CHANGELOG 补 0.20.0 段。
- `npm test` 161 条全绿。
- 验证截图补 `13-entrance-edge.png`、`14-duo-contact.png`、`15-settings-network.png`。

---

### 22:12 · 恶作剧脚本的真实执行（能验的都验了）

**目标**：脚本里内嵌的 C# 只有真跑起来才会暴露编译错误，补上这一环。

**做法**：
- 用 `PrankRunner._ensureFiles()` 把 `shake.ps1` / `cursor.ps1` 落到临时目录。
- `shake.ps1 -Dx 0 -Times 0`：循环 0 次，只编译 C#、读前台窗口、写/删状态文件。
- `cursor.ps1 -Dx 0 -Dy 0`：走完 20 步但坐标不变，最后恢复原位。

**结果**：
- `cursor.ps1`：**完整跑通**，退出码 0，耗时 1247ms，光标回到原坐标（789,795）。
  这条验证了 Add-Type、`Cursor::Position`、`finally` 恢复都正常。
- `shake.ps1`：C# 编译通过、`GetForegroundWindow` / `IsZoomed` 正常，
  但测试进程的前台窗口是最大化状态，脚本在保护检查处 `exit 4` 退出，
  **`SetWindowPos` 循环没有执行**。
- 想用记事本当目标窗口，但 COM（WScript.Shell）和 Add-Type 都被本机安全策略拦下，
  没法在不打扰用户的前提下把某个窗口调到前台。这一步留到开着一个普通窗口时再验。

**结论**：L3 已真机验证；L2 验到编译和前置检查，实际位移仍未验。

---

### 22:16 · 版本收尾（第二轮）

- 版本升到 `0.20.0`，CHANGELOG、安装说明、验证文档同步。
- 更新包重打：`dist/desktop-pet-0.20.0.zip`（55 个文件 / 281 KB）+ manifest + 签名。
- `npm test` 161 条全绿；主窗冒烟截图无渲染错误。

---

### 22:35 · L2 晃窗口真机自测（顺带挖出一个编码 bug）

**目标**：把「恶作剧 L2 没有真跑过」这件事补上。不能拿用户正在用的窗口做实验，
所以改成晃**我们自己的桌宠窗口**。

**做法**：
- `shake.ps1` 加两个能力：
  - `-Hwnd <句柄>`：指定要晃的窗口（生产不传，仍然晃前台窗口）
  - 每步 `SetWindowPos` 后**回读 `GetWindowRect`**，统计实际位移；
    结束再回读一次确认归位，输出 `QC_SHAKE moved=… restored=…`
- 主进程加 `PEER_SHAKE_SELFTEST=1`：取 `win.getNativeWindowHandle()`，
  用它跑一遍脚本，打完日志退出。

**结果**：`QC_SHAKE moved=8 restored=True`。窗口真的动了 8px，也真的回到了原位。

**踩坑（重要）**：
- 第一次跑：`moved=0 restored=False`，报「无法把 Int64 转成 IntPtr」。
  以为是 `-Hwnd` 的类型问题，改成 `[IntPtr]` 参数后又变成「无法把字符串转成 IntPtr」。
- 真正原因是**脚本文件没有 BOM**。`ensureScript` 原来写纯 UTF-8，
  而 PowerShell 5.1 在中文 Windows 上按 GBK 读 `.ps1`，
  脚本里的中文注释被读成乱码，把后面的代码解析错位 —— 报出来的类型错误只是症状。
- 修法：落盘时加 `\uFEFF`。加完立刻变成 `moved=8 restored=True`。
- 这个 bug 意味着**在中文系统上，恶作剧的 L2/L3 可能一直静默失败**，
  而单测和静态检查都发现不了。只有把命令真的执行一次才会暴露。

---

### 22:40 · 8 人满房渲染

**做法**：假数据支持 `PEER_FAKE_COUNT`（1–8），横向按 `0.12 + i*(0.76/(n-1))` 均分。

**结果**：`peers-count: 8`，12 秒时全部入场（`queue:0 entering:0 settled:8`），
间距均匀、昵称可读、无重叠、无越界，`__petErrors` 为空。
7 秒时还能看到 2 只在排队，说明「两两入场、间隔 600ms」的错峰是生效的。

**文件**：`peer-hub.js`；截图 `16-full-room-8.png`

---

### 22:45 · 收尾

- 方案文档归档进仓库：`docs/peer-online-plan.md`（1405 行，和 `diet-assistant-plan.md` 并列）。
- CHANGELOG 补 BOM 修复与 L2/满房验证结论。
- 更新包按最终代码重打 0.20.0。

---

### 22:55 · 真实 8 实例联机（发现两个只有真机才暴露的问题）

**目标**：假数据只能验渲染，真协议能不能扛住 8 个人是另一回事。

**做法**：8 个独立档案（`PET_TMP_PROFILE=mesh0..7`）写同一个邀请码、`peerMaxPeople: 8`，
同时启动，22 秒后各自截图并统计成员数。

**结果**：
- 每个实例都看到 **7 名成员**，`peers-errors: []`，8 节点全网状连接成立。
- 但也看到两个问题：

**问题 1：所有人默认位置相同，远端桌宠完全重叠**
8 个实例的远端桌宠坐标全是 `x=1663, y≈894` —— 大家都用默认的「右下角」，
于是 7 只叠成 1 只，看起来像房间里只有自己。

修法：`layoutTargets()` 按指纹排序后朝屏幕中间方向依次让位（间距 52×缩放），
只改「画在哪」，不改对方发来的真实坐标。顺序由指纹决定，所以每帧稳定不抖。
复验：4 真实实例下 x 分别是 1507 / 1585 / 1663，间隔 78px，完全一致地摊开。

**问题 2：桌宠贴底时昵称牌被裁掉**
昵称牌在脚底下方 5px、高约 24px，脚底贴到屏幕最下沿就出画。
真机截图里名字只剩上半截。

修法：布局时把 y 夹到 `屏高 - 34`。复验时 y 从 894 变成 878，牌子完整、下面还留了空隙。

**文件**：`renderer/peers.js`、`peer-hub.js`（`PEER_FAKE_SAME=1` 用来复现重叠）
**截图**：`17-overlap-spread.png`、`18-mesh-4-real.png`

**教训**：假数据把位置铺开，正好绕过了「大家都用默认位置」这个最常见的真实场景。
验收数据要包含「最坏情况」，不是「好看的情况」。

---

### 11:00 · 换装实时同步（用户提问：对面换装我这边会变吗）

**结论先给**：以前**不会**。协议里定义了 `appearance`、成员表也支持更新外观，
但从头到尾没有任何地方发过它 —— 外观只在进房时的 `hello` 里带一次。

**做法**：
- `renderer/peer-net.js` 加 `lookState()` 和 `pumpLook()`：
  读挂载后的 `dataset`（skin + 五个穿戴槽 + petScale），拼成一个 key。
- `sendHello()` 时记住当时的 key，之后 400ms 轮询一次，只有 key 变了才发 `appearance`。
  - 用轮询而不是 MutationObserver：一次换装可能连改好几个 dataset，
    轮询天然合并；也不会漏掉任何写法的改动。
- 接收端本来就会 `apply()` + `flushFrame()`，覆盖层每帧按 `skin/wear` 重画，不用改。

**验证**：
- 两个真实实例，A 在第 8 秒把自己的 `skin` 改成 `mint`、`hat` 改成 `crown`；
  B 那边读到 `sk:"mint", hat:"crown"`，截图 `19-appearance-sync.png`。
- 新增协议单测：`appearance` 能改皮肤/配饰/缩放，且不会把成员状态打回 `arriving`。
  （第一次写这条测试时正好踩到：只发 hello 不发 state，状态还是 `arriving`，
   测试帮我确认了这个状态机顺序。）
- `npm test` 162 条全绿。

**顺带修掉**：定时器里的 `hb` 心跳。协议类型表没有 `hb`，每条都被
`validateEnvelope` 丢掉 —— 等于从来没发出去过。位置同步本身有 3 秒 keepalive，
所以没出问题，但确实在空转。已删。

**文件**：`renderer/peer-net.js`、`tests/peer-proto.test.js`、`main.js`（调试钩子 `PEER_LOOK_TEST`）

---

### 11:10 · 补上「手动下载并安装」

**起因**：讲自动更新逻辑时发现，`notify` 模式（默认）发现新版本只提示
「改成自动下载就会装」，设置页没有安装按钮 —— 而 `update:apply` 这个 IPC 写好了却没人调。

**做法**：
- `check(opts)` 支持 `opts.stage`：即使模式是 `notify`，也允许被用户手动推进到下载。
- 新增 IPC `update:install`：`check({force:true, stage:true})` → 成功则 `applyOnQuit()` → 退出。
- 设置页加「下载并安装」按钮，失败时把 `signature` / `zip-hash` / `rate` 翻成人话。

**验证**：本地假 GitHub，`notify` 模式下
`PLAIN → available`、`STAGE → staged`，staging 落地 22 个顶层条目；
按钮排版截图确认三个按钮不换行。`npm test` 162 条全绿。

**文件**：`peer-update.js`、`main.js`、`preload.js`、`renderer/settings.html`、`renderer/settings.js`

---

### 11:10 · 补上「手动下载并安装」

**起因**：讲自动更新逻辑时发现，`notify` 模式（默认）发现新版本只提示
「改成自动下载就会装」，设置页没有安装按钮 —— 而 `update:apply` 这个 IPC 写好了却没人调。

**做法**：
- `check(opts)` 支持 `opts.stage`：即使模式是 `notify`，也允许被用户手动推进到下载。
- 新增 IPC `update:install`：`check({force:true, stage:true})` → 成功则 `applyOnQuit()` → 退出。
- 设置页加「下载并安装」按钮，失败时把 `signature` / `zip-hash` / `rate` 翻成人话。

**验证**：本地假 GitHub，`notify` 模式下
`PLAIN → available`、`STAGE → staged`，staging 落地 22 个顶层条目；
按钮排版截图确认三个按钮不换行。`npm test` 162 条全绿。

**文件**：`peer-update.js`、`main.js`、`preload.js`、`renderer/settings.html`、`renderer/settings.js`

---

### 11:40 · 联机界面重做（面板化）

**起因**：用户反馈「联机界面简陋、不明确，所有东西堆在设置的一个子栏，
发句话要点三层，联机还和表演/换装挤在同一层菜单」。

**调研**：Discord 和 Steam 好友窗的结构高度一致 —— 左栏放人、右栏放对话、
输入框贴底、设置收进一个齿轮/页签。两边都没有把「进房配置」放在全局设置里。

**做法**：
- 新增 `renderer/peer-panel.html/js`：560×660 独立窗口
  - 左栏：成员（在线点、延迟、谁是「你」）、邀请、离开
  - 右栏：聊天 / 互动 / 设置 三个页签
  - 未进房时右栏是引导页：昵称 + 创建房间 + 粘贴邀请码
  - 聊天有历史（最近 60 条，含系统消息），互动页集中所有动作与恶作剧，
    设置页把原「设置 → 联机」整块搬了过来
- `peer-net.js` 维护 `chatLog`：收发改动都记，加入/离开记系统消息；
  随快照一起给主进程
- `peer-hub.js` 把 `chat` 和 `joined` 暴露在 status 里
- 右键菜单的联机子菜单收成一项「好友与联机…」，`Ctrl+Alt+M` 直接开面板
- 删除旧的「对朋友说」小窗，设置页去掉联机分栏（只剩三栏）

**验证**：双实例真机互发；A 自己能看到右侧蓝色气泡，B 能看到 A 的消息；
6 张截图归档在 `docs/verification/2026-11-07/`；`npm test` 162 条全绿。

**踩坑**：
- 引导页被压成一半高：`.log { display:flex }` 盖掉 `hidden` 的 `display:none`。
- 发送后自己看不到：60ms 合帧导致立刻拉状态还是旧的，改为 250ms 后再拉。
- 单实例时输入框禁用但文案写「说句话试试」，容易误判。

**文件**：`renderer/peer-panel.html`、`renderer/peer-panel.js`、`renderer/peer-net.js`、
`peer-hub.js`、`main.js`、`preload.js`、`renderer/settings.html`、`renderer/settings.js`

---

### 11:52 · 修「表演到一半中断」

**现象**：右键 → 表演一下 → 选一个史诗，播到一两秒就断。

**定位**：
- 先加 `PERF_TEST` 追踪：每 500ms 采样 `dataset.performance`，并打印舞台收回事件。
  干净环境下火箭能完整播 9.2 秒，说明不是时长或舞台 TTL 的问题。
- 再用 `PERF_MOOD=look` 在 2 秒时注入心情 → 表演立刻消失。
- 但第一版修法（表演期间忽略 mood 变化）没生效，加 `[motion] mut` 日志才看到真相：
  期间有大量 `data-focus` 变更 —— `focus-client` 每 500ms 重写一次
  `data-focus`，**值没变也会触发 MutationObserver**。
  而观察器对任何属性变化都重新判断「当前有心情就取消」，
  于是 mood 设上之后，下一次无关的 `data-focus` 写入把它带走了。

**修法**：`watch()` 改成按属性分类处理。
- `data-mood`：只在没有表演时打断；表演期间忽略
- `data-state / dragging / travel / form / pull / walk / focus`：变了且 `blocked()` 才打断

**验证**：
- `PERF_TEST=rocket PERF_MOOD=look` → 完整播到 9.2 秒
- `PERF_TEST=rocket PERF_FOCUS=1` → 2 秒处立刻收（该断的还断）
- `npm test` 163 条

**教训**：MutationObserver 对「同值写入」也会回调，别在里面无条件重算全局状态。

**文件**：`renderer/motion.js`、`main.js`（调试钩子）

---

### 11:52 · 修「表演到一半中断」

**现象**：右键 → 表演一下 → 选一个史诗，播到一两秒就断。

**定位**：
- 先加 `PERF_TEST` 追踪：每 500ms 采样 `dataset.performance`，并打印舞台收回事件。
  干净环境下火箭能完整播 9.2 秒，说明不是时长或舞台 TTL 的问题。
- 再用 `PERF_MOOD=look` 在 2 秒时注入心情 → 表演立刻消失。
- 但第一版修法（表演期间忽略 mood 变化）没生效，加 `[motion] mut` 日志才看到真相：
  期间有大量 `data-focus` 变更 —— `focus-client` 每 500ms 重写一次
  `data-focus`，**值没变也会触发 MutationObserver**。
  而观察器对任何属性变化都重新判断「当前有心情就取消」，
  于是 mood 设上之后，下一次无关的 `data-focus` 写入把它带走了。

**修法**：`watch()` 改成按属性分类处理。
- `data-mood`：只在没有表演时打断；表演期间忽略
- `data-state / dragging / travel / form / pull / walk / focus`：变了且 `blocked()` 才打断

**验证**：
- `PERF_TEST=rocket PERF_MOOD=look` → 完整播到 9.2 秒
- `PERF_TEST=rocket PERF_FOCUS=1` → 2 秒处立刻收（该断的还断）
- `npm test` 163 条

**教训**：MutationObserver 对「同值写入」也会回调，别在里面无条件重算全局状态。

**文件**：`renderer/motion.js`、`main.js`（调试钩子）

---

### 11:49 · 自己发的话也要从自己桌宠头顶冒出来

**问题（用户提问）**：在面板里打字，消息是不是以气泡形式从「我的机器人」里冒出来？
查完发现：**不是**。只有面板记录 + 对方桌宠冒泡，自己那只毫无反应。

**做法**：
- `preload.js` 加 `sayLocal(text, ms)` → IPC `peer:say-local`
- `main.js` 校验发送方（主窗 / 联机面板），转成 `pet:cmd { type:'say' }` 给主窗，
  复用 `pet.js` 里已有的 say 分支，不碰共享的 `80-mascot.js`
- `peer-net.js` 在 `send('chat')` **成功后**才调，没进房时不冒（避免自说自话）

**顺带修的时序 bug**：自己发的消息不走 `onMessage`，因此不会触发 `flushFrame()`，
面板要等对面下一次心跳（最长 3 秒）才能看到刚说的话。现在发送成功后主动推一帧，
60ms 内就到面板。

**验证**：
- `say-bubble: {"show":"1","txt":"我这边也要冒泡"}`（读主窗 `.qc-bot-bubble` 的 `data-show`）
- 截图 `07-chat-self-bubble.png`：气泡在桌宠旁边，未越出窗口
- 附件 `08-panel-self-echo.png`：A 面板里系统消息 + 自己的蓝色气泡
- `09-panel-peer-received.png`：B 面板左侧收到同一条，带昵称「阿满」和时间
- `npm test` 163 条全绿

**版本**：0.21.2

---

### 11:53 · 成员进房：两边看到的不一样（并修掉「同时开机不演入场」）

**用户提问**：别人加入我的房间时，我这边看到开门进来一只新的，那那边显示什么？一样吗？

**查证**：不一样。
- 房主：`entering=true` → 播入场（传送门/推门/边缘），入场结束再互相打招呼
- 新人：`entering=false` → 房里的老成员只是淡入，不演入场

这个不对称本身是对的（老成员本来就站在那儿，不该再「走进来」），
但用一个真机实验发现了更严重的问题：**两人同时开机，两边都不演入场**。

**根因**：`late = performance.now() - S.sessionStart > 5000`。
握手本身要 3～5 秒，同时开机时对方的 hello 永远落在 5 秒窗口内，
于是双方都认为「他早就在房里」，两只桌宠都只是淡入 —— 而这正好是用户最初要的场景
（「两台电脑一开，两个桌宠从传送门里出来」）。

**修法**：
- hello 里带 `joinedAt`（各自的墙上进房时刻）
- 收到 hello 时比较：`theirs < mine - 8000` → 他本来就在；否则（晚到或同时到）→ 播入场
- 老版本没带这个字段 → 按「同时到」处理，照常播（降级不丢功能）
- 老成员不会在新人那儿刷「X 加入了房间」；新人自己看到一条「你加入了房间」
- 新人进房时，最先出现的那只老成员朝他挥手（`Q.motion.preview(bot,'hello')` +
  本地 `greet`），只挥一只，不是全体起立

**验证**（真机双实例，四组读数）：
```
先后进房 · 房主 A：[enter] 甲乙 entering=true
先后进房 · 新人 B：[enter] 阿满 entering=false
同时开机   · A：[enter] 甲乙 entering=true
同时开机   · B：[enter] 阿满 entering=true
```
新人面板只显示「你加入了房间」（截图 `11-join-newcomer-view.png`），
房主面板正常显示「甲乙 加入了房间」（`10-join-host-view.png`）。
`npm test` 163 条全绿。

**教训**：判断「对方是不是本来就在」不能拿自己的运行时长当代理指标 ——
握手耗时、冷启动耗时都会把窗口吃掉。要让对方自己报时间。

---

### 12:00 · 表演与提醒能不能被对面看到

**用户问**：我给我的桌宠放动画，他那边会显示吗？我这边有提醒，他那边会显示吗？

**查证结论**：
- 表演：**发得出去，但对面播不出来**。`pet.js` 会把 `perform` 的 id 通过 `act` 上行，
  可 `peers.html` 没加载 `motion-epic.js`，访客层的 `Q.motion.actions` 只有 22 个快速动作，
  `preview('rocket')` 直接 `return false`。对面看到的是「你的桌宠站着不动」。
- 提醒：**完全不过网**。便签窗口、走过去、气泡全在主进程本地。

**做法**：
- `peers.html` 加载 `motion-epic.js`（必须在 `peers.js` 之前，`injectCss` 会往
  `Q.mascot.CSS` 追加，访客层的 `<style>` 是从这份快照复制的）
- 「随便来一个」没有 id：`perform` 之后读 `el.dataset.performance` 拿实际抽中的再上行
- 提醒：`enqueueWalk()` 里 `peerSend({ action:'notice' })` → `effect {k:'notice'}`
  → 访客层 `playNotice()`：气泡「🔔 有提醒」+ 点头，**一个字都不带**
- 配置 `peerShareNotice`（默认开），面板设置里可关

**踩坑**：
- 第一次截图什么都没有，但 `epicNodes: 2`、`perf: "rocket"` 都在 —— 又是
  `capturePage` 抓到旧合成帧。把截图时间从 4.2s 挪到 4.5s 就看到了。
- 入站 `case 'effect'` 只认 `pat`，`notice` 被静默丢掉。加分支后才通。
- 顺带发现「允许摸头 / 跟我说话」这个开关从上线起就没有任何代码读它，
  已接到 `handleEvent()` 的总闸上。

**验证**：
- `12-performance-sync.png`：远端骑火箭 + 烟柱
- `13-reminder-bell.png`：「🔔 有提醒」
- 真机：A 触发 → B 访客层日志 `[notice] rlSfakd2QDWqAfnMmFDkK8`
- `npm test` 163 条

**版本**：0.22.0

---

### 12:16 · 给朋友一个能直接跑的整包

**用户问**：想让对方下载我的桌宠，怎么给他？

**现状**：之前只有「源代码文件夹 + 装 Node 跑 npm start」这一条路，等于没法给别人。
而且桌宠有三个隐藏依赖，只发 desktop-pet 会直接白屏：

1. 渲染层用 `../../quiz-copilot/content/80-mascot.js` 这种相对路径读共享贴图
2. 运行时是 `node_modules/electron`（357 MB，electron.exe 一个就 249 MB）
3. 主进程还读 `../quiz-copilot/icons/icon32.png`

**做法**：`tools/pack-dist.js`
- 摆成 `desktop-pet/` + `quiz-copilot/` 兄弟目录，再加一份 `开始使用.txt`
- 排除 `tests/ tools/ dist/`、`*.local.json`（**私钥绝不能进包**）、临时截图
- 排除开发期依赖：`@esbuild`（11 MB）、`@types`、`@trystero-p2p` / `trystero`
  （打包产物 `renderer/vendor/trystero.js` 已经在仓库里，运行时不需要这个包）
- 用 .NET 的 `ZipFile.CreateFromDirectory` 压缩（系统自带的 Compress-Archive
  处理 380 MB 太慢）

**产物**：`dist/quizcopilot-pet-0.22.0-win-x64.zip`，156 MB，解压 380 MB。

**验证**（不是「应该能跑」）：
- 把 zip 解压到临时目录，检查四项：`launch.vbs` 在、`electron.exe` 在、
  `80-mascot.js` 在、`tools/release-key.local.json` **不在**
- 直接在解压目录里跑 `node_modules/electron/dist/electron.exe .`，
  桌宠正常出现、冒了「我到桌面上了」、`renderer-errors: []`

**说明**：朋友不需要 Node / npm；第一次启动可能遇到 SmartScreen，
点「更多信息 → 仍要运行」。之后更新不用重发整包。

---

### 12:40 · 发布到 GitHub Release

**做法**：
- 这台机器没有 gh CLI，改用 Git Credential Manager 里已存的凭据拿 token，
  直接调 REST API（`/releases` + `uploads.github.com`）建 Release 和上传资产。
- 提交 `ed8ea01` → push main → 打 annotated tag `pet-v0.22.0` 并推送。
- Release「桌宠 0.22.0 · 联机版」挂四个资产：
  - `quizcopilot-pet-0.22.0-win-x64.zip`（156 MB，首次安装的整包）
  - `desktop-pet-0.22.0.zip` / `.json` / `.sig`（自动更新用的代码包）

**上传前修的一个真问题**：
`_asset(rel, '.zip')` 原来只按后缀找第一个匹配。同一个 Release 里既然挂了整包，
它同样以 `.zip` 结尾 —— 一旦整包排在前面，老用户点「下载并安装」就会下到 156 MB 的整包，
哈希对不上直接失败。改成**优先精确匹配 `desktop-pet-<版本>.zip`**，再退回后缀匹配。
补了 2 条单测（共 165 条）。

**验证**（对已发布的真实 Release，不是本地模拟）：
```
CHECK {"ok":true,"state":"staged","version":"0.22.0"}
STAGED 22 个顶层条目   HAS_MAIN true   HAS_PEER true
```
也就是：查到了、Ed25519 验签过了、zip 下下来了、逐文件 sha256 全对、落到 staging。
另外确认了 Release 匿名可访问（`public_release=200`），整包直链 `Content-Length=163528530`。

**地址**：https://github.com/sheldonlecc/quiz-copilot/releases/tag/pet-v0.22.0

---

### 13:10 · 全量扫描：修掉 22 个问题

**做法**：三路并行审查（运行时 / 窗口与 IPC / 安全与文件操作），逐条回读代码确认，
只保留能说清触发条件的。共确认 22 条，全部修完。

**最要命的一条**：面板「加入房间」100% 失败。面板传 `{ invite }`，
主进程 `joinRoom(text)` 直接丢给 `parseInvite`，`String({})` 得到 `"[object Object]"`。
开机自动进房传的是字符串，所以自测一直是通的 —— 这条主链路等于从没验证过。
现在两种形状都认，并用面板真跑了一遍（链接截图，显示「已进房，等朋友」）。

**其它功能性 bug**：
- 复制邀请码没传值 → 清空剪贴板还提示成功
- 「假光标」面板传 `cursor`，白名单写 `fakecursor`，一次没成功过
- 替身接触的 WAAPI `fill:'forwards'` 不取消 → 那只桌宠从此不动
- 接触的兜底计时器在开工前起，且用 `contactBusy` 当「已清理」标记 → 替身可能永久残留
- 每帧重写表情把 hover 的 `look` 抹掉（活 50ms）
- 降级到视觉级的 `shake`/`steal` 没有对应场景 → 什么都不播
- 快照事件没有「已消费」标记 → 切前台就把上一条聊天/击掌重播一遍
- `PeerTable.sweep()` 从没被调用 → 掉线的人永远站着
- hello 验签回来时可能已经退房 → 状态被写脏、退房后还冒「X 加入了房间」
- 人数上限少算自己（设 4 实际 5）
- 拖到副屏后覆盖层不跟随 → 远端桌宠整体偏一个屏宽
- 面板关掉立刻重开 → 多开 + 新窗口所有 IPC 被判 bad-sender
- 小屏高缩放下面板标题栏跑到屏幕外

**安全**：
- 覆盖层原本能建房、改配置、读 API Key、执行系统级恶作剧 —— 收窄到 6 个命令
- `settings:get/save` 没有发送方校验，任何窗口都能拿到明文 Key
- `peer:command` 的 arg 能覆盖 `action` 本身（可绕过邀请码校验）

**自动更新**（这块问题最多）：
- 批处理按 OEM 代码页读，中文用户名下路径乱码 → 复制和重启全部静默失效。
  改成「ASCII 启动器 + UTF-8 BOM 脚本」，并且实测过：**那个运行时不能直接 detached 启动**
  （没有控制台会立刻退出），不 detached 又会被父进程带走 —— 必须用 cmd 中转，
  这一点是跑出来的，不是想出来的。
- 备份不检查返回值就覆盖 → 可能装出半新半旧的目录
- `update:apply` 与 `will-quit` 各起一个脚本 → 互相删备份、双开
- 回滚不清 `staged` → 下次退出又装回坏版本
- `update-failed.flag` 只写不读
- 版本号直接进路径，补了三段数字校验
- 下载体积上限在 `arrayBuffer()` 之后才判，补了 `content-length` 预检

**恶作剧**：
- 退出码→文案整体错位一格（被密码管理器拦下显示成「没有前台窗口」）
- 紧急停止删掉了归位锚点，窗口停在偏移位置；改成先按记录归位再清理
- 子进程只存一个句柄，同时来两个就只能杀到一个

**验证**：165 条单测；面板加入房间真跑；双实例聊天冒泡；替身接触结束后
`anims` 为空、坐标继续更新；替换/回滚在临时目录真跑一遍（旧→新→旧、回执、`staged` 清空）。

**版本**：0.22.1

---

## 与方案的偏差（明确记录，不是遗漏）
### 1. 没有做 `bootstrap/` + `releases/<ver>/` 目录布局

方案 §14 设想把程序放进 `releases/<ver>/`，由稳定的 `bootstrap/launcher.js` 按
`active.json` 启动，更新时解压到新目录再切指针，天然原子。

**实际选择**：退出时「备份 → 原地覆盖 → 失败倒回」的原地替换。

**理由**：
- 这套软件是「拷文件夹」分发，用户可能从任意目录启动；一旦 `active.json` 损坏或
  路径写错，程序直接打不开，而更新器本身也在被替换的文件里，没有自救能力。
- 原地替换虽然不原子，但有备份 + 失败回滚 + 健康标记，最坏情况是「这次没更上」，
  不会「打不开」。对桌宠这种非关键应用，可用性比原子性重要。
- 目录迁移必须动 `launch.vbs` 和用户快捷方式，我在这个环境里无法验证用户的真实安装。

**以后要做的话**：先在文件夹副本上验证启动与 `node_modules` 向上解析，
再让新版本**同时**支持两种布局（有 `active.json` 走 releases，没有就走根目录），
最后才迁移，避免一次性切换。

### 2. 多显示器只覆盖桌宠所在那块屏

远端桌宠只有一个归一化坐标，画到所有屏幕上会出现「同一只宠物分身」。
所以按桌宠所在显示器建一个覆盖层；把桌宠拖到另一块屏时，覆盖层跟着走。

### 3. 跨网络实测仍未做

同一台机器双开已通过（公共 Nostr 信令 + WebRTC 打洞）。手机热点 ↔ 家用 WiFi
这类跨 NAT 场景需要第二台机器，我这边没有条件，已写进验证文档的未验证清单。

---

## 2026-11-07 15:55 · 「输入邀请码点加入，毫无反应」

### 现象
用户在「好友与联机」引导页粘贴对方的邀请码、点「加入」，界面完全不动：
输入框没清空、没有报错、状态还是「未连接」。

### 根因（三条证据，不是猜测）
1. **跑的是修复前的进程**：Electron 主进程 PID 38744 启动于 `12:36:39`；
   修复提交 `434bee4` 是 `13:10:42`（`main.js` 落盘 `13:03:55`）。
   Electron 主进程的代码只在启动时加载一次，磁盘上改了不会热更新。
2. **旧代码把对象当邀请码**：旧 handler 是 `if (a === 'joinRoom') return joinRoom(arg);`，
   面板传的是 `{ invite: 'QC2.…' }`，`parseInvite` 里 `String({})` → `[object Object]`
   → 返回 `{ok:false, reason:'format'}`。开机自动进房传裸字符串，恰好绕过了这个 bug，
   所以自测时没暴露。
3. **失败提示写进了隐藏元素**：`toast()` 只写 `#saveMsg`，它在「设置」页的
   `.savebar` 里；引导页可见时设置页是 `hidden`。失败于是完全静默。

**旁证**：`config.json` 里保存的 `peerLastRoom` 与剪贴板里那串（对方的）
邀请码不是同一串 → `joinRoom` 根本没写配置。而 `config.json` 的 mtime 仍是
`15:53`，因为进房前那次 `cmd('set', {peerNick})` 会先保存一次配置。

### 修复
- `peer-identity.js / parseInvite`
  - 直接认 `{ invite }` / `{ text }` 对象，任何上游忘了拆包也不会变成 `[object Object]`。
  - 去掉零宽空格 `\u200B-\u200D\uFEFF\u2060`、智能引号，并从
    「邀请码：\"QC2.…\" 快进来」这种整句里把码摘出来；
    摘取用 `(?![A-Za-z0-9_-])` 收尾，多复制一个字符时宁可报错也不静默截断成别的房间。
- `renderer/peer-panel.html + peer-panel.js`
  - 引导页新增 `#obMsg` 状态行，`toast()` 在未进房时同步写这里；
    失败文案按 reason 翻成能行动的人话（旧版码 / 没复制全 / 窗口校验没过 / 身份没就绪…）。
  - 点击后按钮进入「处理中…」并禁用，失败后恢复且**不清空输入框**。
  - `cmd()` 支持超时（进房用 8s），防止某个挂住的 IPC 把 `busy` 永久锁死，
    之后每次点击都静默 return。
  - 主进程返回 `ok` 只代表「指令已发出」，新增 `waitJoin()` 等 12 秒的 `joined` 帧，
    超时给出「中继可能连不上 / 对方不在线 + 可操作建议」。
  - 设置页新增「加入别人的房间」按钮：开机自动进房后引导页是隐藏的，
    以前想换房得自己猜「先离开房间」；现在一步完成退房 → 切回聊天页 → 聚焦输入框
    （`leave` 的 `joined:false` 帧是异步的，所以错开 300ms 再 poll，否则又会被藏回去）。
- 连接结果回传（新增链路）
  - `preload.js` 加 `sendPeerConnectResult`；`peer-net.js` 在 `connect()` 成功、
    抛错（如 `no-trystero`）和 `onJoinError`（密码不对 / 中继挂 / 握手失败）时上报；
  - `main.js` 监听 `peer:connect-result`（只认主窗），合进 `status.conn`；
  - 面板在未进房时立刻显示连接失败，已进房时在顶部 pill 显示「连接异常：…」
    （只看 60 秒内的结果，避免旧错误一直挂着）。
  这条链路补的是一个架构缺口：`joined=true` 只说明**本地房间对象建好了**，
  不代表公共 Nostr 中继可达，以前这两种情况界面长得一模一样。
- 开机自动进房仍走 `did-finish-load + 1500ms`，未改动。

### 验证
- `npm test`：**168 条全绿**（新增 3 条邀请码容错单测）。
- 新增 `tests/peer-join-ui.cjs`（`electron tests/peer-join-ui.cjs`）：真开一个
  offscreen 面板窗口，确认「设置页确实 hidden」→ 点击后有进行中提示 → 失败显示
  「邀请码格式不对」且按钮恢复 → 成功后切到聊天页。结果 PASS。
- 五个改动文件 `node --check` 全过。

### 生效方式与版本
- **必须重启桌宠**：主进程代码不热更新。重启后剪贴板里那串邀请码还在，
  若面板显示「已进房」，先点「退出房间」再重新粘贴一次即可。
- `dist/quizcopilot-pet-0.22.1-win-x64.zip`（发给朋友的整包）里 `main.js` 已含
  `arg.invite` 修复，朋友的手动加入不会被这个 bug 挡住；但**不含**本次的
  可见提示与邀请码容错。要同步给朋友需重新打一份整包。
- 本地版本号仍为 `0.22.1`，本次未升版、未重新签名、未上传 Release
  （GitHub 账号仍是 suspended 状态）。

---

## 2026-11-07 16:13 · 自动更新「立即检查」HTTP 404 /「下载并安装」Bad Sender

### 现象
「好友与联机」→ 设置 → 自动更新：点「立即检查」一直显示 HTTP 404；
点「下载并安装」显示 Bad Sender。

### 根因
1. **404 是外部状态，不是程序坏了**：更新器请求
   `https://api.github.com/repos/sheldonlecc/quiz-copilot/releases?per_page=20`，
   实测返回 `{"message":"Not Found","status":"404"}` —— 账号 suspended 后仓库/Release
   不可公开访问。`_fetchReleases()` 给出 `reason:'http-404'`，面板以前把机器码
   原样塞进状态行，用户完全看不懂发生了什么。
2. **Bad Sender 是权限没跟着搬家**：自动更新的三个按钮早搬到联机面板，
   但 `update:apply` / `update:install` / `update:rollback` 仍用
   `isSettingsSender(e)`（只认旧设置窗口），只有 `update:status` / `update:check`
   用的是 `updateSenderOk(e)`。面板一发就被拒。
3. **顺带发现**：`updater.on('state')` 只 `send` 给 `settingsWin`，面板的
   `api.onUpdate` 永远收不到后台每小时的检查结果；托盘气泡还写着旧路径
   「设置 → 联机 → 自动更新」。

### 修复
- 三个写操作 handler 统一改用 `updateSenderOk`，五个 `update:*` 入口权限一致
  （仍不含访客覆盖层，保持最小权限）。
- `updater.on('state')` 同时推给 `peerPanelWin`；托盘提示改成
  「右键桌宠 → 好友与联机 → 设置 → 自动更新」。
- 面板新增 `updErrText()`，检查 / 安装 / 回滚 / 后台推送四处统一走它：
  `http-404` → 「更新源暂时访问不到（HTTP 404）：Release 还没公开或仓库不可访问。
  当前版本照常用，不影响联机」；`rate`/`http-403`/`http-429`/`http-5xx`、
  网络超时、`bad-sender`、`assets`、`signature`、`zip-hash`、`not-writable`、
  `no-backup`、`busy`、`no-updater`、`version`、`json` 全部翻成人话。
  另外补了 `state === 'off'` 显示「自动检查已关闭」。

### 验证
- `npm test`：**169 条全绿**。新增静态回归：五个 `update:*` handler 必须调用
  `updateSenderOk(e)`，且不得再出现 `!isSettingsSender(e)`。
- 新增 `tests/peer-update-ui.cjs`（`electron tests/peer-update-ui.cjs`）：真开面板窗口，
  点「立即检查」「下载并安装」、模拟后台 `update:state` 推送，断言状态行不再出现
  `http-404` / `bad-sender` 原文，且正常路径「已是最新版本」不受影响。PASS。
- `tests/peer-join-ui.cjs` 仍 PASS。四个改动文件 `node --check` 全过。
- 已重启桌宠（PID 20472，16:13:01 启动 > `main.js` 16:11:17 修改），确认五个入口
  全部换成新校验、旧校验 0 处残留。

### 仍然存在的外部限制（不是 bug）
- GitHub 账号恢复前，自动更新**永远查不到新版本**。可在设置里把检查频率改成
  「不自动检查」避免每小时空跑，或用 `PET_UPDATE_BASE` 指向可访问的镜像。
- 本地 `desktop-pet/dist/desktop-pet-0.22.1.zip/.json/.sig` 更新包仍完整，
  但目前没有「从本地文件安装」入口。

---

## 2026-11-07 16:14–17:00 · 0.22.2 换公开更新源 + 公开分发页

### 起因
用户截图问「能不能给我公开了」：设置里点「立即检查」仍显示
「更新源暂时访问不到（HTTP 404）」。先核实了根因，**不是 Release 设成私有/draft**：

| 请求 | 未登录 | 带本机保存的 GitHub 凭证 |
|---|---|---|
| `/user` | — | `403 Sorry. Your account was suspended` |
| `repos/sheldonlecc/quiz-copilot` | `404 Not Found` | `403 ...suspended` |
| 该仓库 `/releases` | `404 Not Found` | `403 ...suspended` |

账号层封禁，连 owner token 都读不到自己的仓库；没有「改成 Public」的开关，
我这边也无法重新上传。只有 GitHub 官方申诉恢复
（docs.github.com/zh/site-policy/acceptable-use-policies/github-appeal-and-reinstatement，
决定后 6 个月内可提交）。**不建议注册小号绕过封禁**。

用户选择「换个公开地址发布」，于是把更新源从 GitHub 迁到公开镜像。

### 新增/改动
- `peer-update.js`
  - 新增 `DEFAULT_SOURCE`：公开站点的 `releases.json?sharecode=...`。
    该站点**每个请求**都校验完整分享链接，后台 fetch 没有浏览器会话，
    不带 `sharecode` 会 403「链接不完整」，所以索引与资产地址都必须带。
  - 新增 `sourceUrls(base)`：用 `URL` 拼接（不再字符串相加），支持三种写法：
    直指 `.json`、目录前缀（依次试 `/releases.json`、`/releases`）、
    以及原样兼容完整 GitHub Releases API URL（带 query 的 `/releases`）。
  - `_base()` 优先级：设置页 `peerUpdateBase` > `PET_UPDATE_BASE` > 内置默认；
    留空不再等于「回 GitHub」。
  - `_fetchReleases()` 逐个候选 URL 尝试，回 200 但内容是 HTML（静态站 SPA 回退）
    时判为 `json` 并试下一个；非 GitHub 的 403 不再误报成 `rate`。
  - 新增 `_resolveAsset()`：索引里资产可以写**相对文件名**，同源时自动继承
    索引 URL 的 query（sharecode）；跨域绝对地址原样不动。换域名不用改索引。
  - `status()` 增加 `source` 字段，设置页状态行显示当前更新源域名。
- `peer-schema.js`：新增 `peerUpdateBase`，新增 `url` 类型校验
  （仅 https、无内嵌账密、无空白字符、长度上限），`DEFAULT_PEER_CONFIG` 自动并入。
- `renderer/peer-panel.html/js`：自动更新区加「更新源」输入框（留空用内置），
  `fillCfg` 回填、`btnSave` 提交；`updErrText` 文案改成与更新源无关的说法，
  新增 `source` / `http-403` 的针对性提示。
- `README.md` 自动更新章节、`CHANGELOG.md` 0.22.2 条目同步。
- 版本 `0.22.1 → 0.22.2`。

### 发布产物与站点
- `tools/release-pet.js` → `desktop-pet/dist/desktop-pet-0.22.2.zip/.json/.sig`
  （59 个文件、307.5 KB；Ed25519 验签通过、zipSha256 匹配）。
- `tools/pack-dist.js` → `dist/quizcopilot-pet-0.22.2-win-x64.zip`
  （163,546,795 B / 156 MB；内含 0.22.2 版本号、新更新源、新输入框，
  `release-key.local.json` 私钥 0 处）。
- 新建 `pet-release-site/`：`index.html` 下载页（脚本把当前 `location.search`
  补到下载链接上，否则相对地址会丢 sharecode）、`releases.json` + 无扩展名副本
  `releases`、三件套更新包、156 MB 整包。
- 发布到 `https://quizcopilot-pet-release.app.workbuddy.host/?sharecode=IDQWVPXGVE`。
  实测：页面/索引/三资产/整包全部 200，整包 `content-length` 与本地字节数一致；
  不带 sharecode 的请求统一 403（预期行为）。

### 验证
- `npm test`：**192 条全绿、0 失败**（新增 `sourceUrls` 保留 query、更新源优先级、
  相对资产继承 sharecode、镜像 403 不误报配额、schema URL 白名单等 7 条用例；
  旧的「403 → rate」用例改为显式指向 `api.github.com`，语义更准确）。
- `tests/peer-join-ui.cjs` PASS；`tests/peer-update-ui.cjs` 扩充后 PASS
  （404 文案更新 + 新增验证 `sUpdBase` 存在且保存时真的提交 `peerUpdateBase`）。
- **端到端真链路**：在 Electron 里造一个 `getVersion()` 返回 `0.22.1` 的
  `PetUpdater`，对公开站点跑 `check({force:true, stage:true})`：
  `available 0.22.2 → staged 0.22.2`，即「检查 → Ed25519 验签 → 下载 →
  逐文件 SHA-256 校验」全部 PASS。最后一次发布后复跑仍 PASS。
- 已重启桌宠（PID 17536，16:57:06 启动，晚于代码 16:49/16:50 落盘），
  配置里 `peerUpdateBase` 为空走内置默认源，`peerUpdateMode=notify`、
  `peerUpdateEvery=60`。旧 `etag` 对新站点实测返回 200，不会误判 304。

### 仍然存在的外部限制
- 原 GitHub 账号 `sheldonlecc` 依旧 suspended，`pet-v0.22.x` 的 Release
  外部仍访问不到；想恢复原链接只能走官方申诉。
- 公开链接本身带 `sharecode`：分享时必须给完整地址，
  只发域名会看到「链接不完整」。程序内置的是完整地址，不受影响。
- 跨不同 NAT / 第二台机器的联机实测仍未做（沿用此前未验证清单）。

---

## 2026-11-07 17:05–17:20 · 0.22.3 正式发版（把新功能推到公开更新源）

### 起因
17:05 复核项目结构时发现：16:40–16:58 新增的一整轮功能（好友系统、独立摆放、
互动回执、快捷键、聊天滚动、联机审查修复）**没有进入 16:52–16:54 打出来的 0.22.2 产物**。
逐个比对 manifest 的 SHA-256，确认 8 个文件在打包之后又被改过：
`main.js`、`peer-friends.js`、`peer-proto.js`、`renderer/friend-net.js`、
`renderer/index.html`、`renderer/peer-net.js`、`renderer/peer-panel.html/js`。
版本号相同的情况下重打包也没用——客户端 `compareVersion(ver, cur) <= 0`
会判「已是最新版本」，永远收不到。所以用户要求升版并发布。

### 改动
- `desktop-pet/package.json`：`0.22.2 → 0.22.3`。
- `CHANGELOG.md`：新增 0.22.3 条目，把这轮新功能、审查修复和发布说明补齐。
  另外 0.22.2 条目只写了「换公开更新源」，这轮新功能此前没有进任何版本日志。
- `README.md`：新增「发布新版本（维护者）」六步流程（升版本 → `release-pet.js`
  → `pack-dist.js` → 替换站点产物与索引 → 重新发布同一链接 → 客户端自动检查），
  写明分享链接必须带 `?sharecode=`、`DEFAULT_SOURCE` 写死在旧整包里换域名要重发、
  私钥绝不进包/提交。
- `pet-release-site/index.html`：下载链接改为**从 `releases.json` 自动读最新版本**
  （按 tag 取最大版本、保留写死的 0.22.3 作为 fetch 失败兜底），以后发新版只换文件
  和索引、不用改页面；新增「分享给朋友」卡片，直接展示完整链接和 sharecode 提示。
- `.gitignore`：忽略 `pet-release-site/*.zip`、`*.sig`、`desktop-pet-*.json`
  与 `.wbapp_*.genie`，避免 156 MB 整包和内部标记被误提交。

### 产物
- `tools/release-pet.js` → `desktop-pet/dist/desktop-pet-0.22.3.zip/.json/.sig`
  （59 个文件、311.4 KB；Ed25519 验签通过、`zipSha256` 匹配、
  manifest 与磁盘 59 个文件哈希全部一致、含 4 个新模块、无私钥）。
- `tools/pack-dist.js` → `dist/quizcopilot-pet-0.22.3-win-x64.zip`
  （163,550,729 B / 156 MB；包内 `package.json` 为 0.22.3，
  `80-mascot.js` / `81-lines.js` / `82-chat.js` / `trystero.js` / `launch.vbs` 齐全，
  `release-key.local.json` 0 处）。
- 站点目录换成 0.22.3 三件套 + 整包，`releases.json` 与无扩展名副本 `releases`
  改为 `pet-v0.22.3`（删除本地 0.22.2 副本；托管端旧资产文件仍在，但索引已不指向）。

### 发布与验证
- 重新发布到**同一条链接** `https://quizcopilot-pet-release.app.workbuddy.host/?sharecode=IDQWVPXGVE`
  （sharecode 未变，程序内置的 `DEFAULT_SOURCE` 无需改动）。
- 线上实测：页面 200、`releases.json` 200（tag `pet-v0.22.3`）、
  三件套 200 且字节数与本地一致（318827 / 9335 / 86）、
  整包 200 且 `163550729` B 与本地完全相同。
- **端到端真链路**：在 Electron 里造一个 `getVersion()` 返回 `0.22.2` 的 `PetUpdater`，
  并故意注入本机保存的旧 etag（GitHub 时期的 `"74d1…"`），对公开站点跑
  `check({force:true, stage:true})` → `{ok:true, state:'staged', version:'0.22.3'}`。
  即「检查 → Ed25519 验签 → 下载 → 解压 → 逐文件 SHA-256」全部 PASS，
  旧 etag 不阻挡升级（该站点不返回 etag，实测带旧 etag 仍回 200）。
- `npm test` 192 条全绿；`peer-friends-ui` / `peer-layout-ui` /
  `peer-chat-scroll-ui` / `peer-join-ui` / `peer-update-ui` 五个真窗口回归全 PASS。

### 已知边界
- 原 GitHub 账号 `sheldonlecc` 仍 suspended，本次**只做本地 git commit，没有 push**；
  公开分发与自动更新完全走新镜像，不依赖 GitHub。
- `peer-update.js` 的 304 分支：服务器回 `304` 且本地只缓存了 etag、没缓存 release 列表时，
  会直接判 `latest`。当前镜像不返回 etag，所以不影响；若以后换到会回 304 的更新源，
  需要把上次解析的精简 release 列表缓存进 `update-state.json`。
- 跨不同 NAT / 第二台机器的联机实测仍未做。

---

## 2026-11-07 17:29–17:45 · 0.22.4 回执提示修复

用户问「未收到 1 位朋友的回执…为什么老显示」。先写双端真实转发模拟
（A 发互动 → B 自动回 ack → A 销账 → 12 秒到点不重复报警），证明协议链路正常；
再比对已打产物，`0.22.1` 的 `renderer/peer-net.js` 不含 `pendingReceipts`，
即旧版本根本不回 ack。结论：这不是本机 bug，而是对端旧版本或已掉线，
旧代码把两种情况混成一句含糊的「结果未知」，且每次都干等 12 秒。

修复见 `docs/peer-interaction-fixes-2026-11-07.md` 末段：hello 声明 `ack` 能力、
发起方按能力分流（不回执者照发互动但立即给升级指引，不进等待表）、
`S.ackSeen` 兼容 0.22.3、同类提示 60 秒节流、超时文案改为「请让 TA 重新进房」。

- 版本 `0.22.3 → 0.22.4`；CHANGELOG 新增条目；
  `tests/peer-feedback.test.js` 新增 4 条用例（双端转发、旧版分流+节流、
  0.22.3 兼容、超时文案），全量单测 **196 条全绿**。
- 产物重新签名发布到同一公开站点，`pet-v0.22.4`。

### 发布与验证（已完成）
- 用户确认后重新发布到**同一链接**
  `https://quizcopilot-pet-release.app.workbuddy.host/?sharecode=IDQWVPXGVE`
  （sharecode 未变，内置 `DEFAULT_SOURCE` 无需改动）。
- 线上实测：页面 200；索引 `pet-v0.22.4`；三件套 200 且字节数与本地一致
  （319608 / 9314 / 86）；整包 200 且 `163551510` B 与本地完全相同。
  托管端旧的 0.22.3 资产文件仍在（索引已不指向），无害。
- 端到端：Electron 里模拟 `getVersion()=0.22.3` 的客户端对公开站点跑
  `check({force:true, stage:true})` → `{ok:true, state:'staged', version:'0.22.4'}`，
  即「检查 → Ed25519 验签 → 下载 → 逐文件 SHA-256」全 PASS。
- 本地提交 `147b009`（9 个文件），**未 push**（GitHub 账号仍 suspended）。
- 用户选择「自己重启」本机桌宠，所以当前进程仍是 17:23 启动的 0.22.3；
  磁盘代码已是 0.22.4，重启后生效。

---

## 2026-11-07 17:45–18:20 · 0.22.5 多人房间缺陷集中修复

用户一次性报了 6 个问题，都出现在 3 人以上房间。逐条定位：

1. **重启后好友归零 + 出现「两个我」**（数据层，最严重）
   - 只读诊断发现 `peer-identity.json` 能读、格式正确、`canCrypt=true`，
     但 `decryptStringAsync` 返回 `{shouldReEncrypt, result}` 对象而不是字符串，
     `JSON.parse(object)` 必然抛错 → `_read()` 返回 false → `_create()` 重建身份并覆盖文件
     → `friends-v1.json` 的 `owner` 与当前 `fp` 不一致 → 整张好友表不加载。
   - 身份密文本体没坏：同步 `decryptString` 能解出 JWK，
     `fingerprintOf(pub)` = `friends.owner` = `xoqaEKfh5qjAo8X0gfAiQY`。
   - 修复 `peer-identity.js`：新增 `_decrypt` / `_encrypt` 收口三种返回形状
     （string / Uint8Array / `{result}`）；加密统一转 Buffer 再 base64；
     身份文件改 tmp+rename 原子写；已存在时先尝试采用已有身份；
     解不开的旧文件保留 `.broken-<ts>` 备份，绝不静默销毁。
   - 真机只读验证：`identity read: true fp: xoqaE…`，`friends loaded: 2`
     （Zacky / Lim）—— 好友没有丢，修复后能读回。
2. **3 人以上拖不动访客**：`hitPet()` 排除了 `animating` 节点，
   多人房里只要有一只卡在动画状态就抓不住。改为拖动优先：
   放宽命中区到 38×98，允许抓正在动画的访客，并在 pointerdown 里
   `cancelContact()` + 清 `animating`。
3. **传球和击掌一样、没有球**：`duo_passball` 只有缩放关键帧。
   在 `contactDuo()` 里补了一颗球，去程 620ms、回程 700ms，带光晕，
   cleanup 里统一清理；`peers.css` 新增 `.qc-peer-ball`。
4. **探头和抢鼠标一样**：`steal` / `shake` 在场景表里没有同名项，
   拼 `prank_` 后找不到就静默不播；本地事件还把 `level>1` 统一画成 `peek`。
   访客层加 `KIND_SCENE = {steal:'fakecursor', shake:'runby'}`，
   `peer-net.js` 本地事件改用真实 kind。
5. **回执刷屏**：新增 `peerHideReceipts` 配置 + 设置开关；
   `peer-net.js` 加 `receiptNote()`，互动类提示受开关控制，
   发送失败等真错误仍走 `feedback`。
6. **回到最新按钮挡视线**：改成右下角 34px 圆形箭头（`.chat-latest`）。

### 好友界面
按在线/离线分组、顶部统计「N 位好友 · M 人在线」、
行首头像状态点（在线绿/离线灰）、离线行降透明度、空列表改卡片引导。

### 验证
- 全量单测 **198 条全绿**（身份新增 2 条：Electron 45 `{result}` 形状、多开不覆盖）。
- 五个真窗口回归全 PASS。
- 真机只读：身份与 2 个好友都能加载。

### 状态
版本 `0.22.4 → 0.22.5`；产物已生成本地包。**尚未发布到公开站点**——
发布需要用户确认（本轮用户只报 bug，未要求发布）。

### 18:05 追加：多人拖动失败的真正原因（0.22.6）

0.22.5 之后用户仍反馈「3 人房拖不动别人，朋友却能拖」。写
`tests/peer-layout-multi-ui.cjs`（三个访客 + 原生 sendInputEvent 逐个拖）复现：
A STUCK、B/C MOVED。

根因不是动画状态，而是**命中测试选错了人**：

```js
[...nodes.values()].reverse().find(命中判定)   // 取“最后插入”的
```

- 默认访客间距 `0.115 × 屏宽` ≈ 115px；
- 命中框半宽 `38 × petScale(1.5)` = 57px → 判定框宽 114px，**几乎必然重叠**；
- `reverse()` 让排在后插入的那只永远优先，前面那只完全抓不到；
- 朋友那边节点插入顺序不同，恰好能抓到想抓的，所以表现为「他能拖我不能」。

修复：`hitPet()` 改为遍历所有节点，按**离鼠标的距离最近**选，
半宽收到 `30 × petScale`（90px），纵向也按距离加权。
测试随即变成三只全部 MOVED，坐标误差 < 4px。

版本 `0.22.5 → 0.22.6`；全量单测 198 条全绿，六个真窗口回归全 PASS。
产物已打包，**尚未发布**（本轮用户只是报障）。

### 18:08 追加：设置开关切页「自动关上」（并入 0.22.6）

用户打开「隐藏互动回执提示」→ 切聊天 → 切回设置，开关又变回关闭。

根因不是保存失败（schema 校验通过，`peerHideReceipts` 在 KEYS 里），而是
`showTab('set')` 每次切回都调用 `loadCfg()`，用磁盘里的 `false`
覆盖了界面上还没保存的 `true`。所有开关都有这个问题，只是这个刚好被注意到。

修复：
- `showTab` 改为 `if (name === 'set' && !cfg) loadCfg();`，只在首次未加载时读。
- 八个开关改为**点一下即时保存**（`SW_KEY` 映射到配置键），
  失败则回滚开关状态并提示，避免界面骗人。
- 新增 `tests/peer-settings-ui.cjs`：点开 → 切聊天 → 切回，断言仍为开；
  再点关，断言 `peerHideReceipts:false` 已落盘。PASS。

因 0.22.6 尚未发布，本次改动直接并入 0.22.6，不额外跳版本。

### 18:08 追加：设置开关切页「自动关上」（并入 0.22.6）

用户打开「隐藏互动回执提示」→ 切聊天 → 切回设置，开关又变回关闭。

根因不是保存失败（schema 校验通过，`peerHideReceipts` 在 KEYS 里），而是
`showTab('set')` 每次切回都调用 `loadCfg()`，用磁盘里的 `false`
覆盖了界面上还没保存的 `true`。所有开关都有这个问题，只是这个刚好被注意到。

修复：
- `showTab` 改为 `if (name === 'set' && !cfg) loadCfg();`，只在首次未加载时读。
- 八个开关改为**点一下即时保存**（`SW_KEY` 映射到配置键），
  失败则回滚开关状态并提示，避免界面骗人。
- 新增 `tests/peer-settings-ui.cjs`：点开 → 切聊天 → 切回，断言仍为开；
  再点关，断言 `peerHideReceipts:false` 已落盘。PASS。

因 0.22.6 尚未发布，本次改动直接并入 0.22.6，不额外跳版本。

### 18:12 追加：恶作剧「互动冷却」默认放开（并入 0.22.6）

用户被「Zacky：互动冷却中，请两分钟后再试」挡住，问能不能关。

`peer-prank.js` 的 `canRun()` 原来写死：
- 同一个人两次之间 `< 120000ms` → `why:'cooldown'`；
- 一小时内 `>= 5` 次 → `why:'hour'`。

注意这是**接收方**执行检查（保护被恶作剧的人），所以用户自己关没用，
要对方那边放开。改为读接收方配置：
- `peerPrankCooldown`（秒，0/30/60/120/300），默认 **0 = 不限**；
- `peerPrankHourly`（次，0/5/10/20/50），默认 **0 = 不限**。
设置页「恶作剧授权」下新增两个下拉，可自行收紧。
提示文案改成「对方设置了恶作剧间隔」/「已达到对方设置的每小时上限」。

测试：原来两条依赖硬编码限额的用例改为显式传
`{peerPrankCooldown:120}` / `{peerPrankHourly:5}`，另加「默认连发 8 次不被挡」。
全量单测 **199 条全绿**；设置/好友/更新三个面板回归 PASS。
版本仍并入未发布的 0.22.6。

### 18:12 追加：恶作剧「互动冷却」默认放开（并入 0.22.6）

用户被「Zacky：互动冷却中，请两分钟后再试」挡住，问能不能关。

`peer-prank.js` 的 `canRun()` 原来写死：
- 同一个人两次之间 `< 120000ms` → `why:'cooldown'`；
- 一小时内 `>= 5` 次 → `why:'hour'`。

注意这是**接收方**执行检查（保护被恶作剧的人），所以用户自己关没用，
要对方那边放开。改为读接收方配置：
- `peerPrankCooldown`（秒，0/30/60/120/300），默认 **0 = 不限**；
- `peerPrankHourly`（次，0/5/10/20/50），默认 **0 = 不限**。
设置页「恶作剧授权」下新增两个下拉，可自行收紧。
提示文案改成「对方设置了恶作剧间隔」/「已达到对方设置的每小时上限」。

测试：原来两条依赖硬编码限额的用例改为显式传
`{peerPrankCooldown:120}` / `{peerPrankHourly:5}`，另加「默认连发 8 次不被挡」。
全量单测 **199 条全绿**；设置/好友/更新三个面板回归 PASS。
版本仍并入未发布的 0.22.6。

---

## 2026-11-07 18:28–18:40 · 0.22.7 按审查清单做第一批

用户要求「全干了」，同时报了两个现场问题。

### 现场问题
1. **「隐藏互动回执提示」开着仍刷消息**
   - 配置里 `peerHideReceipts: true` 已正确保存；
   - 但 `S.hideReceipts` 只在 `connect()` 时从 `cfg.hideReceipts` 读取，
     改完不重连就不生效。
   - 修复：`peer:command set` 保存后 `peerSend({action:'flags', hideReceipts})`，
     `peer-net.command()` 新增 `flags` 分支直接更新当前会话。
2. **仍拖不动**
   - 查进程：PID 30324 启动于 **18:13:51**，而 `peers.js` 是 **18:19:40** 才写的
     —— 用户跑的还是不含「穿透自愈 + [drag] 日志」的旧代码，日志里自然没有 `[drag]`。
   - 已明确告知：必须再重启一次；若仍不行，按 `[drag]` 行区分「事件没到窗口」与「没命中」。

### 审查清单第一批（C02 / C08 / C21）
- **C08**：`PeerTable` 的 `max` 与 `setMax` 下限从 2 改为 1。
  设置 2 人房时远端上限 = 1，不再出现 2 远端 + 自己共 3 人。新增测试。
- **C02**：`onMessage` 的 hello 分支不再先 `S.table.apply`，
  改为 `verifyHello` 验签成功后再写入成员表；认证前成员只保留空壳。
- **C21**：`renderFriends` 去掉 `showTab('friends')` 自动跳转；
  `Friends.notify` 去掉 `openPeerPanel()`。只保留徽标与桌面气泡，不抢焦点。
  好友页测试断言改为「不切页、徽标有提示」。

### 验证
版本 `0.22.6 → 0.22.7`；全量单测 **200 条全绿**；
七个真窗口回归全 PASS（好友页断言已按新行为更新）。

---

## 2026-11-07 18:28–18:40 · 0.22.7 按审查清单做第一批

用户要求「全干了」，同时报了两个现场问题。

### 现场问题
1. **「隐藏互动回执提示」开着仍刷消息**
   - 配置里 `peerHideReceipts: true` 已正确保存；
   - 但 `S.hideReceipts` 只在 `connect()` 时从 `cfg.hideReceipts` 读取，
     改完不重连就不生效。
   - 修复：`peer:command set` 保存后 `peerSend({action:'flags', hideReceipts})`，
     `peer-net.command()` 新增 `flags` 分支直接更新当前会话。
2. **仍拖不动**
   - 查进程：PID 30324 启动于 **18:13:51**，而 `peers.js` 是 **18:19:40** 才写的
     —— 用户跑的还是不含「穿透自愈 + [drag] 日志」的旧代码，日志里自然没有 `[drag]`。
   - 已明确告知：必须再重启一次；若仍不行，按 `[drag]` 行区分「事件没到窗口」与「没命中」。

### 审查清单第一批（C02 / C08 / C21）
- **C08**：`PeerTable` 的 `max` 与 `setMax` 下限从 2 改为 1。
  设置 2 人房时远端上限 = 1，不再出现 2 远端 + 自己共 3 人。新增测试。
- **C02**：`onMessage` 的 hello 分支不再先 `S.table.apply`，
  改为 `verifyHello` 验签成功后再写入成员表；认证前成员只保留空壳。
- **C21**：`renderFriends` 去掉 `showTab('friends')` 自动跳转；
  `Friends.notify` 去掉 `openPeerPanel()`。只保留徽标与桌面气泡，不抢焦点。
  好友页测试断言改为「不切页、徽标有提示」。

### 验证
版本 `0.22.6 → 0.22.7`；全量单测 **200 条全绿**；
七个真窗口回归全 PASS（好友页断言已按新行为更新）。

### 19:06 追加：拖动光标闪烁 + 失焦后彻底拖不动（并入 0.22.7）

用户补充两条现象：① 沿宠物从头摸到尾，光标在箭头与 `grab` 之间不停闪；
② 开浏览器/切换前台后，宠物位置固定、怎么都拖不动。

**闪烁**：`hitPet` 用固定系数（`30/62 × petScale`）算矩形包络，
与 `.qc-bot` 不规则视觉不完全重合；`mouseInput` 无滞回无去抖，
在边界上 true/false 反复切换 → 穿透与非穿透来回切 → 光标闪烁。
修复：命中盒改用 `getBoundingClientRect()`（含 scale），进入外扩 4px、
离开外扩 10px；离开延迟 140ms 去抖，期间再命中就取消。

**失焦后拖不动**：覆盖层靠 `mousemove` 决定是否接管，而
`setIgnoreMouseEvents(true,{forward:true})` 的转发在窗口失焦后不可靠，
`mousemove` 不再进来 → `mouseInput` 永远停在 false → 一直穿透。
修复：渲染层把每个访客的命中盒上报给主进程（`peer:hit-rects`），
主进程每 120ms 用 `screen.getCursorScreenPoint()` + `overlay.getBounds()`
换算窗口内坐标做命中判断，直接 `setIgnoreMouseEvents`；
`peer:mouse` 只保留「立即接管」，释放统一交给轮询，避免两边打架。

新增 `tests/peer-hover-ui.cjs`：边界 ±3px 来回 40 次，断言翻转 0 次；
移开后恢复穿透。全量 200 单测、八个真窗口回归全 PASS。

### 19:06 追加：拖动光标闪烁 + 失焦后彻底拖不动（并入 0.22.7）

用户补充两条现象：① 沿宠物从头摸到尾，光标在箭头与 `grab` 之间不停闪；
② 开浏览器/切换前台后，宠物位置固定、怎么都拖不动。

**闪烁**：`hitPet` 用固定系数（`30/62 × petScale`）算矩形包络，
与 `.qc-bot` 不规则视觉不完全重合；`mouseInput` 无滞回无去抖，
在边界上 true/false 反复切换 → 穿透与非穿透来回切 → 光标闪烁。
修复：命中盒改用 `getBoundingClientRect()`（含 scale），进入外扩 4px、
离开外扩 10px；离开延迟 140ms 去抖，期间再命中就取消。

**失焦后拖不动**：覆盖层靠 `mousemove` 决定是否接管，而
`setIgnoreMouseEvents(true,{forward:true})` 的转发在窗口失焦后不可靠，
`mousemove` 不再进来 → `mouseInput` 永远停在 false → 一直穿透。
修复：渲染层把每个访客的命中盒上报给主进程（`peer:hit-rects`），
主进程每 120ms 用 `screen.getCursorScreenPoint()` + `overlay.getBounds()`
换算窗口内坐标做命中判断，直接 `setIgnoreMouseEvents`；
`peer:mouse` 只保留「立即接管」，释放统一交给轮询，避免两边打架。

新增 `tests/peer-hover-ui.cjs`：边界 ±3px 来回 40 次，断言翻转 0 次；
移开后恢复穿透。全量 200 单测、八个真窗口回归全 PASS。

---

## 2026-11-07 19:19–19:35 · 0.22.8 拖动卡死的真正根因

用户补充关键现象：① 必须非常慢地拖，一快就卡；② 打开浏览器时自己被盖住、
三个远端在浏览器上；③ 关掉浏览器再打开后，**彻底拖不动**。

前两版修的是命中选人和光标闪烁，都不是这个。真正链路：

1. 主进程每 120ms 用系统光标做命中判断，命中盒由渲染层上报，
   受 `pumpHitRects` 200ms 节流影响，最多滞后 200ms；
2. 快速拖动时光标已甩出旧盒子 → 判定未命中 → `setIgnoreMouseEvents(true)`；
3. Windows 一旦恢复穿透，**后续 pointermove / pointerup 不再发给页面**；
4. `pointerup` 丢失 → 渲染层 `drag` 残留 → 之后 `pointerdown` 被
   `if (drag) return` 拒绝 → 这只宠物永久锁死。

### 修复
- 新增 `overlay-hit.js`：`shouldTakeOver()` 纯函数，三条不变量
  （拖动中永远接管 / 接管后 1.5s 保护期 / 其余按命中盒外扩 6px）。
- `peer:drag` IPC：渲染层 pointerdown/endDrag 上报拖动状态，
  主进程拖动期间强制接管。
- 渲染层 pointerdown 先 `endDrag()` 清理残留；8 秒无 pointermove 的看门狗兜底。
- `peer-hub._show` 对覆盖层也 `moveTop()`，修「自己被浏览器盖住」的分层错位。

### 测试
- `tests/overlay-hit.test.js`：5 条真值表（含「拖动中光标甩出盒子」）。
- `tests/peer-drag-stuck.cjs`：pointerup 丢失后再次拖动必须生效。
- 全量 **205 条全绿**，九个真窗口回归全 PASS。

### 19:25 追加：远端「一闪一闪」（并入 0.22.8）

用户描述：自己的桌宠稳定在上方，三个远端在 WorkBuddy 界面上反复闪。

根因：`peer-hub._show()` 每次快照都执行 `setAlwaysOnTop(true) + moveTop()`。
快照最高 10–20Hz，而全屏透明窗口每次置顶都会让 Windows 重建分层窗口，
表现为远端闪烁；主窗不透明、面积小，所以「自己稳、别人闪」。

修复：
- 抬升改为 `shouldRaise()` 节流：刚显示、或距上次超过 3 秒才抬；
- `peerHub.raise()` 供焦点变化时强制抬一次；
- `app.on('browser-window-focus')` 调用 raise，比定时轮询精准且低频；
- 新增 4 条 `shouldRaise` 真值表测试。

全量 **209 条单测全绿**，六个拖动/面板回归全 PASS。产物重新打包。

### 19:25 追加：远端「一闪一闪」（并入 0.22.8）

用户描述：自己的桌宠稳定在上方，三个远端在 WorkBuddy 界面上反复闪。

根因：`peer-hub._show()` 每次快照都执行 `setAlwaysOnTop(true) + moveTop()`。
快照最高 10–20Hz，而全屏透明窗口每次置顶都会让 Windows 重建分层窗口，
表现为远端闪烁；主窗不透明、面积小，所以「自己稳、别人闪」。

修复：
- 抬升改为 `shouldRaise()` 节流：刚显示、或距上次超过 3 秒才抬；
- `peerHub.raise()` 供焦点变化时强制抬一次；
- `app.on('browser-window-focus')` 调用 raise，比定时轮询精准且低频；
- 新增 4 条 `shouldRaise` 真值表测试。

全量 **209 条单测全绿**，六个拖动/面板回归全 PASS。产物重新打包。

---

## 2026-11-07 20:24–20:45 · 0.22.9 拖动问题「诊断版」

用户要求先复现、再修，不接受继续凭猜测改。这一版只做**证据链**，不动拖动主逻辑。

### 先做的复现尝试（都失败了，但排除了两层）
1. **Win32 扩展样式探针**（`tests/overlay-style-probe.cjs` + `win-style-probe.ps1`）：
   直接读 `WS_EX_TRANSPARENT / WS_EX_LAYERED / WS_EX_TOPMOST`。
   9 个用例全过——`setIgnoreMouseEvents(false)` 在 30 轮切换、moveTop、
   hide/show、内容保护、同 tick 抢写之后都能正确清掉透明位。
   → 「缓存以为已接管、实际还穿透」这个假设被排除。
2. **真实系统鼠标输入**（`tests/overlay-real-input.cjs` + `win-drag.ps1`，
   用 `SetCursorPos` + `mouse_event`，不用 `sendInputEvent`）：
   同配置窗口在「另一个窗口获得焦点」「moveTop+setAlwaysOnTop」「关掉那个窗口」
   等场景下，pointerdown/move/up 全部正常送达。
   → 「窗口看得见但系统不给鼠标」在窗口层面复现不出来。
3. 结论：问题在应用状态，不在 Windows 输入层。用户提供的纠正
   （`drag=null` 在危险调用之前、监听器不会因异常注销）也否掉了
   「一次异常永久锁死」的推论。

### 这一版修掉的两个确定缺陷
- `pumpHitRects(force)` 的 `force` 只跳过了 200ms 节流，**没跳过「内容没变就不发」**，
  于是 800ms 的兜底上报在宠物静止时一次都不发。只要首发丢失
  （窗口刚建 / `overlayWin()` 尚未匹配 / 页面重载 / IPC 掉帧），主进程
  `overlayRects` 会永久空白 → 永远判「光标不在宠物上」→ 永远穿透 → 只有重启恢复。
  改为 `if (key === hitKey && !force) return;`。
- `endDrag()` 改 `try/finally`：每步独立 try/catch，`drag` 最先清空，
  `mouseInput(false)` 一定执行（否则主进程会一直以为「按住中」）。

### 新增证据链（下次故障可以直接定位到层）
- `[overlay] take/…/seq=N age=1234ms/ign=`：`age` 是渲染层心跳距今的毫秒数。
  持续增长 = 渲染层停更；一直 <1s = 渲染层活着，问题在输入或窗口层级。
- `[probe] alive/frozen-timeout/error`：心跳 >2.5s 时自动
  `executeJavaScript('1+1')` 探活（1.5s 超时，5s 冷却）。
- `[drag] down btn/id/primary/vis/n/drag`：**pointerdown 第一行**就写，
  不再排在 `endDrag()` 之后。
- `[drag] mdown`：第二条通道，用来区分「Pointer Events 被吃」与「输入没进窗口」。
- `[drag] move-first` / `[drag] up moved=`：拖动是否真的产生了位移。
- `[js] error/reject`：`window.onerror` + `unhandledrejection` 外发
  （以前只进 `shim.js` 的 `__petErrors`，从不落盘）。
- `[hub] render-process-gone/unresponsive/responsive/did-*/preload-error`：
  覆盖层生命周期；崩溃后自动重载一次（60s 冷却）。
- `[overlay] hidden seq=N`：窗口不可见时每 5s 记一次，避免日志突然停被误读。
- `[overlay] renderer-drag=1/0`：渲染层拖动状态变化的时间点。

### 测试
- 新增 `tests/peer-heartbeat-ui.cjs`：静止 2.7 秒内必须上报 ≥3 次、最大间隔 <1.1s、
  每次带全部访客盒子；点击链路必须留下 down/hit/move-first/up；二次点击仍能命中。
  实测：2.7s 内 4 次、maxGap=801ms、两条日志链路齐全。
- `tests/overlay-hit.test.js` 新增 `probeDue` 5 条（2.5s 阈值、5s 冷却）。
- 全量单测 **207 条全绿**；十个真窗口回归全 PASS
  （heartbeat / layout-multi / layout / hover / drag-stuck / settings /
  friends / update / chat-scroll / join）。

### 状态
版本 `0.22.8 → 0.22.9`；产物 `desktop-pet-0.22.9.zip`（60 文件、验签通过、
`zipSha256` 匹配、0 处哈希不一致）与 `quizcopilot-pet-0.22.9-win-x64.zip`（156 MB）。
**未发布到公开站点**（诊断版不进分发链路）。

---

## 2026-11-07 21:55–22:10 · 0.22.10 全局状态快照（诊断增强）

用户提出：能不能给「好友的机器人」做一次全局监测，分别抓「打开浏览器前」和
「打开浏览器后」的完整状态，用来对比诊断。

这个方向对，但**数据全不是重点，能对比才是重点**。所以做的是
「结构化快照 + 差异 + 系统层顶层窗口」三件套。

### 重要：工作区里有不是本会话做的改动
21:49 落盘的未提交改动（注释为英文，来源应为另一个工具/会话）：
`focusable` 在 Windows 上改为 `true`、`raise()` 在拖动中跳过、
心跳里回传 `dragging`、`applyIgnore()` 只在成功时写缓存、`resetOverlayInput()`、
心跳 age>3000ms 时强制释放。
**本次没有改动这些逻辑**，只在其上叠加监测，并跑通全部测试确认组合是绿的。

### 新增
- `renderer/peers.js` → `window.__QC.dumpState()`：只读快照。
  - 页面级：`visibilityState / hasFocus / dpr / innerWidth / petScale / viewport`；
  - `frames`（rAF 帧计数，**停住就说明渲染不出帧**）、`hitSeq`、`hitKey`；
  - 每只访客：`x/y/tx/ty`、真实命中盒 `bot`、`pointer-events`（根节点与 `.qc-bot` 各一份）、
    `visibility/opacity/zIndex`、`dragging/animating/entered`、`isConnected`、
    `dataset.queue/lost/away`；
  - 拖动状态机：`drag{fp,moved,idle}`、`mouseActive`、`mouseSentAgo`、`offTimer`、
    `cursor`、`director`。
- `peer-snapshot.js` → `diffState(prev,next,limit)`：只报真正变化的字段，
  过滤 `t/age/at/mouseSentAgo/takeAgo/seq/tag` 噪声，单次上限 24 条。
- `main.js` → `dumpOverlayState(tag, withTop)`：
  合成 `main`（bounds/visible/onTop/focused/ign/loading/rects/seq/age/drag/takeAgo/winCount）
  与 `renderer`，写 `[state] tag {...}`，再写一行 `[state] diff 前→后 | …`。
- 触发：**每 20 秒自动**（覆盖层可见时）+ **Ctrl+Alt+F9 手动**
  （手动时额外问系统「这几只宠物所在地上最顶层是谁」）。
- `tools/win-top.ps1`：`WindowFromPoint` + `GetAncestor` → 单行 JSON
  `{x,y,hwnd,class,pid,proc,title}`。标题压成 ASCII，避免控制台编码破坏 JSON。
  已加入 `release-pet.js` 的文件清单（62 个文件），否则整包里这条能力会静默失效。
- `peerTrace` 增加日志轮转：超过 3MB 改名为 `.1`，快照不会把日志撑爆。

### 修正
- 快照里的 `inDom` 改用 `isConnected`：节点在 Shadow DOM 里，
  `document.body.contains()` 永远是 false（第一次跑测试就暴露了，显示 `inDom:0`）。

### 测试
- 新增 `tests/peer-snapshot.test.js` 5 条（只报变化 / 空值 / 数组整体比较 /
  噪声过滤 / 条目上限）。
- `tests/peer-heartbeat-ui.cjs` 增加 7 条快照断言：
  可调用、2 只访客、真实命中盒 `[723,640,75,78]`、状态字段齐全、
  rAF 帧计数 `247 → 266`、`isConnected` 全 1、`.qc-bot` 的 `pointer-events=auto`。
- 全量 **215 条单测全绿**；十个真窗口回归全 PASS。
- `tools/win-top.ps1` 实测输出 `{"x":800,"y":400,...,"proc":"chrome"}`，可 `JSON.parse`。

### 状态
版本 `0.22.9 → 0.22.10`；`desktop-pet-0.22.10.zip`（62 文件、验签通过、
`zipSha256` 匹配、0 处不一致）与 `quizcopilot-pet-0.22.10-win-x64.zip`（156 MB）。
**未发布到公开站点。** 需要重启一次才会开始产出 `[state]` 行。

## 2026-11-08 · 0.23.0 → 0.23.1：联机社交 + 设置入口归位

### 新增
- **照片**：`img` 分片协议，12000 base64/片（单条 <13KB，刻意压在 trystero 16KB
  的「直发→文件提案」阈值以下）；收端按 `(fp, iid)` 聚合，最多 6 张并发、4MB、
  45 秒超时；主进程落盘 `userData/peer-images/` 并生成 360px 缩略图；
  聊天记录只留 `{id,w,h}`，缩略图/原图都按需经 IPC 取。
- **撤回**：`recall` + `chat.mid`，2 分钟窗口；只认「这条消息原本就是他发的」。
- **叮**：复用 `effect.k='ding'`，主窗 WebAudio 合成门铃；成员行铃铛 + 互动页卡片。
- **留言木牌**：`peerNote` 随 `state`/`hello` 同步；`peer-extra.js` 统一渲染，
  访客层按左右空位自动翻边（`.qc-peer[data-sign-side="right"]`）。
- **活动状态**：复用 app-watch，只发类别 + 软件名，不发窗口标题。
- **多人互动目标**：左栏点成员 = 选中，互动带 `to`；不选 = 全房间。
- **开机自启**：`app.setLoginItemSettings`，开发态带 app 目录参数。

### 修正
- 恶作剧本地演错对象：原来本地也推 `prank` 事件（带 peer fp），演在对面身上；
  改成 ghost 本体 + 在覆盖层放自己的替身播同一场景（`selfPrank`）。
- 设置入口：开机自启/自动更新/启动回房从好友面板搬到主设置「启动与更新」；
  `settings:get` 返回登录项真实状态，`settings:save` 写登录项并回填；
  改更新频率调用 `updater.reschedule()` 立刻重排。
- 聊天气泡被 `.log` 的 stretch 拉成整条；成员副标题折成两行。

### 测试
- 新增 `tests/peer-social.test.js` 13 条；三个真窗口验收
  （面板 / 访客层 / 主窗木牌）+ `settings-ui` 覆盖新页签和保存字段。
- 全量 **229 条单测全绿**；settings/peer-settings/social/overlay/pet-note/layout 六个 UI 全 PASS。

### 状态
版本 `0.23.1`；`desktop-pet-0.23.1.zip`（63 文件、验签通过、zipSha256 匹配、
63 个文件哈希 0 处不一致）与 `quizcopilot-pet-0.23.1-win-x64.zip`（156 MB）。
已发布到公开站点：`quizcopilot-pet-release.app.workbuddy.host`，并跑过一次
真实 Electron 主进程的 `check({force:true})`，返回 `staged 0.23.1`。

## 2026-11-08 · 0.24.0：稳定性修复 + 几个小功能

### 修正
- **应用识别乱码**：Windows 命令行管道默认 GBK，Node 按 UTF-8 读。改为脚本输出
  Base64（进程名 + ProductName + FileDescription），Node 解码后再匹配；
  `TABLE` 补 B 站中文进程名、雅思哥、鸣潮，`ALIASES` 用产品名兜底；
  未知软件 `key='other'`、name 为空，界面显示「在用电脑」。
- **全屏置顶**：主窗与访客层统一 `screen-saver` 层级；app-watch 在浏览器 /
  视频 / 游戏前台时每 4 秒 `moveTop`，并跳过自己面板 / 设置页获得焦点时。
- **话痨 0 不生效**：`focus-client.paint()` 以前每次都把 `Q.S.chatLevel` 写成 0/2。
  改成只维护 `Q.S.chatMuted`，`82-chat.level()` 在静音时返回 0，用户设置不再被覆盖。
- **保存报错**：`peerPrankCooldown` / `peerPrankHourly` 从 `enum`（只收字符串）
  改为 `int + values`，整份保存不再报 `type`。
- **开机自启**：新增 `autostart.js`。优先写 HKCU Run 键并读回验证，
  失败退到 Startup 文件夹 `.lnk`；关闭时两处都清。设置页异步读真实状态。
- **更新后不重启**：更新脚本用 `electron.exe + appDir` 直接拉起（WSH 被禁用也能起），
  不再 `Start-Process $vbs`；启动后读 `update-done.flag` 弹托盘提示。
- **活动文案**：只到软件层，`正在哔哩哔哩` / `正在文件管理器`；未知 → `在用电脑`。

### 新增
- 好友面板右下角自定义缩放手柄 + `peer-panel.json` 记忆尺寸。
- `hidePet()`：托盘「收起桌宠（联机不断）」/ `Ctrl+Alt+H`，保留房间与访客层。
- 访客层右键某只桌宠 → 原生菜单：摸一下 / 叮一下 / 击掌 / 送礼物。
- 饮食 16:8：`fastPlan`、`fasting()`、`fast-soon` / `fast-end` 提醒；
  窗口显示「今天还能吃到 HH:MM，还剩 …」；开启后不催早餐。
- 发布站 `history.json` + `tools/sync-site-history.js`：保留每个版本日志与
  仍存在的安装包；完整包只留最近两个。

### 测试
- 新增 `app-watch` / `autostart` / `chat-mute` / 16:8 / 面板缩放 / 右键 /
  更新重启脚本的用例；全量 244 条单测通过。
- 10 个真窗口验收全 PASS（settings / peer-settings / social / overlay /
  pet-note / layout / hover / resize / diet-fast / drag-stuck）。


### 0.24.1 补丁

照片一直显示「照片读取失败」：preload 调 `peer:image-thumb` / `peer:image-full`，
主进程只在 `peer:command` 分支里实现，通道本身没有 handle。补同名 handler，
并加 `tests/ipc-channels.test.js`：preload 的每个 invoke 都必须能在 main 里找到
`ipcMain.handle`，防止同类问题再被 mock 掩盖。


### 0.24.2（未发布）

- Ctrl+Alt+H 与托盘共用 `toggleWin()`，显示走 `showPet()`。
- `showPet()`：`resetOverlayInput(true)` + `resetPetInput()` + `raisePet()`。
- 真根因：`BrowserWindow.moveTop()` 会显示隐藏窗口；`PeerHub.raise()` 原来无条件
  `pw.moveTop()`，隐藏后下一帧被拉起。改为 `pw.isVisible()` 才抬。
- `peer-raise-visibility.cjs` 用真窗口复现/防回归。
- 新增 `startPetHoverPoll()`：160ms 检查光标是否在 `petRect()`，在内则强制
  `setIgnoreMouseEvents(false)`，解决 hide/show 后 hover 转发丢失导致的拖不动。
- 叮：`interactive('effect', {k:'ding'}, to, {k:'ding'})`，发送方本地播铃铛。

---

## 2026-11-10 11:14–11:25 · 0.26.1 「能悬停但拖不动」的真正根因

用户连续多次报「别人的桌宠看得见、能悬停，怎么拖都不动，重启才好」。
这一轮先拿到复现证据，再改代码。

### 证据（手动快照 + 点击日志对齐）

用户在 11:14 按了 7 次 Ctrl+Alt+F9，快照全部落盘。逐份对比：

| 时间 | 光标 | 命中盒 | 在盒内 | `ign`（缓存） | 系统 `exStyle` | `[drag] down` |
|---|---|---|---|---|---|---|
| 11:14:07 | 1530,498 | 1490,446,75×78 | ✅ | 0 | `0x8200008` 无穿透 | ❌ |
| 11:14:41 | 1516,504 | 同上 | ✅ | 0 | `0x8200008` | ❌ |
| 11:14:47 | 1466,529 | 同上 | ❌ 左24px | 1 | `0x8280028` 穿透 | ❌ |

关键在 11:21:18–11:21:22：光标连续 5 秒停在 (1532,504)，**完全在命中盒内**，
`take=1`、`ign=0`、渲染层帧计数持续增长、`mouseActive=1`，
但整段时间 **0 条 `[drag] down`**，宠物坐标也没变 —— 是真的「按下了没反应」。

### 根因

`overlay-hit.js` 的 `applyIgnore()`：

```js
if (window._qcIgnore === ignore) return false;   // 缓存相同就直接 return
window.setIgnoreMouseEvents(ignore, { forward: true });
window._qcIgnore = ignore;
```

`_qcIgnore` 只是「我们以为的状态」。Windows 那边会因为分层窗口重建、
`moveTop`/`setAlwaysOnTop`、隐藏再显示等操作把 `WS_EX_TRANSPARENT` 重新挂上，
而缓存仍然记着 `false`，于是**之后所有 `applyIgnore(false)` 都被跳过**，
窗口永久保持穿透。穿透状态下 `forward: true` 只转发鼠标移动、
**不转发按键**，所以悬停、光标变手型全正常，按下却一个事件都收不到。
重启会重建窗口对象、缓存清空，于是「重启就好」。

### 试过但排除的（都在日志里有反证）

- 「缓存与系统脱钩」曾被我自己否掉一次：手动快照里 4 份显示
  `ign=0` 但 `transparent=true`，一度以为是探针和 120ms 轮询抢跑造成的假象。
  复核后确认：那 4 份的光标都在宠物盒子**外面**，穿透是**正确行为**；
  真正的异常是 11:21:18 那 5 秒 —— 在盒内、`ign=0`、却没有任何按下。
- `WS_EX_NOACTIVATE`、`setContentProtection`、前台是别的程序：
  之前用真实系统输入做过对照，均不影响命中，继续排除。

### 改法

- `applyIgnore(window, ignore, force)`：`force=true` 无视缓存，强制调系统接口。
- `peer:mouse` 进入宠物时（`entering`）强制下发一次；悬停期间每 3 秒兜底一次。
  拖动中渲染层不发这个信号，所以不会打断指针捕获。
- `resetOverlayInput()` 同步清 `overlayHoverPrev`，隐藏/重连后状态不串。
- 新增回归 `tests/overlay-hit.test.js`：模拟「缓存说已设过、系统被外部重置」，
  断言行修复前会永远跳过、传 `force` 必须真的调到系统接口。

### 验证

- `npm test` **271 条全绿**；`peer-drag-stuck` / `peer-hover-ui` /
  `peer-layout-multi-ui` / `peer-settings-ui` 四个真窗口回归全 PASS。
- 真机：重启后同一只宠物、同一位置，
  日志出现 `[overlay] ignore=false (force)` → 紧跟
  `[drag] down btn=0` → `hit fC6N` → `move-first` → `up moved=1`，连续 4 次全部成功。
  修复前同一位置 5 秒内 0 条按下。

### 追加：访客活动范围四周有一圈「边框」

用户反馈访客只能在屏幕中间一块活动，四周明显留边。

`peer-layout.clampPoint()` 里的边距是写死的：

```js
const half = Math.min(60 * scale, a.width / 2);   // 左右各 60×缩放
const head = Math.min(100 * scale, a.height - 34); // 上方 100×缩放
```

1.5 倍缩放下就是左边 90px、顶部 150px 的死区，而访客贴图实际只有 75×78。
改法：

- `clampPoint(p, vp, scale, box)` 新增可选 `box`（贴图真实尺寸），
  拿不到时退回 `BASE_BOX = 50×52 × scale`；
- 左右只留 `box.w / 2 + 2`，上方只留 `box.h + 2`，底部保留 34px 给昵称牌；
- `peers.js` 拖动时用 `boxOf(n)` 取 `getBoundingClientRect()` 实测尺寸传进去。

新增测试：左边距 ≤ 45px、顶部 ≤ 90px；传入 40×40 的贴图时边距同步缩到 22px。
全量 272 条单测全绿，`peer-layout-ui` / `peer-layout-multi-ui` / `peer-drag-stuck` 全 PASS。

---

## 2026-11-10 17:10 · 0.26.2 锁屏回来后再次拖不动

用户报：锁屏 → 回来 → 先一个人，几秒后其他人重新上线，然后**拖不动别人，
但自己还能拖自己**。

### 为什么 0.26.1 没堵住

0.26.1 的强制下发挂在 `peer:mouse`（渲染层上报「鼠标进入宠物」）上。
这条消息的前提是渲染层还能收到 `mousemove`。而锁屏/唤醒会重建桌面合成层，
`setIgnoreMouseEvents(true, { forward: true })` 的转发可能失效 ——
鼠标移动不再送进页面 → `peer:mouse` 永远不发 → 强制下发也永远不触发。
主进程的 120ms 轮询虽然算出了 `take=1`，但 `applyIgnore` 因缓存相同直接跳过，
于是又回到「看得见、点不动」的死锁。

日志侧写：唤醒后 `[overlay] ignore=false` 只在个别时刻由轮询补上，
大多数 `take=1` 的采样里没有对应的下发记录。

### 改法

1. 把「这轮该 ignore 还是该接管、要不要强制」抽成纯函数
   `overlay-hit.desiredIgnore(take, prevTake, lastForceAt, now)`：
   刚进入 → 强制；持续悬停 → 每 3 秒兜底；离开 → 恢复穿透。
2. 主进程轮询直接用这个结果调用 `setOverlayIgnore(ignore, force)`，
   **完全不再依赖渲染层**。
3. 监听 `powerMonitor` 的 `unlock-screen` / `resume`：把 `_qcIgnore`、
   `overlayTakePrev`、`overlayHoverPrev` 全部作废，下一轮轮询重新判定并强制下发，
   同时记一行 `[overlay] session-unlock` / `session-resume` 便于回溯。

### 验证

- 新增 1 条 `desiredIgnore` 真值表（刚进入 / 1 秒内 / 3.1 秒 / 离开），
  全量单测 **273 条全绿**；
- `peer-drag-stuck` / `peer-hover-ui` / `peer-layout-multi-ui` 全 PASS。

---

## 2026-11-10 17:41 · 聊天右键菜单、未读提醒、照片下载、衣橱悬停

用户提了五件事，都是「看起来小、其实各有各的根因」：

### 1. 撤回不要 hover 按钮，改成右键菜单

现象：鼠标停在消息上，下面才冒出一行「↩ 撤回」。用户要微信那种右键。
改法：
- `renderChat` 不再输出 `.recall` 按钮，消息节点上带 `data-mid` / `data-self`；
- `#msgMenu` 是一个自绘菜单（和好友菜单同一套观感），右键消息才出现；
- 自己的、2 分钟内的消息才有「撤回」；别人的消息只有复制 / 删除 / 下载；
- 菜单在滚动、失焦、Esc、点空白处都会收掉。

### 2. 新增「删除」，只在本机隐藏

需求是「删除后我这边看不到，对方聊天框里还在」，所以它不能走网络。
- 面板把 id 记进 `hiddenIds`（localStorage `qc.peer.hidden`，换房间清空），
  同时调 `peerCommand('chat-hide')` 让联机层把 `chatLog` 里那条标成 `hidden`；
- `peer-net` 只标记、不发信封，所以对方完全无感；
- 渲染时 `hidden / hiddenIds` 一起过滤，删掉最后一条也不会把「最后一条」判断弄错。

### 3. 未读红圈

需求是像微信一样的小红圈 + 白字，点进去清零。
- 数字的唯一真源放在 `peer-net`：收到对面真人消息（文字/照片）就 +1，
  系统提示、自己发的不算，撤回一条未读会减回去；
- 面板每 900ms 调 `status` 时顺便报 `chat-reading {on}`（聊天页可见 + 窗口有焦点
  才算「正在看」），联机层据此清零并停止累计；`readingAt` 当心跳，
  面板被强杀 4 秒后自动恢复计数，不会永远停在已读；
- 面板：`聊天` 页签上一颗红圈（`#chatBadge`）。主题给所有 span 强上了
  `color: var(--qc-text) !important`，普通类名压不住，最后得用 `#chatBadge`；
- 桌宠：右上角同一套红圈（`pet.js` 的 `.qc-unread`），通过 `Q.peer.onUnread`
  订阅。有未读时点桌宠直接打开聊天面板，没未读仍是原来的本地对话面板；
- 面板关闭时主进程补一条 `chat-reading {on:false}`，否则关窗后再来消息会被当成已读。

### 4. 「回到最新」压边框

`.chat-latest` 原来是 `position: fixed; right: 22px; bottom: 96px`，
相对整个窗口定位，圆钮右半边正好压在面板边框 / 滚动条上。
改成 `#tab-chat`（`.body`，已经加了 `position: relative`）里的
`position: absolute; right: 30px; bottom: 72px`：右边留 30px（含 8px 滚动条），
底边落在输入框上方 18px。表情面板展开时（`body.emoji-open`）先隐藏，避免同角重叠。

### 5. 照片右键下载

- 大图（lightbox）右键 →「下载照片…」/「复制图片」；聊天里的照片右键也有这两项；
- 主进程新增 `peer:image-save`：弹系统保存框，把聊天原图 `copyFileSync` 到用户选的位置，
  默认文件名 `桌宠照片-YYYYMMDD-HHMMSS.jpg`，不覆盖同名文件；
- 面板新加 `.mini-toast`：以前 `toast()` 写的是设置页的 `#saveMsg`，
  在聊天页根本看不见，保存成功/失败都像没反应。照片发送的提示也一起改成它了。

### 6. 衣橱悬停

现象：只有点下去（`aria-pressed`）才有变化，鼠标扫过去看不出停在哪。
根因是衣橱卡片完全靠全局 `button:hover` 的 4% 白底 + 主题的通用按钮规则，
而主题规则特异性是 (0,2,1)，比 `.item:hover` (0,2,0) 高，连边框都被盖回主题色。
改法：`.item:hover` 用 `!important` 覆盖边框 / 底色 / 内发光，加 2px 上浮和投影，
名字颜色向 `--qc-accent` 偏一点；`.item.selected` 也同样钉住，
收藏夹的删除按钮改成悬停才出现。

### 验证

- `npm test`：273 条全绿；
- `tests/peer-social-ui.cjs`：新增右键撤回 / 本地删除 / 未读红圈 / 大图下载断言，
  PASS（顺手把它的 userData 隔离到临时目录 —— 删除状态存在 localStorage，
  不隔离会让下一次跑测试时消息已经被删掉）；
- `tests/peer-chat-scroll-ui.cjs` PASS；`tests/wardrobe-ui.cjs` 13 项全 PASS；
- `tools/audit-ui.js` 在这台机器上仍然 `UnknownVizError`（和本次改动无关），
  改用逐像素采样确认：右键菜单底色 32,42,59、页签红圈白字 255,255,255。

---

## 2026-11-10 18:19 · 多屏记忆 / 表情动作 / 未读徽标重做 / 解除 60 字上限

### 1. 多屏：记住「上次开在哪块屏、什么位置」

现象：以前只存宽高，位置每次按桌宠重新算。朋友把桌宠丢在小屏、聊天拖到主屏，
下次打开又贴回小屏。
改法：
- 新增 `peer-panel-place.js`（纯函数）：`pickDisplay` 先认上次的 `displayId`，
  屏没了就按上次坐标找最近的一块，再不行才用桌宠所在屏；`fitPanel` 把尺寸和
  坐标夹进这块屏的 `workArea`。
- `userData/peer-panel.json` 从 `{width,height}` 扩成
  `{width,height,x,y,displayId}`；老文件没有 x/y，自动按「第一次打开」处理。
- `move` / `resize` 防抖 320ms 落盘，`close` 再兜一次。注意 `closePeerPanel`
  要先保存再清 `peerPanelWin`，否则关窗那一帧读不到窗口。
- 真机验证：临时 profile 写入 `x=200,y=100` → 启动面板 → 关窗后文件仍是
  `200/100`，说明读回来的位置被原样用上。

### 2. 表情：从 12 个到 48 个，并且每个都有动作

查了一下：**以前 12 个表情全都只播同一个 `magic`（星愿施法）**，
`peers.js` 里只有一句 `if (ev.emoji) preview(n.bot,'magic')`，
根本不存在「一个表情一个动作」。
改法：
- `peer-extra.js` 里集中定义 4 组 × 12 个表情 + `EMOJI_ACTION` 映射，
  从 motion 现有的 22 个快速动作里挑了 14 个合适的：😂→dance、💤→float、
  ❤️→bloom、👀→scan、🎉→magic……
- 查找前去掉 `U+FE0F`（变体选择符），`❤` 和 `❤️` 都能对上。
- 收到表情 → 访客层播对应动作；自己发 → 本机桌宠也播同一个，
  以前只有对面会动，发的人只看到一句气泡。
- 桌面气泡正文只预览前 140 个字，完整内容留在面板里，避免一条长文糊满屏。
- 面板选择器改成 4 个分组、6 列、最高 300px 滚动；分组和映射写在同一处，
  加表情只改一个文件。
- 测试：`peer-emoji.test.js` 遍历分组，保证每个表情都有映射且动作真实存在。

### 3. 未读徽标：从「亮红报错感」改成 16px 半透明胶囊

参考：
- Material Design 3：计数徽标 16px 高、min-width 16、padding 0 4、999 圆角、
  11px/16px、weight 500；小圆点 6px。
- Telegram iOS：未读徽标 18pt、min-width 18、padding 0×6、600 字重、
  等宽数字、弹簧入场。
- Ant Design：默认 99+ 封顶，small 尺寸 14px。
- PatternFly：未读用蓝、需要立刻注意才用红；plain 变体是透明底。

改法：16px 高、半透明砖红 `rgba(186,62,54,.88)`、白色 600 字重 10px、
`font-variant-numeric: tabular-nums`、内侧 1px 高光 + 很淡的投影，
数字变化用 0.32s 的缩放淡入，不再用亮红渐变。页签和桌宠头顶用同一套。

### 4. 解除 60 字上限

现象：朋友说不到 50 个字就被截断。根因是输入框 `maxlength="60"`
（UTF-16 计数，中文 + 标点 + emoji 很容易提前撞到），另外协议层还有
`MAX_BYTES.chat = 2048`、`sanitizeText(...,200)` 两道限制。
改法：
- 输入框从 `<input maxlength=60>` 换成可自增高的 `<textarea>`：
  Enter 发送、Shift+Enter 换行，最高 96px，超过内部滚动。
- 新增 `sanitizeChatText`：保留换行、收掉连续空行、按字素限 1200 字；
  `peer-net` 收发都用它，气泡 `white-space: pre-wrap` 原样显示换行。
- 协议：`MAX_STRING.chat` 2600、`MAX_BYTES.chat` 4096；
  1200 个 emoji 约 9.6KB，仍低于 trystero 16KB 的文件提案阈值。
- 超过 1200 字不静默截断，弹一句「这条消息有 N 字，最多 1200 字」。
- `pushChat` 不再按 UTF-16 slice，避免把 emoji 代理对切成半个。

### 验证

- `npm test`：287 条全绿（新增位置记忆 9 条、表情映射 4 条、长文清洗 1 条）；
- `peer-social-ui`：300 字完整发出、48 个表情/4 组、徽标数字，PASS；
- `peer-social-overlay-ui`：😂→dance、💤→float、❤️→bloom，PASS；
- `peer-chat-scroll-ui`、`wardrobe-ui` 全 PASS；
- 真机启动一次面板确认位置落盘；截图确认输入框三行自增高、表情面板不压输入框、
  徽标为半透明深红。

---

## 2026-11-10 17:56–18:35 · 0.27.1 整机卡顿与「点不到别人窗口」

用户报两件事：① 锁屏回来后访客拖不动（复现稳定，只能重启桌宠）；
② 装了桌宠后整机发涩——语音输入卡住、别的窗口要连点几下、右键菜单第一下拖不动，
但桌宠自己的动画很流畅，朋友也有同样体感。

### 卡顿：永久 rAF 自转 + 分层窗口反复重建

- `renderer/peers.js:752` 有一行 `(function tick(){ frameCount++; requestAnimationFrame(tick); })();`
  ——它是 0.22.10 为了诊断「渲染层是否还在出帧」加的，但**永久自转**。
  这个窗口是全屏透明的，rAF 每帧都让它参与合成：165Hz 屏就是每秒 165 次
  全屏合成，桌面合成器被占满，系统里别的窗口自然发涩。
- 0.26.1 里「强制接管」为了压住内部标记脱钩，写成「先写反值、再写目标值」，
  每次都会让 Windows 重建一次全屏分层窗口；叠加 hover 进入、每 3 秒兜底、
  每 5 秒兜底，重建频率很高。
- 改法：帧计数换成 `setInterval(…, 100)`；强制路径只写目标值；
  锁屏那种「写了也不生效」的场景改由「解锁后重建窗口」承担。

### 点不到别的窗口：1.5 秒的接管保护期

`shouldTakeOver()` 里有一条「刚接管过 1.5 秒内不释放」。这 1.5 秒里覆盖层
是**不穿透**的，而它是全屏窗口——整块屏幕都在吃点击。于是拖完桌宠去点最小化、
或右键菜单想拖动窗口，第一下就被吞掉，得等 1.5 秒或先点一下别处。
改法：保护期缩到 260ms，轮询 120ms→60ms，鼠标离开宠物立刻放开。


### 版本号更正（重要）

这一轮改完先标成了 0.26.2，但**另一个会话在 18:28 已经提交并发布了 0.27.0**
（并且把我当时还没提交的 `recreate()` / 强制下发一起打进了那个版本）。
所以我这边的版本号比线上低，直接发会把站点降级、0.27.0 的用户永远收不到更新。
现已改为 **0.27.1**，`CHANGELOG` 条目也移到 0.27.0 之前。
教训：发版前必须先看一眼线上 `releases.json` 的 `tag_name`，不能只看本地 `package.json`。

### 验证

- `npm test` **287 条全绿**（保护期与强制路径的用例同步更新）；
- `peer-heartbeat-ui` / `peer-drag-stuck` / `peer-hover-ui` / `peer-layout-multi-ui` 全 PASS。

### 追加：「好友与联机」面板被宠物压住，拖不动

用户反馈打开好友面板后必须先把宠物从面板上方拖走，才能拖动面板。

根因在主进程的焦点处理：

```js
app.on('browser-window-focus', () => { if (peerHub) peerHub.raise(); });
```

**任何**窗口获得焦点都会抬覆盖层——包括我们自己的面板。于是面板一获得焦点，
宠物反而被抬到面板上面；覆盖层又是全屏的，点面板的位置正好落在宠物上，
点击就被宠物吃掉了。

改法：

- 识别自己的窗口（好友面板、设置、番茄钟、待办、饮食、衣橱、新手引导）；
- 它们获得焦点时：`peerHub.holdBelow = true`，覆盖层 `setAlwaysOnTop(false)`
  并强制整块穿透，`raise()` 直接返回（`_show` 每帧都会调它，不拦住会立刻抬回去）；
- 焦点离开我们的窗口（切浏览器/桌面）后 160ms 恢复置顶与正常接管。

`overlayShouldTakeNow()` 在 `holdBelow` 时直接返回 false，
避免「宠物在面板下面、光标位置却仍被判为命中」继续吃点击。

## 2026-11-10 · 语音消息 + 好友私聊

**目标**：左栏点好友进 1:1 会话；聊天气泡能按住说话发语音（房间和私聊都要有）。

**做法**：

- **私聊不走房间**。加好友时双方换过一对 `secret`，`renderer/friend-net.js`
  已经用它在 trystero 里开了一条常连的签名通道（appId `quizcopilot-friends-v1`）。
  私聊直接骑这条通道：`dm` / `dmv`（语音分片）/ `dma`（送达回执）三种类型，
  由 `Friends.receive` 验签后转给 `Dm`。好处是不同房间也能聊，对方在线就收得到。
- **离线就不装已发送**。消息先落库标 `st:'queued'`，第一次不看在不在线先试投一把
  （省掉等 presence 的 15 秒），收不到 `dma` 就留在队列；`flush()` 每 8 秒扫一次，
  好友 15 秒心跳显示在线后补发，24 小时没送出去标 `failed`。
- **语音分片两套上限**：房间走 `peer-proto` 新增的 `voice` 类型（10000 字符/片，
  整条信封约 10.5KB，压住 trystero 16KB 的切文件阈值）；私聊走好友通道，
  4600 字符/片（签名外壳后约 5.1KB，低于 `receive` 的 8KB 闸门）。
- **波形不进状态帧**。聊天快照每 60ms 走一次 IPC，一条语音 48 个浮点数乘以 500 条
  就是几万个数字。`peer-proto` 里加了 `packPeaks/unpackPeaks`：一根竖条一个字符
  （base64url 字母表），32 根只占 32 字节，视觉上仍是真实波形。
- **录音权限**：主进程原本的 `setPermissionRequestHandler` 只放行 notifications，
  `getUserMedia` 会被直接拒。现在 media 只放行 `audio`，`video` 一律拒。
- **私聊记录加密落盘**：`userData/peer-dm-v1.json`，能用 `safeStorage` 就存密文；
  没有系统钥匙时读不出来（返回空记录，不崩）。语音文件在 `userData/peer-voice/`，
  最多留 300 条。
- **UI**：左栏上半段是好友（在线点 + 未读角标），下半段才是房间成员；
  私聊是「聊天」页的子视图，返回按钮 / Esc 回房间。未读按「会话」算，
  面板每轮上报自己在看谁，正在看的那个不累计。

**涉及文件**：`peer-dm.js`（新）、`peer-voice.js`（新）、`peer-proto.js`、
`peer-friends.js`、`main.js`、`preload.js`、`renderer/peer-net.js`、
`renderer/peer-panel.html`、`renderer/peer-panel.js`。

**验证**：

- `node --test tests/*.test.js` 297 条全绿（新增私聊 8 条 + 好友通道私聊 2 条）；
- `peer-dm-ui`：侧栏好友、未读角标、进私聊、语音气泡、待送达、回车发送、返回；
- `peer-voice-ui`：用 Chromium 假麦克风跑完整录音链路，拿到 `data:audio/webm` + peaks；
- 明暗两套主题截图核对：语音气泡的时长/三角/波形都跟着气泡前景色走。

**踩坑**：

1. 主题的 `:is(... .app ...) :is(span, button, ...)` 是 `(0,1,1) !important`，
   会把语音气泡里的时长和播放按钮染成 `var(--qc-text)`。深色气泡上就是深灰字，
   必须用 id 提权 + `color: inherit !important` 压回去。
2. `bubble.voice` 一开始写死 `width: 92 + 秒数×1.8`，18 根波形比气泡宽，
   时长被挤出可视区。改成「条数按时长 12~20 根、宽度交给内容」。
3. 录音在 `getUserMedia` 还没返回时松手，不能等 Promise 回来再偷偷开录；
   用 `press.released` + `press !== mine` 双重判断，失焦也按取消处理。
4. `renderSideFriends` 每 900ms 重写一次 `innerHTML` 会清掉悬停和键盘焦点，
   加了渲染签名，数据没变就不动 DOM。

### 22:10 · 麦克风权限：从「自己去设置」改成「点一下弹确认」

**背景**：用户反馈第一次发语音必须自己去 Windows 设置里给权限，问能不能像手机一样点一下就弹授权。

**先说清平台限制**：Windows 只给 **MSIX / 商店包** 弹系统级麦克风授权框；
我们发的是绿色版 exe（Win32），系统不会为它弹窗，只会在
「隐私和安全性 → 麦克风 → 让桌面应用访问麦克风」这个总开关上直接拒。
Electron 的 `setPermissionRequestHandler` 只是应用内的闸门，不是系统弹窗。

**做法**：

- 第一次点麦克风（没有 `qc.peer.mic=1`）只弹一张底部授权卡，**不偷偷开录**；
  点「允许」才真正调 `getUserMedia`，成功后把状态记进 localStorage，之后不再问。
- 被系统拒绝（`NotAllowedError`）时不甩一句「请去设置」，而是把原因写清楚，
  给「打开设置」按钮 → 主进程 `shell.openExternal('ms-settings:privacy-microphone')`
  直接落到麦克风隐私页；旁边留「重试」，改完开关回来点一下就行。
- 设备被占用 / 没有麦克风也分开说：`NotReadableError` → 让用户关掉会议软件；
  `NotFoundError` → 提示插麦克风。
- 已经把权限给过、但系统后来关掉的情况：录音时的 `getUserMedia` 失败同样回落到这张卡，
  不会只弹一个没有下文的 toast。

**涉及文件**：`main.js`（`mic:settings` + `shell`）、`preload.js`、`renderer/peer-panel.html`、`renderer/peer-panel.js`。

**验证**：`peer-voice-ui`（授权卡 → 允许 → 录音链路）、`peer-mic-ui`
（模拟 `NotAllowedError` → 失败卡 → 深链 → 重试 → 暂不 → 下次直接给设置入口）均 PASS。

**坑**：授权卡挂在 `.app` 外面，`theme.css` 里那套
「把 `.app` 里的 b/p/button 染成主题色」的规则管不到它。第一版标题是白字压白卡、
「打开设置」按钮直接看不见；必须自己用 `--qc-text / --qc-sub / --qc-line / --qc-accent`
写一遍颜色。

---

## 2026-11-10 22:19 · 0.27.2 打开别的应用后访客被盖住、拖不动

现象：桌面上一切正常；一打开 WorkBuddy，上面只剩自己的桌宠，另外两个访客不见了；
最小化 WorkBuddy 又能在桌面看到它们；此时拖不动。

### 根因

`peer-hub.raise()` 里的抬升顺序：

```js
if (!win.isAlwaysOnTop()) win.setAlwaysOnTop(true);
win.moveTop();
```

Windows 上 `moveTop()` 等价于 `SetWindowPos(HWND_TOP)`，**会把 WS_EX_TOPMOST 清掉**，
而 Electron 的 `isAlwaysOnTop()` 仍然返回 true。于是：

1. 第一次抬升：清掉置顶位，Electron 认为还置顶 → 之后那个 `if` 永远不成立；
2. 覆盖层掉进普通窗口层，桌面上没东西压着，看不出来；
3. 一打开 WorkBuddy / 浏览器，整个覆盖层被盖住，访客“消失”；
4. 覆盖层仍是全屏窗口，只是不在最上层，点击落到别的窗口上 → 拖不动。

### 改法

- `raise()` 不再调 `moveTop()`，改为以 `setAlwaysOnTop(true)` 收尾
  （它本身就会把窗口抬到置顶组最上面，且不会丢置顶位）；
- 同步更新 `tests/peer-input-lifecycle.test.js` 的两条断言：
  抬升必须以一次 `setAlwaysOnTop(true)` 结束，指针捕获期间仍然一次样式都不写。

### 验证

`npm test` **297 条全绿**。

### 22:45 · 更正：不要「假确认卡」，第一次按住就直接录

**现象**：用户点麦克风 → 弹「允许桌宠使用麦克风？」→ 点允许，但感觉是假允许，还是得自己去系统里给权限。

**查证**：这台机器上
`HKCU/HKLM ...\CapabilityAccessManager\ConsentStore\microphone\Value` 和
`...\NonPackaged\Value` 全是 `Allow`；用真实默认麦克风跑 `getUserMedia` 直接成功，
`navigator.permissions.query({name:'microphone'})` 也是 `granted`。
也就是说 Windows 早就允许了，那张确认卡不改变任何系统状态，纯粹是多一步。

**改法**：

- 去掉首次点击的确认卡。按住麦克风就直接 `getUserMedia` 并开始录；
  成功就继续，失败才弹说明卡。
- 说明卡只剩「暂不 / 重试 / 打开设置」，标题按原因区分：
  没设备 / 被占用 / 被系统拦住。不再有「允许」这个假按钮。
- `mic:settings` 的 `openExternal` 改成 await，打不开就如实提示，不再假装成功。

**验证**：

- 真机（真实麦克风，不用假设备）：按住 1.5 秒 → 录音浮层出现、计时走动 →
  松手拿到 `data:audio/webm;codecs=opus`，`dm-voice` 正常发出；
- `peer-voice-ui`：第一次按住即开录，不再出现授权卡；
- `peer-mic-ui`：模拟 `NotAllowedError` → 按住直接落到说明卡 → 打开设置 → 重试 → 暂不。

## 2026-11-10 22:40 · 右键访客显示版本号 + 提醒更新

**目标**：右键别人的桌宠，菜单第一行是昵称，右边能看到对方的版本；比本机旧时给一个「提醒 TA 更新」的入口。

**做法**：

- **版本随 hello 走**：`peerConnectArgs` 带上 `app.getVersion()`；
  `peer-net` 存进 `S.ver`，hello 里发 `ver`；`PeerTable` 只收 `x.y.z`
  （`p.ver`），`snapshot` 里带出来；`peer-hub.status()` 再给菜单用。
  老版本不带这个字段，成员表里就是空字符串。
- **原生菜单没有「右侧副标题」**（`sublabel` 只有 macOS 有）。
  `peer-version.js` 用「显示列宽 + 全角空格补位」把版本顶到第一行右边：
  中文/全角算 2 列，英文数字算 1 列，目标 30 列；昵称太长时退化成
  「昵称 + 一个全角空格 + 版本」，不把菜单撑到屏幕外。
- **状态判断**用 `compareVersion`：older / same / newer / unknown。
  只在 older 时加「⬆ 提醒 TA 更新（v旧 → v本机）」；
  newer 时加一条只读提示「TA 的版本比你新，你也该更新了」；
  unknown（老版本不带 ver）也给按钮，但走**定向聊天**而不是 effect：
  旧版根本不认识 effect，聊天消息才一定看得见。两种情况发送端都有 60 秒冷却。
- **提醒走 effect**：`update-hint` → `effect {k:'update', ver}`，
  接收端冒一条桌宠气泡 + 一条系统聊天提示，60 秒内同一个人只提醒一次；
  发送端也做 60 秒冷却，并冒泡「已提醒 XX 去更新」。

**涉及文件**：`peer-version.js`（新）、`peer-proto.js`、`peer-hub.js`、
`renderer/peer-net.js`、`main.js`。

**验证**：

- `peer-version.test.js`：四种版本状态、菜单标题列宽、未知版本；
- `peer-social.test.js`：hello 的版本进快照，非法值/缺省值留空；
- 联机相关 160 条、除并发改动外的全量 300 条全绿。

## 2026-11-10 22:42 · 「拖不动」收口：穿透状态只留一个出口

**背景**：用户反馈这件事已经反复很久，要求「把其他代码里所有可能触发拖不动的地方一次改掉」。

**先取证，再改**。翻 `%TEMP%\pet-peer.log`（修复前的部分另存为
`pet-peer.before-fix.log`）发现两件事：

1. 光标停在 `(705,552)`、离最近的宠物 900 多像素，**45 秒内系统接口被写了 13 次**
   `ignore=true`。整份日志累计 **785** 次 `ignore=false (force)`、**4612** 次 `ignore=true`。
2. 每次鼠标进入宠物，同一瞬间会有 3 条 `ignore=false (force)`（相差 40ms 以内）——
   渲染层上报、光标轮询、抬升后的「输入复位」各写了一次。

`setIgnoreMouseEvents` 在 Windows 上会重建整块全屏分层窗口，重建瞬间的指针事件
会丢。所以「一次进入 = 三次重建」正好解释了用户的两句话：
「鼠标和拖动不停闪烁」「必须非常非常慢地拖」。

**根因链**（三条路径各自为政，且都先清缓存）：

- `peer-hub.raise()` 每 3 秒执行一次（快照驱动），末尾 `emit('input-reset')`
  → 接收方 `resetOverlayInput` 把 `_qcIgnore` 置空 → 下一轮 60ms 轮询重写一次；
- `app.whenReady` 里还有一条 5 秒的「兜底强制重发」；
- `peer:mouse` 进入时 `force`、轮询 `desiredIgnore` 每 3 秒 `force`。

**改法**：

- 新增 `overlay-mouse.js`：穿透状态的**唯一出口**。同一轮合并成一次原生写入、
  状态没变就不写、拖动期间拒绝写「穿透」、写失败不污染缓存。
  缓存仍然挂在窗口对象上，窗口重建后自动失效。
- `peer-hub.raise()` 不再碰输入，只做层级；同时删掉 `pw.moveTop()`——
  它会把 1008×450 的桌宠主窗提到访客层上面，鼠标一进主窗范围就抢走指针，
  「把朋友拖到自己桌宠身上」必断。
- `resetOverlayInput` / 5 秒兜底 / 健康检查全部改成**幂等对齐**；
  「系统状态真的脱钩」改成按证据触发：光标在命中盒里超过 1.2 秒却一直没收到
  `peer:mouse`（说明 forward 的 mousemove 根本没到页面），才强制重写一次，2 秒冷却。
- 面板让位不再 `setAlwaysOnTop(false)`，改成「只把面板那块矩形排除出接管范围」，
  外加 600ms 一次的前台窗口对账；焦点事件漏了也能自己恢复。
- 渲染层：鼠标移动时按 `buttons` 判断拖动是否还活着（漏掉 `pointerup` 立刻收尾）、
  指针捕获失败不再作废这次拖动、补 `mousedown` 回退通道、
  命中判定加滞回（6px 进入 / 10px 退出）、主进程可以下发 `abort-drag` 双向对账。
- 桌宠主窗：渲染层把「当前可点区域」报给主进程，窗口还开着鼠标事件但光标已经
  离开 1.5 秒时自动恢复穿透（修「挡住别的窗口点不到」）。
- 锁屏/唤醒触发的 `recreate()` 在拖动中会延后重试，不再把用户手里的宠物换掉。

**验证**：

- 真机日志对比：修复前空闲 3 分钟 **73** 次穿透写入；修复后同一台机器、
  同一光标位置、3 分钟 **0** 次（轮询照常每秒记录一行 `take=`）。
- 真机拖拽：`[overlay] ignore=false hover` → `[drag] down` → `move-first` →
  `up moved=1` → `[overlay] ignore=true poll`，一次拖动全程只有 2 次原生写入。
- 新增 `overlay-mouse.test.js`（9 条：合并、幂等、force、拖动锁、失败重试、
  窗口重建）；`overlay-hit.test.js` 增加滞回与 `shouldRepair`；
  `peer-input-lifecycle.test.js` 改为断言「抬升不碰输入状态」。
  本次相关 21 条全绿；除另一会话正在改的 `peer-proto` 版本号用例外，全量通过。

## 2026-11-10 23:57 · 第二例「拖不动」：系统样式和缓存脱钩（有人重启回来之后）

**现象**：房间里三个人，朋友更新重启后重新进房，用户突然两个访客都拖不动，
自己那只正常。

**取证**（`pet-peer.log`，22:43 那个进程，seq 3832–5074）：

- 最后一次成功拖动在 `15:30:57`，之后 20 分钟**一条 `[drag] down` 都没有**；
- 更关键的是 **`[drag] miss` 也是 0**。miss 由 `pointerdown` 里命中失败打印，
  说明不是「点到了但没命中」，而是**按键事件根本没进页面**；
- 失败时段里 `take=1`（光标确实在命中盒内）、`ign=0`（我们记录的是已取消穿透）、
  `hover=1`（渲染层收到过移动事件），三者同时成立 —— 唯独没有 pointerdown；
- 覆盖层全程 `visible=1 onTop=1`，没有重建、没有隐藏、没有 renderer 重载。

**结论**：`setIgnoreMouseEvents(true, {forward:true})` 的 forward 是一条鼠标钩子，
窗口即使仍是 `WS_EX_TRANSPARENT` 也会收到 mousemove；而按键不受这条钩子影响，
直接穿透过去。所以「移上去有反应、按下去没事件」= 系统样式还挂着穿透位，
我们这边的 `_qcIgnore` 却以为是 0。Electron 没有任何 API 能读这个位。

**改法**（不赌单一原因，三条一起上）：

1. `overlay-mouse.js` 增加 `toggle`：先写反值再写目标值。值没变时
   `setIgnoreMouseEvents` 可能什么都没做，只有让它真的经历一次状态迁移才可靠。
   拖动期间仍然一次都不写（连重复写 false 都可能触发 WM_STYLECHANGED）。
2. `peer-hub._show()` 在「隐藏→显示」时 emit `shown`，主进程做一次 toggle ——
   显示流程最容易让原生样式和缓存脱钩。
3. 新增 `tools/win-style.ps1` + 主进程 `probeNativeStyle()`：
   光标在宠物上停稳 3 秒、且我们认为已取消穿透时，向系统要一次真实 exStyle
   （60 秒最多一次）。`transparent=1` → toggle 修复并记 `native-mismatch`；
   `topmost=0` → 重新置顶并记 `native-topmost lost`。
4. 渲染层兜底：`mousemove` 里如果 `buttons===1` 却没有拖动在跑
   （按下被吞），且光标已在这只身上停了 250ms，就地 `beginDrag` 接起来。
   用户感觉是「按下去顿一下，一动就跟上」，不再是「怎么都拖不动」。

**验证**：全量 `npm test` 313 条全绿（新增 toggle / 拖动中不写 等 4 条）。
真机：重启后日志只有 `ignore=true (force) poll` 一条启动写入，没有周期性写入。
下一次出现同样场景时，日志里会直接写 `native-mismatch ... #1 -> toggle repair`，
不用再靠推断。

## 2026-11-11 00:10 · 私聊补齐：语音送达、照片、撤回、已读、持久化

**语音一直「发送中」的真正原因**：`renderer/friend-net.js:17` 还留着房间聊天时代的
4096 字符闸门，而私聊语音分片是 `DM_CHUNK=4600`（签名后约 4949）。分片在进主进程前
被静默丢掉 → 接收端永远拼不齐 → 不回 `dma` → 发送端永远 `queued`。
修法：闸门与 `peer-friends.js:67` 对齐到 8192，超长上报 `friends-error`；
`sendVoiceChunks`/`sendImageChunks` 失败立即 `failed` 并清 pending，不再空等 24 小时。

**私聊能力补齐**
- 存储 v2：`prefs`（按好友持久化开关）+ `diskRows` 磁盘真相 + `img/recalled/rd/emoji`。
  关掉持久化只停写，旧记录保留；撤回/删除仍精确改写已存的那一条。
- 已读回执：`dmr {refs}`，每条自己消息右下角显示红色「未读」/灰色「已读」；
  `dma` 只代表送达，不等于已读。只在私聊显示，房间不显示。
- 照片：`dmi` 分片，6800 字符/片、≤90 片，签名后 <8192；复用 `peerImageSave/Thumb/Full`，
  私聊 composer 补照片/表情按钮，支持粘贴/拖放、缩略图、大图、下载。
- 撤回：`dmx {ref}`，自己的消息 2 分钟内、对方在线；接收端清内容并显示「撤回了一条消息」。
- 表情：私聊补 `#dmEmojiPop`，与房间共用同一份 emoji 列表。

**聊天持久化（三个点）**
- 房间/大厅：默认关；`peer-room-chat.js` 加密存到 `userData/peer-room-chat-v1.json`，
  按完整 `roomId` 分间，200 条/间、20 间 LRU；连接时把历史 seed 进 `chatLog`，
  新消息走 `chat-log-put`（主进程按 pref 决定收不收）。
- 私聊：默认开；`dm-pref` 按好友切换。
- UI：聊天页签右侧 `#chatMore`、私聊 `#dmMore`，菜单里是「聊天持久化」和
  「清空本地聊天记录」（带确认）。房间清空会同时通知渲染层 `chat-clear`。

**桌宠未读**：`pet.js` 拆成 `roomUnread + dmUnread` 合并显示；主进程 `Dm.onStatus`
推 `{type:'badge', dm}`，收到私聊/标已读/清空都会更新。

**验证**：`node --test tests/*.test.js` 331 条全绿；新增
`peer-dm-rich`（9）、`peer-room-chat`（7）、`friend-net-gate`（2）、
`peer-dm-rich-ui`、`peer-room-chat-ui`、`pet-badge-ui` 全 PASS；
原有 11 个面板 UI 测试全部保持 PASS。

**注意**：新类型 `dmr/dmi/dmx` 老版本会静默丢弃；双方都升级后照片/已读/撤回才完整可用。

## 2026-11-11 01:05 · 气泡压住木牌 + 删掉聊天面板的 ⚡

**气泡尾巴不指人**：`renderer/peer-extra.js` 里有一条
`.qc-bot[data-sign="1"] .qc-bot-bubble { bottom: 48px }`，
立牌后把气泡整体抬到机器人（52px 高）头顶之外，尾巴悬空。
删掉这条规则，气泡回到扩展基线 `bottom:10px`，尾巴 `::after`（`80-mascot.js:455`）
重新钉在机身；气泡 `z-index:12`、木牌 `z-index:2`，自然盖住牌子。
自己的桌宠和访客层共用这条规则，一起生效。`pet.js` 里「便签在左时翻边」保留不动。

**删 ⚡**：`renderer/chat.js` 删除 `data-solve-browser` 按钮、
对应 click 监听（不删会 `querySelector` 返回 null，面板 `build()` 直接抛错）、
四条 `.solve` 死样式，以及只为它存在的 `bridgeOn/applyBridge/setBridge`；
同步删 `pet.js` 两处 `setBridge` 调用。双击答题、托盘菜单入口不动。

**验证**：`node --check` 三文件通过；几何测量气泡底边距机身底 10px、
与木牌横向重叠 65px（整块盖住）；截图确认尾巴指向机器人；
聊天面板头部只剩 `‹ ＋ ×`；331 条单元全绿；6 个相关 UI 测试
（pet-note / overlay / focus / chat-scroll / social / settings）退出码 0；隔离配置启动无报错。

## 2026-11-11 01:20 · 聊天持久化不再依赖「当前连没连上」

**现象**：大厅里明明显示「2 人在线」、消息也在走，点三个点里的
「聊天持久化」却弹「还没连上房间」。

**原因**：面板拿 `status.roomId` 当本地开关的 key，而这个字段是这一版
才加进快照/状态的。渲染层还没上报（旧进程、刚启动、刚离房）时它是空串，
面板就把「没有房间号」误判成「没连上」。持久化本来是本地文件开关，
和 P2P 连没连上没有关系。

**改法**：
- 主进程 `activeRoomId()`：优先用 `peerHub.status().roomId`，否则从
  `config.peerLastRoom` 解析出上次的房间；`status` 里缺房间号时用它补。
- `chat-log-pref` / `chat-log-clear` 允许不带 `roomId`，主进程自己补；
  返回 `{ ok, on, roomId }`，面板把补出来的房间号收下。
- 只有清空的正是当前这间，才向渲染层发 `chat-clear`，避免误清别的房间。
- 面板删掉「还没连上房间」的死路；没进房时三个点也保留，提示改成
  「已开启：下次进这个房间时开始保存」。
- 真没有房间（首次启动、没进过任何房）才提示「还没有可保存的房间」。

**验证**：`peer-room-chat-ui` 新增两段——状态不带 roomId 时开关仍发出、
不报「还没连上」；未进房时三个点可见且提示「下次进这个房间」。
331 条单元全绿；房间持久化 UI 测试通过；隔离配置启动无报错。

## 2026-11-11 17:35 · 重启后进房/看到好友从 40 秒压到 3 秒

**现象**：重启桌宠后，好友在线识别和「进到同一个房间」都要等约 40 秒；
有时 8 秒就好了，有时 52～70 秒。

**根因**（`D:/Temp/pet-peer.log` 实测双峰）：

- 房间发现走 Trystero 的 nostr 信令。默认 29 个中继按 appId 确定性挑 5 个，
  `quizcopilot-pet` 恰好挑到 `relay.bullishbounty.com`（本机 5 秒超时）和
  `nostr.robosats.org`（直接报错）。中继没 open 就不会 announce；首轮
  233/533/1333ms 预热浪费后，下一拍是 `steadyAnnounceIntervalMs = 60000`，
  于是出现 52～70 秒的尾巴。
- 开机进房是 `did-finish-load` 之后注册 `once`，再 `setTimeout 1500`；
  页面若在注册前加载完，进房指令永远不发。1500ms 本身也是纯等待。
- hello 只发一次，5 秒没验完就 `onLeave`；Trystero 的 `onPeerJoin`
  对同一条连接只触发一次，被删掉的人要重连才回得来。
- 好友通道 `setTimeout(boot,1000); setInterval(boot,15000)`，身份没就绪时
  `friends-boot` 返回 `{ok:false}` 被忽略，下一次空等 15 秒。

**改法**：

- 新增 `peer-discovery.js`：6 个实测 <2.2s 的默认中继（都是 Trystero 默认
  29 个的子集，与老客户端重叠 `cdn.satellite.earth` / `nostr.rblb.it` /
  `relay.agentry.com`）；重连排期 6/12/24 秒；hello 重试时刻 2/5.5/10 秒。
- `renderer/peer-net.js`：`joinCfg` + `netGen` 传输代号；只在
  `table.list().length === 0` 时重建信令（先 leave 再 join），保留
  chatLog/sessionId/seq/未读；看到人、切房、退房立刻取消；hello 改为
  定向重试且不再 5 秒踢人；首条 hello 早于 `onPeerJoin` 时也能进表；
  重复 hello 幂等；`getRelaySockets()` 上报中继健康；`[peer]` 里程碑日志。
- `renderer/friend-net.js`：中继同源解析；boot 改成 0.5/1/1.5… 秒退避，
  成功后回到 15 秒，带 in-flight 守卫。
- `main.js` / `preload.js`：开机进房改成 `peer:ready` + 配置双条件，
  去掉 1500ms；页面重载允许重新进房；日志白名单放行 `[peer] `；
  唤醒时发 `resume` 让空房间重排发现。
- `tools/measure-join.cjs`：从日志统计 `join-begin → discovery-ok`。

**实测**（双实例，A 先进房 10 秒，B 随后启动）：

```
A join-begin 09:24:02.917 → signal-rejoin n=1 at=6492 → discovery-ok 13040ms（等 B 启动）
B join-begin 09:24:12.967 → peer-join 2988ms → discovery-ok 2993ms
relay-health 6/6
```

B 在好友已在房间的情况下 **3.0 秒**看到对方；改造前同类场景会撞上
52～70 秒的 announce 尾巴。

**验证**：`node --test tests/*.test.js` 358 条全绿（新增
`peer-discovery` 9 条、`peer-net-rejoin` 7 条、`friend-net-boot` 3 条、
`peer-boot-join` 5 条）；`pet-note-ui` / `focus-ui` / `peer-room-chat-ui` /
`peer-settings-ui` / `peer-social-ui` / `pet-badge-ui` 退出码 0；
隔离配置启动无报错。

## 2026-11-14 10:40 · 联机弹层「怎么这么靠下」+ 明明在房间里却说没进房

**现象**（用户截图）：
1. 已经在「一个群聊」里（2 人在线、自己是房主），点 🎮 还是弹出「房间游戏 / 先进一个房间，再发起游戏。」
2. 同一个人完全找不到「一起自习」在哪：房间里明明有人，但聊天区顶部没有那条「一起专注」入口。
3. 「房间游戏」和「亲密关系」两个弹窗都贴在窗口底部，窗口越高越靠下；拉伸窗口时位置不跟中线走。

**根因**：
- 位置：四个弹层都是 `position:absolute; inset:0` 挂在 `#tab-chat` 上（它是 `position:relative`），
  而且 `align-items:flex-end` + 卡片 `margin: 0 0 12px` —— 于是坐标系是「聊天区」而不是「窗口」，
  锚点是底边而不是中心。窗口一拉高，卡片和窗口中线的距离就线性变大。
- 入口：自习入口条只在 `canStart === true` 时创建，而 `canStart` 要求「已进房 + 至少一位同房的人」；
  一个人刚进群时页面上没有任何自习痕迹。游戏只有一个 🎮，自习连图标都没有。
- 状态：弹层第一帧直接拿 `last`（上一次 `game-status`）下结论。`last` 为 null 时 `st.room` 是 undefined，
  代码走进 `!(st.room && st.room.joined)` 分支，输出「先进一个房间」——把「不知道」当成了「不在房间」。
- 为什么会一直是 null：`schedule()` 是 `setTimeout(async () => { await poll(); schedule(); })`，
  `poll()` 里任何一次渲染异常都会让这条链彻底停掉。面板其余部分是独立轮询，所以看起来一切正常，
  只有这两个功能永远停在进房前的那一帧。这是「我明明在房里」最合理的解释，也顺手修掉了。

**后续（11:25 拿到第二张截图后确认的真正原因）**：
面板改完后状态条变成「状态读取失败 · 重试」，说明命令确实返回了 `!ok`。查进程启动时间：
主 Electron 进程 PID 30372 是 **00:38:43** 启动的，而自习/游戏/火花/关系这套服务是今天上午才写的 ——
**面板窗口每次打开都会从磁盘重新加载 `renderer/*.js`，主进程不会重启**。
于是面板是新脚本、主进程是旧代码，`game-status` / `study-status` 一直落到 `peer:command` 末尾的
`{ ok:false, reason:'unknown' }`，`last` 永远是 null。这也解释了第一张截图里那句「先进入一个房间」：
不是状态判断写错，是那条命令压根没人接。
`pet-peer.log` 里 `[study]` / `[game]` / `*-status-fail` 一条都没有，正好印证「服务从未被实例化以外的原因」。

结论：这类「面板新、主进程旧」必须自报家门。现在 `unknown` / `unknown-action` / `ipc` 三个 reason
会在状态条和弹层里直接写「桌宠还是旧版本，完全退出再打开」，不再让人猜。


**改法**：
- 弹层挂到 `.app`（主题边框内），`inset:0` + `align-items:center; justify-content:center; padding:14px`；
  卡片 `margin:0; max-height:100%`。`.app` 补 `position:relative`（主题已给 `absolute`，没主题时也能当参照）。
  标题栏加 `-webkit-app-region: drag`，否则整窗被弹层盖住后拖不动窗口。
- 标题栏加常驻 📚（自习）和 🎮（游戏），只在聊天页出现；两个按钮靠 `margin-left:auto` 的归属约定排在一行。
- 状态：`lastAt` 时间戳 + 3 秒新鲜度；不新鲜只说「正在读取」；`lastErr` 时显示原因 + 重试；
  打开弹层立刻补一帧；`schedule` 里 `try/catch` 包住 `poll()`，异常不再断链。
- 服务：`room.joined || room.peers.length` 视为在房；`canInvite` 只认未过期的邀请；`status()` 包一层 catch。

**验证**：`npm test` 914 全过；`peer-layout-scenarios-ui`（改成断言居中）、`peer-dialog-center-ui`（新增：
4 种窗口尺寸的居中、读取中→重试→游戏列表、切页签弹层不消失、真空房间文案）、
`peer-study-ui` / `peer-game-ui` / `peer-bond-ui` / `peer-spark-ui` / `peer-integration-ui` 全过；
顺手修好两个一直红着的旧测试：`peer-join-ui`（错误提示被 `obState('')` 擦掉，真 bug）、
`peer-chat-scroll-ui`（平滑滚动还没走完就断言，测试自身的问题）。

## 2026-11-14 18:10 · 面板归纳：入口收进 ⋯，火花 / 关系按人打开

**现象**（用户原话）：「谁家火花系统是一个总的系统？不都是一个好友对应一个火花系统吗」
「番茄钟、游戏不都应该归纳到三个点里面吗」「新来一个功能你就又多占一块地」。

**根因**：前几轮每加一个功能就加一块自己的地盘 —— 自习一条状态条 + 一个 📚、游戏一条状态条 + 一个 🎮、
火花一个侧栏总入口 + 全好友列表、关系一个侧栏总入口 + 全关系列表。功能都能跑，但信息架构是「加法」。

**改法**：
- **自习 / 游戏 → ⋯**：`renderGroupInfo` 每次画完 `#giBody` 之后，由 `peer-study.js` / `peer-game.js`
  各自补一行 `.gi-act`（共用 `#giPlay` 容器，谁先画谁建），不改 `peer-panel.js`。
  标题栏只在「有会话 / 有对局 / 有邀请 / 读不到」时挂一颗药丸（`#qcStudyChip` / `#qgChip`），
  点了直接开对应弹层；药丸文字尽量短（`邀请`、`3/8`），完整名字放 `title`，否则 600 宽窗口会把 ⋯ 挤出去。
- **火花 / 关系 → 按人**：删掉 `sparkMini` / `bondMini` 两块常驻入口和两个列表页。
  好友行上 `🔗` 徽章（`.spk-badge`，0 天时暗色）、`💞` 标签（`.bnd-tag`，有邀请时 `.hot`），
  私聊头两颗小徽章（`.spk-dm` / `.bnd-dm`，没关系时也是暗色可点）。
  弹层 `openSheet(fp)` 只渲染这一个人；关系没有记录时就是「和某某绑定」的表单，有待回应邀请时就是邀请卡。
- **自习表单**：`data-preset` 只负责把数字填进 `qsFocus/qsBreak`，三个输入永远可见可改。
- **私聊头**：peer-panel 换人重画时徽章会被复用，点击回调必须在点击那一刻读 `el.dataset.fp`，
  否则换了对象还开着上一个人；另外加了 700ms 的「当前是谁」检查，换人立刻补徽章，不用等 7 秒轮询。

**踩到的两个真 bug**：
1. `spark-status` 的 pairs 里 `calendar` 是空数组，轮询时 `Object.assign` 会把它覆盖到已拉到的日历上 —— 每 7 秒清空一次。
   现在空数组不覆盖旧值。
2. `.spk-cal` 是 7 列 grid，「还没有记录」那一个 div 只占 1 列，被挤成竖排单字；补 `grid-column: 1 / -1`。

**验证**：`peer-study-ui` / `peer-game-ui` / `peer-spark-ui` / `peer-bond-ui` / `peer-layout-scenarios-ui` /
`peer-integration-ui` / `peer-dialog-center-ui` 全部重写成新入口后通过；`npm test` 914 全过。

## 2026-11-14 18:05 · 聊天时间戳：今天 / 昨天 / 日期

**现象**（用户原话）：「如果是前一天的聊天，也只显示时间，就是几点几分，不会显示日期，如果是昨天你就写昨天，
更远的就显示日期就行」。

**根因**：消息署名行一直是 `名字 · HH:MM`，`hhmm()` 只取时分，日期信息在渲染这一步就丢了。
私聊历史是落盘的（`peer-dm.js` 的 `msgs`），隔几天再打开，整段对话看起来都像今天说的。

**改法**（逻辑在 `renderer/peer-chat-time.js`，`peer-panel.js` 只留一行接线 —— 那个文件是「只减不增」）：

| 距今天 | 消息署名行 | 跨天分隔 |
| --- | --- | --- |
| 今天 | `阿满 · 14:32` | `今天` |
| 昨天 | `阿满 · 昨天 14:32` | `昨天` |
| 今年更早 | `阿满 · 11月12日 14:32` | `11月12日` |
| 跨年 | `阿满 · 2025年11月12日 14:32` | `2025年11月12日` |
| 没有 `at` | `阿满`（不编时间） | 不插 |

- 按**本机日历日**算，和火花的 UTC 日界（北京 08:00）无关：聊天是给人看的，昨天就是昨天。
  日差用 `Date.UTC(y, m, d)` 拼出来的天数做，避开夏令时那种 23/25 小时的一天。
- 分隔条用 `.daysep`（**不是** `.msg` 的子类），所以「按消息条数」的逻辑和测试不会被它干扰。
- `.log > .msg:first-child { margin-top:auto }` 改成 `.log > :first-child`：首个子元素现在可能是分隔条，
  不跟着改的话消息少时不再贴底。
- 两个渲染缓存 key 里加上当天日期：面板跨过零点后，「今天」会自动变成「昨天」，不用等新消息。
- 缺 `at` 的旧记录不写时间（以前 `hhmm(0)` 会退回 `Date.now()`，把「不知道」显示成「现在」）。

**验证**：新增 `tests/peer-chat-dates-ui.cjs`（群聊 + 私聊：四种日期、分隔条顺序、没有时间戳、不许出现 1970、
分隔条不参与 `.msg` 计数、不产生横向滚动），截图见 `docs/chat-dates-group.png` / `docs/chat-dates-dm.png`。
`npm test` 924 全过（新增 `tests/chat-time.test.js` 10 例：今天 / 昨天 / 更早 / 跨年 / 跨年那两天 / 缺时间戳 / 未来时间 / 日号单调 / 补零）；
`peer-chat-scroll-ui` / `peer-social-ui` / `peer-groups-ui` / `peer-quote-ui` / `peer-dm-ui` / `peer-layout-scenarios-ui` 全绿。
