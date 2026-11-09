# 桌宠窗口边框：怎么做的、能做到哪一步

给后续接手的人（也给我自己）留一份说明，免得下次又回到「本体一条描边 + 伪元素再画一圈」的老路。

## 一句话结论

能做，且不需要额外依赖：**用 `border-image` 的九宫格（9-slice）**，
角件固定、四边拉伸。这就是游戏 UI 里那套「九宫格切图」，
只是把 PNG 换成了 SVG。

## 为什么之前会错位

旧实现同时叠了三层线：

| 层 | 来源 | 问题 |
| --- | --- | --- |
| 本体边框 | `.wrap/.card { border: 10px ridge }` | `ridge` 按左上亮、右下暗渲染，天生左右不对称 |
| 伪元素外框 | `::before { inset:-5px; border:9px ridge }` | 圆角 17px 与本体 14px 不一致，右下角必然错开 |
| 内环 | `box-shadow: inset 0 0 0 2px` | 第三条线，进一步加厚 |

再叠加 `.wrap { overflow: visible }` 和负 inset，窗口窄的时候外框会被窗口边界裁掉，
于是「右边框压根没有对齐、下边框一堆线叠在一起」。

## 现在的结构

```
desktop-pet/renderer/frames/*.svg     ← 480×480 的 2 倍材质图（脚本生成）
desktop-pet/tools/build-frames.js     ← 生成器：七套 9-slice 材质都在这里画
desktop-pet/renderer/theme.js         ← 皮肤元数据：边宽 + 切片 + 材质路径
desktop-pet/renderer/theme.css        ← 只写一次 border-image
```

每套皮肤在 `SKINS` 里带一份 `frame`：

```js
frame: { src:'./frames/tree.svg', t:22, r:22, b:24, l:28, st:44, sr:44, sb:48, sl:56 }
```

- `t/r/b/l`：落到界面上的边宽（px）。
- `st/sr/sb/sl`：原图切片（2 倍图像素）。
- 边条用 `stretch`：金属拉丝、木纹、藤蔓都不需要平铺，拉伸不产生接缝。
  用 `round` 会在每条边上重复整段渐变，出现一段一段的明暗块（踩过）。

CSS 只有一条规则：

```css
border-style: solid; border-color: transparent;
border-width: var(--qcf-t) var(--qcf-r) var(--qcf-b) var(--qcf-l);
border-image-source: var(--qcf-src);
border-image-slice: var(--qcf-st) var(--qcf-sr) var(--qcf-sb) var(--qcf-sl);
border-image-width: var(--qcf-t) var(--qcf-r) var(--qcf-b) var(--qcf-l);
border-image-repeat: stretch;
background-clip: padding-box;
```

内容自动落在 padding box 里，天然内缩，不需要负 inset，也不会被窗口边界裁。

## 画材质时的几条硬约束

1. **任何跨切片的元素都会被切坏**。比如朱砂印必须整个落在角件里（36×36），
   一旦压到切片线，就会在边上重复/错位。
2. **边条里的纹理要顺着拉伸方向**。上边条的渐变只能沿 y 变化，左右边条只能沿 x；
   否则拉伸后会出现色带。
3. **决定性的细节（铆钉、角钉）只放角件**，不要沿边均匀排；
   边条会被拉伸，间距一定会变。
4. **叶子/藤蔓要顺着边条方向生长**。竖边上的叶子横着画，缩到 1x 就只剩碎点。
5. **明度分层**：底（木板）中间调，主体（树干）最亮，枝/藤最暗，叶最亮。
   七套材质都按这个层级配，缩到 20px 仍然能读出来。

## 不规则轮廓（云端来信）

云不是 9-slice，九宫格会把云团拉成椭圆。这套皮肤走另一条路，`cloud-theme.js`
按窗口实际尺寸现算一条 SVG 路径，插进外壳当背景层（`z-index:-1; pointer-events:none`）。

### 云形怎么画

1. **椭圆取并集**：顶部放 3~7 个**椭圆**（宽 = 高 × 1.32），大小走一条
   「中间最高、两头收小」的弧 `0.74 + 0.42·sin(π(i+.5)/n)`，再叠一点抖动
   `[1, .93, 1.06, .97, 1.03, .95]`。团数 `n = round((span-54k)/(118k))`，
   另外加一条保护：云冠超过窗口高度三成就继续加团。
2. **椭圆求交用「拉直」技巧**：把 y 乘 AR 之后，椭圆 (rx,ry) 变成半径 **rx**
   的圆（因为 rx = AR·ry），圆与圆求交那套直接能用，算完再压回去。
   ⚠️ 映射后的半径是 `rx`，不是 `rx*AR` —— 多乘一次会把交点算到天上，
   接缝处会出现「台阶 + 一条水平平段」。
