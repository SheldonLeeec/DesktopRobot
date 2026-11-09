# QuizCopilot 桌宠 · macOS 移植方案

> 基线版本：桌宠 `0.23.0` / 浏览器扩展 `1.29.2`
> 目标平台：macOS 13+（Apple Silicon 为主，兼容 Intel）
> 文档性质：移植前的技术评估，不含已落地的代码改动
> 结论一句话：**扩展几乎零改动；桌宠的动画、答题、番茄、饮食、联机协议可以大面积复用，但“窗口外壳 + 系统集成 + 分发更新”这三层需要按 macOS 重写；有 3 类能力在 macOS 上无法等价实现，只能降级或换交互。**

> **怎么读这份文档：**
> - 只想判断“能不能做、值不值得做”：看第 0、5、11 节。
> - 准备动手改代码：看第 2、3、4、6、7、8 节。
> - 只关心打包、签名、自动更新：看 4.7、4.8、第 7 节。

---

## 0. 先看结论

### 0.1 四类分级

| 标记 | 含义 | 处理方式 |
|---|---|---|
| ✅ | 原样复用 | 不改代码，最多改文案 |
| 🟡 | 小改 | 改路径、文案、快捷键、字体、配置 |
| 🟠 | 需要 macOS 实现 | 保留接口，重写系统调用层 |
| ⚫ | 不需要 | Windows 专用，macOS 直接删掉 |
| 🔴 | 无法等价 | 只能替代、降级，或明确告诉用户“macOS 不支持” |

### 0.2 总览

| 能力 | 现状实现 | macOS 可行性 | 结论 |
|---|---|---|---|
| 扩展读题 / 作答 / 回填 | Chrome MV3 content script | 同 | ✅ |
| 扩展的悬浮机器人 / 面板 / 衣橱 / 番茄 | DOM + CSS | 同 | ✅ |
| 桌宠的 22 个快速动作、16 个史诗表演 | CSS/JS 动画 | 同 | ✅ |
| 桌宠的番茄钟 / 待办 / 饮食 / 提醒 | 主进程 + 本地 JSON | 同 | ✅ |
| 联机协议、Ed25519 身份、好友、聊天、图片 | WebRTC + Node crypto | 同 | ✅（注意本地网络权限） |
| 透明、无边框、置顶、点击穿透窗口 | BrowserWindow | 有平台差异 | 🟠 |
| 菜单栏图标 / 托盘菜单 / 系统通知 | Tray + Notification | 有平台差异 | 🟠 |
| 前台应用监听（“他在干什么”） | PowerShell 读 `GetForegroundWindow` | 无直接等价 | 🟠 |
| 恶作剧 L1（巨人踩踏 / 探头 / 假光标） | 覆盖层动画 | 同 | ✅ |
| 恶作剧 L2（晃前台窗口）/ L3（抢鼠标） | PowerShell + user32 | 受 TCC 权限限制 | 🔴 / 🟠 |
| 开机自启 | `setLoginItemSettings` | 需签名 + 公证 | 🟠 / 🔴 |
| 自动更新 | PowerShell + robocopy + VBS | 需重写脚本 | 🟠 |
| “客人不进截图” | `setContentProtection(true)` | ScreenCaptureKit 可绕过 | 🔴 |
| 绿色包启动器 | `launch.vbs` / `start.cmd` | 需 `.command` / `.app` | 🟠 |
| 测试 / 诊断脚本 | 大量 `.ps1` | 需重写或删除 | 🟠 / ⚫ |

### 0.3 三个必须先做的决策

1. **分发路线**：绿色目录版（不买 Apple 开发者账号）还是签名 `.app` / DMG（$99/年 + 公证）？
2. **更新架构**：只更新“外置程序文件”（几百 KB，保留 Electron 本体），还是整包替换 `.app`（100–200 MB）？
3. **恶作剧 L2/L3**：macOS 上是否保留？保留就必须引导用户授予“辅助功能”权限，无法默认静默可用。

这三项决定了后面 60% 的工作量，详见第 7、8 节。

---

## 1. 项目盘点：到底有哪些东西要搬

### 1.1 两个交付物

| 交付物 | 目录 | 技术栈 | 体积 | 移植性质 |
|---|---|---|---|---|
| 浏览器扩展 | `quiz-copilot/` | Chrome MV3、原生 JS、零构建 | 约 500 KB | 几乎不用动 |
| Electron 桌宠 | `desktop-pet/` | Electron 45、原生 JS、零构建 | 源码约 1.5 MB；带 Electron 运行时约 380 MB | 主要工作量 |

### 1.2 桌宠的五个层次

```
desktop-pet/
├─ ① 窗口外壳        main.js / peer-hub.js / stage.js / overlay-hit.js
├─ ② 系统集成        app-watch.js / peer-prank.js / peer-update.js / shortcut-manager.js
├─ ③ 业务逻辑        focus-engine.js / diet-*.js / reminder-parse.js / wardrobe-bounds.js
├─ ④ 联机            peer-proto / peer-net / peer-friends / peer-identity / peer-schema
└─ ⑤ 渲染层          renderer/*.html / *.js / *.css / motion*.js
```

移植难度基本是 **① > ② > ③ ≈ ④ ≈ ⑤**。③④⑤ 里几乎没有系统调用，是这次移植最大的“可复用资产”。

### 1.3 关键文件规模

| 文件 | 行数 | 角色 | 移植判断 |
|---|---:|---|---|
| `main.js` | 4060 | 窗口、托盘、IPC、配置、生命周期 | 🟠 需要按平台拆分支 |
| `peer-hub.js` | 472 | 全屏透明访客层 | 🟠 窗口参数要改 |
| `app-watch.js` | 261 | 前台应用监听 | 🟠 整个实现换掉 |
| `peer-prank.js` | 355 | 恶作剧执行器 | 🟠/L2L3 需权限 |
| `peer-update.js` | 604 | 自动更新 | 🟠 脚本层重写 |
| `peer-identity.js` | 约 330 | 身份与密钥 | 🟡 safeStorage 注意签名 |
| `bridge.js` | 208 | 本机 WebSocket 桥 | ✅ |
| `stage.js` | 135 | 表演扩窗 | ✅ |
| `overlay-hit.js` | 62 | 穿透判定纯函数 | ✅ |
| `renderer/motion-epic.js` | 约 3000 | 史诗动画 | ✅ |
| `renderer/peer-net.js` | 约 1100 | WebRTC 联机 | ✅ |

---

## 2. 可以完全不用的东西（Windows 专用）

下面这些在 macOS 上**没有保留价值**，直接删掉或留在 Windows 分支里即可。

### 2.1 启动器

| 文件 | 原因 |
|---|---|
| `desktop-pet/launch.vbs` | VBScript 是 Windows 脚本宿主，macOS 没有 |
| `desktop-pet/start.cmd` | 批处理，macOS 没有 |
| 包里“双击 launch.vbs”的所有说明 | 改为 `.command` 或 `.app` |

### 2.2 Windows 诊断脚本

| 文件 | 原因 |
|---|---|
| `desktop-pet/tools/win-top.ps1` | 用 user32 枚举顶层窗口，macOS 无等价 |
| `desktop-pet/tests/win-drag.ps1` | 模拟 Windows 原生拖动 |
| `desktop-pet/tests/win-style-probe.ps1` | 读 Windows 窗口样式 |
| `desktop-pet/tests/win-top-at.ps1` | 同上 |
| `desktop-pet/tests/inspect-native-input.ps1` | 检查 Windows 原生输入 |
| `desktop-pet/tests/inspect-pointer-target.ps1` | 同上 |
| `desktop-pet/tests/probe-visitor-input.ps1` | 同上 |

这些只服务于开发期诊断，不进整包；macOS 版可以完全不要，等需要时再写 `osascript` / `screencapture` 版本。

### 2.3 恶作剧的 PowerShell 实现（如果放弃 L2/L3）

| 文件/片段 | 原因 |
|---|---|
| `peer-prank.js` 里的 `SHAKE_PS` | 调用 `user32.dll` 的 `GetForegroundWindow` / `SetWindowPos`，macOS 没有 |
| `peer-prank.js` 里的 `CURSOR_PS` | 调用 `System.Windows.Forms.Cursor`，macOS 没有 |
| `ensureScript()` 的 UTF-8 BOM 逻辑 | 只为中文 Windows 的 PowerShell 5.1 服务，macOS 不需要 |
| `_ps()` 启动 `powershell.exe` | 同上 |

如果 L2/L3 在 macOS 上直接降级为“只播 L1 视觉”，这一整块都可以不进 macOS 构建。

### 2.4 自动更新的 Windows 实现

| 文件/片段 | 原因 |
|---|---|
| `peer-update.js` 的 `EXTRACT_PS` | 用 `System.IO.Compression` 解压，macOS 用 `ditto` / `unzip` |
| `_runScript()` 生成 `.ps1` + `.cmd` | macOS 用 `bash` / `zsh` |
| `robocopy` 备份 / 覆盖 / 回滚 | macOS 用 `ditto` / `rsync -a` |
| `_waitSelf()` 用 `Get-Process -Id` 等 PID | macOS 用 `kill -0` |
| `launch.vbs` 重启 | macOS 用 `open -n` 或启动器 |
| `_q()` 的 PowerShell 单引号转义 | 改为 shell 转义 |

### 2.5 其他 Windows 专用调用

| 位置 | 说明 |
|---|---|
| `main.js:3013` `app.setAppUserModelId(...)` | Windows 通知/任务栏分组专用；macOS 无意义，加平台判断 |
| `main.js:523-531` `tray.displayBalloon(...)` | `displayBalloon` 是 Windows-only API；macOS 用 `Notification` |
| `main.js:3116 / 3118 / 3133` 同上 | 更新提示也用了托盘气泡 |
| `main.js:112` `bottomReserve()` | 原本猜任务栏高度，现在恒返回 0，可直接删 |
| `main.js:116-118` 的 1px 撑大注释 | Windows 1.5 倍缩放特有；macOS 不需要，但保留无害 |
| `main.js:262 / 1853 / 1917 / 1965 / 2067` `setMenuBarVisibility(false)` | macOS 无菜单栏可隐藏，调用是 no-op，可加平台判断 |
| `main.js:250 / 1111 / 125` `skipTaskbar` | macOS 不能靠它隐藏 Dock 图标，改用 `app.setActivationPolicy('accessory')` |
| `settings.html:389` “登录 Windows 后自己起来” | 文案要改 |
| `pack-dist.js` 的 `Compress-Archive` | macOS 用 `ditto`，且必须保留符号链接与可执行位 |
| `release-pet.js` 的 `Compress-Archive` | 同上 |
| `_runharness.js:11-12` 的 Chrome 路径 | 改为 macOS 的 `/Applications/...` |

---

## 3. 可以原样保留的东西（移植的“免费资产”）

这一节很重要：**桌宠的大部分价值不在系统调用，而在渲染层和业务层。** 下面这些一行都不用改。

### 3.1 渲染层与动画

