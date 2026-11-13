# 代码体检与工作区整理（2026-11-13）

> 状态：**体检完成、工作区清理完成；业务代码一行未动**。
> 这份文档回答三个问题：现在有哪些 smell、文件分层到什么程度、下一步怎么拆才不炸。
> 相关：`AGENTS.md`（改动登记与验收）、`docs/peer-online-plan.md`（联机 2.0 边界）。

---

## 0. 结论

1. **没有失控的重复代码**。跨文件重复只有 13 处（6 行窗口），集中在私聊/群聊/房间记录的
   消息清洗，属于「同一份数据在三个入口各写了一遍」，不是复制粘贴失控。
2. **真正的问题是两个上帝模块**：`main.js`（5907 行、91 个 IPC、9 个窗口、128 个模块级状态）
   和 `renderer/peer-panel.js`（4500 行、114 个函数、134 个事件监听）。
3. **目录是「平铺」而不是「分层」**：主进程 40+ 个文件全在 `desktop-pet/` 根目录，
   渲染层 24 个文件全在 `renderer/`，靠文件名前缀（`peer-` / `diet-`）表达归属。
4. **现在不适合硬拆**。联机功能还在迭代，拆窗口和 IPC 会和功能改动抢同一批代码；
   而且增量包脚本 `tools/release-pet.js` 只收主进程根目录一层文件，
   代码一进 `src/` 就会**从更新包里消失**——这是必须先解决的硬约束，不是风格问题。

这一轮做了三件低风险的事：归档 27 个临时文件、加 `npm run check` 体检脚本、
补 `.editorconfig`。业务代码没动，563 项测试仍全绿。

---

## 1. 量化基线

`node tools/health.js` 的输出（2026-11-13）：

| 指标 | 数值 |
| --- | --- |
| JS 文件（含 tests/tools） | 150 |
| 总行数 | 47320 |
| 产品代码文件 | 72 |
| 主进程 IPC 通道 | 91 |
| 测试文件 / 断言 | 61 / 563 |
| 跨文件重复块（6 行窗口） | 13 |

IPC 按域分布：

| 域 | 通道数 |
| --- | --- |
| peer | 26 |
| pet | 14 |
| wardrobe | 7 |
| settings | 6 |
| diet | 6 |
| update | 5 |
| welcome | 5 |
| note | 5 |
| 其余（todo / pomo / focus / bridge / mic / chat / appearance） | 各 1–2 |

最大的产品文件：

| 行数 | 文件 |
| --- | --- |
| 5907 | `main.js` |
| 4500 | `renderer/peer-panel.js` |
| 1868 | `renderer/peer-net.js` |
| 1311 | `renderer/motion-epic.js` |
| 1201 | `renderer/peers.js` |
| 1169 | `renderer/pomo-panel.js` |
| 985 | `peer-dm.js` |
| 965 | `diet-engine.js` |
| 946 | `renderer/pet.js` |
| 653 | `peer-mail-service.js` |

---

## 2. 上帝模块

### 2.1 `main.js`：一个文件装下了整个主进程

证据：

- **9 个 `new BrowserWindow`**：主窗、联机面板、设置、衣橱、番茄钟、待办、饮食、欢迎、便签
  （行 249 / 1974 / 3372 / 3418 / 3450 / 3498 / 3600 / 3646 / 3971）。
- **91 个 IPC 入口**（34 个 `handle` + 57 个 `on`），从行 193 一直排到 4661。
- **128 个模块级 `let/const`**：窗口引用、定时器、拖拽状态、缓存、业务引擎实例全在同一层作用域。
- **职责关键词密度**：`peer` 558 次、`focus` 106、`diet` 99、`window` 96、`friend` 80、
  `update` 62、`mail` 56、`wardrobe` 55、`todo` 44、`tray` 26。

它不是「一个入口文件」，是「入口 + 窗口管理 + 托盘 + 快捷键 + 拖拽吸附 + 联机网关 +
饮食/番茄钟/待办/衣橱的 IPC + 更新器 + 协议校验」的合集。

**为什么这是问题**：任何功能改动都要打开同一个 5900 行文件；两个分支同时动它必冲突；
它无法被单测（测试只能通过 IPC mock 间接测）；新接手的人不知道某个函数该放哪。

### 2.2 `renderer/peer-panel.js`：一个文件装下了整个社交产品

证据：

