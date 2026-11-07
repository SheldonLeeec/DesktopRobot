# 桌宠联机 2.0：实施修订规范（2026-11-06）

> 本文是代码实施依据。末尾保留旧方案作需求追溯，旧方案与本修订冲突时一律采用本修订；旧代码片段不得直接复制。现有项目为 0.17.0，22 个快速动作、16 个场景。此任务仅修改计划，未实现联机或更新器。

## 1. 必须先纠正的设计问题

|旧判断|修订决定及原因|
|---|---|
|随机 uid 可承担权限身份|uid 可被房内成员冒用；显示身份和授权身份分离，以安装公钥指纹绑定持久授权|
|两个窗口无法让角色接触|可统一到全局 DIP，再转换为覆盖层局部坐标；双人表演在同一覆盖层使用临时演员，实现真实接触|
|收到后各等 300ms 就同步|仍然相差网络时延；使用 prepare/ready/commit 和时钟偏差估算|
|根据对方 p.st 判断动作丢失|动作并不一定改变业务状态；改为事件 ID、接收回执与去重|
|聊天丢了用户能感知|发送者无法知道对方没收到；提供送达状态及有限重试|
|4/8 人上限只在本地忽略多余连接|各端可能看见不同成员集；房间需要明确的准入协调者|
|史诗动画必须全降级 hello|可按空间、能力和负载使用对应 fallback；不破坏每套动作的含义|
|哈希足以支撑自动更新|同源 manifest 与包可同时被替换；无人值守更新要求独立签名验证|
|退出逐文件覆盖可可靠回滚|中途失败会产生混合版本；采用版本目录加原子 active 指针|
|每小时查更新等于每小时下载 200MB|检查元数据与下载包是不同操作；绿色分发才是选自定义更新器的主要理由|
|首次 5 秒是唯一上线判定办法|只是启发式；握手交换会话与首次快照标记可减少误判|
|默认关闭联机就完全没有网络|更新检查、用户主动调用模型、浏览器桥等必须分开描述|

## 2. 参考资料、适用范围与待验证点

以下为本次查阅的一手来源；实现建议是本项目的设计选择，不是这些项目已经提供完整桌宠联机。