| 文件 | 内容 | 为什么能直接复用 |
|---|---|---|
| `renderer/pet.js` | 桌宠本体、表情、拖拽、摸头、结网 | 纯 DOM/CSS/JS，Chromium 渲染一致 |
| `renderer/motion.js` | 22 个快速动作 | CSS keyframes + transform |
| `renderer/motion-quick.js` | 快速动作编排 | 同上 |
| `renderer/motion-epic.js` | 16 个史诗表演 | 同上 |
| `renderer/scene-director.js` / `scene-registry.js` | 场景调度 | 同上 |
| `renderer/wardrobe.*` | 衣橱、帽子、耳朵、领结 | 同上 |
| `renderer/pomo-panel.js` | 番茄窗 | 同上 |
| `renderer/diet.*` | 饮食窗口 | 同上 |
| `renderer/todo.*` | 待办窗口 | 同上 |
| `renderer/peer-panel.*` | 好友与联机面板 | 同上 |
| `renderer/peers.*` / `peers.css` | 访客层渲染 | 同上 |
| `renderer/peer-scenes.js` | 入场、击掌、传球、恶作剧场景 | 同上 |
| `renderer/theme.css` / `wardrobe.css` | 视觉样式 | 同上 |

注意：字体栈已经以 `-apple-system` / `BlinkMacSystemFont` 开头，macOS 会优先用系统字体，基本不用改；建议补一个 `"PingFang SC", "Hiragino Sans GB"` 让中文更稳。

### 3.2 业务逻辑

| 文件 | 内容 | 平台依赖 |
|---|---|---|
| `focus-engine.js` | 番茄钟、任务、统计、提醒 | 无 |
| `diet-engine.js` / `diet-foods.js` / `diet-parse.js` / `diet-vision.js` | 饮食记录、食物库、图片分析 | 无（网络请求） |
| `reminder-parse.js` | 中文提醒解析 | 无 |
| `wardrobe-bounds.js` | 配饰边界计算 | 无 |
| `stage.js` | 表演扩窗的纯计算 + 状态机 | 只依赖 `screen`，跨平台 |
| `overlay-hit.js` | 穿透判定纯函数 | 无 |
| `shortcut-manager.js` | 快捷键注册与回退 | 无 |

这些都有单测，移植时可以直接跑 `npm test` 验证。

### 3.3 联机协议与网络

| 文件 | 内容 | 平台依赖 |
|---|---|---|
| `peer-proto.js` | 信封、校验、版本比较 | 无 |
| `peer-schema.js` | 配置白名单与校验 | 无 |
| `peer-identity.js` | Ed25519、邀请码、指纹 | `safeStorage`（有平台差异） |
| `peer-friends.js` | 好友关系、申请、审批 | 无 |
| `renderer/peer-net.js` | Trystero / WebRTC 房间 | 浏览器 API |
| `renderer/friend-net.js` | 好友通道 | 同上 |
| `renderer/vendor/trystero.js` | 预打包的传输层 | 同上 |

跨平台联机（Windows ↔ macOS）在协议层没有障碍，因为协议只交换字符串、坐标和外观 id；真正需要注意的是 macOS 的本地网络权限（见 4.9）。

### 3.4 浏览器桥

| 文件 | 内容 | 平台依赖 |
|---|---|---|
| `desktop-pet/bridge.js` | 127.0.0.1 WebSocket 服务 | 无 |
| `quiz-copilot/bridge.js` | 扩展侧连接与转发 | Chrome API |
| `quiz-copilot/background.js` | 模型调用、解析、注入 | Chrome API |
| `quiz-copilot/content/**` | 读题、答题、回填、面板、机器人 | 纯 DOM |

### 3.5 扩展本身

`quiz-copilot/` 整套 content script、popup、图标、测试页都可以直接在 macOS 的 Chrome / Edge / Brave / Arc 上加载。只有三处要动：

1. `manifest.json` 的 `commands` 里 `mac` 快捷键；
2. 安装说明里的浏览器路径（`edge://extensions` / `chrome://extensions`）；
3. 文案里的 `Ctrl` 改成 `⌘` / `⌥`（可选）。

### 3.6 纯 Node 测试

`tests/*.test.js` 里大部分是协议、schema、饮食、番茄、提醒、边界计算的纯函数测试，macOS 上 `node --test` 可以直接跑。需要改的只有：

- `peer-update.test.js` 里硬编码的 `win32`；
- 依赖 PowerShell 的 UI/原生输入测试（`.ps1` / `.cjs`）。

---

## 4. 必须修改的东西（逐项 + 具体做法）

这一节是移植的主体。每项都给出“现状 → macOS 问题 → 改法 → 验收点”。

### 4.1 窗口：透明、置顶、点击穿透、首次点击

**现状**（`main.js:236-264`）：

```js
win = new BrowserWindow({
  width: WIN_W, height: WIN_H,
  frame: false, transparent: true, backgroundColor: '#00000000',
  hasShadow: false, resizable: false, movable: true,
  minimizable: false, maximizable: false, fullscreenable: false,
  skipTaskbar: true, alwaysOnTop: true, show: false,
  webPreferences: { preload, contextIsolation: true, nodeIntegration: false, backgroundThrottling: false }
});
win.setAlwaysOnTop(true);
win.setIgnoreMouseEvents(true, { forward: true });
```

**macOS 上的差异：**

1. `skipTaskbar` 不能隐藏 Dock 图标。Dock 图标是应用级的，不是窗口级的。
2. `alwaysOnTop: true` 默认是 `floating` 层；在 macOS 上 `floating` ~ `status` 层位于 **Dock 之下**，如果桌宠贴在屏幕右下角，可能被 Dock 盖住。
3. 窗口默认只属于当前 Space；切换桌面、进入全屏应用后，桌宠会“消失”。
4. 应用未激活时，**第一次点击**只会激活应用，不会落到桌宠身上；需要 `acceptFirstMouse: true`。
5. `setIgnoreMouseEvents(true, { forward: true })` 在 macOS 上受支持（Electron 文档明确标注 macOS/Windows），但非聚焦窗口的 forwarded mousemove 不保证稳定；现有的 120ms 光标轮询兜底仍然必要。
6. 透明窗口 + 全屏覆盖层在 Retina（2x）下是巨大的图层，性能要实测。

**改法：**

```js
const isMac = process.platform === 'darwin';

// app ready 之后
if (isMac) {
  app.setActivationPolicy('accessory');   // 不进 Dock、不占菜单栏
  app.dock?.hide();                       // 双保险
}

win = new BrowserWindow({
  // ...原有参数
  skipTaskbar: true,          // macOS 无效果，保留无害
  alwaysOnTop: true,
  acceptFirstMouse: true,     // ★ macOS：第一次点击就落到页面
  roundedCorners: false,      // 透明窗口不需要系统圆角
  // ...
});

win.setAlwaysOnTop(true, 'floating');
if (isMac) {
  win.setVisibleOnAllWorkspaces(true, {
    visibleOnFullScreen: true,
    skipTransformProcessType: true   // 已经是 accessory，避免切换时 Dock 闪一下
  });
}
win.setIgnoreMouseEvents(true, { forward: true });
```

**次级窗口也要 `acceptFirstMouse`：**

设置页、番茄窗、待办、饮食、好友面板都是普通可聚焦窗口。macOS 默认第一次点击只激活窗口、不落到控件上，用户会感觉“点一下没反应、要点第二下”。给这些 `BrowserWindow` 都加：

```js
acceptFirstMouse: true
```

尤其是聊天输入框、设置里的开关、衣橱里的按钮——这些都是高频交互。

**层级选择建议：**

| level | 效果 | 适合 |
|---|---|---|
| `floating` | 普通置顶，位于 Dock 之下 | **默认**；配合 `workArea` 定位，桌宠不会和 Dock 重叠 |
| `status` | 比 floating 略高，仍在 Dock 之下 | 需要压住普通浮窗时 |
| `pop-up-menu` | 位于 Dock 之上，**也会盖住打开的菜单** | 仅当确认不干扰菜单时；不建议默认用 |
| `screen-saver` | 最高，可盖系统 UI | 不建议，容易挡住登录/通知 |

> 桌宠贴屏幕底部时，优先用 `screen.getPrimaryDisplay().workArea` 把位置抬到 Dock 上方，而不是靠提高窗口层级去“压过 Dock”。后者会连带盖住菜单，体验更差。

**验收点：**

- 启动后 Dock 没有图标，菜单栏有托盘图标。
- 桌宠在桌面 1 可见，切到桌面 2 仍可见。
- 打开一个全屏应用（Safari 全屏 / 视频全屏），桌宠仍在上面。
- 应用未激活时，第一次点击桌宠就能拖动/摸头，而不是“先点一下激活、再点一下才有反应”。
- 点击桌宠旁边的透明区域，能穿透到下面的窗口。
- 多显示器（不同缩放）拖动后位置不偏。

**需要真机验证的点：**

- `focusable: false` 的访客层在 macOS 上是否还能收到 `pointerdown`。如果拖不动远端桌宠，把 `peer-hub.js` 的 `focusable: false` 改成 `true` + `acceptFirstMouse: true`，靠 `setActivationPolicy('accessory')` 避免抢 Dock/菜单栏。
- `setActivationPolicy('accessory')` 下，设置页/聊天输入框的 `⌘C` / `⌘V` 是否还能用。macOS 的复制粘贴依赖 Edit 菜单；如果失效，需要 `Menu.setApplicationMenu()` 加一组 `role: 'copy' / 'paste'`，或改用 `regular` + `app.dock.hide()`。
- **主窗的点击穿透有没有“卡在穿透状态”**。现在主窗靠渲染层的 `mouseenter` / `mouseleave` 调 `pet:setInteractive`；如果 macOS 上非聚焦窗口的 forwarded mousemove 不稳定，桌宠会一直穿透、点不到。兜底方案：照抄访客层的做法，主进程每 120ms 用 `screen.getCursorScreenPoint()` + `PET_BOX` 判断光标是否在机器人上，直接调 `setIgnoreMouseEvents`。这个兜底建议在 Phase 1 就预留好，不要等用户反馈“桌宠点不动”再加。

### 4.2 菜单栏图标（Tray）

**现状**（`main.js:562-571`）：

```js
const iconPath = path.join(__dirname, '..', 'quiz-copilot', 'icons', 'icon32.png');
let img = nativeImage.createFromPath(iconPath);
tray = new Tray(img.resize({ width: 16, height: 16 }));
tray.setToolTip('QuizCopilot 桌宠');
tray.setContextMenu(Menu.buildFromTemplate(menuTemplate(true)));
tray.on('click', toggleWin);
```

**macOS 上的问题：**

1. macOS 菜单栏图标应该是 **Template Image**（单色 + alpha），系统会自动适配深色/浅色菜单栏。彩色 32px 图标缩小到 16px 会糊，而且在深色菜单栏上很突兀。
2. Retina 需要 `icon16Template.png` + `icon16Template@2x.png`（32×32），文件名以 `Template` 结尾。
3. 设置了 `setContextMenu` 之后，点击图标会直接弹菜单；`tray.on('click', toggleWin)` 可能和菜单冲突，或者根本不触发（Electron 文档明确说设置 context menu 后 `mouse-up` 不会再发）。
4. `tray.displayBalloon` 是 Windows-only，macOS 上不存在。

