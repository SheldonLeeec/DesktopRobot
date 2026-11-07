# 桌宠 0.18.0 联机 · 验证记录

日期：2026-11-06
范围：互联网好友房的地基（房间、身份、访客层、入场、位置同步、聊天）

## 环境

| 项 | 值 |
|---|---|
| 系统 | Windows（win32） |
| Electron | 45.2.1 |
| Node（开发用） | 22.22.2 |
| trystero | 0.26.0（打包成 IIFE，74.2 KB，sha256 `272d37ca…9086b`） |
| 显示器 | 单屏 1920×1080，缩放 100% |
| 网络 | 家用宽带（未用代理） |

## 自动化

```bash
cd desktop-pet
npm test
```

结果：**134 条全绿**，其中新增 42 条：

- `tests/peer-schema.test.js` 10 条：字段白名单、类型/范围/枚举、字素截断、密钥字段不进快照
- `tests/peer-proto.test.js` 20 条：信封校验、`__proto__` 拒绝、深度/长度上限、seq 单调、
  事件去重与 TTL、令牌桶、4 人房拒绝第 5 人、心跳超时/复活、坐标归一化、版本比较
- `tests/peer-identity.test.js` 12 条：指纹稳定性、加密落盘、safeStorage 不可用不写明文、
  签名/验签、篡改拒绝、邀请码编解码、旧 QC1 拒绝、挑战串双方一致

## 离线截图

| # | 文件 | 命令 | 验证点 |
|---|---|---|---|
| 1 | `01-fake-three-peers.png` | `PEER_FAKE=1 PEERS_SHOT=… electron .` | 三只假成员位置、皮肤、配饰、昵称牌、背景透明 |
| 2 | `02-entrance-portal.png` | `PEER_FAKE_ENTRANCE=portal …` | 传送门光环、宠物从 0.12 倍放大、排队成员不提前出现 |
| 3 | `03-entrance-door.png` | `PEER_FAKE_ENTRANCE=door …` | 门框/门板/门把手、门内深色开口、宠物压在道具之上 |
| 4 | `04-settings-peer-tab.png` | `SETTINGS_SHOT=… SETTINGS_PANE=peer …` | 四个 tab 不换行、联机分页字段与开关、成员列表区域 |
| 5 | `05-chat-window.png` | `CHAT_SHOT=… …` | 对象选择、输入框、发送、12 个表情、提示文案 |

## 真机双开

两个独立档案同时启动：

```bash
PET_TMP_PROFILE=neta electron .
PET_TMP_PROFILE=netb electron .
```

两边 `config.json` 预置同一个邀请码，`peerAutoJoin: true`。

| # | 文件 | 验证点 | 结果 |
|---|---|---|---|
| 6 | `06-net-a-sees-b.png` | A 的访客层里出现 B 的桌宠「甲乙」 | ✅ |
| 7 | `07-net-b-sees-a.png` | B 的访客层里出现 A 的桌宠「阿满」 | ✅ |
| 8 | `08-chat-bubble.png` | A 发「联机自测」，B 屏上 A 的桌宠头顶出现「阿满：联机自测」 | ✅ |
| 9 | `10-duo-highfive.png` | A 触发击掌，B 屏上的远端桌宠跳到半空（`stats.played` 从 1 变 2） | ✅ |
| 10 | `11-prank-giant.png` | 视觉恶作剧「巨人踩踏」：一只放大到 3 倍，脚下有扩散尘土环 | ✅ |
| 11 | `12-settings-update.png` | 设置页联机分页底部的自动更新区（方式/频率/版本/检查/回滚） | ✅ |
| 12 | `13-entrance-edge.png` | 边缘入场：一只从左、一只从右走进来，位置在半途 | ✅ |
| 13 | `14-duo-contact.png` | 替身接触：本体隐藏、替身出场、两只走向中点、头顶星芒 | ✅ |
| 14 | `15-settings-network.png` | 网络进阶区：自定义中继、TURN 服务器、替身接触开关 | ✅ |
| 15 | `16-full-room-8.png` | 8 人满房：全部入场后间距均匀、无重叠、无裁切 | ✅ |
| 16 | `17-overlap-spread.png` | 4 人报同一坐标：自动向左摊开，昵称牌完整 | ✅ |
| 17 | `18-mesh-4-real.png` | 4 个真实实例联机：每边 3 名成员，间距 78px，不重叠 | ✅ |
| 18 | `19-appearance-sync.png` | 换装同步：A 中途改成薄荷绿+皇冠，B 屏上跟着变 | ✅ |

两边都记录到 `peers-count: 1`、`stats.played: 1, settled: 1`，渲染层 `__petErrors` 为空。

**这一步同时验证了公开信令可达性**：两个实例通过公共 Nostr 中继发现对方，
用 WebRTC 建立数据通道，Ed25519 握手验签通过（未验签的成员不会进快照）。
这是原方案里风险最高的一步，本机网络下通过。

## 自动更新链路（本地模拟 GitHub，不联网）

```bash
node tools/release-pet.js "自测"
# → dist/desktop-pet-0.18.0.zip（55 个文件 / 268.9 KB）+ manifest + sig
```