- 114 个函数，覆盖：侧栏好友/群列表、私聊、语音录制与播放、图片灯箱、消息菜单、
  群信息抽屉、建群向导、邀请、成员名册、头像与名片、外观、免打扰、聊天记录。
- 134 个 `addEventListener`，25 个 `querySelector`。
- 关键词密度：`chat` 227、`group` 207、`friend` 165、`emoji` 84、`avatar` 59、`invite` 55。

它是「面板壳 + 聊天页 + 好友页 + 群页 + 名片页 + 语音组件 + 图片查看器」的合集。
`peer-panel.html` 只引 3 个脚本，主要逻辑全压在这一个文件里。

### 2.3 为什么这一轮不拆

三个现实原因：

1. **正在迭代**。群聊、名册、离线信箱这几天还在改，拆出去的文件会和功能改动抢同一批行。
2. **测试形态不匹配**。现有 563 项测试以纯逻辑和 IPC 为主，面板拆成多文件后，
   没有 DOM 测试框架，拆完只能靠手工截图验收，风险高于收益。
3. **发版脚本有硬约束**（下一节）。不先改打包逻辑就移动文件，增量更新会缺代码。

---

## 3. 冗余与重复

### 3.1 重复块 13 处

| 处数 | 文件对 | 内容 |
| --- | --- | --- |
| 4 | `peer-dm.js` <-> `peer-room-chat.js` | 消息落盘/读取、字段清洗 |
| 3 | `peer-groups.js` <-> `peer-room-chat.js` | 记录结构调整 |
| 2 | `peer-dm.js` <-> `peer-groups.js` | 名册/消息字段清洗 |
| 1 | `diet-vision.js` <-> `main.js` | 图片解码兜底 |
| 1 | `peer-mail-service.js` <-> `peer-mail-transport.js` | 连接状态处理 |
| 1 | `peer-dm.js` <-> `peer-proto.js` | 文本截断 |
| 1 | `peer-discovery.js` <-> `peer-proto.js` | 中继 URL 解析兜底 |

评价：**不严重，不值得单独一轮重构**。这些重复大多带上下文差异（私聊按好友 fp 存、
群聊按 roomId 存、房间记录有 20 房上限），硬抽成一个通用 store 反而会引入参数分支。
正确做法是「下次改到哪个文件，顺手把那一处抽成 `peer-store.js`」，而不是现在集中改。

### 3.2 同构的窗口 IPC

8 个面板窗口各自注册了一遍同样的四件事：

```js
ipcMain.on('wardrobe:dragStart', () => startFollow(wardrobeWin));
ipcMain.on('todo:dragStart',     () => startFollow(todoWin));
ipcMain.on('welcome:dragStart',  () => startFollow(welcomeWin));
ipcMain.on('diet:dragStart',     () => startFollow(dietWin));
ipcMain.on('note:dragStart',     ...);
ipcMain.on('pet:dragStart',      ...);
ipcMain.on('settings:dragStart', () => startFollow(settingsWin));
ipcMain.on('pomo:dragStart',     () => startFollow(pomoWin));
```

`open / close / dragStart / dragEnd / resize` 五件套在 8 个窗口上重复约 40 个 handler。
这是**最值得优先消除的重复**，因为它是机械重复，不涉及业务语义。

### 3.3 死代码

体检脚本只报了一个 `live-relay.local.js`，确认是本地中继调试文件（`.local.js` 已被
`.gitignore` 忽略），不是产品代码。**没有发现真正没人用的模块**。

`renderer/cloud-theme.js` 不被任何 HTML 直接引用，但 `theme.js:181` 用
`new URL('./cloud-theme.js', location.href)` 动态注入，属于正常用法，不要删。

---

## 4. 文件分类与分层

### 4.1 现状

```
desktop-pet/
  main.js                  ← 5907 行，入口 + 窗口 + IPC + 业务
  peer-*.js (30 个)        ← 协议、身份、好友、私聊、群、邮件、恶作剧、语音…
  diet-*.js (3 个)
  focus-engine.js
  overlay-*.js
  app-watch.js / autostart.js / bridge.js / stage.js / reminder-parse.js
  renderer/                ← 24 个 js + 12 个 html，平铺
  tests/                   ← 61 个测试，按模块命名，清晰
  tools/                   ← 18 个脚本，按用途命名，清晰
```