**改法：**

```js
function createTray() {
  const base = path.join(resourceRoot(), 'quiz-copilot', 'icons');
  let img;
  if (process.platform === 'darwin') {
    img = nativeImage.createFromPath(path.join(base, 'icon16Template.png'));
    img.setTemplateImage(true);
  } else {
    img = nativeImage.createFromPath(path.join(base, 'icon32.png'))
      .resize({ width: 16, height: 16 });
  }

  tray = new Tray(img);
  tray.setToolTip('QuizCopilot 桌宠');
  tray.setContextMenu(Menu.buildFromTemplate(menuTemplate(true)));

  if (process.platform !== 'darwin') {
    tray.on('click', toggleWin);
  }
  // macOS 靠菜单里的「显示 / 隐藏桌宠」项，不额外绑 click
}
```

菜单里加一项：

```js
{ label: win && win.isVisible() ? '隐藏桌宠' : '显示桌宠', click: toggleWin }
```

**通知替代托盘气泡：**

```js
function notifyUser(title, body) {
  if (!Notification.isSupported()) return;
  const n = new Notification({ title, body });
  n.on('click', () => { if (win?.isDestroyed() === false) win.show(); });
  n.show();
}
```

把 `main.js:523`、`3116`、`3118`、`3133` 的 `tray.displayBalloon` 全部换成 `notifyUser`。

**验收点：**

- 深色菜单栏下图标是白色轮廓，浅色下是黑色轮廓。
- Retina 屏幕上图标不糊。
- 点击图标弹出菜单；菜单里有“显示/隐藏桌宠”。
- 系统通知能弹出；点击通知能把桌宠叫回来。
- 通知权限被拒绝时，有应用内气泡兜底，而不是静默失败。

### 4.3 全局快捷键与文案

**现状**（`main.js:3053-3061`）：

```js
shortcutBindings = require('./shortcut-manager').registerShortcuts(globalShortcut, [
  ['CommandOrControl+Alt+Q', toggleWin],
  ['CommandOrControl+Alt+P', openPomo],
  ['CommandOrControl+Alt+T', openTodo],
  ['CommandOrControl+Alt+D', openDiet],
  ['CommandOrControl+Alt+O', togglePeers],
  ['CommandOrControl+Alt+M', openPeerPanel],
  ['CommandOrControl+Alt+Shift+X', () => { prank?.panic(); peerSend({ action: 'leave' }); }]
]);
```

**macOS 上的情况：**

- `CommandOrControl` 在 macOS 上是 `Command`；`Alt` 是 `Option`。所以默认键会变成 `⌘⌥Q`、`⌘⌥P`……这些组合本身可用，不会和系统快捷键冲突。
- 普通全局快捷键**不需要**辅助功能权限；只有媒体键（播放/暂停、上一首/下一首）需要。
- 被其他应用占用时，`globalShortcut.register` 会静默失败；现有 `shortcut-manager.js` 的回退逻辑（`Ctrl+Alt` → `Ctrl+Shift`）仍然有效。
- UI 里的 `Ctrl` 文案要变成 `⌘` / `⌥`，否则 Mac 用户会按错。

**改法：**

```js
function prettyHotkey(accel) {
  if (process.platform === 'darwin') {
    return String(accel || '')
      .replace('CommandOrControl', '⌘')
      .replace('Command', '⌘')
      .replace('Control', '⌃')
      .replace('Alt', '⌥')
      .replace('Shift', '⇧')
      .replace(/\+/g, '');
  }
  return String(accel || '')
    .replace('CommandOrControl', 'Ctrl')
    .replace('Command', 'Cmd')
    .replace(/\+/g, ' + ');
}
```

渲染层（`renderer/settings.js:14`、`renderer/pet.js:279`）也各有一份同样的替换逻辑，统一改成一个共享函数，或者由主进程把“平台 + 显示文案”传给渲染层。

**建议：**

- macOS 默认保留 `⌘⌥` 组合，避免和 `⌘Q`、`⌘W`、`⌘M`、`⌘H`、`⌘Space`、`⌘Tab` 冲突。
- 扩展的 `Alt+Q` / `Alt+Shift+Q` 在 macOS 上是 `⌥Q` / `⌥⇧Q`。`⌥Q` 在输入框里会打出 `œ`，但作为 Chrome 命令通常会被浏览器拦截；如果实测冲突，改成 `Command+Shift+Y` / `Command+Shift+U`。
- 不要注册 `⌘Q` 作为全局快捷键，否则会劫持所有应用的退出。

**验收点：**

- 每个快捷键在任意应用前台都能触发。
- 被占用时菜单里显示“快捷键被占用”，而不是静默失效。
- UI 文案在 macOS 上显示 `⌘⌥A`，在 Windows 上显示 `Ctrl + Alt + A`。

### 4.4 开机自启

**现状**（`main.js:1044-1066`）：

```js
function readAutoStart() {
  try { return !!app.getLoginItemSettings().openAtLogin; } catch (e) { return false; }
}
function applyAutoStart(on) {
  const opts = { openAtLogin: !!on };
  if (process.defaultApp) {
    opts.path = process.execPath;
    opts.args = [app.getAppPath()];
  }
  app.setLoginItemSettings(opts);
  return readAutoStart();
}
```

**macOS 上的问题：**

Electron 文档明确：`setLoginItemSettings` 在 macOS 上要求应用 **已打包、已代码签名、已公证**；否则 `openAtLogin` 可能**静默失败**。开发态（`electron .`）和未签名的绿色包基本不可靠。

**两条路线：**

| 路线 | 做法 | 适用 |
|---|---|---|
| A. 签名 `.app` | 保持 `setLoginItemSettings`，加 `getLoginItemSettings().status` 判断（`requires-approval` 时引导用户去“系统设置 → 通用 → 登录项”） | 正式分发 |
| B. 绿色包 | 写 `~/Library/LaunchAgents/com.quizcopilot.pet.plist`，`RunAtLoad` + `ProgramArguments` 指向启动器 | 不想买开发者账号 |

**LaunchAgent 示例：**

```xml
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN"
  "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>Label</key>
  <string>com.quizcopilot.pet</string>
  <key>ProgramArguments</key>
  <array>
    <string>/Applications/QuizCopilotPet/启动.command</string>
  </array>
  <key>RunAtLoad</key>
  <true/>
  <key>KeepAlive</key>
  <false/>
  <key>LimitLoadToSessionType</key>
  <string>Aqua</string>
</dict>
</plist>
```

写完后执行 `launchctl load -w ~/Library/LaunchAgents/com.quizcopilot.pet.plist`；关闭时 `launchctl unload -w ...`。

**注意：**

- 签名版的 `SMAppService` 对安装位置也有要求，建议把 `.app` 放到 `/Applications`，不要留在 Downloads 里长期运行。
- 路径里如果有中文/空格，plist 的 `<string>` 没问题，但 shell 启动器里要引号。
- 绿色包被移动到别的目录后，LaunchAgent 里的路径会失效；每次启动时按当前路径重写一次 plist。
- macOS 13+ 会在“系统设置 → 通用 → 登录项与扩展”里显示“后台项目已添加”，用户可以手动关掉；这是系统行为，不是 bug。
- UI 里不要把“开机自启”写成“写入系统登录项”这种 Windows 说法；改成“登录时自动启动”。

**验收点：**

- 签名版：开关打开后，重启 Mac 自动出现桌宠；`getLoginItemSettings().status` 为 `enabled`。
- 绿色版：LaunchAgent 写入成功，`launchctl list | grep quizcopilot` 能看到；关闭开关后 plist 被删除。
- 系统拒绝时，UI 明确提示“系统没有接受开机自启，请到系统设置里允许”，而不是假装成功。

### 4.5 前台应用监听（“他在干什么”）

**现状**（`app-watch.js:159-196`）：

常驻一个 PowerShell 进程，每 2.5 秒调用 `GetForegroundWindow` + `GetWindowThreadProcessId` + `Get-Process`，把进程名映射成 `{ key, name, proc }`。

**macOS 没有 `GetForegroundWindow`，但有三种替代：**

| 方案 | 权限 | 稳定性 | 推荐度 |
|---|---|---|---|
| `lsappinfo`（系统自带） | 无 | 中（输出格式非正式 API） | ★★★ |
| `osascript` + System Events | 需要“自动化”权限，首次弹窗 | 高 | ★★ |
| 原生 Swift 助手（NSWorkspace） | 无 | 高 | ★★★（但增加构建复杂度） |

**推荐先做 `lsappinfo` 轮询版**，因为不需要任何权限、不需要额外二进制：

```bash
# 前台应用的 bundle id
lsappinfo info -only bundleID "$(lsappinfo front)"
# 输出："CFBundleIdentifier"="com.apple.Terminal"

# 前台应用的显示名
lsappinfo info -only name "$(lsappinfo front)"
# 输出："LSDisplayName"="Terminal"
```

事件驱动版（更接近现在的常驻 PowerShell）：

```bash
lsappinfo listen +becameFrontmost forever
```

输出里每个通知块都带 `"CFBundleIdentifier"="..."`，可以用正则逐块解析。优点是切换应用立刻有事件，不用 2.5 秒轮询；缺点是 `lsappinfo listen` 是非正式接口，系统升级可能变格式，需要 fallback。

**建议的适配器接口：**

```js
// platform/darwin/app-watch.js
class MacAppWatch extends EventEmitter {
  start() {
    this.child = spawn('lsappinfo', ['listen', '+becameFrontmost', 'forever']);
    this.child.stdout.setEncoding('utf8');
    this.child.stdout.on('data', (chunk) => this._onData(chunk));
    this.child.on('exit', () => this._restartWithBackoff());
  }
  _onData(chunk) {
    this.buf += chunk;
    // 按空行/Notification 块切分，取最后一个 CFBundleIdentifier
    // 与当前值比较，变化后 emit('change', { key, name, proc })
  }
}
```

**映射表要重写。** 现在的 `TABLE` 是 Windows 进程名（`chrome.exe`、`msedge.exe`、`Code.exe`、`WINWORD.EXE`…）；macOS 要按 **bundle id** 映射，bundle id 比本地化显示名稳定。