- [Trystero 官方入门](https://trystero.dev/docs/getting-started/)：稳定 appId、加入房间、连接后发送消息。
- [Trystero 发布记录](https://github.com/dmotz/trystero/releases)：0.25 起 action 是对象，事件是回调属性；不得混用旧版数组返回值。选定版本后提交 lockfile、许可说明和构建产物哈希。
- [Trystero 0.24 公告](https://github.com/dmotz/trystero/discussions/172)：可选自托管 WebSocket 信令。它不是保证所有网络都连通的 TURN 替代品。
- [Electron screen](https://www.electronjs.org/docs/latest/api/screen)：以 workArea、显示器与 DIP API 为坐标依据。
- [Electron BrowserWindow](https://www.electronjs.org/docs/latest/api/browser-window)：透明窗口、焦点与内容保护需要按平台验证；内容保护不作为绝对防录屏承诺。
- [Electron autoUpdater](https://github.com/electron/electron/blob/main/docs/api/auto-updater.md)：安装包更新与当前绿色目录分发须分别考虑。
- [VPet](https://github.com/LorisYounger/VPet)：参考桌宠软件的动作组织与互动呈现；它是 WPF 项目，不直接移植渲染器或未经许可复制美术。
- [MDN WAAPI](https://developer.mozilla.org/en-US/docs/Web/API/Web_Animations_API/Using_the_Web_Animations_API)：用 Animation 时间轴暂停、seek、取消，统一驱动道具和演员。

前置实验必须记录：两台真实 Windows、家庭 Wi-Fi/手机热点、睡眠恢复、无 TURN/有 TURN、公共中继不可达。浏览器同机两个标签页不能代替跨 NAT 验证。禁止在尚未测试时把“通常小于 150ms”写成产品保证。

## 3. 产品和范围

第一版 0.18：房间、成员、外观/动作同步、文字表情、三种入场、三种双人互动、断线恢复、诊断。第二版 0.19：视觉恶作剧、授权的本机效果、签名更新。版本号是计划目标，实际发布时核对现有版本。

保留绿色启动；不改 quiz-copilot 内容。现有 shared mascot 只读。默认不加入任何房间；用户加入时提供“下次自动重连”复选框，默认选中；主动离开后清除自动加入意图但可以保留最近房间便于手动进入。区分离开房间、隐藏访客、静音消息、临时免打扰。

默认容量 4，实验通过后允许 8；允许只有 1 人等待及 2 人互动，不把“3~8 人”写成最小三人限制。邀请即同意视觉访客，不等于授权系统操作或保存聊天。

## 4. 身份和邀请

使用 Node crypto 生成安装 Ed25519 密钥对；私钥由主进程保存，优先 safeStorage 加密，渲染层不获得私钥。不可用时禁用持久 L2/L3 授权，允许纯视觉访客；不可悄悄写明文私钥。公钥 SHA-256 指纹为 actorId，昵称仅展示。

邀请 v2 使用 crypto.randomBytes 生成至少 128bit 房间随机量与独立 128bit secret，base64url 编码，携带协议版本及协调者指纹。解析限制总长 512 字节、拒绝未知字段与非法字符；旧 QC1 邀请仅提示重新创建，不默默误解析。不要把短 4 位口令描述为强认证。

握手 challenge/response：绑定 roomEpoch、双方 nonce、sessionId、公钥、协议版本与连接 peerId；5 秒完成，失败断开该连接。签名输入采用固定字段顺序的编码，不能对任意 JSON.stringify 对象签名。nonce 随机 128bit，一次消费，握手数据最长 8KiB。房间密钥负责房间隔离，安装签名负责区分同房间不同成员；两者不替代。

roomEpoch 每次重建房间更新；sessionId 每次启动/重新加入更新。屏蔽列表按指纹存储。重装后显示新访客，不能继承旧授权。邀请与 TURN 密码不写日志、不放普通设置快照；设置页面只显示“已保存”及显式复制操作。

## 5. 准入、重连和成员表

创建者为准入协调者，签发 {roomEpoch,memberId,expiresAt,role} admission token；客户端只接纳 token 有效的成员。人数含创建者，达到容量拒绝新 join；UI 显示“房间已满”。主机离线时已有成员可以继续互动，新成员暂缓加入；第一版不做主机迁移，避免隐式分裂。协调者回来后重新对齐成员快照，重开房间则使用新 epoch。

状态机：disabled → joining → discovering → connected/degraded → reconnecting → disconnected。每个 peer 分别维护 authenticating/arriving/present/suspect/leaving/absent。收到有效任何消息刷新 lastSeen；12s 无有效流量进入 suspect，显示灰色连接点，20s 才离场；断线期间取消协同，不排队聊天补发给新会话。

重试 full jitter：1、2、4、8、16、30 秒上限；离开房间、锁屏策略关闭联机或 panic 后立即停止重试。睡眠恢复清空插值缓存、重新握手，不执行睡眠前过期事件。首次快照中的已有成员淡入，新加入事件才播完整入场；短暂重连 30s 内只做轻淡入。首次 5 秒只作为兼容兜底。

## 6. 传输适配与协议

Trystero 版本钉死后按该版本类型声明实现 Net，不能凭文档猜参数。接口：join(config,handlers)、sendState(peerIds,payload)、sendEvent(peerIds,payload)、leave()、diagnostics()。定向发送必须传库的 target 选项，不能把私聊广播再靠 UI 的 to 字段隐藏。

主渲染窗暂时持有网络，明确 backgroundThrottling 与隐藏行为；主窗 reload 后连接整体重建。协议验证独立纯模块，系统命令仍在主进程二次验证。后续可迁移专用网络宿主，不将 Electron 主进程 Node WebRTC 当作免费可用能力。

统一 envelope：{v:2,roomEpoch,sessionId,seq,eventId?,type,to?,payload}。seq 按会话和通道单调递增；禁止用 Date.now 排序。同会话旧状态直接丢弃；事件以 eventId 去重，LRU 保留 5 分钟/最多 1024 项。新会话清空旧 seq 并取消旧队列。

|类型|字段/预算|接收与失败处理|
|hello/admit|身份、能力、外观；8KiB|握手前禁止其他消息|
|state|归一化脚底锚点、业务状态、mood、appearanceRevision；1KiB|最多10Hz，静止3秒快照；latest-wins|
|appearance|白名单装备 ID、颜色 ID、scale、revision；4KiB|按 revision 更新，无此装备回退 none|
|action|eventId、actionId、ttlMs；1KiB|动作能力白名单；2秒 TTL；收到回执，不依赖 p.st|
|chat|eventId、text 或 emojiId；2KiB|200 grapheme/UTF-8 预算二者同时满足；送达回执|
|duo|prepare/ready/commit/cancel、sceneId、seed、双方角色|仅邀请参与者；房内其他人收到不可操作的观众事件|
|effect|种类、请求 ID、接收者|kind 决定权限级别，不能相信发送者 level|
|ping/pong|单调时钟采样|不得承担身份认证|

连接必须逐条做有限数值、字段类型、数组长度、嵌套深度检查；文本 textContent 输出。未知 action 退回该动作注册的 fallback，不能执行远端传入 JS/CSS/HTML/文件路径。发送缓存最多 64 个事件；state 只存一条最新值，不能把移动消息不断累积在可靠队列。

chat/action 回执分 received/played/rejected；发送者看到“已发出/已送达/未送达”，不标“已读”。同 eventId 最多重试两次，间隔 1、2 秒；接收者重复收到只回执不重复播放。离线时不假装发送成功。

流量估算按 mesh 乘 N-1：8 人移动时，200B×10Hz×7≈14KB/s/发送者（未含协议开销），不能沿用400B/s结论。按 peer 与全局各设 token bucket，控制消息独立保留小预算，心跳也限流；同一身份换连接不重置频控。

## 7. 坐标、显示器与插值

唯一权威位置为全局 DIP 脚底中心。发网络只发所在 workArea 内 nx/ny，不发窗口标题或真实桌面内容。接收端映射到所选本地显示器 workArea；用完整外观边界 clamp，不用固定0.02~0.98（宽帽子、盾牌仍会越界）。

覆盖层每显示器一个 BrowserWindow，zoomFactor=1，局部点=全局DIP-workArea原点。Win32 物理像素只在系统执行器边界转换，处理负坐标副屏和125/150/200%缩放。主窗锚点需包含 petScale 和现有 zoom，不能直接用 DOM CSS 坐标当全局位置。

position-root 管位置，scene-root 管场景位移，scale-root 管皮肤尺寸，body 管骨骼动作；禁止两套动画同时写同一元素 transform。网络原始目标、展示插值位置和协同临时位置分别存储；碰撞避让不反向广播。

保留最近4个状态样本，渲染落后100ms，线性插值位置；外推最多150ms、速度上限按可用区域1.2倍/秒，600ms无状态停止漂移。恢复包超过半屏距离用120ms淡入；动画参数按performance.now计时。遮挡时冻结场景时间还是取消必须由 scene policy 决定，协同默认取消。

## 8. 动画导演：统一运行时

新增 scene-registry.js（纯数据）、scene-director.js（WAAPI编排）、peer-scenes.js（SVG构建）。每个场景声明 duration、participants、anchors、bounds、priority、interruptPolicy、reducedMotion、budget、fallback。入口 play(sceneId,context) 返回 {finished,cancel(reason),seek(ms)}；finished 即使取消也 resolve({status,reason})，不向全局抛未处理 AbortError。

context 包含随机种子、房间会话、参与者节点、局部坐标与可用矩形、AbortSignal。所有延时、监听器、观察器、动画、道具都归 scene scope；cancel 幂等。优先级：拖拽/离房/显示器删除/紧急停止 > 协同 > 手动动作 > 问候 > 随机待机。每个演员同一时刻只归一个导演；问候不可打断专注或工作状态。

WAAPI 所有轨道共用单调时间基准，通过 currentTime 对齐，不给道具各自随意 setTimeout。道具附着使用角色局部锚点：脚底(25,52)、头顶(25,12)、左手(5,35)、右手(45,35)，帽饰在锚点外加外观 insets；球、盾、杯子等挂在手部容器。飞离后切到共享世界层，转换矩阵保持视觉位置连续。

当前 Q.motion.preview 可复用，但会建立 observer 并因 mood/state变化取消。协同期间缓存无关 mood 更新，结束时应用最新快照；忙碌/掉线/拖拽仍立即中止。不要使用定时 setMood 去打断尚未结束的 hello。补 motion runtime 的公共事件钩子，携带 origin=user/remote/system、eventId；仅 user 上行，防止动作镜像回环。

远端场景不需要向主窗申请 stageRequest；可给 preview 注入明确的 --stage-h/l/r 运行离线预览，但第一版仅支持已验收快速动作。大场景采用每动作 fallback；后续测试场景预算后再开放，而非声明技术上永远不能复用。

## 9. 入场与告别逐拍规格

统一比例1U=机器人宽50 CSS px，尺寸乘petScale。效果范围优先 ≤4U×4U；入场同时最多2个、间隔600ms、队列最多8个、等待超过6s改120ms淡入。所有表演需先测道具边界，屏边反向布局，不扩大系统可点击区域。

|场景|时间轴（ms）|元素与实现|
|传送门1800|0–180地面光斑；180–430椭圆打开；430–1100迈出；1100–1400站稳；1400–1800收门|门64×90，后门暗芯/角色/前门环三层；角色起始scale .75而非缩成不可见光点，step在.8/.98之间；8粒子只随开门喷发一次；关闭先遮罩后销毁|
|推门2100|0–300门出现与两次轻敲；300–650开门75°；650–1300跨门；1300–1700回头挥手；1700–2100关门淡出|门58×82，门轴在左或右边缘；背面不可见；地面影子随着开门变窄；门把高28处；边缘不足时镜像整个道具组|
|边缘走入1400–2800|预备150，沿底边移动，最后180减速，200站稳|路线最多240DIP，远目标先门户转移再短走，不以超高速跨全屏；步周期360ms，落脚时2颗尘土，最多6颗；脚底阴影随离地缩小|
|离场700|0–180回头；180–480挥手；480–700光斑与淡出|掉线只300ms淡化，不演开心告别；重连不重复大动画|

问候在入场finished后触发，一次房间批次只回应一次。远端hello结束再wink 450ms；本地忙碌则仅昵称旁出现小星，不中断本地任务。音效默认关闭，可选轻敲/铃声但绝不自动播放远端音频。

## 10. 双人互动：可接触、可取消、可同步

进入协同前，覆盖层创建本地演员替身并复制最新穿搭；主窗收到 render-ready 后隐藏本体视觉（不移动原窗口、不改真实位置），只允许一个可见本地角色。overlay 崩溃、超时、取消时主进程恢复本体；隐藏租约硬上限6秒。先做渲染替身实验再启用此功能。

两个角色在本地同一可用区域选舞台中心，间距100–140DIP，不使用远端自己的物理屏幕坐标。结束后以200ms淡回原位置。本地用户开始拖拽时立即取消并恢复主角色，不能让导演抢鼠标。

同步协议：邀请prepare→接收者校验空闲并ready→发起者commit包含统一时间和seed。ping采样5次取低RTT样本，offset≈((t1-t0)+(t2-t3))/2，RTT=(t3-t0)-(t2-t1)，t0/t3为A单调时钟，t1/t2为B单调时钟；睡眠或会话变化作废。计划开始至少在未来max(350ms,2×RTT+100ms)，上限1500ms。commit晚到小于200ms则seek；晚到更多则取消或提示改为普通招手。双方同等发起冲突时按eventId字典序选一，超时2s释放演员锁。目标是测试网络条件下p95视觉偏差<200ms，不承诺断网仍同步。

|动作|逐拍|空间与道具|
|击掌2200ms|0–400相向小步；400–650抬手；650–780蓄力；780接触；780–980轻回弹；980–1550笑与挥手；1550–2200回位|身体间距至少56，手掌接触点=两手锚点中点；只在接触帧出1个环+6星，环由8扩大到26px，250ms消失；不以两个远处角色各跳一下替代击掌|
|传球2800ms|0–450拿球；450–750后摆；750释放；750–1450抛物线；1450接住压缩；1450–1900抱球庆祝；1900–2800回位|球直径14，空中轨迹P(t)=lerp(A,B,t)+(0,-4h·t·(1-t))，h=clamp(距离*.3,24,70)；接球时球挂到接收者手部，压缩1.12/.88持续100ms；影子沿地面且在最高点最淡|
|一起跳舞3600ms|0–400看向彼此；400–1200左右踏步；1200–2000镜像摆臂；2000–2700转半圈；2700–3200共同定格；3200–3600收尾|共享节拍400ms，左右演员相位差半拍；两层音符共≤10个；每次落脚1个小环；旋转只作用body而不旋转昵称/气泡|

减少动态效果：不用位移/旋转/闪烁，200ms淡入握手/球/音符图标，保留文字反馈与收到回执。多人旁观只最多2位小幅鼓掌，其余不自动跳舞。

## 11. 视觉恶作剧分镜与系统授权

fakecursor：0–300瞄准假光标，300–700蹑手蹑脚，700–1100抱起，1100–1900跑开，1900–2400放下并鞠躬。光标18×24，明确使用卡通颜色；真实光标不隐藏、不读取点击；携带时附着双手，拖尾最多4点。
giant：0–300蓄力、300–700放大到2.2倍、700与1100两次跺脚、1400–2000缩回；只波动脚边地面环，不震整个系统画面；屏高不足回退1.5倍。
runby：沿底边180–260DIP通道跑过，最多3残影，遇正在显示的聊天气泡换另一侧；不让8个访客同时横穿。
peek：边缘只露出头顶40%，300ms探出、600ms左看、600ms右看、300ms缩回；帽子也受同一遮罩。

L2/L3保留为独立实验功能，默认关。授权必须绑定已认证指纹、效果种类、有效期；每次会话明确同意，不能仅靠房间通行证。取消/拒绝返回明确文案；只有用户开启“允许替代视觉效果”才自动降级。接收者全局至少30秒冷却、每身份120秒，不能被7个朋友轮流轰炸。

系统执行器只接受枚举和有界数值，不接受 shell 片段、进程名、路径或HWND来自网络。使用本机捕获的窗口身份(PID、进程启动时间、HWND)；最小化/最大化/全屏/UAC/会话锁定/鼠标按下时拒绝。黑名单仅补充，实验默认只对白名单测试窗口启用。

移动鼠标时用户一旦产生真实移动或按键就立即放弃，不能finally强行拖回旧位置；只有未被用户接管才恢复。窗口同理：用户移动了窗口则不覆盖用户新位置；重启后不根据过期HWND盲目恢复（可能句柄复用）。PowerShell helper使用静态脚本、结构化输入、隐藏窗口；看门狗超时可停止，强杀时不能假设finally会执行。panic在主进程与helper均有取消信号；热键注册失败必须展示可用托盘停止入口。

## 12. 聊天、设置与诊断

聊天窗最小420×320，分成员选择、消息历史、输入与发送状态。textarea支持Enter发送、Shift+Enter换行；IME composition期间Enter不得发送。草稿按房间和目标保存到内存。历史按eventId去重、最多200条；持久保存为显式开关，离开房间可清空。

表情固定12个ID，图形样式本地定义，不接受远端SVG。聊天气泡最大宽240DIP、最多4行，完整内容放历史；显示时间 clamp(2000+字素数*70,3000,8000)ms。每演员排队最多3条，最多同时2个气泡；过量转历史并显示+N。四方向候选布局按屏幕溢出与遮挡评分选择，文本用textContent；昵称单独DOM节点，同名显示指纹末4位。

设置分：连接（创建/加入/离开、自动重连）、成员（静音/屏蔽/权限）、表现（访客、昵称、动画、免打扰）、高级（中继/TURN/诊断）、更新。主状态用文字+颜色：连接中、已连接2/4、部分连接失败、已暂停。不能仅展示“连接失败”，要区分邀请格式/房满/版本/握手/信令不可达/ICE失败；不能仅凭超时断言“一定缺TURN”。

诊断记录仅保留最近200条，导出前剔除邀请、secret、聊天、TURN密码、完整SDP/ICE/IP；显示连接方式 direct/relay/unknown、RTT、最近状态年龄和版本。setContentProtection提供尽力保护；共享前支持一键隐藏访客，不承诺所有录屏软件都排除。

设置修复先于添加字段：当前main.js使用Object.assign({},DEFAULT_CONFIG,cfg)，会丢失未提交字段。改为默认值+已有配置+经schema验证的patch；拒绝未知键、类型错误、越界值。敏感字段不进入通用settings:snapshot。旧方案“18个键”实际枚举19个且另有cooldown/skip，停止手工计数，schema派生默认值、UI绑定和往返测试。

## 13. IPC与主进程职责

为主窗、设置、聊天、覆盖层分别创建 capability preload。不是“任何已知窗口都能调任何IPC”：覆盖层只能订阅帧及报告render-ready，不能更新程序或请求系统动作；聊天只能send-chat/duo-invite；设置可修改白名单配置；网络宿主只能送协议消息到验证入口。

每个ipc处理校验sender窗口及顶层frame、类型/大小/速率。onPeerData等订阅API必须返回unsubscribe。关闭窗口时解除监听器与计时器。peer snapshot 只含渲染数据，不携带roomSecret或所有配置。peer:frame最多20Hz IPC合并，不循环JSON序列化聊天历史。render-process-gone自动释放隐藏本体租约、恢复穿透并停止系统效果。

## 14. 自动更新：重新设计事务，不能照抄旧cmd

当前绿色目录不具备可靠安装包更新入口。保留代码级包，但不要把“扩展名是js/html”当安全校验；自动执行任何程序更新都要验签。第一阶段默认notify，完成签名与故障注入测试后开放auto。用户主动退出不自动再启动；“更新并重启”才重启；关机时不阻止系统退出。

目录：稳定bootstrap/，releases/<version>/只读代码，userData/独立数据，updates/staging/<transactionId>/，active.json指向当前版本，previous.json指向上一个健康版本。现有launch.vbs需一次性迁移到稳定启动器；迁移失败保留原启动方式。更新不能触碰quiz-copilot、用户配置、饮食记录、聊天或密钥。

manifest包含 schemaVersion、version、platform/arch、electronRange、nodeAbi、dependencyHash、createdAt、包大小与sha256、逐文件路径/大小/sha256、删除清单、dataSchemaRange、releaseNotes、keyId；附Ed25519分离签名。签名密钥不放仓库，固定bootstrap公钥；发布CI只接触所需签名权限。验签针对下载的原始manifest字节，解析在验签后进行；限制manifest 256KiB。升级依赖或Electron不兼容时只提供完整安装包，不尝试保留旧node_modules硬套新代码。

事务：checking→available→downloading→verifying→staged→waiting-exit→switching→pending-health→healthy/rollback。单实例锁+事务journal，每次状态写临时文件后rename；先完整写新版本目录并验证，再原子替换active指针。不能逐个覆盖正在使用的源目录；不能用robocopy /E /XF node_modules（/XF针对文件，且不提供原子性）。

解压前先检查archive条目，不先Expand-Archive再检查：拒绝绝对/UNC/盘符、..、NTFS ADS冒号、保留设备名、尾点空格、重复及大小写碰撞路径、symlink/reparse point；限制文件数2000、单文件20MiB、展开总量200MiB和压缩倍率。实际限制按发布资产调整并纳入测试。必须用维护中的可枚举ZIP库或经过测试的.NET枚举校验实现，不能为“零依赖”牺牲路径安全。

新版本启动后主进程完成配置迁移、主窗ready与关键IPC自测，再写health-ok（30秒内）；失败由稳定启动器回滚指针。用户数据迁移单独备份、幂等，破坏性迁移必须保留向后兼容或禁用自动回滚；不能把所有userData回滚丢掉用户新记录。更新器保留最近2个健康代码版本、隔离失败版本，不自动重复安装同一坏版本。

GitHub检查只下载元数据，ETag缓存、请求single-flight，手动检查也限频；同时处理403/429、Retry-After、reset header和代理失败。不能保证匿名304一定不占限额，依据响应头处理。筛除draft/prerelease与错误平台；版本比较用SemVer，不能字符串比较。下载支持取消、总时限与大小上限；302重定向限定HTTPS可信资产域；不将令牌转发到任意域。

## 15. 实施文件和接口

|文件|职责与公开接口|
|---|---|
|peer-schema.js|schema、DEFAULT_PEER_CONFIG、validatePatch、validateEnvelope|
|peer-identity.js|loadOrCreateIdentity、signChallenge、verifyPeer；只在主进程|
|peer-proto.js|SeqWindow、EventDeduper、PeerTable、RateLimiter、RoomAdmission|
|renderer/peer-net.js|Trystero adapter、定向发送、重连、backpressure|
|peer-hub.js|display overlays、anchor conversion、lease、可见性、IPC来源校验|
|renderer/scene-registry.js|版本化动作定义、轨道、预算与fallback|
|renderer/scene-director.js|play/seek/cancel、演员锁、资源scope|
|renderer/peers.js|外观快照、插值、气泡布局；不做系统调用|
|renderer/peer-scenes.js|纯本地SVG道具与逐拍轨道|
|peer-prank.js|接受者权限/全局冷却/取消/本机效果适配|
|peer-update.js|签名与事务状态机，不直接覆写运行目录|
|bootstrap/launcher.js|active版本启动、健康确认、回滚|
|tools/vendor-trystero.js|固定版本bundle、许可与产物校验|
|tools/release-pet.js|受控文件清单、manifest签名、完整/代码包输出|

不要以“预计3200行”作为验收目标；身份、状态机、更新事务和故障测试复杂度显著高于旧估计。行号只作查找提示，以函数与模块接口定位。

## 16. 验收矩阵与里程碑

P0先做网络可达性实验、DIP覆盖层替身接触实验、配置patch无丢字段测试。三个实验分别可离线替换，不串成一个大改动。
P1协议/身份/消息回执/离线fixture；P2只读访客层及三种入场；P3真实4人房+重连；P4聊天和定向发送；P5双人导演；P6视觉恶作剧；P7独立签名更新；P8可选L2/L3白名单实验。任何阶段npm start可用，未完成模块以feature flag隐藏。

必须自动化：
1. 邀请生成解析、错误长度、旧格式、unicode和超长输入；指纹冒用、nonce重放、过期admission。
2. seq重排/重连清零、重复eventId只播放一次、消息ACK丢失重试、私聊不进入第三方send目标。
3. 第5人拒绝、创建者离线后新加入等待、恢复不会重复演员；断网/锁屏/睡眠取消旧协同。
4. 125/150/200%缩放与负坐标副屏；帽饰/气泡边界；显示器拔除后没有失踪节点。
5. 每场景在0/10/25/50/75/90/100%冻结检查，手/球/冰镐等挂点误差≤2CSSpx；cleanup后DOM、监听器和定时器回基线。
6. 每个入场在任意阶段cancel一次；两次cancel不报错；overlay崩溃主宠≤1秒恢复；停止不会误关闭新场景。
7. 4人/8人各跑10分钟，记录p95 frame time、CPU、内存增量、消息字节；目标渲染p95≤20ms（声明测试机器），超限先减少粒子和动画并发，不隐藏网络错误。
8. 网络延迟50/150/400ms、抖动100ms、5%应用层故障注入；协同晚到策略正确，不出现半场球漂浮。
9. IME回车、emoji字素、气泡翻边、设置patch往返、敏感日志脱敏、减少动态效果。
10. 更新验签失败、错误架构、路径穿越、zip炸弹、磁盘满、文件占用、每个事务节点强制退出、健康超时及回滚；userData前后哈希/关键记录一致。

交付证据放docs/verification/<date>/：环境、版本锁、测试命令、网络矩阵、关键帧图、5秒动作录屏、失败样本与已知限制。未完成的跨网验证明确标记未验证，不以本地双开通过替代。

## 17. 实施默认值与可后调的产品决定

先按Windows、4人房、首次加入后可选自动重连、视觉效果默认开、系统效果默认关、更新先notify实现。房间协调者不在线暂不接新人；用户若要求房主离线仍能邀请新朋友，应另立主机迁移或轻量协调服务任务，不能在协议里含糊绕过。TURN使用用户配置，公共服务可达性和费用不作承诺。无需为这些可逆默认值阻塞编码；发布前再确认是否开放8人及auto更新。

---
# 附录：原方案留档（非实施规范）

以下保留原需求、原比较和草案代码用于追溯。包含已被上文否定的旧方案；禁止与修订混合实现。

# 桌宠联机 2.0 · 详细设计与实现方案

> **状态**：设计方案，尚未改动任何代码。
> **目标版本**：桌宠 `0.18.0`（联机基础）→ `0.19.0`（动画/恶作剧/更新）
> **影响范围**：仅 `desktop-pet/`。`quiz-copilot/` 一个字节都不动，`80-mascot.js` 只读消费。
> **本次确认的三个前提**：分级授权（默认只视觉级）· 多人房间为主 · 只更新程序代码。

---

## 0. 需求对照表

把你说过的每一句话拆成可验收的功能点，后面所有章节都对应这张表。

| # | 你的原话 | 功能点 | 主要模块 | 里程碑 |
|---|---|---|---|---|
| 1 | 我和他都有一个桌宠，下载了同一个桌宠 | 同一 `appId` + 版本兼容校验 | `peer-proto` | M0 |
| 2 | 在设置里面可以同意 | 加入房间 = 同意联机；恶作剧另有独立授权 | `settings` | M2 |
| 3 | 一开电脑，这两个桌宠就在一块 | 记住上次房间 + 开机自动重连 | `peer-net` | M3 |
| 4 | 我先出现我的桌宠，他那边一开电脑两个桌宠一连上 | 本地先渲染；远端上线后播入场 | `peers.js` | M3 |
| 5 | 从传送门里出来 / 推门出来 / 从屏幕边缘走进来 | 3 种入场动画 + 排队 + 错峰 | `peer-scenes` | M1 |
| 6 | 两个桌宠互相有点互动，打打招呼 | 到场问候序列（远端 `hello` + 本地回应） | `peer-scenes` | M1 |
| 7 | 发消息，对面显示我这边桌宠头顶冒气泡 | 聊天窗 + 远端宠物头顶气泡 + 昵称前缀 | `peer-chat` | M4 |
| 8 | 还可以发表情，不止文字 | 12 个预设表情，气泡 + 粒子 | `peer-chat` | M4 |
| 9 | 点击我的桌宠跳一跳，对面也能看到 | 本地动作镜像上行 | `peer-net` | M4 |
| 10 | 和对面的桌宠产生互动 | 双人协同动画（击掌 / 传球 / 一起跳舞） | `peer-scenes` | M5 |
| 11 | 把他的鼠标抢走 / 让他窗口左右晃 | 恶作剧三级：视觉 / 窗口 / 系统 | `peer-prank` | M6 |
| 12 | 每小时去 GitHub 看新版本、自动更新、可改时间 | 自动更新（代码级增量包 + 回滚） | `peer-update` | M7 |

---

## 1. 产品形态与状态机

### 1.1 房间模型（多人为主）

```
房间 = {房间码, 口令}        ← 关系本身，不是账号
设置里配对一次 → 记住 peerLastRoom → 以后开机自动 join
```

- 一个房间 3~8 人，默认上限 8。**没有账号、没有好友列表、没有中心服务器。**
- 房间码形如 `QC1-7F3K9QX2M4B-4HT2`（10 位房间 + 4 位口令，去掉了 `0 O 1 I`）。
- 邀请 = 把这一串发微信。对方粘贴 → 直接进房。
- `peerAutoJoin`（默认开）+ `peerLastRoom` 非空 → 开机 3 秒后自动进房。

**为什么不做固定搭子密钥对**：你选了「多人房间为主」，房间码已经承担了关系载体的角色。再引入一套密钥对，只为了记住"这是同一个朋友"，却要额外处理密钥丢失、换机、多人邀请，收益不抵成本。

### 1.2 单个远端桌宠的生命周期

```
        ┌──────────────────────────────────────────────────┐
        │                                                  │
   absent ──(onPeerJoin + 收到 hi)──▶ arriving ──(1.6~2.8s)──▶ present
        ▲                                │                      │
        │                                │(超时/失败)            │(hb 连丢 6 条 / bye)
        └────────────────────────────────┴──────────────────────┘
                                          leaving（播退场 0.6s）
```

| 状态 | 画面上 | 触发 |
|---|---|---|
| `absent` | 什么都没有 | 初始 / 对方离线 |
| `arriving` | 传送门 / 门 / 从边缘走进 | `onPeerJoin` 且拿到 `hi` 和首个 `p` |
| `present` | 正常桌宠，会动会换表情 | 入场结束 |
| `leaving` | 淡出 + 挥手下沉 | `bye` 或心跳超时 |

### 1.3 「他那边一开电脑」时，两边各看到什么

这是最容易做错的地方。要区分两种情况：

| 情形 | 我看到的 | 对方看到的 |
|---|---|---|
| **我先开，他后开** | 他的桌宠播**入场动画**（从门/传送门/边缘进来） | 他进房后看到我已经在，**淡入**即可（不播入场） |
| **他先开，我后开** | 我进房后看到他已在，**淡入** | 他看我的桌宠播**入场动画** |
| 同时开 | 双方都淡入（避免两边同时播两段大动画） | 同左 |

**判定规则**：进房后的 `FIRST_WAVE_MS = 5000` 内收到的 `onPeerJoin`，视为「本来就在」→ 淡入；之后的 → 播入场。
这是无中心架构下唯一可行的启发式（Trystero 不提供房间花名册），要写进注释。

**并发保护**：8 人同时进房会同时播 8 段入场，很吵。入场队列限制 **同时最多 2 段、间隔 600ms**，其余排队。

---

## 2. 技术选型（增量结论）

完整对比见前一版方案，这里只写与本版相关的结论。

| 项 | 结论 | 本版新增的理由 |
|---|---|---|
| 传输 | **Trystero 0.26.0（WebRTC mesh，公共 Nostr 信令）** | 无自有服务器；`password` 参与信令密钥派生，是真房门钥匙 |
| 打包 | esbuild 一次性打成 IIFE，产物入库 | `file://` 会按 CORS 拦掉 ESM，这是硬性前置条件 |
| 远端动作 | **直接复用 `Q.motion.preview(node, id)`** | 22 个快速动作全部带粒子特效，可在任意节点上播放 |
| 入场/双人/恶作剧 | 新写 `peer-scenes.js` | 现有 `motion-epic.js` 依赖主窗舞台和 `stageRequest`，不适合覆盖层 |
| 窗口/鼠标恶作剧 | **PowerShell + Win32**，不引原生 npm 模块 | 项目已有 PowerShell 先例（`app-watch.js`），且原生模块会破坏「拷文件夹就能跑」 |
| 自动更新 | **代码级增量包 + 退出时替换** | 全量包 200MB+，一小时一查不现实 |

**必须记住的代价**：这不是「完全没有服务器」，是「没有**我们要维护**的服务器」。信令借公共 Nostr 中继，打洞借公共 STUN，数据走 DTLS 端到端加密。极端 NAT 下要 TURN。详见 §17。

---

## 3. 总体架构

```
┌─── 主窗渲染层 (renderer/index.html) ── 网络唯一归属 ─────────────────┐
│ pet.js / motion / chat …      Q.mascot（唯一真相，dataset）          │
│                                                                     │
│ peer-net.js                                                         │
│   ↑ 嗅探：MutationObserver(data-state / mood / skin / wear)          │
│   ↑ 位置：pet:anchor（主进程推，DIP，≤10Hz）                          │
│   ↓ 本地动作镜像：Q.motion / Q.mascot 的调用被钩住                    │
│   ↕ 传输：vendor/trystero.js（IIFE → window.Trystero）                │
└──────────┬──────────────────────────────────────▲───────────────────┘
 peer:frame│ {self, peers} ≤10Hz latest-wins      │ pet:cmd {type:'peer'}
           ▼                                      │ （复用现有万能指令通道）
┌────────────── 主进程 ────────────────────────────────────────────────┐
│ peer-hub.js    访客层窗口 · 快照节流 · 显示策略 · 显示器重定位          │
│ peer-prank.js  L2/L3 执行器 · 黑名单 · 频控 · 紧急停止                 │
│ peer-update.js GitHub 检查 · 下载 · 校验 · 退出时替换 · 回滚           │
└──────────┬───────────────────────────────────────────────────────────┘
 peer:data │
           ▼
┌── renderer/peers.html（全屏透明 / 永久穿透 / focusable:false）────────┐
│ N 个 .qc-peer 节点 = <span class="qc-bot"> + Q.mascot.BOT_INNER        │
│ peer-scenes.js：入场 / 双人协同 / 恶作剧视觉层                          │
│ Q.motion.preview(node, id)：22 个快速动作直接复用                       │
└──────────────────────────────────────────────────────────────────────┘
           ▲
 peer:data │
┌──────────┴─────────────┐
│ renderer/peer-chat.html │  小聊天窗：输入框 + 12 个表情 + 对象选择
└────────────────────────┘
```

**四层职责**

| 位置 | 只放这些 | 不放这些 |
|---|---|---|
| `peer-proto.js` | 房间码、协议校验、PeerTable、限流、坐标、版本比较 | Electron / DOM |
| `peer-hub.js` / `peer-prank.js` / `peer-update.js` | 窗口、节流、系统调用、更新 | 协议逻辑 |
| `renderer/peer-net.js` | 连接、上行采集、下行分发 | 任何窗口操作 |
| `renderer/peers.js` + `peer-scenes.js` | 渲染、插值、动画编排 | 网络 |

---

## 4. 身份、房间与配对

### 4.1 身份

不用密钥对，但需要一个**跨会话稳定**的标识，否则每次重连 `peerId` 都变，没法记住"上次整我的是谁"。

```js
// 首次启动生成一次，存进配置
peerUid: 'K7M2QX9P'   // 8 位 base32
```

`hi` 里带上 `uid`。PeerTable 用 `uid` 作主键，另存 `peerId ↔ uid` 映射。
`peerId` 只用于发消息，`uid` 用于记住人和权限。

> 诚实标注：`uid` 不是身份认证，只是「同一台机器的同一个安装」。换机/重装就变了。房间口令才是唯一的准入控制。

### 4.2 房间码

```js
ROOM_ALPHABET = '23456789ABCDEFGHJKLMNPQRSTUVWXYZ'   // 去掉 0 O 1 I
ROOM_LEN = 10    // 约 49 bit 熵
PASS_LEN = 4     // 约 19 bit 熵（只防误入，不防暴力；房间码才是主密钥）
```

```
QC1-7F3K9QX2M4B-4HT2
 │   │          │
 │   │          └─ 口令：参与 Trystero 信令密钥派生
 │   └─ 房间码：10 位
 └─ 协议版本：不匹配直接拒绝并提示
```

### 4.3 配对流程

```
A：设置 → 联机 → 创建房间
   → 生成本地 uid（若无）
   → 生成 room + pass
   → 自动 join
   → 显示邀请码 + 「复制」

B：设置 → 联机 → 粘贴邀请码 → 加入
   → 解析 → 自动 join
   → 两边 onPeerJoin → 交换 hi → 各自记住 peerLastRoom

下次开机：
   两边都读 peerLastRoom 自动 join → 互相发现 → 播入场 → 在一起
```

**没有「同意」弹窗**：进同一个房间本身就是同意。真正需要单独授权的是恶作剧（§8）。

---

## 5. 协议（完整）

### 5.1 通道

单 action `'qc'`，靠 `t` 分流。JSON 明文，`PEER_DIAG=1` 时可直接打印。单条 ≤ 200B（气泡 ≤ 500B）。

### 5.2 消息表

```js
/* ① 入场 / 外观全量 */
{ t:'hi', v:1, uid:'K7M2QX9P', nick:'阿满',
  skin:'mint', wear:{hat,ears,neck,outfit,prop},
  petScale:1, area:[1920,1040], caps:['duo','prank1'],
  at:1730… }

/* ② 位姿（高频、可丢、幂等） */
{ t:'p', nx:0.4123, ny:0.9810, st:'idle', md:'',
  mv:0|1, away:0|1, at:… }
//  nx/ny：脚底中点在发送方 workArea 内的归一化坐标
//  st=data-state  md=data-mood  mv=正在移动  away=对方把桌宠藏了

/* ③ 单宠动作（我点了自己的桌宠，对面也要看到） */
{ t:'a', k:'hop'|'dance'|'hello'|…, to:'<uid>'|'', at:… }
//  k 必须是 motion.js 里 22 个快速动作之一；epic 一律降级成 'hello'

/* ④ 双人协同（两边同时播一段编排） */
{ t:'duo', id:'highfive'|'passball'|'dance', to:'<uid>', seed, at:… }

/* ⑤ 说话 / 表情 */
{ t:'s', kind:'text'|'emoji', text:'…', e:'🎉', to:'<uid>'|'', at:… }

/* ⑥ 恶作剧请求 */
{ t:'prank', id:'p_7f3a', kind:'fakecursor'|'giant'|'runby'|'peek'|'shake'|'steal',
  level:1|2|3, to:'<uid>', at:… }

/* ⑦ 恶作剧回执（给发送方一个反馈） */
{ t:'prank-ack', id:'p_7f3a', ok:0|1|2, why:'level'|'rate'|'blocklist'|'done', at:… }

/* ⑧ 心跳 / 在场 */
{ t:'hb', at:…, away:0|1 }

/* ⑨ 离场 */
{ t:'bye', at:… }
```

### 5.3 节流规则

| 类型 | 上行规则 | 上限 |
|---|---|---|
| `p` | `|Δn|>0.002` 或 `st/md/mv` 变，且距上次 ≥100ms；静止 3s keepalive | 10/s |
| `a` | 用户触发即发，同 `k` 400ms 去重 | 2/s |
| `duo` | 用户触发，同 `id` 3s 去重 | 0.5/s |
| `s` | 一次点击一条 | 1 条 / 3s |
| `prank` | 一次点击一条 | 1 条 / 120s，5 条/小时 |
| `hb` | 固定 2s | 0.5/s |
| **入向总预算** | 令牌桶 `capacity 40, refill 12/s` | 超限丢弃；10s 内 5 次 → 静音该 peer 5s |

**8 人满房稳态**：上行 `10×0.33 + 0.5 ≈ 4 条/s ≈ 400B/s`。

### 5.4 容错

| 问题 | 处理 |
|---|---|
| 时钟不同 | `at` 只用于同 peer 内相对排序，容差 ±2000ms，超了直接采纳。插值的"现在"一律用本地 `performance.now()` 收包时刻 |
| 乱序 | `at < lastAt - 5ms` 直接丢 |
| `p` 丢包 | 靠下一条 + 插值补，无感 |
| `a` 丢包 | 发送方 800ms 内没看到对方 `p.st` 变化 → 重发一次（只对 `hop`/`hello`） |
| `duo` 丢包 | 不重发（3 秒后本来就过期了，重发会错位） |
| 心跳超时 | `hb` 连丢 6 条（12s）→ `lost`，CSS 淡出 |
| 瞬移 | `dist > 0.35 × 屏宽` → 直接跳 + 120ms 淡入 |
| 脏数据 | 缺 `t` / `nx` 是 NaN / `text` > 200 字 → 丢弃，不抛错 |
| 版本不符 | `hi.v` 主版本不同 → 不建立该 peer，面板标「版本不一致」 |

### 5.5 插值

```js
const TAU = 0.120;        // 指数平滑 120ms
const MAX_EXTRAP = 300;   // 最多外推 300ms
const STOP_AFTER = 600;   // 超过 600ms 无 p → 停止外推，缓回最后已知点
x += (tx - x) * (1 - Math.exp(-dt / TAU));
// vx 钳在 ±1.2 屏宽/秒
```

---

## 6. 动画系统

### 6.1 关键发现：22 个快速动作可以直接复用

`motion.js:333` 导出了 `preview`：

```js
Q.motion = { actions, themed, perform,
  preview: (node, id, opts) => play(node, id, {preview:true, quiet:true, ...(opts||{})}),
  cancel, start, define, injectCss };
```

`play()` 在 `preview:true` 时**不**调 `Q.mascot.say`、**不**申请舞台扩窗（`motion.js:252-286`），只做三件事：
1. 写 `data-performance / data-pose / data-expression / data-effect / data-tier` 和 `--act-ms`
2. `buildFx(node, a)` 建粒子层
3. `watch(node, a)` 挂 MutationObserver，表情一变就自动收尾

所以远端桌宠可以**原样播放全部 22 个快速动作**：

```
magic 星愿施法 · space 失重漫步 · bow 绅士行礼 · rain 雨中摇摆 · guard 骑士致意
read 翻开奇遇 · float 气球旅行 · light 点亮星夜 · paint 画一道彩虹 · sing 迷你演唱会
scout 星空瞭望 · bloom 送你一束花 · flag 探索启程 · sweet 甜蜜摇摇 · dive 深海吐泡泡
scan 好奇探头 · spring 弹簧起跳 · balance 摇摇平衡 · nod 认真点头 · hello 开心打招呼
dance 快乐扭扭舞 · stretch 舒展一下
```

**前置条件（两个都很容易漏）**：

1. `peers.html` 必须加载 `motion.js` + `motion-quick.js`。`motion-quick.js` 在加载时会调用 `Q.motion.injectCss(css)`，把曲线追加进 `Q.mascot.CSS`。加载顺序必须是 `80-mascot → motion → motion-quick → peers.js`。
2. `Q.motion.start()` 在没 mount 时会提前 return（`motion.js:300-301`），**不会**注入 `[data-motion-style]`。所以 `peers.js` 要在 `Q.mascot.CSS` 已经包含快速动作曲线之后，自己把它塞进 shadow root。

**不能复用史诗动作**：16 个 `tier:'epic'` 依赖 `--stage-h/--stage-l` 和 `petAPI.stageRequest` 扩窗，在覆盖层里会缺舞台。协议层直接降级成 `hello`。

### 6.2 入场动画（3 种）

全部在覆盖层里完成 —— **覆盖层本来就是全屏，不需要 `stage.js` 那套扩窗逻辑**，这是相对主窗史诗动画的巨大简化。

| 样式 | 表现 | 时长 | 适合 |
|---|---|---|---|
| `portal` 传送门 | 椭圆传送门在目标位置撕开，光环旋转、粒子外扩，桌宠从 0.2 倍带旋转放大出来，门收拢 | 1.6s | 默认 |
| `door` 推门 | 目标位置出现一扇小门，门板 `rotateY` 打开，桌宠走出来，门关上 | 1.9s | 有"敲门拜访"的感觉 |
| `edge` 边缘走入 | 从最近的屏幕边缘出现，`data-walk="1"` 走路姿态，带尘土，走到目标点 | 1.4~2.8s（按距离） | 距离远时最自然 |

配置 `peerEntrance`：`random`（默认）/ `portal` / `door` / `edge`。

**实现骨架**（`peer-scenes.js`）：

```js
/* 入场：先造道具层，再用 Web Animations 把宠物从起点运到终点。
   覆盖层没有 zoom，1 CSS px = 1 DIP，坐标可以直接用。 */
function entrance(node, style, from, to, done) {
  const prop = buildProp(style, to);          // portal / door 的 SVG+CSS
  layer.appendChild(prop);

  const anim = node.animate([
    { transform: `translate3d(${from.x}px,${from.y}px,0) scale(.15)`, opacity: 0, filter: 'blur(3px)' },
    { transform: `translate3d(${to.x}px,${to.y}px,0) scale(1.12)`, opacity: 1, filter: 'blur(0)', offset: .78 },
    { transform: `translate3d(${to.x}px,${to.y}px,0) scale(1)`, opacity: 1 }
  ], { duration: style === 'door' ? 1900 : 1600, easing: 'cubic-bezier(.2,.9,.2,1)' });

  anim.onfinish = () => { prop.remove(); done(); };
}
```

道具用 CSS keyframes 驱动（门板旋转、光环扩散），宠物本体用 WAAPI 驱动（需要精确控制起止点，且能随时 cancel）。

### 6.3 到场问候

入场结束后自动播一段，不需要人点：

```
t=0     远端：Q.motion.preview(node, 'hello')   ← 22 个动作之一，带爱心粒子
t=350   本地：Q.motion.perform('hello')          ← 主窗里的自己
t=900   本地：Q.mascot.setMood('wink', 1200)     ← 眨眼
```

如果对方是「老朋友」（`uid` 在本地见过），把 `hello` 换成 `bow` 或 `spring`，更有惊喜感。
`peerGreet` 开关可关。

### 6.4 双人协同动画

**核心约束**：本地桌宠在主窗（990×520），远端在覆盖层，两个窗口没有共享坐标系，**做不到两只真的碰到一起**。

所以设计成「各自做本地动作 + 覆盖层画一段跨越两者的共享特效」，靠时间对齐产生"互动"的错觉。这是诚实的做法，也是这类产品实际采用的做法。

| id | 本地（主窗） | 远端（覆盖层） | 共享特效（覆盖层） | 总时长 |
|---|---|---|---|---|
| `highfive` 击掌 | `hop()` + `mood:'happy'` | `preview('spring')` | 中点爆出星芒 + 冲击环 | 1.2s |
| `passball` 传球 | `mood:'wink'` | `preview('spring')`（接住时） | 一颗球沿贝塞尔从 A 飞到 B，落地弹一下 | 1.4s |
| `dance` 一起跳 | `perform('dance')` | `preview('dance')` | 两边脚下同步出现音符环 | 2.9s |

**时间同步**：不做时钟同步（不可靠）。约定「收到即排队，300ms 后同时开始」：

```js
const LEAD = 300;
// 发送方：立即本地开始（延迟 LEAD）
// 接收方：收到后同样延迟 LEAD 开始
// 传输通常 < 150ms，两边视觉差 < 150ms，对宠物动画足够
```

**中点计算**（覆盖层里做，因为只有它知道两边的屏幕坐标）：

```js
const A = petAnchorToScreen();   // 主进程给的本地桌宠锚点
const B = { x: node.tx, y: node.ty };
const mid = { x: (A.x + B.x) / 2, y: Math.min(A.y, B.y) - 60 };
```

### 6.5 恶作剧视觉层（L1）

| id | 表现 |
|---|---|
| `fakecursor` 抢鼠标 | 画一个大号假光标，远端桌宠冲过来抱起它跑出屏幕，光标拖尾 |
| `giant` 巨人踩踏 | 远端桌宠放大到 3 倍、半透明，跺两下脚，地面震出尘土环（**只震覆盖层，不震桌面**） |
| `runby` 横穿屏幕 | 从一侧跑到另一侧，带尘土和残影 |
| `peek` 探头 | 只从屏幕边缘露出半个脑袋，左右张望，然后缩回去 |

全部是纯视觉，不碰系统。默认只开这一级。

---

## 7. 消息与表情

### 7.1 聊天窗

一个独立的 420×150 小窗，`Ctrl+Alt+M` 或右键菜单打开，浮在桌宠上方。

```
┌──────────────────────────────────────┐
│ 对 [阿满 ▾] 说              ✕        │
│ ┌──────────────────────────────────┐ │
│ │ 在吗？                            │ │
│ └──────────────────────────────────┘ │
│ 😀 🎉 ❤️ 😭 👀 👍  🐟 🌙 ⭐ 🍰 💤   │
│                          [ 发送 ⏎ ]  │
└──────────────────────────────────────┘
```

- 对象选择：房间里只有 1 人时隐藏；多人时下拉选，默认「所有人」。
- 12 个预设表情：`😀 🎉 ❤️ 😭 👀 👍 🐟 🌙 ⭐ 🍰 💤 🔥`
- 回车发送，Esc 关闭，`Ctrl+Enter` 换行（单行输入就不需要了）。

### 7.2 气泡渲染

**气泡必须出现在远端桌宠头顶**（这是你的原话：对面看到的是我这边的桌宠冒气泡）。

远端节点的 `.qc-bot` 内部已经有 `.qc-bot-bubble > .qc-bot-bubble-txt`（`80-mascot.js:1512`），直接用它：

```js
/* 不能调 Q.mascot.say()：它闭包里那个 el 是 null（没 mount）。
   自己复刻 80-mascot.js:2717-2728 的三行就够了。 */
function sayOn(node, nick, text, ms) {
  const b = node.querySelector('.qc-bot-bubble');
  const t = b.querySelector('.qc-bot-bubble-txt');
  t.textContent = text;
  b.title = text;
  b.dataset.show = '1';
  clearTimeout(b._t);
  b._t = setTimeout(() => { delete b.dataset.show; }, ms || 4000);
}
```

- 文字前加昵称：`阿满：在吗？`，昵称用 `<span class="qc-peer-nick">` 上色。
- 气泡自带左右翻边（`[data-bubble="right"]`），靠近屏幕左缘时自动翻到右边 —— 复用现有 CSS。
- 靠近屏幕顶部时给 `.qc-bot` 加 `data-v="down"`，气泡挂到下面。
- 表情消息：气泡里放 48px 的 emoji，同时 `preview('magic')` 或 `preview('sweet')` 放粒子。

### 7.3 本地反馈

自己发出去的消息，本地桌宠头顶也冒一个淡化版气泡（`opacity: .55`），让人确认"发出去了"。
对方收到并渲染后回一个 `prank-ack`-style 的 `s-ack`？不必。用 `s` 本身的不可靠性可以接受，1/3s 的限流下丢一条用户能感知到（自己这边有，对方没有），可以再点一次。

### 7.4 历史

内存里保留最近 50 条，聊天窗打开时显示最近 6 条灰字。
`peerSaveChat`（默认 **关**）打开后写 `peer-chat.json`，最多 200 条。隐私默认最小化。

---

## 8. 恶作剧子系统

这是整个功能里**唯一会影响到对方操作系统**的部分，必须设计得比功能本身更谨慎。

### 8.1 三级模型

| 级别 | 内容 | 实现 | 默认 |
|---|---|---|---|
| **L1 视觉** | 假光标、巨人踩踏、横穿屏幕、探头 | 覆盖层 CSS/WAAPI | **开** |
| **L2 窗口** | 让对方当前窗口左右晃 600ms | PowerShell + `SetWindowPos` | **关**，需对方授权 |
| **L3 系统** | 真的移动对方鼠标，1.2s 后归位 | PowerShell + `Cursor::Position` | **关**，需对方授权 |

### 8.2 授权模型（接收方说了算）

```js
peerPrankLevel: 1,          // 我允许别人对我做到哪一级：0/1/2/3
peerPrankFrom: 'room',      // 谁可以：'room'（同房间）/ 'none'
peerPrankCooldown: 120,     // 同一人对我的冷却（秒）
```

- 判断在**接收方本地**做，发送方无法绕过。
- 超限不报错，静默降级：请求 L3 但只允许 L1 → 播 L1 的 `fakecursor`，回执 `ok:1, why:'level'`。
- 面板里明确写：「对方只能做到你允许的级别」。

### 8.3 风控（缺一不可）

| 措施 | 说明 |
|---|---|
| **频控** | 同一 `uid` 对我 120s 一次、5 次/小时；超了回执 `why:'rate'` |
| **前台黑名单** | 执行前查前台进程，命中即拒绝并回执 `why:'blocklist'`。名单：`keepass`、`1password`、`bitwarden`、`mstsc`、`teamviewer`、`anydesk`、`bank*`、`obs64`、`zoom`、`teams`、`winword`（改稿中） |
| **紧急停止** | `Ctrl+Alt+Shift+X`：立刻终止所有恶作剧 + 断开连接 30 分钟 + 记录 |
| **窗口位置兜底** | L2 执行前把原 rect 写进 `%TEMP%/pet-prank-rect.json`；脚本 `finally` 里恢复；下次启动若发现残留文件，先恢复再删 |
| **单次时长上限** | L2 ≤ 600ms，L3 ≤ 1200ms，硬编码不可配 |
| **操作日志** | `peer-prank.json`：`{at, fromUid, fromNick, kind, level, result}`，设置页可看最近 20 条 |
| **首次提示** | 第一次收到 L2/L3 请求时弹一次系统通知，告知是谁、做了什么、怎么关 |

### 8.4 L2 窗口晃动（PowerShell）

```powershell
# 简化示意。实际脚本要先校验前台进程黑名单，再执行，最后 finally 恢复。
Add-Type @"
using System;
using System.Runtime.InteropServices;
public class QcW {
  [DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow();
  [DllImport("user32.dll")] public static extern bool GetWindowRect(IntPtr h, out RECT r);
  [DllImport("user32.dll")] public static extern bool SetWindowPos(IntPtr h, IntPtr a, int x, int y, int cx, int cy, uint f);
  [StructLayout(LayoutKind.Sequential)] public struct RECT { public int Left, Top, Right, Bottom; }
}
"@
$h = [QcW]::GetForegroundWindow()
$r = New-Object QcW+RECT
[void][QcW]::GetWindowRect($h, [ref]$r)
$w = $r.Right - $r.Left; $hgt = $r.Bottom - $r.Top
try {
  for ($i = 0; $i -lt 12; $i++) {
    $dx = if ($i % 2 -eq 0) { 8 } else { -8 }
    [void][QcW]::SetWindowPos($h, [IntPtr]::Zero, $r.Left + $dx, $r.Top, $w, $hgt, 0x0004)
    Start-Sleep -Milliseconds 45
  }
} finally {
  [void][QcW]::SetWindowPos($h, [IntPtr]::Zero, $r.Left, $r.Top, $w, $hgt, 0x0004)
}
```

**已知限制，要写进文档**：
- 对**管理员权限**的窗口无效（非提权进程改不动）。
- 部分全屏独占游戏里会失效或引发闪烁，靠黑名单规避。
- 杀毒软件可能对「PowerShell 循环改窗口位置」报可疑行为。这是选择零原生依赖的代价。

### 8.5 L3 抢鼠标（PowerShell）

```powershell
Add-Type -AssemblyName System.Windows.Forms
Add-Type -AssemblyName System.Drawing
$orig = [System.Windows.Forms.Cursor]::Position
try {
  $tx = $orig.X + $dx; $ty = $orig.Y + $dy
  for ($i = 0; $i -lt 20; $i++) {
    $k = $i / 20.0
    $x = [int]($orig.X + ($tx - $orig.X) * $k)
    $y = [int]($orig.Y + ($ty - $orig.Y) * $k)
    [System.Windows.Forms.Cursor]::Position = New-Object System.Drawing.Point($x, $y)
    Start-Sleep -Milliseconds 40
  }
  Start-Sleep -Milliseconds 400
} finally {
  [System.Windows.Forms.Cursor]::Position = $orig
}
```

位移上限 `dx,dy ∈ [-160, 160]`，总时长 ≤ 1.2s，**必须归位**。

> 这一级会被部分安全软件判定为可疑。默认关闭，且只在双方都明确打开时才生效。

---

## 9. 自动更新

### 9.1 为什么不能直接用 electron-updater

项目现在**没有打包系统**：没有 electron-builder / forge / asar，分发方式是「拷文件夹 + 双击 `launch.vbs`」。
引入 electron-updater 等于引入一整套打包流水线，且它面向的是安装包（NSIS）而不是绿色文件夹。

所以自己写一个**代码级增量更新器**：只替换 `.js/.html/.css/.json`，保留 `node_modules`（里面有 200MB 的 electron）。

### 9.2 发布约定

Tag 形如 `pet-v0.19.0`，两个资产：

```
desktop-pet-0.19.0.zip          ← 只有程序文件，约 300~600KB
desktop-pet-0.19.0.json         ← manifest
```

```json
{
  "version": "0.19.0",
  "minShell": "0.18.0",
  "publishedAt": "2026-11-06T12:00:00Z",
  "notes": "新增双人协同动画；修复入场排队",
  "zipSha256": "…",
  "files": [
    { "path": "main.js", "size": 91234, "sha256": "…" },
    { "path": "peer-net.js", "size": 15234, "sha256": "…" }
  ]
}
```

`minShell`：如果新版本依赖了更新的 Electron 或原生模块，写在这里；当前 shell 低于它时**拒绝热更新**，改为提示「需要重新下载完整版」。这条能防住"更新完打不开"。

### 9.3 检查策略

| 项 | 设计 |
|---|---|
| 接口 | `GET https://api.github.com/repos/sheldonlecc/quiz-copilot/releases?per_page=20` |
| 过滤 | `tag_name` 以 `pet-v` 开头，取 semver 最大的 |
| 频率 | `peerUpdateEvery` 分钟，默认 **60**；可选 15 / 60 / 180 / 1440 / 0（关） |
| 抖动 | ±3 分钟随机，避免整点大家一起打 GitHub |
| 定时器 | `setTimeout` 递归，不用 `setInterval`（防重叠） |
| 缓存 | 存 `ETag` + `Last-Modified`，带 `If-None-Match`，304 不计入配额 |
| 配额 | 未认证 60 次/小时/IP。1 小时一查 = 24 次/天，安全。遇到 403 读 `X-RateLimit-Reset`，退避到重置时间 |
| 退避 | 失败 1h → 2h → 6h → 24h 封顶，成功后复位 |
| 请求头 | 必须带 `User-Agent`（GitHub 强制），否则 403 |

### 9.4 下载与校验

```
1. 下载 zip 到 %LOCALAPPDATA%/quizcopilot-pet/updates/<ver>/pkg.zip
   边下边算 sha256
2. 比对 manifest.zipSha256，不符 → 删除 + 记日志 + 退避
3. PowerShell Expand-Archive 解到 staging/<ver>/
   （不引 yauzl 之类的新依赖；Win10+ 自带）
4. 逐个文件比对 sha256 和 size，任一不符 → 整个放弃
5. 写 staging/<ver>/.ready
```

### 9.5 应用（退出时替换）

```
用户退出（托盘退出 / 更新后重启）
  → 写 %TEMP%/pet-update.cmd
  → spawn detached，然后 app.quit()

pet-update.cmd 干的事：
  1. 等当前进程 PID 消失（tasklist 轮询，最多 30s）
  2. 备份将被覆盖的文件到 backup/<oldVer>/
  3. robocopy staging app /E /XF node_modules
  4. 写 update-done.flag
  5. start "" "launch.vbs"
```

启动时：
- 有 `update-done.flag` → 清掉，弹一个「已更新到 0.19.0」的托盘气泡。
- 当前版本 != `pending-version.json` 里记的期望版本，且 flag 不存在 → 说明上次替换没完成，设置页显示「上次更新未生效，可重试或回滚」。

### 9.6 回滚

- `backup/` 只保留最近 2 个版本。
- 设置页「回滚到上一版」→ 用同样的 cmd 机制把 backup 拷回去 → 重启。
- 回滚后 `peerUpdateSkip` 记下这个版本，不再自动装（除非手动点）。

### 9.7 安全边界（必须写清楚）

| 风险 | 缓解 |
|---|---|
| GitHub 仓库被入侵 → 任意代码执行 | HTTPS + manifest 逐文件 SHA-256；但**无法防御仓库本身被改**。文档要写明 |
| 中间人篡改下载 | HTTPS + zip 哈希 |
| 更新包被塞进恶意文件 | 只允许 manifest 里列出的路径，拒绝 `..`、绝对路径、`node_modules/` |
| 更新后打不开 | `minShell` 校验 + 备份 + 手动回滚 + `update-done.flag` 检测 |

> 想再强一点可以给 manifest 加 Ed25519 分离签名（公钥硬编码在 `peer-update.js`）。这需要把签名工具也做进 release 脚本。**建议 M7 先不做，留作 M8 可选项**，因为收益主要在"防 GitHub 账号被盗"，而攻击者更可能直接改源码。

### 9.8 设置项

```
自动更新： [自动下载并安装] / [只提示] / [关闭]
检查频率： [15 分钟] / [1 小时] / [3 小时] / [每天] / [关闭]
当前版本： 0.18.0
[立即检查]  [回滚到上一版]  [查看更新日志]
上次检查： 12:03（3 分钟前）
```

---

## 10. 模块设计

### 10.1 `peer-proto.js`（纯逻辑，~340 行）

```js
/* ============================================================
 * 联机协议（纯逻辑）
 * ------------------------------------------------------------
 * 不碰 Electron，不碰 DOM，能直接 node --test。
 * ============================================================ */

const VERSION = 1;
const APP_ID = 'quizcopilot-pet';
const ROOM_ALPHABET = '23456789ABCDEFGHJKLMNPQRSTUVWXYZ';
const ROOM_LEN = 10, PASS_LEN = 4;
const COST = { p: 1, a: 4, duo: 6, s: 8, prank: 8, hb: 0 };

function makeRoomCode() { … }
function makePass() { … }
function makeUid() { … }
function formatInvite({ room, pass }) { return `QC1-${room}-${pass}`; }
function parseInvite(text) { … }           // → {ok, room, pass} | {ok:false, reason}
function clamp(v, lo, hi) { … }
function normalizeAnchor(anchor, area) { … }
function denormalizePoint(nx, ny, area) { … }
function sanitizeText(s, max = 60) { … }   // 按码点截断，别切断 emoji
function compareVersion(a, b) { … }        // semver → -1 | 0 | 1
function createLimiter({ capacity, refillPerSec }) { … }

class PeerTable {
  constructor({ max = 8, lostAfterMs = 12000 })
  add(peerId, uid, now)          // 房满返回 false
  apply(peerId, msg, now)        // null = 丢弃；否则返回快照
  touch(peerId, now)
  remove(peerId)
  sweep(now)                     // → {lost:[], removed:[]}
  list()                         // → [{uid,nick,skin,wear,nx,ny,st,md,lost,…}]
  get size()
}
```

**`apply()` 分支**：`hi` 整条替换外观 / `p` 位姿幂等 / `a|duo|s|prank` 只记录事件不上表 / `hb` 刷新时间 / `bye` 移除 / 未知 `t` 丢弃。

### 10.2 `peer-hub.js`（主进程，~340 行）

```js
/* ============================================================
 * 联机 · 窗口与快照（主进程）
 * ------------------------------------------------------------
 * 只做三件事：把访客层窗口摆对位置、把 peer 快照节流后发过去、
 * 在合适的时候把它藏起来。协议与网络都不在这里。
 * ============================================================ */
class PeerHub extends EventEmitter {
  constructor({ getPetWin, petAnchor, getConfig, getOverlay })
  start()                    // 建窗口但保持隐藏（避免首帧黑闪）
  setSnapshot(snap)          // latest-wins，50ms 合并
  sync()                     // peers>0 && 开关 → show，否则 hide（不销毁）
  reposition()               // display 变化
  touchAnchor()              // 主窗移动，内部节流 100ms
  openChat() / closeChat()
  status()                   // 给设置窗：房间、人数、逐人连接质量
  setMuted(v)                // Ctrl+Alt+O 回避
  close()
}
```

### 10.3 `peer-prank.js`（主进程，~220 行）

```js
class PrankRunner extends EventEmitter {
  constructor({ getConfig, appWatch, screen })
  canRun(level, fromUid, now)                 // → {ok, why}
  run({ kind, level, fromUid, fromNick })     // → {ok, why}
  panic()                                     // Ctrl+Alt+Shift+X
  restoreLeftover()                           // 启动时恢复上次没归位的窗口
  log()                                       // 最近 20 条
}
```

**关键实现点**：
- `restoreLeftover()` 必须在 `app.whenReady()` 里、创建主窗之前调用。
- `run()` 里所有外部进程都用 `execFile('powershell.exe', ['-NoProfile','-ExecutionPolicy','Bypass','-File', tmp])`，不用字符串拼接，避免注入。
- 脚本文件写到 `%TEMP%/pet-prank-<随机>.ps1`，执行完删除。

### 10.4 `peer-update.js`（主进程，~320 行）

```js
class PetUpdater extends EventEmitter {
  constructor({ app, config })
  start()                     // 排定时器（带抖动）
  check({ force })            // → {state:'latest'|'new'|'error', version}
  download(rel)               // → {ok, stagingDir}
  applyOnQuit()               // 写 cmd，返回是否成功
  rollback()                  // 用 backup 覆盖 + 重启
  status()
}
```

### 10.5 `renderer/peer-net.js`（主窗，~420 行）

```js
/* 传输层薄壳：只有这里认识 trystero。以后换 ws-relay 只改这一段。 */
const Net = {
  join({ roomId, pass, appId, turn }, h) {
    const room = window.Trystero.joinRoom(
      { appId, password: pass || undefined, turnConfig: turn },
      roomId,
      { onJoinError: h.onError }
    );
    const act = room.makeAction('qc');
    act.onMessage = (msg, meta) => h.onMessage(msg, meta.peerId);
    room.onPeerJoin = h.onJoin;
    room.onPeerLeave = h.onLeave;
    return { send: (m) => act.send(m), leave: () => room.leave() };
  }
};
```

**上行采集**：
- `MutationObserver` 盯 `data-state/mood/skin/hat/ears/neck/outfit/prop`
- 主进程推 `pet:anchor` 给位置
- `setInterval(…, 100)` 泵位姿（**不用 rAF**，藏窗时 rAF 会停）

**本地动作镜像**：不改 `motion.js`，而是在 `pet.js` 的两个入口加钩子：
- `cmd.type === 'perform'` → 发 `{t:'a', k:id}`
- 用户点击桌宠触发 `Q.onDoubleTap` / `hop` → 发 `{t:'a', k:'hop'}`

### 10.6 `renderer/peers.js`（~420 行）

职责：建节点、插值、气泡、命中"看向你"、入场队列。

```js
Q.ensureHost();
const shadow = Q.S.shadow;

/* 顺序很重要：motion-quick.js 已经把快速动作曲线 append 进 Q.mascot.CSS，
   这里一次性注入，否则远端桌宠是裸 DOM。 */
const st = document.createElement('style');
st.setAttribute('data-qc-style', 'peers');
st.textContent = Q.mascot.CSS + PEER_OVERRIDE_CSS;
shadow.appendChild(st);
```

### 10.7 `renderer/peer-scenes.js`（~380 行）

```js
Q.peerScenes = {
  entrance(node, style, from, to, done),
  greet(node, isFriend),
  duo(id, {a, b, mid}, done),
  prank(id, {node, screen}, done)
};
```

每个场景都是「造道具 → 播动画 → 清理」，不持有状态。

### 10.8 `renderer/peer-chat.js`（~200 行）

独立小窗，`petAPI.peerCommand('say', {...})` 发送，`onPeerData` 收历史。

---

## 11. IPC 接口

### 11.1 preload 新增（`preload.js:62` 之后）

```js
// 联机
peerCommand: (action, arg) => ipcRenderer.invoke('peer:command', action, arg),
sendPeerFrame: (snap) => ipcRenderer.send('peer:frame', snap),
peerSnapshot: () => ipcRenderer.invoke('peer:snapshot'),
sendPeerLog: (line) => ipcRenderer.send('peer:log', line),
onPeerData: (cb) => ipcRenderer.on('peer:data', (_e, d) => cb(d)),
onPeerCmd: (cb) => ipcRenderer.on('peer:cmd', (_e, c) => cb(c)),
onAnchor: (cb) => ipcRenderer.on('pet:anchor', (_e, a) => cb(a)),

// 更新
updateStatus: () => ipcRenderer.invoke('update:status'),
updateCheck: (force) => ipcRenderer.invoke('update:check', !!force),
updateApply: () => ipcRenderer.invoke('update:apply'),
updateRollback: () => ipcRenderer.invoke('update:rollback'),
onUpdate: (cb) => ipcRenderer.on('update:state', (_e, s) => cb(s))
```

### 11.2 通道表

| 通道 | 方向 | 载荷 | 频率 |
|---|---|---|---|
| `pet:anchor` | 主进程 → 主窗/覆盖层 | `{nx,ny,area:{x,y,w,h}}` | ≤10Hz |
| `peer:frame` | 主窗 → 主进程 | `{self, peers, relays}` | ≤10Hz latest-wins |
| `peer:data` | 主进程 → 覆盖层/聊天窗 | 同上 + `{cfg}` | ≤20Hz |
| `peer:cmd` | 主进程 → 主窗 | `{type:'peer', action, …}` | 事件驱动 |
| `peer:command` | 设置窗/聊天窗 → 主进程 | `(action, arg)` | 事件驱动 |
| `peer:snapshot` | 设置窗 → 主进程 | → 缓存快照 | 1s 轮询 |
| `prank:event` | 主进程 → 设置窗 | `{fromNick, kind, level, result}` | 事件驱动 |
| `update:*` | 设置窗 ↔ 主进程 | 见上 | 事件驱动 |

**安全**：所有新 `ipcMain.on/handle` 都校验 `e.sender` 属于已知窗口集合。

---

## 12. 文件改动清单

### 12.1 新增

| 路径（相对 `desktop-pet/`） | 内容 | 预估 |
|---|---|---|
| `peer-proto.js` | 协议 / PeerTable / 房间码 / 版本比较 | 340 |
| `peer-hub.js` | 访客层 + 聊天窗 + 快照节流 | 340 |
| `peer-prank.js` | L2/L3 执行器 + 黑名单 + 频控 + panic | 220 |
| `peer-update.js` | GitHub 检查 / 下载 / 校验 / 替换 / 回滚 | 320 |
| `renderer/peer-net.js` | 连接 / 上行 / 下行 / 诊断 | 420 |
| `renderer/peer-scenes.js` | 入场 / 问候 / 双人 / 恶作剧视觉 | 380 |
| `renderer/peers.html` | 覆盖层页面 | 30 |
| `renderer/peers.js` | 节点 / 插值 / 气泡 / 队列 | 420 |
| `renderer/peers.css` | 覆盖样式 | 120 |
| `renderer/peer-chat.html` | 聊天窗 | 60 |
| `renderer/peer-chat.js` | 聊天窗逻辑 | 200 |
| `renderer/vendor/trystero.js` | 预打包 IIFE（入库） | ~90KB |
| `tools/vendor-trystero.js` | esbuild 脚本 | 60 |
| `tools/release-pet.js` | 生成 zip + manifest | 120 |
| `tests/peer-proto.test.js` | 纯逻辑单测 | 260 |
| `tests/peer-prank.test.js` | 频控/黑名单/降级 | 120 |
| `tests/peer-update.test.js` | 版本比较/路径校验/manifest | 160 |
| `tests/peers-ui.cjs` | 覆盖层 UI 回归 | 150 |

**合计新增约 3,200 行 + 90KB 生成物。**

### 12.2 修改

> 行号为当前文件锚点，实施时按内容复核。

| 文件 | 位置 | 改什么 |
|---|---|---|
| `main.js` | `20` | 4 个 `require` |
| | `44-50` | `let peerHub, prank, updater;` |
| | `1217-1229` 后 | `petAnchor()` |
| | `96-106` | `moveWindow` 末尾 `peerHub?.touchAnchor()` |
| | `392-456` | 托盘「联机」子菜单 + 「立即检查更新」 |
| | `518-539` | 18 个新配置键 |
| | `641-688` | 保存后 `send({type:'peer', action:'reload'})` |
| | `1920` | 右键菜单「联机」子菜单（按人列摸头/招手/说一句/恶作剧） |
| | `1946` 后 | `/* 联机 */` + `/* 更新 */` 两节 handler |
| | `1990` 附近 | 实例化 hub / prank / updater；`prank.restoreLeftover()` |
| | `2611-2624` | `restoreOnDisplayChange` 加 `peerHub?.reposition()` |
| | `2631-2636` | `will-quit` 里 `peerHub?.close()` + `updater?.applyOnQuit()` |
| `preload.js` | `62` 后 | 12 个 API |
| `renderer/index.html` | `37` 后 | `vendor/trystero.js` + `peer-net.js` |
| `renderer/pet.js` | `195` 前 | `type==='peer'` 分发 |
| | `141-143` | `perform` 处加动作镜像 |
| `renderer/settings.html` | `131` 后 | 第 4 个 tab「联机」 |
| | `376` 后 | 联机 section（房间/成员/授权/恶作剧日志/更新） |
| `renderer/settings.js` | `36-42` | 开关读取 |
| | `110-152` | load 18 个字段 |
| | **`155-172`** | **save 必须加齐 18 个字段** |
| | `150` 后 | 联机 + 更新按钮逻辑 |
| `tests/settings-ui.cjs` | `37` 后 | 4 tab + 新字段断言 |
| `package.json` | devDeps | `trystero@0.26.0`、`esbuild`；`scripts.vendor` / `scripts.release` |
| `README.md` | `137-141` | 隐私段重写 + 新增「联机」「自动更新」章节 |
| `CHANGELOG.md` | 顶部 | 0.18.0 / 0.19.0 两段 |
| `安装说明.html` | `474` / `698` | 更新日志 + 「说句实话」 |

---

## 13. 配置项

18 个新键，**必须同时进 `DEFAULT_CONFIG` 和 `settings.js` 的 `save()` 显式枚举**。

```js
/* 房间与身份 */
peerUid: '',              // 8 位，首次启动生成
peerNick: '',             // 昵称，空则「小蓝-XX」
peerLastRoom: '',         // 邀请码，开机自动重连用
peerAutoJoin: true,       // 开机自动进上次的房间
peerMaxPeople: 8,         // 4 或 8

/* 显示 */
peerShowPeers: true,      // 显示访客层
peerNoCapture: true,      // 访客层不进截图/录屏
peerIdleHide: true,       // 前台是全屏应用时自动躲开
peerEntrance: 'random',   // random | portal | door | edge
peerGreet: true,          // 到场自动打招呼
peerShowName: true,       // 远端桌宠显示昵称牌

/* 互动 */
peerAllowPat: true,       // 允许别人摸我 / 跟我说话
peerPrankLevel: 1,        // 允许对我做到哪一级：0/1/2/3
peerPrankFrom: 'room',    // room | none
peerSaveChat: false,      // 保存聊天记录

/* 网络 */
peerRelayUrls: '',        // 自定义 nostr 中继
peerTurn: '',             // turn:user:pass@host

/* 更新 */
peerUpdateMode: 'auto',   // auto | notify | off
peerUpdateEvery: 60       // 分钟：15/60/180/1440/0
```

> **最容易踩的坑**：`settings:save` 是 `Object.assign({}, DEFAULT_CONFIG, cfg)`，而 `cfg` 由渲染层显式枚举。18 个键漏一个，用户一保存就被清回默认。

---

## 14. 里程碑

| | 内容 | 验收方式 | 量级 |
|---|---|---|---|
| **M0** | `peer-proto.js` + 单测。零 UI、零网络。 | `node --test tests/peer-proto.test.js` 全绿 | 600 行 |
| **M0.5** | 打 IIFE，`lab/` 两个标签页验证同房互发 | 互发成功、`onJoinError` 无错；记录体积 | 40 行 |
| **M1** | 覆盖层 + 节点渲染 + 插值 + **3 种入场** + `PEER_FAKE` | 截图：3 只假桌宠位置正确；入场动画逐帧截图 | 950 行 |
| **M2** | 设置页第 4 tab + 18 个配置 + 房间创建/加入/自动重连 | 扩 `settings-ui.cjs`；改配置重启后仍在 | 300 行 |
| **M3** | 真接网络：`hi`/`p`/`hb` + 上线/离线状态机 + 入场触发 | 双开互见；拖 A 的桌宠，B 屏上跟着走；关 A，B 屏 12s 内淡出 | 400 行 |
| **M4** | 聊天窗 + 气泡 + 表情 + 本地动作镜像 | 双开截图：A 发"你好"，B 屏上 A 的桌宠冒气泡；发 🎉 有粒子 | 360 行 |
| **M5** | 双人协同（击掌/传球/一起跳） | 双开录屏：两边同时开始、误差 < 200ms | 260 行 |
| **M6** | 恶作剧：L1 → L2 → L3 分三小步 | L1 截图；L2 用记事本窗口实测晃动并归位；L3 记录鼠标轨迹并归位 | 380 行 |
| **M7** | 自动更新：检查/下载/校验/替换/回滚 | 本地起 `http-server` 模拟 GitHub；改版本号跑完整链路 | 500 行 |
| **M8** | 诊断面板 + 显示策略 + 文档 + 回归 | `npm test` 全绿；跨网真机手测 | 200 行 |

**铁律**：M1 之前不碰网络，M3 之前不碰 UI 打磨，M6 之前不碰系统调用。保证任何时候 `npm start` 都能跑。

**建议拆两个版本发布**：
- `0.18.0` = M0~M5（联机 + 动画 + 消息 + 双人协同）
- `0.19.0` = M6~M8（恶作剧 + 自动更新 + 收尾）

---

## 15. 测试

### 15.1 纯逻辑单测

```js
test('邀请码 10 位房间 + 4 位口令，粘回去能原样解出来')
test('前后多打了空格、大小写混着打，也认')
test('QC2 开头的码直接拒绝，并说明版本不一致')
test('坐标在屏幕边缘会被夹在 0.02 到 0.98 之间')
test('乱序到达的旧帧不会把位置拉回去')
test('12 秒没心跳就标记成掉线，再收到 p 立刻复活')
test('同一句话连发十遍只放行一次')
test('第 9 个人进房时被忽略，房内仍是 8 个')
test('0.9.0 小于 0.10.0，不能按字符串比')
test('恶作剧请求 L3 但本地只允许 L1，降级成 L1 并回执 why=level')
test('同一人 120 秒内第二次恶作剧被拒，回执 why=rate')
test('前台是 KeePass 时拒绝执行，回执 why=blocklist')
test('manifest 里带 ../ 的路径被拒绝')
```

### 15.2 覆盖层 UI 回归（`electron tests/peers-ui.cjs`）

1. `PEER_FAKE=1` 灌 3 个假 peer → `.qc-peer` 数 = 3，`getBoundingClientRect()` 底边中点落在预期 ±8px
2. 入场：注入 1 个新 peer → 1.8s 后有 `.qc-portal` 或 `.qc-door` 节点，2.2s 后消失
3. 气泡：发 `s` → 对应 `.qc-bot-bubble` 的 `dataset.show === '1'`
4. 掉线：`hb` 超时 → `data-lost="1"`
5. 归零：只剩 0 个 → `isVisible() === false`
6. `assert.deepEqual(await run(w,'window.__petErrors||[]'), [])`

### 15.3 更新器测试

用本地 `http-server` 起一个假的 GitHub 响应：
- 正常升级：改 `version` → 检查 → 下载 → 校验 → 应用 → 重启后版本变了
- 哈希不符：篡改 zip 一个字节 → 拒绝，旧版本完好
- `minShell` 不足：拒绝热更新，提示下载完整版
- 回滚：点回滚 → 回到上一版

### 15.4 双实例人工联调

```bash
PET_TMP_PROFILE=alice ./node_modules/electron/dist/electron.exe .
PET_TMP_PROFILE=bob   ./node_modules/electron/dist/electron.exe .
```

**两条现存行为不是 bug**：两个实例抢 `127.0.0.1:17321`，第二个浏览器桥会失败（`main.js:58` 吞掉）；单实例锁按 userData 生效，所以双开成立。

**必测清单**：
1. A 建房间 → B 加入 → 两边看到入场动画
2. A 拖桌宠 → B 屏上影子 300ms 内跟上
3. A 换帽子 → B 屏上跟着换
4. A 按 Ctrl+Alt+Q → B 屏上变 away 淡出；恢复后回来
5. A 发"你好" → B 屏上 A 的桌宠冒气泡（带昵称）
6. A 发 🎉 → B 屏上有粒子
7. A 点自己的桌宠 → B 屏上同步跳
8. A 发起击掌 → 两边同时播
9. A 对 B 发 L1 恶作剧 → B 屏上播放，B 收到日志
10. B 把 `peerPrankLevel` 设 0 → A 再发被拒，A 收到回执
11. 断网 30s → 重连 → 自动恢复
12. 跨网（手机热点 + 家用 WiFi）→ 看打洞成功率与诊断

---

## 16. 文档与隐私

### 16.1 README 隐私段（`137-141`）

原文三句仍字面成立，但读者会误读。改成：

```markdown
## 隐私

- API Key 只存在浏览器本地，不经过本项目的任何服务器
- 只有题目文本会发给你自己配置的模型接口
- **本项目没有服务器，也没有账号系统**：不收集、不上报任何使用数据

### 联机（只在你自己开房间时才发生）

- 联机默认关闭。不开房间，桌宠一个字节都不往外发
- 开房间后，你的**昵称、桌宠外观、屏幕上的大致位置、你发的消息和动作**
  会直接通过 WebRTC 发给同房间的人，**端到端加密，不经过本项目**
- 为了让人互相找到，需要借公共 Nostr 中继交换握手信息。中继只能看到
  「某个随机房间号有人加入」，看不到内容 —— 但它确实知道你在联机
- 打洞要借公共 STUN；对方网络太严格时可能连不上，需要你自己配 TURN
- 房间口令是真正的加密密钥，但它**不区分房主和客人**，房间里默认互相信任
- 远端桌宠画在全屏透明窗口上，**共享屏幕/录屏会带上别人家的桌宠**。
  默认已开「不进截图」，共享前也可以按 Ctrl+Alt+O 让客人回避

### 恶作剧

- 默认只允许**纯视觉**玩笑（假鼠标、巨人踩踏）
- 「晃窗口」「移鼠标」必须由**你自己**在设置里逐级打开，默认关闭
- 前台是密码管理器、远程桌面、视频会议、Word 时一律拒绝执行
- `Ctrl+Alt+Shift+X` 紧急停止并断开 30 分钟
- 每次恶作剧都会记在本地日志里，可以查是谁、什么时候、做了什么

### 自动更新

- 每小时检查一次 GitHub Release（可改频率或关闭）
- 只下载程序文件（几百 KB），保留 Electron 本体
- 下载后逐个文件校验 SHA-256，退出时替换，下次启动生效
- 可在设置里回滚到上一版
- **边界**：更新源是你的 GitHub 仓库。如果仓库本身被入侵，这个机制挡不住
```

### 16.2 CHANGELOG

```markdown
## [桌宠 0.18.0] - 2026-11-XX

### 新增
- 互联网好友房：3~8 人跨网络联机，能看到对方桌宠活动、摸头、招手、说一句话
- 三种入场动画：传送门 / 推门 / 从屏幕边缘走进；进房自动错峰排队
- 到场自动打招呼：远端挥手，本地回应
- 聊天窗（Ctrl+Alt+M）：文字 + 12 个表情，消息以气泡出现在对方桌宠头顶
- 本地动作镜像：你点自己的桌宠，对方屏幕上也跟着跳
- 双人协同：击掌 / 传球 / 一起跳舞，两边同时开始

### 变更
- 传输层抽象成薄壳（`renderer/vendor/trystero.js` 预打包入库，运行时零构建）

### 回归
- 协议纯逻辑 13 项
- 覆盖层 6 项（坐标 / 入场 / 气泡 / 掉线 / 归零）
- 设置页 4 tab + 18 字段保存

## [桌宠 0.19.0] - 2026-11-XX

### 新增
- 恶作剧三级：视觉（默认）/ 窗口晃动 / 抢鼠标，逐级授权 + 频控 + 黑名单 + 紧急停止
- 自动更新：每小时检查 GitHub，代码级增量包，退出时替换，可回滚

### 回归
- 恶作剧 5 项（降级 / 频控 / 黑名单 / 归位 / panic）
- 更新器 4 项（升级 / 哈希不符 / minShell / 回滚）
```

---

## 17. 风险登记

| # | 风险 | 程度 | 对策 |
|---|---|---|---|
| 1 | **国内信令不稳**（公共 Nostr 中继多在境外） | **高** | `peerRelayUrls` 可配置；`Net` 能换 `ws-relay`；诊断显示"几个中继已连"；M0.5 先做 go/no-go |
| 2 | `appId` 默认取 `location.href` | **必然踩** | 显式 `joinRoom({appId:'quizcopilot-pet'}, …)`，**不带版本号** |
| 3 | 无 TURN 打洞失败 | 高 | 逐人状态 + TURN 配置 + 「缺 TURN」文案；8 人失败率高就默认改 4 |
| 4 | `file://` 下 ESM 必被 CORS 拦 | **必然** | 预打包 IIFE |
| 5 | 访客层误加载 `pet.js` | 高 | 那会 `mount()` 并接管穿透 = 整屏点不动。`peers.html` 只加载必需脚本 |
| 6 | 访客层没有样式 | **必然** | `ensureStyle()` 只在 `mount()` 里调用，必须自己注入 `Q.mascot.CSS` |
| 7 | `.qc-bot` 是 `position:fixed; right:20px` | **必然** | `peers.css` 用 `!important` 覆盖 |
| 8 | 气泡不能调 `Q.mascot.say()` | **必然** | 没 mount 就是 null，自己操作 `dataset.show` |
| 9 | `Q.motion.start()` 在没 mount 时提前 return | **必然** | 不要调 `start()`，自己注入 `Q.mascot.CSS` |
| 10 | 两个窗口没有共享坐标系，双人动画碰不到一起 | **必然** | 设计成「各自本地动作 + 共享 VFX」，靠时间对齐 |
| 11 | 恶作剧被安全软件判可疑 | 中高 | L2/L3 默认关；文档写明；黑名单；只对同房间生效 |
| 12 | 恶作剧引发真实工作事故 | 中 | 前台黑名单（Word/会议/远程桌面）+ 时长上限 + 紧急停止 |
| 13 | 自动更新替换失败导致打不开 | 中 | 备份 + `update-done.flag` 检测 + 手动回滚 + `minShell` |
| 14 | GitHub API 配额耗尽 | 低 | ETag 304 + 1 小时一次 + 退避 |
| 15 | 更新包下载到一半断网 | 中 | 边下边算哈希 + 失败重试 2 次 + 保留旧版本 |
| 16 | 8 人同时入场刷屏 | 中 | 队列限 2 并发、600ms 间隔 |
| 17 | 状态风暴打满 IPC | 中 | 主进程 50ms 合并 + latest-wins |

---

## 18. 明确不做（本版）

| 不做 | 原因 |
|---|---|
| 账号体系 / 云同步 | 与「无服务器」冲突 |
| 离线消息 | 需要带存储的中继 |
| 语音 / 视频 | WebRTC 能做，但麦克风权限会吓到用户，与桌宠定位不符 |
| 公开房间广场 | 需要发现服务，等于中心 |
| 真正的双宠物理接触 | 两个窗口没有共享坐标系 |
| 远端桌宠可点击 | 全屏覆盖层关穿透会挡住整个桌面，没有 `mouseleave` 兜底 |
| macOS / Linux | 现有代码是 Windows 专属（`launch.vbs`、PowerShell） |
| manifest 数字签名 | 收益在"防 GitHub 账号被盗"，留作 M8 可选项 |

---

## 19. 建议的下一步

1. **先做 M0.5（半天）**。打 IIFE、起两个标签页、确认公共中继在你的网络下能通。不通就换策略，此时只损失半天。
2. **再做 M1（1~2 天）**。覆盖层 + 3 种入场 + 截图验收。这一步完全离线，能看到效果，也最容易建立信心。
3. M2 之后按里程碑推进，每个版本都能独立发布。
