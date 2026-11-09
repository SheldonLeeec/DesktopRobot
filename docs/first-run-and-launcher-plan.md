# 桌宠「开箱即用」改造：EXE 启动器 + 首次运行向导

> 状态：**M1 / M2 已完成**（0.26.0），M3 待做
> 撰写：2026-11-09
> 触发：用户反馈「对电脑一窍不通的人根本打不开」

---

## 一、要解决的四件事

1. **入口藏得太深**：解压后看到的是 `desktop-pet/`、`quiz-copilot/` 两个文件夹，
   真正的入口在 `desktop-pet\launch.vbs`。用户不会往里点三层。
2. **VBS 已经不能用了**：Windows 11 25H2 起 VBScript 默认作为可选功能关闭，
   双击 `launch.vbs` 没反应、也不报错。`start.cmd` 能用，但要先看到黑框，
   而且路径写死 `node_modules\electron\dist\electron.exe`。
3. **默认值全是关的**：`peerAutoStart` 默认 `false`，`peerUpdateMode` 默认 `notify`。
   装完不勾就等于没有这两项能力。
4. **装上之后不知道能干什么**：桌宠是个小窗口，功能散在托盘右键、快捷键、
   好几个二级窗口里，第一次用的人只会看到一只会动的机器人。

---

## 二、现状排查（改之前的事实）

| 项 | 现状 |
|---|---|
| 包结构 | `<zip>/desktop-pet/` + `<zip>/quiz-copilot/` + `开始使用.txt` |
| 文档入口 | `开始使用.txt` 与 README 都写「双击 desktop-pet\launch.vbs」 |
| 运行时 | `desktop-pet/node_modules/electron/dist/electron.exe`（约 200MB） |
| 布局约束 | 渲染层用 `../../quiz-copilot/...` 相对路径，**两个目录必须是兄弟** |
| 自启 | `autostart.js` 写 HKCU Run 键，命令走 `process.execPath` |
| 更新 | `peer-update.js` 只替换 app 目录里的程序文件，不动 exe |
| 首次运行 | **没有**任何 onboarding 逻辑（`onboard` 只是联机面板里的一段 UI） |

---

## 三、调研：别人怎么做的