```js
const TABLE = {
  'com.apple.Safari': ['browser', 'Safari'],
  'com.google.Chrome': ['browser', 'Chrome'],
  'com.microsoft.edgemac': ['browser', 'Edge'],
  'org.mozilla.firefox': ['browser', 'Firefox'],
  'com.brave.Browser': ['browser', 'Brave'],
  'company.thebrowser.Browser': ['browser', 'Arc'],

  'com.microsoft.VSCode': ['editor', 'VS Code'],
  'com.todesktop.230313mzl4w4u92': ['editor', 'Cursor'],
  'com.apple.dt.Xcode': ['editor', 'Xcode'],
  'com.jetbrains.pycharm': ['editor', 'PyCharm'],

  'com.apple.Terminal': ['terminal', 'Terminal'],
  'com.googlecode.iterm2': ['terminal', 'iTerm2'],
  'dev.warp.Warp-Stable': ['terminal', 'Warp'],

  'com.tencent.xinWeChat': ['chat', '微信'],
  'com.tencent.qq': ['chat', 'QQ'],
  'com.alibaba.DingTalkMac': ['chat', '钉钉'],
  'com.bytedance.feishu': ['chat', '飞书'],
  'com.tinyspeck.slackmacgap': ['chat', 'Slack'],
  'com.hnc.Discord': ['chat', 'Discord'],

  'com.microsoft.Word': ['office', 'Word'],
  'com.microsoft.Excel': ['office', 'Excel'],
  'com.microsoft.Powerpoint': ['office', 'PowerPoint'],
  'com.kingsoft.wpsoffice.mac': ['office', 'WPS'],

  'us.zoom.xos': ['meeting', 'Zoom'],
  'com.microsoft.teams2': ['meeting', 'Teams'],
  'com.tencent.meeting': ['meeting', '腾讯会议'],

  'com.apple.finder': ['explorer', '访达'],
  'com.apple.Preview': ['pdf', '预览'],
  'com.adobe.Acrobat.Pro': ['pdf', 'Acrobat'],
  'com.adobe.Photoshop': ['design', 'Photoshop'],
  'com.figma.Desktop': ['design', 'Figma']
};
```

实际查表前把 bundle id 统一转小写，避免大小写不一致导致匹配失败（附录 B 的示例已经这样做）。

**忽略列表也要换：**

```js
const IGNORE = new Set([
  'com.apple.dock',
  'com.apple.WindowServer',
  'com.apple.loginwindow',
  'com.apple.controlcenter',
  'com.apple.notificationcenterui',
  'com.apple.Spotlight',
  'com.apple.SystemUIServer',
  'com.apple.TextInputMenuAgent',
  'com.quizcopilot.pet'   // 自己
]);
```

**验收点：**

- 从 Safari 切到 VS Code，2 秒内桌宠说一句对应的话。
- 切到 Finder / 桌面 / 菜单栏，不触发。
- 切到微信 / 飞书，`act` 显示正确。
- 屏幕共享/会议应用（Zoom、Teams、腾讯会议、OBS）前台时，访客层自动回避（`peerHub.setMuted(true)`）。
- 应用退出后，监听进程能自动重启，不会静默死掉。

### 4.6 恶作剧：L1 保留，L2/L3 需要重新设计

**现状**（`peer-prank.js`）：

| 等级 | 行为 | 实现 |
|---|---|---|
| L1 | 巨人踩踏、横穿屏幕、假光标、探头 | 覆盖层 CSS 动画 |
| L2 | 让前台窗口左右晃 600ms | PowerShell + `user32.SetWindowPos` |
| L3 | 真的移动光标，1.2s 内归位 | PowerShell + `System.Windows.Forms.Cursor` |

**macOS 上的现实：**

- L1 完全没问题，继续用现有场景。
- L2/L3 属于“控制其他应用/输入设备”，需要 **系统设置 → 隐私与安全性 → 辅助功能** 授权。没有授权时，AppleScript / CGEvent 都会被系统拒绝，而且不会弹“是否允许”的对话框（只能由用户手动去开）。
- 即使授权，macOS 对“安全输入”（密码框、锁屏、1Password 等）有额外保护，合成事件会被丢弃。
- 因此 **不能承诺“朋友点一下就能晃你的窗口/抢你的鼠标”**。macOS 上必须改成“接收方显式授权后才可用”。

**推荐策略：**

| 平台 | 默认 | L2 | L3 |
|---|---|---|---|
| Windows | 保持现状 | 允许（按接收方配置） | 允许（按接收方配置） |
| macOS | 只允许 L1 | 隐藏或标记“需要辅助功能权限” | 同上 |

**如果要保留 L2/L3（可选）：**

1. 在设置页增加“macOS 辅助功能权限”一栏，显示当前是否已授权。
2. 用 `systemPreferences.isTrustedAccessibilityClient(true)` 触发系统引导（会打开“系统设置”）。
3. 授权后再调用 AppleScript：
   ```applescript
   tell application "System Events"
     tell (first application process whose frontmost is true)
       set position of front window to {x, y}
     end tell
   end tell
   ```
   需要 `NSAppleEventsUsageDescription`，并且目标应用不能是安全应用。
4. 光标移动可以用 Swift 小助手调用 `CGWarpMouseCursorPosition`；但同样建议只在授权后启用。
5. 任何一步失败都降级为 L1，并明确告诉用户“这台 Mac 没有授予辅助功能权限”。

**验收点：**

- 未授权时，L2/L3 请求被拒绝，播放 L1 的“探头”，并提示原因。
- 授权后，L2 能把前台窗口晃一下并归位；L3 能把光标移开再移回。
- 前台是 1Password / 系统设置 / Zoom / PowerPoint / 锁屏时，脚本自己退出。
- `⌃⌥⇧X` 紧急停止能终止效果并断开 30 分钟。

### 4.7 自动更新

**现状**（`peer-update.js`）：

1. `fetch(releases.json)` → 选最新 `pet-v*`；
2. 下载 `.json` / `.sig` / `.zip`；
3. Ed25519 验签；
4. `verifyManifest` 校验平台、架构、Electron 版本、逐文件 sha256；
5. PowerShell `System.IO.Compression` 解压；
6. 退出时生成 `update-*.ps1` + `update-*.cmd`，等 PID 消失 → `robocopy` 备份 → 覆盖 → `launch.vbs` 重启。

**macOS 上要改的：**

| 步骤 | Windows | macOS |
|---|---|---|
| 解压 | `System.IO.Compression` | `ditto -x -k pkg.zip staging`（保留符号链接/资源叉） |
| 备份 | `robocopy $app $bak /E /XD node_modules ...` | `rsync -a --exclude node_modules ...` 或 `ditto` |
| 覆盖 | `robocopy $stage $app /E` | `rsync -a staging/ app/` |
| 等进程退出 | `Get-Process -Id` | `while kill -0 $PID; do sleep 0.5; done` |
| 重启 | `Start-Process launch.vbs` | `open -n "$APP"` 或 `nohup "$LAUNCHER" &` |
| 失败回滚 | `robocopy $bak $app /E` | `rsync -a backup/ app/` |
| 脚本格式 | `.ps1` + `.cmd`，UTF-8 BOM | `.sh`，LF，`chmod +x` |

**关键架构问题：能不能改 `.app` 内部？**

- 如果分发的是 **签名 + 公证的 `.app`**，直接替换 `Contents/Resources/app` 里的文件会破坏代码签名；Gatekeeper 可能在下次启动时拒绝，或者 macOS 15+ 直接报“应用已损坏”。
- 所以有两条路：
  - **A. 代码外置**：`.app` 只装 Electron 运行时，业务代码放在 `~/Library/Application Support/QuizCopilotPet/app/` 或安装目录的 `app/`；更新只替换外置目录，`.app` 不动。这样能保留现有“几百 KB 代码级更新”的经济性。
  - **B. 整包更新**：更新包是一个完整的新 `.app`（已签名 + 公证），替换整个 bundle。包体 100–200 MB，但签名始终有效。可以用 `electron-updater` 或现有自定义更新器。

**建议：**

- 绿色目录版走 A，和现在的更新模型一致，改动最小。
- 正式 `.app` 版走 B，别在签名 bundle 里做“热替换”。

**`_pick` 的平台过滤 bug：**

当前 `_pick(list)` 只按 `tag_name` 排序，不区分平台；`verifyManifest` 发现 `platform` 不匹配会返回 `manifest-platform`，用户看到的是“更新失败”，而不是“没有适合这台机器的更新”。多平台发布后必须改：

```js
_pick(list) {
  const platform = process.platform;
  const arch = process.arch;
  const rels = (list || []).filter((r) => {
    if (!r || !/^pet-v\d/.test(String(r.tag_name || '')) || r.draft || r.prerelease) return false;
    // 静态索引可以带 platform/arch；GitHub Release 没有，就按资产名过滤
    if (r.platform && r.platform !== platform) return false;
    if (r.arch && r.arch !== 'universal' && r.arch !== arch) return false;
    return true;
  });
  rels.sort((a, b) => compareVersion(String(b.tag_name).slice(5), String(a.tag_name).slice(5)));
  return rels[0] || null;
}
```

同时 `verifyManifest` 要接受 `universal`：

```js
if (m.arch && m.arch !== 'universal' && m.arch !== process.arch) return 'arch';
```

**发布产物命名建议：**

```
desktop-pet-0.24.0-win32-x64.zip/.json/.sig
desktop-pet-0.24.0-darwin-arm64.zip/.json/.sig
desktop-pet-0.24.0-darwin-x64.zip/.json/.sig
desktop-pet-0.24.0-darwin-universal.zip/.json/.sig
```

**配套要改 `_asset()`：**

当前 `_asset()` 先找精确文件名 `desktop-pet-<ver><ext>`，找不到就退回“任意以 `.zip` 结尾”的资产。多平台发布后，这个兜底会抓到错误平台的包。必须把平台/架构拼进文件名，并且**去掉“任意后缀”兜底**，或者只在同一平台前缀内兜底。

**全量包的 manifest 会变大：**

`MAX_MANIFEST` 现在是 256 KB。代码级更新只有几百个文件，够用；如果走整包 `.app` 更新，Electron bundle 的文件数可能上千，manifest 会超过 256 KB。要么调大上限，要么整包更新只校验 `zipSha256`，不逐文件列 manifest。

**验收点：**

- Windows 客户端不会把 macOS 包当成自己的更新。
- macOS 客户端能正确识别 `darwin/arm64`，不会去下 `win32` 包。
- 更新后版本号变化，数据（`config.json`、`diet-state.json`、`peer-identity.json`）不丢。
- 更新中途失败能回滚，且不会留下半新半旧的目录。
- 签名 `.app` 更新后 `codesign --verify --deep --strict` 通过。

### 4.8 打包与启动器

**现状**（`pack-dist.js`）：

- 复制 `desktop-pet` + `quiz-copilot` 到 `dist/pack/<name>`；
- 用 PowerShell `Compress-Archive` 打 zip；
- 启动器是 `launch.vbs`。

**macOS 上的坑：**

1. **`copyDir` 不保留符号链接**。`Electron.app` 里有 `Frameworks/Electron Framework.framework/Versions/Current` 这类符号链接；`fs.readdirSync` 的 `Dirent.isFile()` 对符号链接返回 false，当前实现会直接跳过，打出来的 `.app` 是坏的。
2. **`copyDir` 不保留可执行位**。`.command`、Electron 二进制都需要 `chmod +x`。
3. **`Compress-Archive` 不保留符号链接和权限**，macOS 解压后 Electron.app 会跑不起来。
4. **asar 与 `__dirname`**。当前代码用 `path.join(__dirname, '..', 'quiz-copilot', ...)` 读同级的 `quiz-copilot`，用 `__dirname` 读写更新目录。如果打包成 `app.asar`，`__dirname` 在 asar 里，`..` 不能可靠地跨到 `Resources`，更新器也无法原地写文件。