3. **折痕磨圆**：走到交点前先退 0.11 弧度，再用一条 `Q` 穿过交点接下一个团。
   这个弧度值和直觉相反：**调大反而让凹口更深更窄**（端点退得越多，Q 越往下兜）。
4. **四周收 12px**：轮廓不能贴着窗口矩形，否则从外面看还是「方框加波浪顶」。
5. **标题栏并进云面**：`.hd` 自带底色会让云顶像「几个球放在盒子上」。
   注意 `theme.css` 里 `body > .card > .hd` 那条是 `!important` 且特异性 (0,2,1)，
   云皮肤的规则必须写到 `.qc-cloud-shell.qc-cloud-shell > .hd`（(0,3,0)）才盖得住。

### 内缩多少：这套皮肤最贵的地方

云沿是用 `border-width` 实现的（`--cloud-t/r/b/l`，由 `draw()` 按窗口算），
所以它**直接吃掉可布局的尺寸**。正圆时代的数值（顶 120~145、侧 34）在
760×620 的衣橱上把右侧推荐格子压成一行半、标签强制换行 —— 这就是「云端把内容挤扁」的根因。

现在的取值：

| 项 | 旧（正圆） | 现在（椭圆） |
| --- | --- | --- |
| 顶 `--cloud-t` | 120~145 | 76~96 |
| 左右 `--cloud-l/r` | 34 | 16~24 |
| 底 `--cloud-b` | 32 | 14~22 |

顶边公式是 `baseY + 6k`：`baseY` 是所有团的中线，正文必须从这条线往下
（再往上就跑到侧壁外面去了，左上角的文字会浮在透明区）。所以「云冠多高」
就等于「正文让出多少」，想再省只能把团画扁/画多。

### 底图层是注入进去的，别被重渲染冲掉

`cloud-theme.js` 把 `<svg class="qc-cloud-art">` 插成外壳的**第一个子节点**，
`z-index:-1`。任何「整块重写外壳 innerHTML」的窗口都会把它一起清掉，
表现就是**点了按钮主题整个消失、只剩半透明**（番茄钟 0.25.2 修的）。
现在两层保护：`cloud-theme.js` 给每个外壳挂了 `MutationObserver`（丢了就补回来并重画），
`pomo-panel.js` 在重写前后手动把 `.qc-cloud-art` 搬回去。

### 能做到、但没做的

- **整窗就是一朵云**：试过三种（四周扇贝边 → 像花边；竖排大圆 → 像蘑菇；
  整圈小半圆 → 像蕾丝）。高窗口的短板在这：团的宽度覆盖和冠高是绑死的
  （`冠高 ≈ 0.83·span/n`），所以要么云冠很矮（像贴了圈花边），
  要么云冠很高（占掉一大块可用高度）。现在的折中是「扁团 + 柔和窗体」，
  云冠 76~96px；再想蓬松就得接受正文让位。

## 瓦楞纸板（纸箱猫窝）

普通 9-slice 材质，`frames/box.svg`。三个要点：

1. **纸芯断面**：最外 7px 是浅色纸芯，上面压一排长短不一的竖线（瓦楞断面）。
   等长等距会读成"虚线框"，所以每条长度在 3.2~6.2 之间循环、透明度也在变。
2. **纹理方向**：瓦楞是竖条 —— 左右边条会被纵向拉伸，竖线不会变形；
   如果画横纹，左右两边就会被拉成横条。
3. **决定性细节只放角件**：快递面单（左上）和「易碎」章（右上）都整个落在
   48×48 的角切片里，压到切片线就会被切坏。胶带是横贯顶边的半透明条，
   只在上边条里，拉伸时只是变长，不会变形。

## 铆钉层（舷窗）

边条上的铆钉不能用 `border-image` 画：边条会被拉伸，圆铆钉会变成椭圆。
所以单独一层 `::before`：

- `background-image: var(--qcf-rivet)`，四条边各一层，`repeat-x / repeat-y`；
- 用 `position: fixed` 是为了跳出外壳的 `overflow: hidden` 裁剪；
- 坐标 = 窗口边距 `--qcf-gap` + 边宽 / 2，`--qcf-gap` 由各窗口的外壳留白决定
  （设置 14px，待办/好友 8px，衣橱 10px）。

## 衣橱的特殊性

衣橱 UI 在 shadow root 里，`.studio` 用的是 `position: fixed; inset: 10px`。
**不要**给 `.studio` 加 `position: relative` 之类的覆盖，否则整个盒子会塌成内容高度，
表现就是「底部边框没了、右边框只画一半、滚轮失效」。拖动也不要用
`-webkit-app-region`（影子树里不生效），走 `wardrobe:dragStart/End` + `startFollow`。

## 字体与字重