**分类靠文件名前缀，不靠目录**。好处是 `ls peer-*` 能一次看全联机模块；
坏处是「协议层」「传输层」「社交层」「平台适配层」在文件系统上没有边界，
新人无法从目录判断依赖方向，也无法阻止 `peer-mail-*` 反向依赖 `peer-panel`。

渲染层更明显：`index.html` 引 18 个 `<script>`，`peers.html` 引 13 个。
加载顺序就是依赖顺序，没有模块系统。这是 2010 年代的写法，但**能跑、好调试**，
不是必须马上换。

### 4.2 目标结构

```
desktop-pet/
  src/
    main/
      index.js              # 只做 app 生命周期与组装，目标 <300 行
      windows/
        pet-window.js
        panel-host.js       # 统一 open/close/dragStart/dragEnd/resize + 位置记忆
        note-window.js
      ipc/
        peer.js  diet.js  focus.js  todo.js  wardrobe.js  settings.js  update.js  pet.js
      peer/
        protocol/           # proto, schema, identity, shortid, version
        room/               # hub, lobby, snapshot, panel-place, prank, voice
        social/             # dm, friends, groups, room-chat, avatar
        mail/               # mail-crypto, transport, inbox, rotate, service, binding
      features/
        diet/  focus/  todo/  wardrobe/
      platform/
        autostart.js  app-watch.js  shortcut-manager.js  overlay-hit.js  overlay-mouse.js
    preload/
      index.js
    renderer/
      shell/                # index.html, shim, theme, motion
      peers/                # peers, peer-net, peer-scenes, peer-extra, peer-layout
      panel/                # peer-panel 拆成 chat / members / groups / profile / settings
      features/             # diet, pomo, todo, wardrobe, note, settings
    shared/
      constants.js          # 窗口尺寸、时间常量、皮肤列表
      protocol.js           # 纯协议（现 peer-proto 的一部分）
  tests/
  tools/
```

原则只有一条：**依赖只能向下**。
`renderer` 不依赖 `main`，`main/peer` 不依赖 `main/windows`，`shared` 谁都能用但不依赖任何人。

### 4.3 迁移顺序（不能一次 `mv`）

| 阶段 | 内容 | 前置 | 风险 | 可验证性 |
| --- | --- | --- | --- | --- |
| 0（已完成） | 体检脚本 + 工作区归档 + editorconfig | 无 | 无 | `npm run check`、`npm test` |
| 1 | 改 `release-pet.js` 的 `collect()`，支持 `src/` 递归；补 `release-files` 测试 | 无 | 低 | 单测 |
| 2 | `main.js` 拆出 `windows/panel-host.js`，消掉 8 组重复 IPC | 阶段 1 | 中 | 手工开 8 个窗口 + 设置页测试 |
| 3 | `main.js` 按域拆 `ipc/*.js`，入口收敛到 <1500 行 | 阶段 2 | 中 | `tests/ipc-channels.test.js` + 手工 |
| 4 | `peer-*.js` 按 `protocol/room/social/mail` 移入 `src/main/peer/` | 阶段 1 | 中高 | 全量 563 测试 |
| 5 | `peer-panel.js` 拆 `panel/*`，用 `window.__QC.panel` 命名空间 | 阶段 4 | 高 | 截图 + 手工回归 |
| 6 | 渲染层改 esbuild 打包，去掉 18 个 `<script>` | 阶段 5 | 中 | 全窗口截图 |

**阶段 1 是硬前置，不是可选项。** 现在 `release-pet.js` 的 `collect()` 只收：

```js
for (const name of fs.readdirSync(ROOT)) { ... if (!/\.(js|cjs|vbs|cmd|json)$/.test(name)) continue; }
walk('renderer', files);
```

主进程代码一旦进 `src/`，增量包不会包含它——用户更新后仍是旧代码，而且不会报错。
所以任何目录迁移之前，先把 `collect()` 改成「根目录文件 + `src/` 递归 + `renderer/` 递归」，
并让 `tests/release-files.test.js` 断言 `src/main/index.js` 在产物列表里。

### 4.4 为什么不做这些