**改法：**

- 打包用 `ditto` 或 `rsync -a`，不要用 Node 的 `copyFileSync` 递归：
  ```bash
  ditto -c -k --sequesterRsrc --keepParent "$STAGE" "$OUT.zip"
  ```
- 或者用 `@electron/packager` / `electron-builder`，它们会正确处理 bundle、符号链接、权限、签名。
- 如果坚持零构建 + 绿色目录：
  ```
  QuizCopilotPet-0.24.0-mac-arm64/
  ├─ node_modules/electron/dist/Electron.app   ← 原样保留
  ├─ desktop-pet/                              ← 程序代码
  ├─ quiz-copilot/                             ← 贴图与台词
  ├─ 启动.command                              ← chmod +x
  └─ 开始使用.txt
  ```
- 加一个 `resourceRoot()`：
  ```js
  function resourceRoot() {
    // 打包后如果 app 代码在 asar 里，资源放在 process.resourcesPath
    if (app.isPackaged && __dirname.includes('app.asar')) {
      return path.join(process.resourcesPath, 'quiz-copilot');
    }
    return path.join(__dirname, '..', 'quiz-copilot');
  }
  ```
- 更稳妥的做法：**`asar: false`**，让 `desktop-pet` 保持真实目录。这样 `__dirname`、`../quiz-copilot`、自动更新的“原地替换”都能继续工作。代价是源码可见（本来也是 MIT）。

**托盘图标要能随更新包走：**

macOS 的 Template 图标如果放在 `desktop-pet/assets/`，当前 `release-pet.js` 的 `collect()` 会把 `.png` 过滤掉（`/\.(map|log|png|jpg|zip)$/i`），更新后托盘图标会消失。三个办法：

1. 把 Template 图标放进 `quiz-copilot/icons/`（不参与代码级更新，但整包里一定有）；
2. 改 `collect()`，显式放行 `assets/*Template*.png`；
3. 不走代码级更新，走整包更新。

推荐 1 或 2，别让“更新完托盘图标没了”这种问题流到用户手里。

**`release-pet.js` 的收集白名单也要改：**

`collect()` 目前只收根目录的 `.js` / `.vbs` / `.cmd` / `.json`。macOS 的 `启动.command`（以及可能用到的 `.sh`）不在白名单里，更新包会漏掉启动器。把 `.command` / `.sh` 加进去；如果启动器放在程序目录外，则要在整包里单独保留，不要被更新覆盖。

**`启动.command` 示例：**

```bash
#!/bin/bash
cd "$(dirname "$0")" || exit 1
export ELECTRON_RUN_AS_NODE=
exec "./node_modules/electron/dist/Electron.app/Contents/MacOS/Electron" "./desktop-pet"
```

注意：

- 文件必须是 LF 换行，`chmod +x`。
- Git 里加 `.gitattributes`：`*.command text eol=lf`。
- 第一次双击如果被 Gatekeeper 拦，右键 → 打开；或 `xattr -dr com.apple.quarantine`。

**验收点：**

- 解压后双击 `启动.command` 能启动。
- `Electron.app` 里的符号链接完整（`codesign --verify --deep --strict` 通过，或至少能启动）。
- 应用能找到 `quiz-copilot/content/80-mascot.js` 和托盘图标。
- 自动更新能替换 `desktop-pet` 而不破坏 `Electron.app`。

### 4.9 本地网络权限（macOS 15+）

macOS 15 Sequoia 引入了 **本地网络隐私**：应用访问局域网设备时会弹“允许查找并连接本地网络中的设备”。WebRTC 的局域网候选、直连、mDNS 都会受影响。

**要做的事：**

1. 在 `Info.plist` 加：
   ```xml
   <key>NSLocalNetworkUsageDescription</key>
   <string>用于和同一房间的朋友建立点对点连接，桌宠才能互相看见。</string>
   ```
2. 首次联机时给用户一句解释，不要等系统弹窗才让用户猜。
3. 如果用户拒绝，P2P 可能只能走公网 STUN/TURN，局域网内反而连不上；设置页要显示“本地网络权限未开启”的提示。
4. 防火墙如果弹“是否允许传入连接”，引导用户允许。

**扩展侧还有一个 WebSocket 权限要验证：**

`quiz-copilot/manifest.json` 的 `host_permissions` 目前只有 `http://127.0.0.1/*`。扩展连的是 `ws://127.0.0.1:17321`。Chrome/Edge 对 `ws://` 是否沿用 `http://` 的 host 权限，不同版本表现不完全一致。macOS 上如果出现“扩展连不上桌宠”，先补：

```json
"host_permissions": [
  "<all_urls>",
  "http://127.0.0.1/*",
  "ws://127.0.0.1/*"
]
```

再重新加载扩展测试。

**验收点：**

- 首次创建/加入房间时，系统弹本地网络权限；允许后能连上。
- 拒绝后，至少能通过公网中继连接（如果 TURN 可用），并有明确提示。
- 同一 Wi-Fi 下 Windows ↔ macOS 能互相看见。

### 4.10 安全存储与身份持久化（很关键）

**现状**：`peer-identity.js` 用 `safeStorage` 加密 Ed25519 私钥，macOS 后端是 **Keychain**。

**macOS 上的风险：**

- Electron 文档明确：macOS 上应用应 **代码签名**，否则每次更新/重新构建，系统可能不认为这是同一个应用，Keychain 会**每次重新弹窗**请求授权。
- 如果用户点了“拒绝”，`safeStorage` 不可用，`peer-identity.js` 会退化成“本次运行有效的临时身份”；重启后指纹变了，好友表全部对不上，表现就是 **好友消失、朋友看到“两个你”**。
- 这和 0.22.5 修过的 Windows 身份 bug 是同一类问题，只是触发原因从 DPAPI 变成了 Keychain 签名不一致。

**改法：**

1. 正式分发必须用**稳定的 Developer ID 签名**，不要每次构建都换 ad-hoc 签名。
2. 启动时检查 `safeStorage.isEncryptionAvailable()`；不可用时在设置页明确提示“身份无法持久化，好友关系将在重启后失效”，而不是静默降级。
3. 第一次弹 Keychain 授权时，给用户一句解释：“允许后，好友和房间信息才能在重启后保留。”
4. 如果用户拒绝，提供“重试”按钮，并说明要去“钥匙串访问”里允许。
5. 保留 `.broken-*` 备份逻辑（已有），不要静默覆盖身份文件。

**验收点：**

- 首次启动弹 Keychain 授权；允许后重启，指纹不变，好友还在。
- 更新版本后（同一签名），不重复弹 Keychain 授权。
- 拒绝授权时，UI 明确提示，且不会把好友表写坏。

### 4.11 字体、文案与交互细节

| 位置 | 现状 | macOS 改法 |
|---|---|---|
| `renderer/settings.html:389` | “登录 Windows 后自己起来，不用再点 start.cmd” | “登录 Mac 后自动启动，不用再双击启动器” |
| `renderer/peer-panel.html` | “Ctrl+Alt+Shift+X” | `⌃⌥⇧X` |
| `renderer/diet.js` | “按 Ctrl+V” | `⌘V` |
| `renderer/peer-panel.js` | “按 Ctrl+C” | `⌘C` |
| `popup.html` | `edge://extensions` | 同时给 `chrome://extensions`，并说明 macOS 用 Chrome/Edge/Brave/Arc |
| `安装说明.html` | Windows 安装步骤、`C:\Program Files` | 改成 macOS 步骤、`/Applications`、Gatekeeper 说明 |
| `README.md` | Windows 桌宠下载链接 | 加 macOS 包与安装说明 |
| `pet-release-site/index.html` | “Windows 10/11 64 位” | 加 macOS 版本卡片与下载按钮 |
| CSS 字体栈 | `-apple-system, BlinkMacSystemFont, "Segoe UI", "Microsoft YaHei"` | 补 `"PingFang SC", "Hiragino Sans GB"` |
| 窗口贴边 | “任务栏”文案 | “程序坞 / 菜单栏” |

这些不影响功能，但很影响“像不像一个 Mac 应用”。建议一次性改完。

### 4.12 数据与路径

macOS 的 `app.getPath('userData')` 会落到：

```
~/Library/Application Support/quizcopilot-pet/
├─ config.json
├─ focus-state.json
├─ diet-state.json
├─ pet-window.json
├─ peer-identity.json
├─ peer-images/
├─ updates/
└─ prank/
```

| 项目 | Windows | macOS |
|---|---|---|
| 用户数据 | `%APPDATA%\quizcopilot-pet` | `~/Library/Application Support/quizcopilot-pet` |
| 日志/临时文件 | `%TEMP%` | `app.getPath('temp')` → `/var/folders/.../T` |
| 启动器 | `launch.vbs` | `启动.command` / `.app` |
| 安装位置 | 任意目录，避开 `C:\Program Files` | 任意目录，建议 `/Applications` 或 `~/Applications` |

注意事项：

