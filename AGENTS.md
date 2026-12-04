# AGENTS.md — 交接给下一个 AI 的维护说明

> 新开任务时先读这一页，能省掉半小时翻代码。
> 最后更新：2026-11-11（建立 DEVLOG 登记制度）

---

## 动手之前先看这一条

**任何改动——代码、文案、配置、修 bug、只动文档——做完必须在仓库根目录
`DEVLOG.md` 的「待发布」区最上面加一条。** 格式见该文件顶部：
一次改动一条，写清「改了什么 / 为什么 / 影响面」；有详细设计或排查文档的，
在「详见」里给仓库相对路径，没写就写「无」。

发版时**不要手写版本标题**，跑 `node tools/devlog.js release`，它会自己把
「待发布」落成「桌宠 x.y.z · 日期 · 已发布」并插好分割线。
`CHANGELOG.md` 那一节从 DEVLOG 的条目改写，不要凭空回忆。

为什么要这么严：改动记录以前散在三处、没有署名、版本归属靠手写，
已经出过两次事故——0.27.2 整节没写进 CHANGELOG、0.14.0 写了两节导致
下载页历史丢了一整条。

---

## 0. 先搞清楚这里有什么

这个仓库里其实有**两个产品**，不要混：

| 目录 | 是什么 | 现在的状态 |
| --- | --- | --- |
| `desktop-pet/` | Windows 桌面桌宠（Electron，无边框窗口 + 联机 + 番茄钟 + 待办 + 饮食 + 衣橱） | **主要维护对象**，有自动更新和下载站 |
| `quiz-copilot/` | 浏览器扩展（答题助手），另一个独立产品 | 稳定，除非明确要求否则别动 |

跟发布相关的只有三处：

```
desktop-pet/            ← 程序本体（真源）
desktop-pet/dist/       ← 增量包产物（zip/json/sig）
dist/                   ← 整包产物（quizcopilot-pet-x.y.z-win-x64.zip）
pet-release-site/       ← 下载页 + 所有安装包 + 索引（会被整个上传成网站）
```

**别做的事**：不要手改 `pet-release-site/index.html` 里的版本号（脚本会改）、
不要把 `desktop-pet/tools/release-key.local.json` 提交或打进包、
不要删 `.workbuddy/`（那是项目记忆，不是缓存）。

---

## 1. 发版：从改代码到上线

### 1.1 版本号怎么定

`desktop-pet/package.json` 的 `version` 就是唯一真源，规则：

- 加功能 → 升次版本（0.25.0 → 0.26.0）
- 只修 bug → 升修订号（0.25.0 → 0.25.1）
- **必须大于线上 `pet-release-site/releases.json` 里的版本**，
  同版本重打包客户端会当成「已是最新」，永远收不到更新

### 1.2 写 CHANGELOG（材料来自 DEVLOG）

顺序固定：先在 `DEVLOG.md` 登记 → 发版时 `node tools/devlog.js digest` 吐出条目 →
再改写成本节。**不要跳过 DEVLOG 直接凭记忆写**，那就是 0.27.2 缺节的原因。

在 `CHANGELOG.md` 顶部加一节，格式**必须**是：

```markdown
## [桌宠 0.25.1] - 2026-11-09

### 修正

- **用户看到的现象**：根因是什么，改成什么。
```

`## [桌宠 x.y.z] - 日期` 这个标题是 `sync-site-history.js` 解析用的正则，
换了格式网页上的「历史版本」就会断。分组用 `### 新增` / `### 修正` / `### 变更`。

写的时候记住三件事：

1. **写现象，不写"修复若干问题"**。用户报的是"衣橱闪两下"，就写"衣橱点开先闪两下"。
2. **写根因**。例：不是"自启动坏了"，而是"启动项指向脚本宿主，25H2 把 VBScript 默认关了"。
3. **写改法的一句话**。别人 review 时能直接对照代码。