用一个本地 HTTP 服务模拟 GitHub Releases 的 JSON 和三个资产：

| 场景 | 结果 |
|---|---|
| 正常升级（0.17.0 → 0.18.0） | `{ok:true, state:'staged'}`，staging 下 22 个顶层条目，逐文件哈希全匹配 |
| 篡改 zip 第 100 字节 | `{ok:false, reason:'zip-hash'}`，拒绝安装 |
| manifest 路径 `../x` | `verifyManifest` 返回 `path`，单测覆盖 |
| Electron 主版本不符 | 返回 `electron`，拒绝热更新 |

## 未验证 / 已知限制

| 项 | 状态 |
|---|---|
| 跨网络（一端手机热点、一端家用 WiFi） | **未验证** |
| 对称 NAT / 公司网 | **未验证**；TURN 配置项已做（设置页可填），但没有真实 TURN 服务器可测 |
| 8 人满房 | 已验证：假数据 8 只渲染 + 真实 8 实例联机（每边 7 名成员） |
| 多显示器 | 未实现，只覆盖桌宠所在那块屏 |
| 双人协同动画 | 已验证：击掌/传球走「替身接触」，两只真的走到一起 |
| 恶作剧 L1 视觉 | 已验证（巨人踩踏截图） |
| 恶作剧 L3 移鼠标 | 已验证：`-Dx 0 -Dy 0` 跑完 20 步，退出码 0，光标回到原坐标 |
| 恶作剧 L2 晃窗口 | 已验证：晃自己的桌宠窗，脚本回读确认 `moved=8 restored=True` |
| 自动更新 check / 验签 / 解压 / 回滚 | 已验证（本地模拟 GitHub + 篡改包拒绝） |
| 自动更新 auto 替换 | 已验证（临时目录里真跑：替换 → 备份 → 标记 → 重启回执 → 回滚） |
| macOS / Linux | 不支持（沿用 `launch.vbs` / PowerShell） |

## 复现命令

```bash
# 单测
npm test

# 三只假成员
PEER_FAKE=1 PEERS_SHOT=out.png ./node_modules/.bin/electron .

# 传送门 / 推门 / 边缘走进来
PEER_FAKE=1 PEER_FAKE_ENTRANCE=portal PEERS_SHOT=out.png PEERS_SHOT_MS=900 ./node_modules/.bin/electron .
PEER_FAKE=1 PEER_FAKE_ENTRANCE=door   PEERS_SHOT=out.png PEERS_SHOT_MS=1600 ./node_modules/.bin/electron .
PEER_FAKE=1 PEER_FAKE_ENTRANCE=edge   PEERS_SHOT=out.png PEERS_SHOT_MS=600 ./node_modules/.bin/electron .

# 换装同步：两个实例，A 在第 8 秒换装
PET_TMP_PROFILE=mesh0 PEER_LOOK_TEST=1 PEERS_SHOT=a.png PEERS_SHOT_MS=14000 ./node_modules/.bin/electron .
PET_TMP_PROFILE=mesh1 PEERS_SHOT=b.png PEERS_SHOT_MS=14000 ./node_modules/.bin/electron .

# 多人报同一坐标时的摊开（PEER_FAKE_SAME=1）
PEER_FAKE=1 PEER_FAKE_COUNT=4 PEER_FAKE_SAME=1 \
  PEERS_SHOT=out.png PEERS_SHOT_MS=9000 ./node_modules/.bin/electron .

# 8 人满房（等 12 秒让全部入场）
PEER_FAKE=1 PEER_FAKE_COUNT=8 PEER_FAKE_ENTRANCE=entrance_fade \
  PEERS_SHOT=out.png PEERS_SHOT_MS=12000 ./node_modules/.bin/electron .

# 恶作剧 L2 自测：晃自己的桌宠窗，输出 moved/restored
PEER_SHAKE_SELFTEST=1 ./node_modules/.bin/electron .

# 替身接触（击掌）
PEER_FAKE=1 PEER_FAKE_ENTRANCE=entrance_fade PEER_FAKE_DUO=duo_highfive \
  PEERS_SHOT=out.png PEERS_SHOT_MS=3620 ./node_modules/.bin/electron .

# 设置页联机分页（SETTINGS_SCROLL=1 滚到底，看网络进阶和更新区）
SETTINGS_SHOT=out.png SETTINGS_PANE=peer SETTINGS_SCROLL=1 ./node_modules/.bin/electron .

# 聊天窗
CHAT_SHOT=out.png ./node_modules/.bin/electron .

# 诊断日志
PEER_DIAG=1 ./node_modules/.bin/electron .   # → %TEMP%/pet-peer.log
```

## 一条关于截图的经验

`capturePage` 抓到的是**稍早的合成帧**，刚插入的元素（比如击掌那一下的星芒）
经常还没进这一帧。第一眼会以为「元素没画出来」，其实计算样式、层级、祖先链都正常。

判断办法：提前一两秒往页面里塞一个同样位置、同样定位方式的色块，
如果它出现了，就说明是截图滞后，不是渲染问题。验收动画时把截图时间往后挪
（星芒 0.9 秒后才截），或者让效果本身持续更久。