- **固定 `app.getName()`**。`userData` 的默认值是 `appData + app.getName()`，而 `app.getName()` 会取 `package.json` 的 `productName`（如果用了 electron-builder，很可能被改成 `QuizCopilot`）。一旦名字变了，用户会以为“更新后数据全没了”。在 `app.whenReady()` 之前调用 `app.setName('quizcopilot-pet')`，把路径钉死。
- 所有路径都用 `path.join`，现有代码已经做到；不要手拼 `/` 或 `\`。
- macOS 默认文件系统大小写不敏感（APFS），但不要把“大小写不同”当成两个文件。
- 如果以后要做 Windows → macOS 的数据迁移，直接把整个 `quizcopilot-pet` 文件夹拷到新路径即可；`peer-identity.json` 在 macOS 上会用 Keychain 重新加密，第一次可能弹授权。
- 日志文件名 `pet-peer.log` / `pet-drag.log` 不变，只是目录变了；排障文档要同步。

---

## 5. macOS 上做不了 / 不能等价的功能

这一节单独列出来，是因为它们决定了产品承诺的边界。**不要把“Windows 上有”当成“macOS 也一定有”。**

### 5.1 “客人不进截图” —— 硬性不可用

**现状**：`peer-hub.js:143` 调用 `win.setContentProtection(true)`，让访客层在录屏/共享屏幕时不可见。

**macOS 现实**：

- `setContentProtection` 在 macOS 上设置的是 `NSWindowSharingNone`。
- 但 macOS 新版本使用 **ScreenCaptureKit** 的应用（包括系统截图、QuickTime、OBS、Zoom、腾讯会议等）会**忽略**这个标志，仍然能捕获窗口。
- Electron 文档已经明确写了这一点（"newer Mac applications that use ScreenCaptureKit will capture your window despite `win.setContentProtection(true)`"）。

**结论**：**无法保证**“客人不进截图”。这不是代码写法问题，是 macOS 的系统行为。

**兼容方案（按推荐顺序）：**

1. **自动回避**：前台是已知的会议/录屏应用（Zoom、Teams、腾讯会议、OBS、QuickTime、Screen Sharing）时，自动 `peerHub.setMuted(true)` 隐藏访客层。这是“尽力而为”，不是“绝对不可见”。
2. **手动回避**：保留 `⌃⌥O` 快捷键，共享屏幕前按一下，立刻隐藏客人。
3. **UI 明说**：设置页把“客人不进截图”在 macOS 上标成“macOS 不支持系统级防截屏；共享屏幕时请按 ⌃⌥O 手动回避”。
4. **不要承诺**：不要在 macOS 的宣传页写“录屏看不到别人家的桌宠”。

**验收点：**

- 用 QuickTime 屏幕录制时，访客层仍然可能被录进去；但按 `⌃⌥O` 后立刻消失。
- 前台切到 Zoom/OBS 时，访客层自动隐藏。
- 设置页文案不再给用户错误预期。

### 5.2 无授权的窗口晃动 / 抢鼠标 —— 不能默认可用

**现状**：L2 晃前台窗口、L3 移动光标，都是 PowerShell + Win32 API，静默执行。

**macOS 现实**：

- 控制其他应用的窗口位置、合成鼠标事件，属于 **Accessibility（辅助功能）** 权限范围。
- 未授权时，AppleScript / CGEvent 会被系统拒绝；有些 API 甚至不会报错，只是“什么都没发生”。
- 用户必须在“系统设置 → 隐私与安全性 → 辅助功能”里手动勾选你的应用；首次只能由 `systemPreferences.isTrustedAccessibilityClient(true)` 引导，不能代替用户点。
- 密码框、锁屏、1Password 等“安全输入”场景，合成事件会被系统丢弃。

**结论**：**“朋友点一下就能晃你的窗口”在 macOS 上不能作为默认能力。** 只能作为“接收方显式授权后的可选能力”。

**兼容方案：**

- 默认只允许 L1 视觉恶作剧。
- 设置页增加“macOS 辅助功能权限”状态；未授权时 L2/L3 置灰，点击后弹解释并打开系统设置。
- 授权后才允许 L2/L3；任何失败都降级为 L1（探头），并告诉用户原因。
- 对安全应用（1Password、Keychain、系统设置、会议、Office）一律跳过。

### 5.3 托盘气泡 `displayBalloon` —— API 不存在，但有替代

**现状**：`tray.displayBalloon` 用于“桌宠收起来了”“发现新版本”“更新已就绪”。

**macOS 现实**：`Tray.displayBalloon` 是 Windows-only API；macOS 没有托盘气泡。

**替代**：`new Notification({ title, body }).show()`。注意：

- 首次会请求通知权限；用户拒绝后只能走应用内气泡。
- 点击通知时用 `win.show()` + `app.focus({ steal: true })` 把桌宠叫回来。
- 不要用它传敏感内容（提醒标题可能是“交辞职信”这类）。

### 5.4 未签名绿色包的“开机自启” —— 不可靠

**现状**：`app.setLoginItemSettings({ openAtLogin: true })`。

**macOS 现实**：Electron 文档明确要求“packaged, code signed, and notarized”，否则可能静默失败。

**替代**：

- 签名 `.app`：保留 `setLoginItemSettings`，用 `status` 字段判断 `requires-approval`。
- 绿色包：写 LaunchAgent plist（见 4.4），但这不是“系统登录项”，用户可能在“登录项与扩展”里看到“后台项目”。

### 5.5 修改已签名 `.app` 内部 —— 不能原地热更新

**现状**：更新器只替换程序文件，保留 `node_modules/electron`。

**macOS 现实**：

- `.app` 是一个签名 bundle；改 `Contents/Resources/app` 里的任何文件都会破坏签名。
- 可以整包替换（新 bundle 已签名），但不能“原地改几个文件再指望 Gatekeeper 认”。
- 因此“几百 KB 代码级更新”只在 **代码外置** 的绿色目录架构下成立。

**兼容方案**：

- A. 绿色目录：`.app` 只当运行时，业务代码外置；更新只替换外置代码。
- B. 签名 `.app`：整包更新（100–200 MB），用 `electron-updater` 或自定义下载 + 替换 + 重启。

### 5.6 向安全输入框合成按键 —— 不可能

**现状**：桌宠目前不往其他应用输入按键（只操作自己的窗口和浏览器扩展），所以这条暂时不影响。

**macOS 现实**：即使有 Accessibility 权限，macOS 也会阻止向“安全输入”字段（密码框、锁屏、部分银行应用）合成键盘事件。任何“帮你自动填密码”的功能在 macOS 上都不可靠。

**结论**：保持现在的边界——只通过浏览器扩展操作网页，不碰系统级输入。

### 5.7 读取其他应用的窗口标题 —— 需要额外权限

**现状**：`app-watch` 只读进程名，**不发送窗口标题**（这是有意的隐私设计）。

**macOS 现实**：`NSWorkspace.frontmostApplication` 能拿到应用名/bundle id，不需要权限；但窗口标题需要 Screen Recording 或 Accessibility。

**结论**：继续保持“只发应用名/类别，不发标题”，既符合隐私设计，也避开权限问题。

### 5.8 Safari 扩展 —— 不能直接加载

**现状**：Chrome MV3 扩展。

**macOS 现实**：Safari 不能直接加载 Chrome 扩展；需要用 `safari-web-extension-converter` 转换，而且 MV3 支持、`chrome.*` API 兼容性、App Store 审核都是额外成本。

**结论**：macOS 上引导用户用 Chrome / Edge / Brave / Arc；不做 Safari 版本。

### 5.9 Mac App Store —— 不建议

**原因**：

- 扩展注入网页 + 自动答题，审核风险极高。
- Electron 应用上架需要沙盒化，而沙盒会限制跨应用窗口操作、全局快捷键、本地网络等能力。
- 自动更新必须走 App Store，现有更新器失效。

**结论**：走官网 / DMG / 绿色包分发，不上 Mac App Store。

### 5.10 透明全屏覆盖层的性能 —— 不是不可能，但要实测

**现状**：访客层是一块覆盖整个显示器的透明窗口；5K Retina 下是 5120×2880 的图层，`backgroundThrottling: false` 让它持续渲染。

**macOS 现实**：

- Apple Silicon 的 GPU 合成能力很强，但全屏透明 + 20Hz 快照 + 多只桌宠动画仍然可能有功耗/发热。
- 如果发现掉帧，可以：
  - 只覆盖桌宠所在的那块屏（现在已经是这样）；
  - 降低快照频率（50ms → 80ms）；
  - 访客层静止时暂停 rAF；
  - 提供“减少动态效果”开关（已有 `prefers-reduced-motion`）。

---

## 6. 推荐架构：加一层平台适配器

不要在每个文件里写 `if (process.platform === 'darwin')`。把系统调用收进 `platform/`，业务层只依赖接口。

### 6.1 目录结构

```
desktop-pet/
├─ platform/
│  ├─ index.js              // 按 process.platform 选实现
│  ├─ win32/
│  │  ├─ app-watch.js       // 现有 PowerShell 实现
│  │  ├─ prank.js           // 现有 PowerShell 实现
│  │  ├─ updater.js         // 现有 robocopy/VBS 实现
│  │  ├─ autostart.js       // setLoginItemSettings + args
│  │  └─ tray.js            // 16px 彩色图标
│  └─ darwin/
│     ├─ app-watch.js       // lsappinfo
│     ├─ prank.js           // L1 only / 可选 AppleScript
│     ├─ updater.js         // ditto + rsync + open
│     ├─ autostart.js       // setLoginItemSettings / LaunchAgent
│     └─ tray.js            // Template Image
├─ main.js                   // 只调用 platform.*，不直接碰 powershell
├─ peer-hub.js               // 窗口参数按平台分支
└─ ...
```

### 6.2 接口定义

```js
// platform/index.js
const isMac = process.platform === 'darwin';
const impl = isMac ? require('./darwin') : require('./win32');

module.exports = {
  isMac,
  createAppWatch: impl.createAppWatch,
  createPrankRunner: impl.createPrankRunner,
  createUpdater: impl.createUpdater,
  applyAutoStart: impl.applyAutoStart,
  readAutoStart: impl.readAutoStart,
  createTray: impl.createTray
};
```

每个实现保持和现有类相同的构造参数与方法签名，这样 `main.js` 只需要把 `new AppWatch()` 换成 `platform.createAppWatch()`，其余不动。

### 6.3 好处

- Windows 代码原样保留，不会因为 macOS 改动而回归。
- macOS 没实现的能力（L2/L3、内容保护）可以在适配器里明确返回“不支持”，而不是抛异常。
- 测试可以注入假实现，不用真的跑 PowerShell / lsappinfo。
- 以后要支持 Linux，只需要再加一个目录。

---

## 7. 分发与更新：两条路线

### 7.1 路线对比

| 维度 | A. 绿色目录版 | B. 签名 `.app` / DMG |
|---|---|---|
| Apple 开发者账号 | 不需要 | 需要（$99/年） |
| 首次启动 | 右键 → 打开，或 `xattr -dr com.apple.quarantine` | 双击即可 |
| Dock 图标 | `setActivationPolicy('accessory')` | `LSUIElement` / accessory |
| 开机自启 | LaunchAgent（可用，但不是系统登录项） | `setLoginItemSettings` 可靠 |
| safeStorage | 每次更新可能重新授权 Keychain | 稳定签名，不重复弹窗 |
| 更新包 | 几百 KB（只替换 `desktop-pet`） | 100–200 MB（整包 `.app`） |
| 更新实现 | 保留现有逻辑，改 shell 脚本 | `electron-updater` 或自定义整包替换 |
| 内容保护 | 无效 | 无效（同样受 ScreenCaptureKit 限制） |
| 公证 | 不需要 | 需要 `notarytool` |
| 分发 | zip | DMG / zip |
| 工作量 | 低 | 中高 |
| 适合 | 内测、朋友之间、快速验证 | 公开下载、长期维护 |

### 7.2 推荐路线

**先 A 后 B。**

- **第一阶段**用绿色目录版把功能跑通：改动最小，能快速验证窗口、穿透、拖拽、联机、答题。
- **第二阶段**再做签名 `.app` + DMG：解决 Gatekeeper、登录项、Keychain 稳定性，面向公开用户。

不要一上来就做 B：签名/公证/更新 bundle 的坑很多，会拖慢功能验证。

### 7.3 绿色目录版的更新脚本（macOS）

```bash
#!/bin/bash
set -u

APP="$1"          # 程序目录，例如 .../QuizCopilotPet/desktop-pet
STAGE="$2"        # 解压后的新程序目录
BACKUP="$3"       # 备份目录
PID="$4"          # 旧进程 PID
LAUNCHER="$5"     # 启动器路径
FLAGS="$HOME/Library/Application Support/quizcopilot-pet"
mkdir -p "$FLAGS"

# 1. 等旧进程退出（最多 120 秒）
for i in $(seq 1 240); do
  if ! kill -0 "$PID" 2>/dev/null; then break; fi
  sleep 0.5