- 目录在 `theme.js` 的 `FONTS`：每项有 `name / note / probe / stack`。
- `probe` 写中英文两个别名（Windows 注册名有时只有其中一个），
  启动时用 canvas 量同一段字在「候选 + 兜底」和「纯兜底」下的宽度，
  不一样才算装了这个字体（比 `document.fonts.check` 可靠）。
- 没装的字体不进列表；配置里残留的未知字体在设置页会退回 `system`。
- **坑**：`--qc-display-font` 不能设成 `inherit`。自定义属性里的 `inherit`
  是 CSS 全局关键字，不会存成字面值，结果变量是空的、字体全部失效。
  `system` 用的是和窗口一致的默认栈。
- 字重走 `--qc-font-weight`（300/400/500/600），只加在外壳上做继承，
  标题自己写死的 `font-weight` 不会被冲掉。

## 主题覆盖的坑

1. **不要用通用规则给所有按钮刷底色**。衣橱的机身颜色是
   `.skin-row button { background: var(--swatch) }`，被通用的
   `background: var(--qc-soft)` 一盖，四个颜色圈就变成了白圈。
   凡是「底色本身携带信息」的控件（颜色圈、色卡、状态点、开关），都要单独放行。
2. **关闭按钮要显式居中**。浏览器给 `<button>` 的默认 `padding: 1px 6px`
   和 `line-height: normal` 会让 `×` 落在右下，看起来像没对齐。
   统一 `display:grid; place-items:center; padding:0; line-height:1`。
3. **状态色不要被主色盖掉**。营养条的 `.ok / .low / .short / .bad` 和
   进度条的 `.over`，都要用 `:not()` 排除掉再上 `--qc-accent`，
   而且状态色本身也要 `!important`，否则「达标」和「不足」还是一个颜色。
4. **原本是深色设计的面板要一起换**。番茄钟和衣橱的 CSS 里写死了一堆
   `#7f8a9c`、`#b5c3df` 这类浅灰，浅色主题下等于浅字压浅底。
   这类颜色统一改写成 `var(--qc-sub, 原色)` 的形式，深色配色下行为不变。
   饮食的 `.sheet` 是写死的深色渐变，也要跟着换成 `--qc-bg-1/2`。
5. **文字贴边**：`padding: 2px 0` 的纯文字按钮（喝水那行、系统提示）被通用
   底色刷成胶囊后左右没有留白。要么给它补内边距，要么别让它继承通用底色。

## 首屏防闪

`theme.js` 先在 `<html>` 上加 `qc-booting`（`body` 隐身），
等 `theme.css` 加载完 + 第一份配色应用完再摘掉，兜底 900ms。
`QCTheme.ready` 是一个 Promise，衣橱这类「自己还有异步样式表」的窗口等它一起就绪
再建 DOM，然后发 `wardrobe:ready` 让主进程显示窗口——这样不会出现
「裸结构 → 有样式 → 换主题」连跳三帧。

## 开机自启（Windows）

不要再把启动项指向 `.vbs`：Windows 11 25H2 起 VBScript 默认关闭，
脚本宿主被调用时既不执行也不报错，表现就是「设置里开着，开机就是不起来」。
Run 键直接写 exe：

```
"…\node_modules\electron\dist\electron.exe" "…\desktop-pet"    # 开发态
"…\QuizCopilotPet.exe"                                          # 打包态
```

`launch.vbs` 只留给手动双击，而且里面清环境变量要用 `Remove`，
不能赋空字符串——Electron 只看变量在不在，空值一样会进 Node 模式并崩溃。

## 能做到、但这次没做的

- **真正的不规则轮廓**：需要把窗口做大、四周留透明边，再把 UI 内缩；
  会牵动 `main.js` 的窗口尺寸、命中测试和多屏定位，这次没动。
- **动态光照/粒子**（火星、飘叶）：CSS/SVG 能做，但桌宠常年挂在桌面上，
  持续动画会吃 GPU，等有人明确要再说。
- **在窗口外投影/描边**：frameless 透明窗只有窗口内是画布，外面画不出来。
- **用游戏素材**：版权问题，所有材质都是脚本现画的 SVG。

## 验收方式

```bash
# 生成材质
node tools/build-frames.js

# 单测 + 设置页 UI
npm test
electron tests/settings-ui.cjs

# 文字对比度审计：把文字涂透明后截图取真实底色，列出对比度 < 3 的文本
electron tools/audit-ui.js

# 各窗口截图（支持 QC_SKIN / QC_PAL 覆盖皮肤）
electron tools/shot-windows.js
```

窗口地址加 `?qcp=grape&qcs=garden` 可以直接看某套配色/皮肤（开发用）。

改主题之后的固定动作：`npm test` → `settings-ui` → `audit-ui`。
`audit-ui` 是这轮加的，专门用来抓「浅色主题 + 写死浅灰字」这类问题，
它按实际像素算对比度，渐变和九宫格边框都不会误判。