同一条会同时出现在：下载页的「vX.Y.Z 有什么新东西」、历史版本折叠项、客户端更新弹窗。
所以别写内部黑话，写成人话。

### 1.3 命令序列（在仓库根目录照着敲）

```bash
# ① 回归
cd desktop-pet
npm test                                  # 期望 931 通过
PBT_SEED=7 npm test                       # 换随机种子重跑属性/模糊测试
./node_modules/electron/dist/electron.exe tests/settings-ui.cjs   # 期望 12 项 PASS

# ② 落版（DEVLOG 落成分割线）并取一句话说明
node tools/devlog.js pending    # 发版前先看一眼：这一版装了哪些改动
node tools/devlog.js release    # 版本号取自 package.json，对不上会拒绝执行
node tools/devlog.js digest     # 输出「；」分隔的一句话，粘到下面 ③

# ③ 增量包（几百 KB，带 Ed25519 签名）
node tools/release-pet.js "<粘贴 digest 的输出>"
# → desktop-pet/dist/desktop-pet-<ver>.zip / .json / .sig

# ④ 整包（约 156 MB，给新用户）
node tools/pack-dist.js
# → 仓库根 dist/quizcopilot-pet-<ver>-win-x64.zip   ← 注意输出在根目录，不在 desktop-pet/dist

# ⑤ 产物搬进站点 + 写索引（一次性做完，别手抄版本号）
cd ..
node -e "
const fs=require('fs'),path=require('path');
const D='desktop-pet/dist', S='pet-release-site', V=require('./desktop-pet/package.json').version;
const names=['desktop-pet-'+V+'.zip','desktop-pet-'+V+'.json','desktop-pet-'+V+'.sig'];
for(const n of names) fs.copyFileSync(path.join(D,n), path.join(S,n));
const full='quizcopilot-pet-'+V+'-win-x64.zip';
fs.copyFileSync(path.join('dist',full), path.join(S,full));
const m=JSON.parse(fs.readFileSync(path.join(D,'desktop-pet-'+V+'.json'),'utf8'));
const assets=names.map(n=>({name:n,browser_download_url:n,size:fs.statSync(path.join(S,n)).size}));
const rel=[{tag_name:'pet-v'+V,draft:false,prerelease:false,body:String(m.notes||'').slice(0,400),assets}];
fs.writeFileSync(path.join(S,'releases.json'),JSON.stringify(rel,null,2)+'\n');
fs.writeFileSync(path.join(S,'releases'),JSON.stringify(rel,null,2)+'\n');
console.log('index ->', rel[0].tag_name);
"

# ⑥ 重建历史索引（同时把 index.html 里写死的兜底版本号改成最新）
cd desktop-pet && node tools/sync-site-history.js && cd ..

# ⑦ 站点瘦身：整包只保留最近两个版本
ls -t pet-release-site/quizcopilot-pet-*-win-x64.zip | tail -n +3 | xargs -r rm -f
du -sh pet-release-site     # 正常在 300～320 MB
```

### 1.4 发布前校验（别跳）

```bash
# 解包 → 验签 → 校验 zip 哈希 → 逐文件哈希
rm -rf /tmp/v && mkdir -p /tmp/v
/c/Windows/System32/tar.exe -xf desktop-pet/dist/desktop-pet-<ver>.zip -C /tmp/v
node -e "
const fs=require('fs'),path=require('path'),crypto=require('crypto');
const D='desktop-pet/dist',V='<ver>',sha=b=>crypto.createHash('sha256').update(b).digest('hex');
const buf=fs.readFileSync(path.join(D,'desktop-pet-'+V+'.json')),m=JSON.parse(buf);
const sig=Buffer.from(fs.readFileSync(path.join(D,'desktop-pet-'+V+'.sig'),'utf8').trim(),'base64url');
const jwk=JSON.parse(fs.readFileSync('desktop-pet/tools/release-key.local.json','utf8'));
console.log('签名',crypto.verify(null,buf,crypto.createPublicKey({key:jwk,format:'jwk'}),sig)?'OK':'FAIL');
console.log('zip ',sha(fs.readFileSync(path.join(D,'desktop-pet-'+V+'.zip')))===m.zipSha256?'OK':'FAIL');
let bad=0;for(const f of m.files){const p=path.join('/tmp/v',f.path);
 if(!fs.existsSync(p)){console.log('缺',f.path);bad++;continue;}
 const b=fs.readFileSync(p);if(b.length!==f.size||sha(b)!==f.sha256){console.log('哈希不符',f.path);bad++;}}
console.log('逐文件',bad?bad+' 处不一致':'OK（'+m.files.length+' 个）');
"
```