done

# 2. 备份（失败就放弃，别留半新半旧）
rm -rf "$BACKUP"
mkdir -p "$BACKUP"
if ! rsync -a --exclude node_modules --exclude tests --exclude tools --exclude dist "$APP/" "$BACKUP/"; then
  echo "backup-failed $(date)" > "$FLAGS/update-failed.flag"
  open "$LAUNCHER"
  exit 1
fi

# 3. 覆盖
if ! rsync -a "$STAGE/" "$APP/"; then
  rsync -a "$BACKUP/" "$APP/"
  echo "copy-failed $(date)" > "$FLAGS/update-failed.flag"
  open "$LAUNCHER"
  exit 1
fi

# 4. 标记成功并重启
rm -f "$FLAGS/update-failed.flag"
date > "$FLAGS/update-done.flag"
open "$LAUNCHER"
exit 0
```

要点：

- 用 `rsync -a` 保留权限和时间戳；不要用 `cp -r`。
- 备份失败就放弃本次更新，不要“先覆盖再说”。
- 重启用 `open`，不要 `exec`（脚本自己会被替换）。
- 路径全部用引号，兼容中文用户名和空格。
- 如果 `APP` 在 `/Applications` 且当前用户没有写权限，更新前就应拒绝（对应现有的 `_writable()` 检查），不要等脚本跑到一半才失败。
- 用 `.command` 启动器时 `open` 会弹一个 Terminal 窗口；想静默重启，用 `.app` 包装器，或者 `nohup "$LAUNCHER" >/dev/null 2>&1 &`。

### 7.4 签名 `.app` 版的打包

推荐 `electron-builder`：

```yaml
# electron-builder.yml
appId: com.quizcopilot.pet
productName: QuizCopilot
directories:
  output: dist
  buildResources: build
files:
  - desktop-pet/**/*
  - quiz-copilot/**/*
  - package.json
asar: false          # ★ 自动更新需要真实目录；或者把代码外置
mac:
  category: public.app-category.productivity
  target:
    - dmg
    - zip
  hardenedRuntime: true
  gatekeeperAssess: false
  entitlements: build/entitlements.mac.plist
  entitlementsInherit: build/entitlements.mac.plist
  extendInfo:
    LSUIElement: true
    NSLocalNetworkUsageDescription: "用于和同一房间的朋友建立点对点连接。"
    NSAppleEventsUsageDescription: "用于可选的桌面互动效果。"
```

`entitlements.mac.plist`：

```xml
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN"
  "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>com.apple.security.cs.allow-jit</key><true/>
  <key>com.apple.security.cs.allow-unsigned-executable-memory</key><true/>
  <key>com.apple.security.cs.disable-library-validation</key><true/>
  <key>com.apple.security.network.client</key><true/>
  <key>com.apple.security.network.server</key><true/>
</dict>
</plist>
```

公证：

```bash
xcrun notarytool submit dist/QuizCopilot-0.24.0.dmg \
  --apple-id "$APPLE_ID" \
  --team-id "$APPLE_TEAM_ID" \
  --password "$APPLE_APP_SPECIFIC_PASSWORD" \
  --wait