| 项目 | 许可 | 看了什么 / 能不能用 |
|---|---|---|
| [driver.js](https://github.com/kamranahmedse/driver.js) | MIT | 26.9k star、5~7.5KB、零依赖，聚光灯 + 气泡引导的标杆。**但它是给单页面用的**：我们的功能分散在桌宠窗口、待办、番茄、衣橱、设置五六个 BrowserWindow 里，跨窗口高亮做不了。→ 只借「遮罩 + 单步只讲一件事」的思路，不引库 |
| [airi](https://github.com/dasilva333/airi)（Electron 桌宠类） | 见仓库 | Onboarding V3：**5 项滑动步进条** + 60 秒 Quick Start + 可跳过；Electron 侧独立 `/onboarding-v3` 窗口。→ **结构直接照这个做** |
| [OpenWebUISimpleDesktop](https://github.com/n1kozor/OpenWebUISimpleDesktop) | 见仓库 | 首次启动弹设置向导（填名字 + 服务器地址），配置写在 exe 旁边。→ 借「首启才出现、填完即用」的节奏 |
| Intro.js / Shepherd.js | AGPL-3.0 + 商业授权 | 功能更全，但闭源分发要买授权，**不碰** |

结论：

- **不引入 tour 库**，自己写一个 5 步向导窗口（约 300 行），样式复用 `theme.css`，
  和设置窗口同一套观感；
- 步进结构照 airi：顶部一条 5 点进度条、中间大图/示意、下面一句人话 + 两个按钮；
- 「跳过」永远可见，跳过也写标记，不再第二次弹。

---

## 四、方案

### 4.1 包结构：把 exe 顶到第一层

改造前：

```
quizcopilot-pet-0.25.2-win-x64/
  desktop-pet/
    launch.vbs        ← 坏的
    start.cmd         ← 有黑框
    node_modules/electron/dist/electron.exe   ← 真正的入口，藏在第 5 层
  quiz-copilot/
  开始使用.txt
```

改造后：

```
QuizCopilot桌宠-0.26.0/
  ★ 双击启动 QuizCopilot.exe        ← 第一眼看到，带图标
  d3dcompiler_47.dll / icudtl.dat / resources.pak / locales/ …（Electron 运行时）
  desktop-pet/                       ← 程序代码（不再带 electron）
  quiz-copilot/
  使用说明.txt
```

要点：

- **只搬不复制**：把 `node_modules/electron/dist/*` 整体移到包根，
  包体积不变（还省掉 `node_modules/electron` 的 JS 壳）。
- **兄弟关系保住**：`desktop-pet/` 仍在根下，`../../quiz-copilot` 依然成立。
- **删掉 `launch.vbs` 和 `start.cmd`**：留着只会让人点错。
- 启动方式从 `electron.exe .` 变成 `QuizCopilot.exe desktop-pet`，
  所以 **autostart 必须带上 app 目录**（现在打包分支不带参数，会开机起空壳）。

### 4.2 EXE 怎么来

不新建 stub，直接把 Electron 的 `electron.exe` 改名 + 换图标 + 写版本信息：

- 改名：`electron.exe` → `QuizCopilot.exe`
- 图标：`build/icon.ico`（16/32/48/128 多尺寸，源图用 `quiz-copilot/icons/icon128.png`，
  由 `tools/make-icon.js` 生成后随仓库提交）
- 版本信息：FileDescription「QuizCopilot 桌宠」、ProductName、版本号，
  避免在任务管理器里显示成「Electron」
- 工具：`rcedit`（npm devDependency，MIT），只在打包机上跑

不选 electron-builder portable 的原因：它每次启动要把 156MB 解到临时目录，
冷启动 5~10 秒，而且和现有「增量更新只换程序文件」的机制冲突。

### 4.3 首次运行向导

新窗口 `renderer/welcome.html`（560×420，无边框，和设置窗口同款标题栏），
首次启动自动出现，之后从托盘右键和设置页都能再打开。

五步，每步只讲一件事：

| 步 | 标题 | 内容 | 交互 |
|---|---|---|---|
| 1 | 我住在右下角 | 桌宠会一直在屏幕右下角；左键拖动换位置，右键是菜单 | 示意图 |
| 2 | 右键有我全部功能 | 待办、番茄钟、衣橱、饮食、好友与联机 | 列出 5 个入口 |
| 3 | 两个快捷键 | `Ctrl+Alt+D` 记一顿、`Ctrl+Alt+H` 叫回桌宠 | 可点击试按 |
| 4 | 数据都在你自己电脑上 | 记录存本地，只有配了 API Key 才联网 | 说明 |
| 5 | 两件小事，帮你选好了 | ☑ 开机自动启动 ☑ 自动检查更新 | 两个开关，默认开 |

底部固定：`跳过`（左）｜`1/5` 进度点 ｜`上一步` `下一步/开始使用`（右）。
Esc = 跳过。第 5 步点「开始使用」后写 `config.onboarded = true` 并关窗。

文案原则：一句一行，不出现「配置」「同步」「API」这类词；能说「右下角」就不说「系统托盘」。

### 4.4 默认值

| 键 | 现在 | 改成 | 说明 |
|---|---|---|---|
| `peerAutoStart` | `false` | **`true`** | 首次运行向导里可取消 |
| `peerUpdateMode` | `notify` | **`auto`** | 静默更新，下次启动生效 |
| `onboarded` | 无 | `false` | 向导写 `true` |

老用户不受影响：他们的 `config.json` 里已经有这两个键，不会走默认值。

---

## 五、改动清单

**新增**

| 文件 | 职责 |
|---|---|
| `tools/make-icon.js` | PNG → 多尺寸 ICO，产出 `build/icon.ico` |
| `build/icon.ico` | 应用图标（提交进仓库） |
| `renderer/welcome.html` / `welcome.js` | 五步向导窗口 |
| `docs/first-run-and-launcher-plan.md` | 本文件 |

**修改**

| 文件 | 改什么 |
|---|---|
| `tools/pack-dist.js` | 扁平化包结构、搬 Electron 运行时、改名 + rcedit、删 vbs/cmd、重写 `使用说明.txt` |
| `autostart.js` | `launchCommand` 在「exe 与 app 目录不同级」时带上 app 目录 |
| `peer-schema.js` | `peerAutoStart` 默认 `true`、`peerUpdateMode` 默认 `auto` |
| `main.js` | 向导窗口的 open/close/finish、首启触发、托盘与设置入口、`config.onboarded` |
| `preload.js` | 暴露 `openWelcome / closeWelcome / welcomeDone` |
| `renderer/settings.html` + `settings.js` | 「再看一次新手引导」按钮 |
| `README.md` | 入口改成「双击 QuizCopilot.exe」 |
| `package.json` | 加 `rcedit` devDependency |

---

## 六、分阶段

### M1 · 能双击打开（已完成）

- 包结构扁平化 + exe 改名 + 图标 + 版本信息 ✅
- 删 `launch.vbs` / `start.cmd` ✅
- `autostart` 带 app 目录 ✅
- 重写 `使用说明.txt`、README 启动段 ✅
- 验收：解压 → 第一眼看到 exe → 双击 → 桌宠出现在右下角；重启后仍在

### M2 · 向导（已完成）

- 五步窗口 + 跳过 + 两个默认开关 ✅
- 首启触发（配置文件不存在才算首启，老用户不打扰）、托盘/设置可重看 ✅
- 验收：清空 `config.json` 启动 → 向导出现 → 跳过不再弹 → 设置里能重开 ✅

### M3 · 傻瓜化收尾

- exe 首次运行失败时给一句人话（而不是静默退出）
- `使用说明.txt` 配一张三步图
- SmartScreen 提示的文案前置到下载页

---

## 七、风险与边界

| 风险 | 处理 |
|---|---|
| **改 exe 名会被杀软误报** | 本来就没有签名，改名后哈希变化可能触发一次「未知发布者」。下载页提前写清楚 |
| exe 被更新流程覆盖 | 现有增量包只更新 app 目录 75 个文件，不含 exe；重命名不影响 |
| 包根多出一堆 DLL 显得乱 | 把运行时文件放进 `core/` 子目录？**不行**，Electron 要求 dll 与 exe 同级。用「按修改时间排序」也压不住，只能靠 exe 名字和图标抢注意力 |
| 用户仍去点 `desktop-pet/` | 包里把 `desktop-pet` 改名 `程序文件（别点）`？会破坏相对路径，**不做**；改为在 txt 里用大字写「只点最上面那个 exe」 |
| 首次运行向导挡住老用户 | 只认 `config.onboarded`，老配置没有该键时按「老用户」处理：不弹 |

---

## 八、待拍板

1. exe 名字用 `QuizCopilot.exe` 还是中文 `桌宠.exe`？（中文名更直白，但某些杀软对中文文件名更敏感）
2. 自动更新默认 `auto` 意味着**不询问就换版本**，能接受吗？
3. 向导第 5 步的两个开关，要不要连「答题 API Key」也一起引导？（会多一步，但少一次「为什么不能用」）