### 1.5 上线

用「发布为应用」/ `workbuddy_sites_deploy`，参数固定：

```
directory = <仓库>/pet-release-site
language  = static
appName   = 桌宠下载与更新
domainPrefix = quizcopilot-pet-release
```

**目录不变 → 应用不变 → 分享链接不变**：
`https://quizcopilot-pet-release.app.workbuddy.host/?sharecode=IDQWVPXGVE`

发布是**覆盖**。用户必须在这一轮明确说「发布/推送/上线」，才把
`userAskedToPublish` 设 true；上一次的同意不延续到这一轮。

### 1.6 线上复核

```bash
curl -s "https://quizcopilot-pet-release.app.workbuddy.host/releases.json?sharecode=IDQWVPXGVE" | head -c 200
for f in desktop-pet-<ver>.zip desktop-pet-<ver>.json desktop-pet-<ver>.sig; do
  printf "%-32s " "$f"
  curl -s -o /dev/null -w "%{http_code} %{size_download}\n" -r 0-0 \
    "https://quizcopilot-pet-release.app.workbuddy.host/$f?sharecode=IDQWVPXGVE"
done
```

三个都 200 且长度和 `releases.json` 对得上，才算发完。

### 1.7 只改下载页、不发新版

改 `pet-release-site/index.html` → 跑一次 `node tools/sync-site-history.js`
（它会修兜底版本号）→ 直接走 1.5 发布。不需要重新打包。

---

## 2. 记录规范：什么该写、写到哪

| 内容 | 写在哪 | 要求 |
| --- | --- | --- |
| **每次改动（唯一必写）** | `DEVLOG.md` 的「待发布」区 | 一次一条，四行：改了什么 / 为什么 / 影响面 / 详见。**改完立刻写，别等发版** |
| 面向用户的版本说明 | `CHANGELOG.md` | 从 DEVLOG 条目改写，不凭记忆；格式见 1.2，会变成网页历史 |
| 开发过程、排查思路、踩坑 | `docs/peer-dev-log.md` | 按日期追加，写"现象 → 根因 → 试过什么 → 结论"；被 DEVLOG 的「详见」指向 |
| 某个子系统的原理 | `docs/*.md` | 例：`window-frames.md` 讲九宫格边框 |
| 长期有效的约定 | 本文件 或 `README.md` | 能落到规则的就写规则 |
| 当天做过什么（个人速记） | `.workbuddy/memory/YYYY-MM-DD.md` | 追加，不覆盖；**不能替代 DEVLOG** |

这六个去处里**只有 `DEVLOG.md` 是必写**，其余是它的下游或补充。
拿不准写哪时，先写 DEVLOG，再决定要不要展开成 `docs/` 里的长文。

**不要记**：临时脚本路径、一次性的调试输出、被推翻的方案细节、token/密钥。

### 写修复记录的三段式

```
- **现象**（用户原话级别）：一句话说清用户看到了什么
- 根因：具体到某条规则 / 某次改动 / 某个平台差异
- 改法：改哪个文件、换成什么；有取舍就写取舍
```

反面例子：「修复了一些 UI 问题。」——等于没写。

---

## 3. 改 UI 之后的固定验收