xcrun stapler staple dist/QuizCopilot-0.24.0.dmg
```

CI 需要 macOS runner（`macos-14` 是 arm64，`macos-13` 是 x64）；签名证书和密码放 GitHub Secrets。

---

## 8. 分阶段实施计划

### Phase 0：平台适配层（1–2 天）

- 新建 `platform/`，把 `app-watch` / `prank` / `updater` / `autostart` / `tray` 的 Windows 实现搬进去。
- `main.js` 改成调用 `platform.*`。
- 不改行为，Windows 测试全绿。

**验收**：Windows 上 `npm test` 全绿，桌宠功能不变。

### Phase 1：开发态跑通（2–3 天）

- `npm start` 在 macOS 上能启动。
- 修窗口参数（`acceptFirstMouse`、`setVisibleOnAllWorkspaces`、`setAlwaysOnTop` level、activation policy）。
- 托盘先用彩色图标跑起来（Template 后面再补）。
- app-watch / prank / updater / autostart 先返回“不可用”，不阻塞启动。

**验收**：桌宠能出现、能拖动、能点击、能穿透；面板/衣橱/番茄/饮食能打开；扩展能连上并答题。

### Phase 2：系统集成（3–5 天）

- macOS app-watch（`lsappinfo`）。
- Template 托盘图标 + 通知替代气泡。
- 快捷键文案 + 平台显示。
- 开机自启（先 LaunchAgent，后签名版）。
- 恶作剧 L2/L3 的权限引导（可选）。

**验收**：前台应用识别、通知、快捷键、开机自启都工作；L2/L3 未授权时正确降级。

### Phase 3：打包与更新（3–5 天）

- `pack-dist` macOS 版（`ditto` / `rsync`，保留符号链接与权限）。
- `启动.command` / `.app` 包装。
- `release-pet` macOS 版（zip + manifest + sig）。
- 更新器 macOS 脚本。
- 平台/架构过滤。
- Gatekeeper / 公证（如果走 B）。

**验收**：能打出可启动的包；能检查/下载/安装/回滚更新；签名版能通过 `codesign --verify`。

### Phase 4：联机与跨平台（2–3 天）

- Windows ↔ macOS 同房间。
- 本地网络权限。
- safeStorage / Keychain 身份持久化。
- 聊天、图片、撤回、叮、留言、活动、互动。
- 睡眠唤醒、切换 Wi-Fi、显示器插拔。

**验收**：两端能互相看见、聊天、互动；重启后好友还在；权限被拒时有明确提示。

### Phase 5：测试与文档（2–3 天）

- `npm test` + UI 回归。
- 补 macOS 安装说明、README、下载页。
- 录一遍首次启动/权限引导。

**总估算：13–21 人日**（不含等待 Apple 审核/公证的时间）。如果只做绿色版、不做 L2/L3，可以压到 **10–14 人日**。

---

## 9. 测试矩阵

### 9.1 功能矩阵

| 功能 | Windows | macOS Intel | macOS Apple Silicon | 跨平台联机 |
|---|---|---|---|---|
| 启动 / 托盘 / 通知 | 必测 | 必测 | 必测 | — |
| 透明 / 置顶 / 穿透 / 首次点击 | 必测 | 必测 | 必测 | — |
| 拖动 / 贴边 / 多屏 | 必测 | 必测 | 必测 | — |
| 右键菜单 / 设置 / 衣橱 | 必测 | 必测 | 必测 | — |
| 番茄 / 待办 / 饮食 / 提醒 | 必测 | 必测 | 必测 | — |
| 扩展连接 / 答题 / 回填 | 必测 | 必测 | 必测 | — |
| 截图答题 | 必测 | 必测 | 必测 | — |
| 联机创建/加入/聊天/图片 | 必测 | 必测 | 必测 | Win↔Mac |
| 互动（击掌/传球/摸头） | 必测 | 必测 | 必测 | Win↔Mac |
| 恶作剧 L1 | 必测 | 必测 | 必测 | Win↔Mac |
| 恶作剧 L2/L3 | 必测 | 可选 | 可选 | — |
| 开机自启 | 必测 | 必测 | 必测 | — |
| 自动更新 / 回滚 | 必测 | 必测 | 必测 | — |
| 睡眠唤醒 / 显示器插拔 | 必测 | 必测 | 必测 | — |
| Space 切换 / 全屏应用 | — | 必测 | 必测 | — |
| 本地网络权限 | — | 必测 | 必测 | — |
| Keychain 身份持久化 | — | 必测 | 必测 | — |

### 9.2 真机必测清单（macOS）

1. 启动后 Dock 没有图标，菜单栏有图标。
2. 第一次点击桌宠就能拖动（不是先激活）。
3. 点击透明区域能穿透到 Safari/VS Code。
4. 切到桌面 2，桌宠还在。
5. 打开全屏视频，桌宠还在上面。
6. 贴屏幕右下角时不被 Dock 盖住。
7. 拖到第二块屏（不同缩放），位置不偏。
8. 右键菜单、设置页、聊天输入框的 `⌘C` / `⌘V` 可用。
9. 扩展能连上，读题/作答/回填正常。
10. 联机：创建房间、加入、聊天、发图、撤回、叮、留言。
11. 让对方发一个 L1 恶作剧，能看到动画。
12. 未授权辅助功能时，L2/L3 正确降级并提示。
13. 重启 Mac 后自动启动（或 LaunchAgent 生效）。
14. 检查更新、下载、安装、回滚。
15. 合盖再打开，桌宠还在、计时没乱。
16. 用 QuickTime 录屏，确认“客人不进截图”在 macOS 上的真实表现（预期：可能被录到）。
17. 拒绝本地网络权限，确认有明确提示。
18. 拒绝 Keychain 授权，确认身份持久化提示正确。

### 9.3 测试脚本改造

- `tests/*.test.js`：纯 Node，直接跑。
- `tests/*.cjs`：Electron UI 测试，macOS 上可以跑，但需要 GUI 会话；GitHub Actions 的 macOS runner 没有真实显示器，建议本地跑或自托管 Mac。
- `tests/*.ps1`：macOS 跳过。
- `_runharness.js`：补 macOS Chrome 路径。
- `lab/`：`node lab/serve.js` 跨平台，`file://` 仍然不要用。

---

## 10. 风险登记表

| 风险 | 概率 | 影响 | 缓解 |
|---|---|---|---|
| 透明窗口首次点击不生效 | 高 | 桌宠“点不动” | `acceptFirstMouse: true`；真机验证 |
| 访客层 `focusable:false` 收不到 pointerdown | 中 | 远端桌宠拖不动 | 改 `focusable:true` + accessory；保留 120ms 轮询 |
| Space/全屏下桌宠消失 | 高 | 核心体验 | `setVisibleOnAllWorkspaces(true, {visibleOnFullScreen:true})` |
| 贴底被 Dock 盖住 | 中 | 视觉 | 用 `workArea` 定位；必要时才提到 `status` |
| Keychain 每次更新重新授权 | 高 | 好友丢失 | 稳定 Developer ID 签名；UI 明确提示 |
| 本地网络权限被拒 | 中 | 联机失败 | Info.plist 描述 + 引导 + 中继兜底 |
| 辅助功能权限被拒 | 高 | L2/L3 不可用 | 默认 L1；权限引导；降级 |
| 签名 `.app` 热更新破坏签名 | 高 | 更新后打不开 | 代码外置或整包替换 |
| Gatekeeper 拦截未签名包 | 高 | 首次启动失败 | 右键打开说明 / 公证 |
| `copyDir` 丢符号链接 | 高 | Electron.app 坏 | 改用 `ditto` / `rsync -a` |
| 全屏透明层性能 | 中 | 发热/掉帧 | 降低快照频率；静止暂停 rAF；实测 |
| 多屏不同缩放坐标偏移 | 中 | 桌宠跑偏 | 真机多屏测试；`setBounds` 读回校正 |
| macOS 版本差异（13/14/15/26） | 中 | 权限/API 行为不同 | 最低版本 13；CI 覆盖 14/15 |

---

## 11. 需要你确认的决策

按优先级：

1. **分发路线**：A 绿色目录 / B 签名 `.app` / 先 A 后 B？
2. **Apple 开发者账号**：有没有？愿不愿意每年 $99 + 公证流程？
3. **Intel 支持**：只发 Apple Silicon，还是 universal / 双包？
4. **恶作剧 L2/L3**：macOS 上保留（需要辅助功能权限）还是只保留 L1？
5. **最低 macOS 版本**：13 / 14 / 15？
6. **自动更新**：代码级（几百 KB）还是整包（100–200 MB）？
7. **Safari**：确认不做，只支持 Chromium 系浏览器？
8. **Mac App Store**：确认不上架？

---

## 附录 A：macOS 窗口初始化参考代码

```js
const isMac = process.platform === 'darwin';

if (isMac) {
  app.setActivationPolicy('accessory');
  app.dock?.hide();
}

win = new BrowserWindow({
  width: WIN_W,
  height: WIN_H,
  x: pos.x,
  y: pos.y,
  frame: false,
  transparent: true,
  backgroundColor: '#00000000',
  hasShadow: false,
  roundedCorners: false,
  acceptFirstMouse: true,
  resizable: false,
  movable: true,
  minimizable: false,
  maximizable: false,
  fullscreenable: false,
  skipTaskbar: true,
  alwaysOnTop: true,
  show: false,
  webPreferences: {
    preload: path.join(__dirname, 'preload.js'),
    contextIsolation: true,
    nodeIntegration: false,
    backgroundThrottling: false
  }
});

win.setAlwaysOnTop(true, 'floating');
if (isMac) {
  win.setVisibleOnAllWorkspaces(true, {
    visibleOnFullScreen: true,
    skipTransformProcessType: true
  });
}
win.setIgnoreMouseEvents(true, { forward: true });
win.once('ready-to-show', () => win.showInactive());
```

## 附录 B：macOS 前台应用监听参考实现

```js
// platform/darwin/app-watch.js
'use strict';
const { spawn } = require('child_process');
const { EventEmitter } = require('events');

const TABLE = {
  'com.apple.safari': ['browser', 'Safari'],
  'com.google.chrome': ['browser', 'Chrome'],
  'com.microsoft.edgemac': ['browser', 'Edge'],
  'com.microsoft.vscode': ['editor', 'VS Code'],
  'com.apple.terminal': ['terminal', 'Terminal'],
  'com.tencent.xinwechat': ['chat', '微信'],
  'com.bytedance.feishu': ['chat', '飞书'],
  'us.zoom.xos': ['meeting', 'Zoom'],
  'com.apple.finder': ['explorer', '访达']
};

const IGNORE = new Set([
  'com.apple.dock', 'com.apple.windowserver', 'com.apple.loginwindow',
  'com.apple.controlcenter', 'com.apple.notificationcenterui',
  'com.apple.spotlight', 'com.apple.systemuiserver',
  'com.apple.textinputmenuagent', 'com.quizcopilot.pet'
]);

class MacAppWatch extends EventEmitter {
  constructor() {
    super();
    this.child = null;
    this.buf = '';
    this.current = '';
    this.restartTimer = null;
  }

  start() {
    if (this.child) return;
    // 事件驱动：becameFrontmost 通知里带 CFBundleIdentifier
    this.child = spawn('lsappinfo', ['listen', '+becameFrontmost', 'forever'], {
      stdio: ['ignore', 'pipe', 'ignore']
    });
    this.child.stdout.setEncoding('utf8');
    this.child.stdout.on('data', (c) => this._onData(c));
    this.child.on('exit', () => {
      this.child = null;
      clearTimeout(this.restartTimer);
      this.restartTimer = setTimeout(() => this.start(), 3000);
    });
  }

  _onData(chunk) {
    this.buf += chunk;
    // 每个通知块以 Notification: 开头；取最后一个 bundle id
    const blocks = this.buf.split(/Notification:/);
    this.buf = blocks.pop() || '';
    for (const b of blocks) {
      const m = b.match(/"CFBundleIdentifier"="([^"]+)"/);
      if (m) this._sample(m[1]);
    }
  }

  _sample(bundleId) {
    const id = String(bundleId || '').toLowerCase();
    if (!id || id === this.current) return;
    this.current = id;
    if (IGNORE.has(id)) return;
    const hit = TABLE[id];
    const info = hit
      ? { key: hit[0], name: hit[1], proc: id }
      : { key: 'other', name: id.split('.').pop(), proc: id };
    this.emit('change', info);
  }

  stop() {
    clearTimeout(this.restartTimer);
    if (this.child) { try { this.child.kill(); } catch (e) {} }
    this.child = null;
  }
}

module.exports = { MacAppWatch };
```

如果 `lsappinfo listen` 在目标 macOS 版本上不稳定，退化为每 2.5 秒执行：

```bash
lsappinfo info -only bundleID "$(lsappinfo front)"
```

## 附录 C：平台能力对照表

| 能力 | Windows | macOS | 备注 |
|---|---|---|---|
| 透明无边框窗口 | ✅ | ✅ | macOS 需 `hasShadow:false`、`roundedCorners:false` |
| 点击穿透 | ✅ | ✅ | `forward` 支持 macOS |
| 窗口置顶 | ✅ | ✅ | macOS 需选 level + Spaces |
| 隐藏任务栏/Dock 图标 | `skipTaskbar` | `setActivationPolicy('accessory')` | macOS 不要指望 `skipTaskbar` |
| 托盘图标 | ✅ | ✅ | macOS 用 Template Image |
| 托盘气泡 | ✅ `displayBalloon` | ❌ | 用 `Notification` |
| 系统通知 | ✅ | ✅ | macOS 需权限；签名更稳 |
| 全局快捷键 | ✅ | ✅ | 普通键不需要辅助功能 |
| 媒体键 | ✅ | ⚠️ | 需要辅助功能信任 |
| 开机自启 | ✅ | ⚠️ | 需签名 + 公证；绿色包用 LaunchAgent |
| 读取前台应用 | ✅ PowerShell | ✅ `lsappinfo` | 不需要权限 |
| 读取窗口标题 | ✅ | ⚠️ | 需要 Screen Recording / Accessibility |
| 移动其他窗口 | ✅ | ❌/⚠️ | 需要辅助功能 |
| 移动光标 | ✅ | ❌/⚠️ | 需要辅助功能；安全输入会被拦 |
| 防截屏 | ✅ | ❌ | ScreenCaptureKit 可绕过 |
| 剪贴板图片 | ✅ | ✅ | `clipboard.readImage()` |
| WebRTC | ✅ | ✅ | macOS 15+ 本地网络权限 |
| safeStorage | ✅ DPAPI | ✅ Keychain | 需稳定签名 |
| 自动更新 | ✅ | ⚠️ | 代码外置或整包替换 |
| 绿色包双击启动 | ✅ | ⚠️ | Gatekeeper；右键打开/公证 |

---

## 附录 D：文件级改动清单（可直接当任务列表）

| # | 文件 | 改动 | 类型 | 预估 |
|---|---|---|---|---|
| 1 | `desktop-pet/main.js` | 窗口参数、activation policy、Spaces、托盘、通知、快捷键文案、autostart 分支 | 🟠 | 3–4d |
| 2 | `desktop-pet/peer-hub.js` | `alwaysOnTop` level、`setVisibleOnAllWorkspaces`、`setContentProtection` 平台判断、`focusable` 验证 | 🟠 | 1d |
| 3 | `desktop-pet/app-watch.js` | 拆成 `platform/win32` + `platform/darwin`；新增 `lsappinfo` 实现与 bundle id 表 | 🟠 | 1–2d |
| 4 | `desktop-pet/peer-prank.js` | 拆平台；macOS 默认只 L1；L2/L3 权限引导（可选） | 🟠/🔴 | 2–3d |
| 5 | `desktop-pet/peer-update.js` | 拆平台；macOS 用 `ditto`/`rsync`/`open`；`_pick` 平台过滤；universal 支持 | 🟠 | 3–4d |
| 6 | `desktop-pet/tools/pack-dist.js` | `ditto`/`rsync -a`；保留符号链接/权限；macOS 命名；`.command` | 🟠 | 1–2d |
| 7 | `desktop-pet/tools/release-pet.js` | macOS zip；platform/arch；包含 `.command`/`.sh` | 🟠 | 1d |
| 8 | `desktop-pet/launch.vbs` / `start.cmd` | 新增 `启动.command`；删除/保留 Windows 版 | ⚫/🟠 | 0.5d |
| 9 | `desktop-pet/renderer/settings.html` / `settings.js` / `peer-panel.*` / `diet.js` | 文案、快捷键显示、`⌘`/`⌥`、macOS 权限说明 | 🟡 | 1d |
| 10 | `desktop-pet/renderer/*.css` | 字体栈补 `PingFang SC`；滚动条/菜单样式检查 | 🟡 | 0.5d |
| 11 | `quiz-copilot/manifest.json` | `commands.mac` 快捷键；`host_permissions` 加 `ws://127.0.0.1/*`（待验证） | 🟡 | 0.5d |
| 12 | `quiz-copilot/popup.html` / `安装说明.html` / `README.md` / `pet-release-site/index.html` | macOS 安装说明、下载按钮、Gatekeeper 说明 | 🟡 | 1d |
| 13 | `_runharness.js` | macOS Chrome/Edge 路径 | 🟡 | 0.2d |
| 14 | `desktop-pet/tests/*.ps1` | macOS 跳过；补 `osascript`/`screencapture` 诊断（可选） | ⚫/🟠 | 1d |
| 15 | `desktop-pet/tests/peer-update.test.js` | 去掉硬编码 `win32`；加 darwin/universal 用例 | 🟡 | 0.5d |
| 16 | `desktop-pet/package.json` | `start`、`test`、`build:mac` 脚本 | 🟡 | 0.2d |
| 17 | 新增 `desktop-pet/platform/**` | 平台适配层 | 🟠 | 2–3d |
| 18 | 新增 `build/entitlements.mac.plist` / `electron-builder.yml` | 签名、公证、LSUIElement、本地网络描述 | 🟠 | 1d |
| 19 | 新增 `docs/macos-port-plan.md` | 本文档 | ✅ | — |

---

## 最后：一句话总结

**这不是“把 Electron 换个平台重新打包”那么简单，但也不是重写。**

- 渲染层、动画、答题、番茄、饮食、联机协议——这些占代码量的大头，几乎可以原样复用。
- 真正要重写的是“窗口怎么贴在桌面上”“怎么知道前台是什么应用”“怎么在没有 PowerShell 的机器上更新自己”这三件事。
- 三个必须接受的事实：**防截屏在 macOS 上不可靠；晃窗口/抢鼠标需要用户授权；未签名的绿色包不能指望系统登录项和 Keychain 稳定。**

先把绿色目录版跑通，再决定要不要为签名/公证/整包更新投入。这样风险最低，也最快能看到一只真正的 Mac 桌宠。