| 不做 | 理由 |
| --- | --- |
| 迁移到 TypeScript | 47k 行存量，迁移期无法发版；当前收益主要是类型，不是结构 |
| 引入 ESLint 全量规则 | 第一次跑会有上千条警告，淹没真问题；要加就只开 `no-unused-vars` / `no-undef` |
| 换 React / Vue | 渲染层是命令式 DOM，重写成本远大于收益；桌面宠物不需要虚拟 DOM |
| monorepo 拆分 | 两个产品已经在一个仓库里，再拆只会增加发布复杂度 |
| 为了「正式」加 CI 跑 563 测试 | 本地 `npm test` 28 秒，先做 pre-push 门禁即可；CI 等有外网机器再说 |

---

## 5. 这一轮实际做了什么

### 5.1 工作区归档

根目录 27 个一次性产物移到 `_scratch/2026-11-13/`，按用途分四组：

| 目录 | 内容 | 数量 |
| --- | --- | --- |
| `gen/` | `_genbubble` `_genchain` `_genchain2` `_genessay` `_genicon` `_genpet` `_genshot` | 7 |
| `design/` | 皮肤预览图 `_newskin-*`、背景图、聊天预览图 | 13 |
| `proto/` | `_test-bubble.html`、`_test-chain*.html`、`_test-essay.html`、`_shot.html` | 5 |
| `misc/` | 两份测试输出 | 2 |

**保留在根目录的 5 个工具文件**（README 里有说明，是仍在用的工具）：

- `_gentest.js`（依赖 `_test-harness.html`，所以后者也保留）
- `_gencodecheck.js`
- `_genbridge.js`
- `_genvision.js`

**另有 3 个被 Git 跟踪的实验文件没动**：`_probe-yuketang.js`、`_runharness.js`、
`_zoom-cloud.html`。移动它们会变成删除提交，等下一轮决定是保留还是一起归档。

**没动 tracked 的预览页**：`安装说明.html`、`本地测试卷.html`、`机器人预览.html`、
`面板预览.html`、`frame-lab.html`、`frame-only-lab.html` 都被 README 或文档引用，
移动会断链，留给下一轮决定是否建 `preview/`。

`.gitignore` 新增 `/_scratch/`，归档目录不会误提交。

### 5.2 体检脚本

新增 `tools/health.js`，零依赖，只读：

```bash
npm run check          # 报告，永远退出 0
npm run check:strict   # 有 ERROR 时退出 1，给发版前用
node tools/health.js --json
```

它检查四件事：单文件行数（1200 警告 / 3000 错误）、IPC 通道数与域分布、
没有入口引用的模块、6 行窗口的跨文件重复。

### 5.3 编辑器约定

新增 `.editorconfig`：UTF-8、CRLF（与现有工作区一致）、2 空格、文件末尾换行。

### 5.4 验证

- `npm test`：563 通过 / 0 失败（28 秒）
- `npm run check`：2 个 ERROR（`main.js`、`peer-panel.js`），3 个 WARN
- `git status`：只显示 `DEVLOG.md`、`.gitignore`、`.editorconfig`、`tools/health.js`、
  `desktop-pet/package.json` 和本文档；归档文件全部被忽略

---

## 6. 建议的下一轮

**先做阶段 1 + 阶段 2，一轮做完**：

1. 改 `release-pet.js` 的 `collect()`，让它认识 `src/`（纯脚本改动，有测试）；
2. 抽 `main/windows/panel-host.js`，把 8 个面板窗口的 `open/close/dragStart/dragEnd/resize`
   收成一个 `bindPanel(win, name, opts)`；
3. 本轮不移动 `peer-*.js`，只是让 `main.js` 少 300–400 行。

这样做的收益是「重复 IPC 消失 + 为后续迁移铺路」，风险是「窗口行为回归」，
所以验收必须开 8 个窗口各拖一次、关一次、记一次位置。

**不要在同一轮做阶段 3 以后的事**。一次只动一层，出问题能定位。

---

## 7. 附：体检输出

```
桌宠代码体检 · 2026/11/13
文件 150 个，共 47320 行；产品代码 72 个文件
IPC 通道 91 个：peer 26 · pet 14 · wardrobe 7 · settings 6 · diet 6 · update 5 · welcome 5 · note 5

ERROR  main.js 5907 行（阈值 3000）
ERROR  renderer/peer-panel.js 4500 行（阈值 3000）
WARN   renderer/peer-net.js 1868 行（阈值 1200）
WARN   renderer/motion-epic.js 1311 行（阈值 1200）
WARN   renderer/peers.js 1201 行（阈值 1200）

跨文件重复：13 处（6 行窗口）
```