```bash
cd desktop-pet
npm test                                                          # 逻辑回归（期望 931 通过）
npm run check                                                     # 结构体检（大文件 / 死代码 / 重复）
./node_modules/electron/dist/electron.exe tests/settings-ui.cjs   # 设置页交互
./node_modules/electron/dist/electron.exe tools/audit-ui.js       # 文字对比度（<3 会列出来）
./node_modules/electron/dist/electron.exe tools/shot-windows.js   # 各窗口截图到 %TEMP%\qc-shots
```

# 联机面板：功能验收 + 多场景布局 + 真服务集成（长昵称 / 8 人 / 最小窗口 / 叠层 / 深色 / 缩放 / XSS）
for t in peer-study-ui peer-game-ui peer-spark-ui peer-bond-ui peer-layout-scenarios-ui peer-integration-ui; do
  ./node_modules/electron/dist/electron.exe tests/$t.cjs
done

`npm run check` 只报告、不阻塞；发版前跑 `npm run check:strict`，有未登记的
ERROR（单文件 >3000 行）就退出 1。当前基线是 `main.js` 和 `renderer/peer-panel.js`
两个 ERROR，详见 `docs/code-health-2026-11-13.md`。

**加新东西时别再往 `main.js` / `peer-panel.js` 里堆。** 新增主进程能力放独立模块，
在 `main.js` 只留一行 `require`；新增面板功能放 `renderer/` 的独立脚本，
在 `peer-panel.js` 只留入口。两个文件现在都在「只减不增」状态。

**加一条自动提醒，必须同时给一个能关的开关。** 设置页在 `renderer/settings.html`，
饮食类的字段写进 `diet-engine.js` 的 `DEF_SETTINGS`，并在 `renderer/settings.js` 的
`DIET_SWITCHES` 表里补一行（加载 / 保存 / 立刻生效都走这张表）。
加字段却没让引擎读，就是 0.29.x 那次「晚饭记录关不掉」；核对清单见
`docs/reminder-switches-2026-11-22.md`。自设的待办提醒不提供静音。

`shot-windows.js` 支持环境变量覆盖皮肤，方便单套验收：

```bash
QC_SKIN=garden QC_PAL=grape ./node_modules/electron/dist/electron.exe tools/shot-windows.js
```

改边框材质要跑 `node tools/build-frames.js` 重新生成 `renderer/frames/*.svg`，
并且把 `theme.js` 里的 `FRAME_V` 改一个字符，否则 Chromium 会用缓存的旧图。

---

## 4. 已知的坑（都是踩过的）

1. **主题的通用规则会盖掉一切**。`:is(…) :is(button, .btn)` 的特异性是 (0,2,1)，
   比 `.sw.on`（0,2,0）还高。给按钮加状态色 / 开关配色时要用 `!important` 或提权。
2. **不要让通用底色覆盖「颜色本身携带信息」的控件**：颜色圈、状态条、进度点。
   进度条要 `:not(.ok):not(.low):not(.short):not(.bad)` 排除后再上主色。
3. **深色设计的旧面板要一起换文字色**。番茄钟 / 衣橱 / 饮食 `.sheet` 原本写死
   `#7f8a9c`、深色渐变，浅色主题下就是浅字压浅底。统一用 `var(--qc-sub, 原色)`。
4. **shadow DOM 里 `-webkit-app-region: drag` 不生效**，拖动要走主进程
   `startFollow`（衣橱就是这么修的）。
5. **`inset:0` 的全屏弹层会盖住标题栏拖动区**。弹层自己的标题栏也要接拖动
   （饮食三个 sheet 用 `data-drag`，好友弹窗用 app-region）。
6. **开机自启别用 `.vbs`**。Windows 11 25H2 起 VBScript 默认关闭，脚本宿主
   不执行也不报错。启动项直接写 exe。
7. **`ELECTRON_RUN_AS_NODE` 赋空字符串 ≠ 删除**。变量存在就进 Node 模式，
   然后 `ipcMain` undefined 崩。要用 `Remove`。
8. **`--qc-display-font: inherit` 是空值**。自定义属性里的 `inherit` 是全局关键字，
   不会存成字面值。要写真实字体栈。
9. **`style="..."` 里不能嵌双引号**，`url("...")` 会截断属性，缩略图变空白。
10. **改完主题一定跑 `audit-ui.js`**，它能抓到肉眼看漏的低对比文字。
11. **云端皮肤是「外框内缩」而不是「贴在边上」**。云沿走 `border-width`，
    所以 `--cloud-t/r/b/l` 直接吃掉窗口的可用高度和宽度：衣橱这类密排界面，
    顶部多占 60px 就是「右边卡片被挤扁、标签换行」。改云形前先用
    `tools/preview-cloud.cjs` 看一眼各窗口（它会截图到 `docs/cloud-preview/`）。
12. **整块重写 `innerHTML` 会清掉注入的底图层**。番茄钟的 `refresh()` 就是这么写的，
    点了任何按钮云面就消失、只剩半透明。现在两头都做了保护：
    `cloud-theme.js` 给每个外壳挂了 MutationObserver（丢了就补回来），
    `pomo-panel.js` 重写前后手动搬一次 `.qc-cloud-art`。以后再有窗口整块重渲染，
    记得让底图是「抓出来 → 写完 → 放回去」，或者干脆只重写内层容器。
13. **改「怎么启动」要同时改三处文案**，少一处用户就会照着旧步骤点空：
    `desktop-pet/tools/pack-dist.js` 里的 `使用说明.txt`、`README.md`、
    `pet-release-site/index.html` 的安装步骤和「最近更新」兜底列表。
    `sync-site-history.js` 只改版本号和折叠历史，**不会动这些说明文字**——
    0.26.0 发版时就漏了下载页，页面上还写着「双击 `desktop-pet\launch.vbs`」。

---

## 5. 常用入口

| 想干什么 | 命令 / 文件 |
| --- | --- |
| 这次改了什么 / 每个版本包含什么 | `DEVLOG.md`；`cd desktop-pet && node tools/devlog.js pending` |
| 本地跑桌宠 | `cd desktop-pet && npm start`（或双击 `desktop-pet/launch.vbs`） |
| 临时档案跑，不碰真实配置 | 先设环境变量 `PET_TMP_PROFILE=test` 再 `npm start` |
| 看某个配色/皮肤 | 窗口地址加 `?qcp=grape&qcs=garden` |
| 改签名密钥 | `node tools/make-release-key.js`（换密钥后必须发一次整包） |
| 下载页文案 | `pet-release-site/index.html`（版本号由脚本改） |
| 更新源地址 | `desktop-pet/peer-update.js` 的 `DEFAULT_SOURCE` |
| 边框/材质原理 | `docs/window-frames.md` |
| 联机与好友系统 | `docs/peer-dev-log.md`、`docs/peer-friends-feature.md` |

---

## 6. 交付前的自检清单

- [ ] `package.json` 版本 > 线上 `releases.json`
- [ ] `DEVLOG.md` 的「待发布」里有这一版的全部改动，且已跑过 `devlog.js release`
- [ ] `devlog.js check` 没有残留的「✗ 没找到」
- [ ] `CHANGELOG.md` 顶部有对应版本小节，写的是现象 + 根因 + 改法
- [ ] `npm test` 全过；改过 UI 的话 `settings-ui` / `audit-ui` 也过
- [ ] 增量包签名 OK、zip 哈希 OK、逐文件哈希 OK
- [ ] `releases.json` 和 `releases` 都指向新 tag
- [ ] `history.json` 最新一条是新版本，且 `full` / `update` 标记正确
- [ ] 站点总大小没失控（整包只留两个）
- [ ] 发布后线上 `releases.json`、三件套、整包都能 200 拿到
- [ ] 回复用户时给出：分享链接、这一版改了什么、校验数字、用户要做什么
