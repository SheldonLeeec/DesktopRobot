# 桌宠联机 2.0：实施修订规范（2026-11-06）

> 本文是代码实施依据。末尾保留旧方案作需求追溯，旧方案与本修订冲突时一律采用本修订；旧代码片段不得直接复制。现有项目为 0.17.0，22 个快速动作、16 个场景。此任务仅修改计划，未实现联机或更新器。


## 2026-11-12 · 小房间专项审查修订（实施前必读）

> 状态：计划已审查修订，以下新增准入、预约和切房机制尚未实现。本文旧开头所述“现有0.17.0、未实现联机”是2026-11-06历史背景，不代表当前代码。现有基础联机、好友和私聊已实现。**本节仅在小房间的产品、身份、准入、容量、重连和存储隔离方面优先于下文及末尾历史方案**；不把旧方案的其他功能一并宣告完成。

### A. 审查结论与第一版边界

小房间值得做，但不能只增加“创建房间”按钮，也不能把共享邀请码包装成房主审批。沿用现有Trystero/WebRTC传输、安装Ed25519身份及独立好友通道；新增应用层房主协调和成员资格。第一版默认4人（包含房主），一个客户端同时只有一个活动互动房间；好友私聊独立存在。不自动迁移房主，不保证房主关闭电脑后仍可接纳新成员。

小房间是独立聊天与互动空间，不是多人的私聊窗口。大厅若已存在，应当是一种房间入口，不能复用它的记录、未读或外观配置作为所有小房间的配置。不要在开发小房间时顺便改变开机默认是否联机。

| 现有计划/代码 | 冲突或触发条件 | 修订要求 |
|---|---|---|
| 计划写协调者签发准入票据；实际仅共享secret | 知道邀请码者绕过好友审批直接进入 | 审批必须成为接收业务消息的门槛，不能仅隐藏UI |
| main.createRoom / joinRoom没有传递协调者身份给网络层 | 邀请中有coordinatorFp也不等于执行房主授权 | 主进程校验邀请并把固定房主指纹纳入房间上下文 |
| 本地peers数量与peerMaxPeople判断房满 | 两人同时申请最后一席，各端看到不同人数 | 房主串行预留名额，再签发票据；各成员使用房主容量 |
| 同意好友申请时调用room()，可能恢复旧房或新建 | 申请到审批期间换房，申请人被带去另一间房 | 请求绑定具体roomId、epoch及请求ID；审批不隐式建房 |
| cancelPending只清outgoing | 房主切房后旧incoming仍可批准 | 清理双向申请及预约，旧回复不得触发跳房 |
| joinRoom提前写peerLastRoom | 目标连接失败后，启动目标已变 | 保存“尝试中目标”和“最后成功房间”两个状态 |
| activeRoomId可回退上次房间 | 离房或切房时把记录操作施加到错误会话 | 用户操作传明确roomId；回退仅允许明确的离线历史操作 |
| 外观按room一份保存 | 不同小房间背景、字体、气泡互相覆盖 | 房间外观按rooms[roomId]隔离，好友按friends[fp]保留 |
| 加密secret相同即可接入Trystero | 从广场隐藏、房间密码、身份审批混为一谈 | 三者分开描述与验证，不把“不公开”称为强访问控制 |

### B. 房间数据与邀请

主进程持有 RoomContext：`{roomId, roomEpoch, ownerFp, protocolVersion, transportVersion, capacity, joinGeneration, state}`。roomId用于稳定区分历史；epoch用于区分一次受控房间运行。关闭/重新开放并重置准入必须换epoch；普通传输重连不换epoch。当前deriveEpoch(roomKey)不能直接承担“同一房间重开”的代数，需要显式生成并保存。

新准入邀请使用独立邀请版本（不得悄悄改变QC2旧串含义），绑定roomId、epoch、ownerFp、协议要求。邀请码可以包含发现所需秘密，但**持有秘密不等于获得成员资格**。新客户端保留旧邀请码入口并明确标注“旧式邀请码房，无房主审批”，不能让旧协议节点加入受控小房间。

第一版从好友通道申请加入：房主与申请者已有可验证身份及联系通道。不认识的陌生人不能仅通过粘贴邀请码跳过审批；要支持陌生人，应另做有预算限制的候审通道。不要为了先把界面做出来而把未认证用户放入业务房间。

### C. 准入与名额：先预约，再进房，再确认

1. 申请携带`requestId, requesterFp, targetRoomId, targetEpoch`，双方签名；60秒有效。接收者必须是目标房主，普通成员仅能转交申请，不能签发准入。
2. 房主同意时再次核对房间仍活动、epoch一致、申请未消费、身份未屏蔽；检查`已提交席位 + 尚未到期预约 < capacity`。同一主进程同步登记预约后才回复，不能先异步签名再占位。
3. 返回房主签名的短期票据：`{v, roomId, epoch, ownerFp, subjectFp, requestId, reservationId, role, issuedAt, expiresAt}`。固定字段编码，签名验证者从邀请固定ownerFp核对公钥，不接受票据自带一个新房主替换。建议预约20秒，准确值经跨NAT实测调整。
4. 新成员完成身份握手后提交票据；检查身份绑定、房间与代数、角色、时间及消费记录。房主确认入席并发布单调`membershipRevision`快照；所有业务参与者只接受当前快照中的成员。
5. 重复请求/提交返回同一结果，不能多占席。过期、拒绝、退出释放预约；已提交成员异常断开保留短期重连席位（建议30秒），主动退出立即释放。
6. 控制平面消息可先于业务准入传递，但只允许验证所需的有限消息；未准入方不能聊天、发媒体、修改成员外观或触发互动。先校验连接与身份，再修改业务去重/序号窗口。

票据过期只终止“首次入席资格”，不能让已经正常入席的成员20秒后掉线。重连票据应单独绑定原成员及有效席位，不能无限重放原预约票据。

### D. 房主离线、关闭与权限边界

- 房主短暂断网：已有成员可继续现有互动，不新增准入；显示“房主暂时离线，暂停加入”，保留成员快照与revision，恢复后重新核对。
- 房主主动关闭：广播签名关闭事件，取消审批和预约，客户端退出该epoch。关闭操作与普通离开必须是不同按钮/语义。关闭后旧票据无效。
- 第一版无自动选主；网络分区时禁止两端自称房主。房主长期不在时允许成员明确离开或另建新房，不把新房沿用旧epoch。
- 第一版不承诺强制踢人后的密码撤销。若要踢人，诚实客户端必须立即拒绝被移除身份；要阻止持旧秘密继续发现或解密未来握手，还需密钥轮换与分发，不能只删列表。
- 房主/受邀人可以转发秘密，恶意成员之间可另行通信。上述机制约束本应用遵守协议的客户端，不宣称中心服务器式绝对隔离。

### E. 切房是一项可取消操作，不是立即覆盖配置

状态：`idle → preparing → connecting → authenticating → admitted → active`；失败进入明确error或回到原房，不能把“IPC已发出”当成功。

- create/join返回`operationId`和pending，主进程记录目标；成功以本机获得有效成员资格和所需确认定义。房主独自建房可以成功等待成员，不以“发现至少一人”为成功条件。
- 每次尝试递增joinGeneration；所有异步验签、媒体落盘回包、好友邀请回复和超时回调都核对此代号与roomId。用户取消或换目标立即使旧操作失效。
- 第一版保留单个活动业务房间：目标预检通过才离开旧房；保留旧房恢复信息。切房失败时提供“重试 / 返回原房”，返回原房也可能失败，不能显示无条件自动回滚成功。
- 仅active后更新lastSuccessfulRoom；原房历史、草稿、未读不被清空。尝试中的目标不替换开机恢复目标。
- 主动离开停止该房自动重连，并取消该房入/出申请；不能断开独立好友通道或清空私聊。

### F. 存储、外观与功能隔离

- 房间聊天、保存偏好、未读和草稿以roomId为键；跨房间不相互标已读。epoch变更显示会话分隔标记；是否沿用历史由同一roomId语义决定。
- 外观配置升级为`rooms[roomId]`。旧`room`作为迁移默认值保留，只在某房首次读取时回退，不把它反复写入所有房间；好友外观friends[fp]不受影响。
- 本地清历史不等于撤回远端；撤回必须同时核对原发送者和当前房间，跨房同ID不能命中。
- 图片、语音传输记录绑定roomId/epoch/generation；切房后迟到完成不能进入新聊天。已开始传输的取消与文件清理由具体媒体模块处理。
- 不自动开放恶作剧权限、保存聊天或公开活动。进入小房间只表示接受该房的普通视觉互动，不继承别房额外系统权限。
- 在线好友不是同房成员，退出小房间不是下线；UI分别显示。

### G. 分阶段落地与验收门槛

1. **阶段一：模型与迁移。** 建立RoomContext、异步操作状态和按房间存储；补迁移、失败恢复、配置不串房的测试。先不开放受控小房间入口。
2. **阶段二：准入协调。** 票据、预约、成员revision、拒绝/取消/超时、房主离线；纯逻辑测试覆盖同时抢最后席位、重复提交、过期票据、伪造房主和跨房票据。
3. **阶段三：与现有功能集成。** 好友申请绑定目标、房间切换、媒体、撤回、未读、外观与历史；完成后才启用入口。
4. **阶段四：双设备实网。** 家庭网/热点、TURN-only、睡眠恢复、公共中继失败、双方版本不一致。4人房稳定后才评估8人。

必须验收：A审批前切房；B取消后才收到同意；两人同时抢最后一席；房主审批后掉线；票据重放；同身份双实例；旧hello迟到；媒体跨房完成；退出后重启；私聊在切房期间继续收发；房间A/B外观和记录不串；无持久化和磁盘失败不被描述为已保存。

新增协调代码建议独立纯模块（例如peer-room-admission.js、peer-room-session.js），主进程协调；不要把状态机继续堆进peer-panel.js。单元测试不能替代真实网络；发布必须标注最低可互通版本。

### H. 第二轮交叉功能审查与复用清单（2026-11-12）

以下是对当前源码的静态交叉核对及实施要求，不代表所列冲突都已经在线上复现，也不代表机制已经实现。此节补充并细化A—G。

#### H1. 不重复建设：模块的复用边界

| 能力 | 已有入口 | 应如何复用 | 不能照搬的部分 |
|---|---|---|---|
| 安装身份、签名、指纹 | peer-identity.js / PeerIdentity | 继续使用安装身份，不新增“房主账号密钥” | 不把房主权限授给昵称或临时Trystero ID |
| 随机房间量、nonce、epoch | newRoomKey / newSecret / newNonce / newEpoch | 复用现有crypto随机生成与编码 | deriveEpoch(roomKey)是确定性结果，不适合重开代数；newEpoch当前8字节，若规范要求128bit应升级该函数及测试，而非另造重复函数 |
| 握手规范编码 | canonicalChallenge | 复用固定顺序、身份排序的编码方式和现有测试 | 当前字段没有全部绑定roomId/transport peerId/协议；不能声称原函数已满足新协议。新增版本化canonicalAdmission，使用不同签名前缀，禁止跨消息类型复用签名 |
| 好友控制通道 | peer-friends.js + renderer/friend-net.js | 在原签名通道内增加版本化申请与回复类型 | 不另建第二套好友连接；当前请求只有requestId，需补目标房间/epoch。双方不支持新类型时明确不兼容 |
| 房间传输与发现 | renderer/peer-net.js + peer-discovery.js | 复用Net适配、netGen、hello重试及中继诊断 | 连接成功不是准入成功；传输代号不能代替业务房间操作代号 |
| 成员和消息校验 | peer-proto.js / PeerTable / SeqWindow / EventDeduper / RateLimiter | 保留现有解析和预算，先检查准入再分派业务 | PeerTable是本地观察，不是权威席位名册；控制消息用独立预算，不与图片分片争抢 |
| 聊天记录 | peer-room-chat.js / RoomChat | 已有roomId键、20房/每房200条限制，扩展迁移与错误反馈 | 不新建第二份room-history文件；现有history无权限检查，仅能作为本地历史读取，不能据此发送网络历史 |
| 私聊消息 | peer-dm.js | 原私聊、回执、离线队列保持独立；可提取纯文本/媒体元数据校验工具 | 不直接拿Dm作为群聊引擎；其队列、已读和会话键以好友fp为中心，群聊需逐收件人语义 |
| 外观 | main.js chat-look-* + peer-panel.js lookFor/applyLook | 扩展现有版本化配置与读取函数到rooms[roomId] | 不另做小房间专用皮肤系统；迁移不能覆盖原friends和上传背景引用 |
| 访客窗口与状态合并 | peer-hub.js + peer-snapshot.js | 继续共用覆盖层和快照差异工具 | 新房替换快照必须带generation；不能让旧房迟到快照覆盖新房 |
| 互动权限及紧急停止 | peer-prank.js / PrankRunner | 仍由本机主进程校验、记录频控和停止系统效果 | 不把房主身份当作恶作剧授权；不因换房清除按身份累计的冷却 |
| 图片/语音 | main.js image/voice处理、peer-voice.js及现有分片流程 | 复用内容验证、落盘、缩略图与播放 | 只增加所属会话及取消上下文，不复制编解码管线；共享资源不能在退出房间时一律删掉 |
| 测试 | peer-identity / peer-friends / peer-net-rejoin / peer-room-chat / peer-look-scope 等 | 复用假时钟、假传输、IPC mock并加入跨房场景 | 新准入测试不能把所有消息默认验证成功，尤其不能用UI mock代替主进程校验 |

新增模块只负责“当前缺少的职责”：RoomAdmission管理票据/席位/成员修订，RoomSession管理加入意图/取消/成功提交。两者调用既有身份与传输模块，不各自再维护好友、聊天、媒体、加密存储和重连器。

#### H2. 跨功能冲突：必须进入实施与验收清单

| 功能组合 | 当前代码证据/边界 | 小房间实施要求 |
|---|---|---|
| 阅读心跳 × 切房 | peer-panel.syncReading只传on；main转发也无roomId；peer-net收到后清当前未读 | 阅读命令带roomId及operation generation，旧A的on/off都不能更改B；窗口关闭也只能取消它所持的阅读租约 |
| 私聊阅读 × 房间阅读 | syncReading在“房间不阅读且未变化”时提前return，syncDmReading调用在后面 | 将两类阅读状态分别更新；测试未进房时私聊焦点变化、私聊后台收到消息。此处是静态潜在路径，应先复现再修复 |
| 未读徽标 × 离房 | peer-net.leave调用setUnread(0)并清chatLog | 将房间内存未读先交给按roomId索引，再销毁传输；总徽标不能把旧房未读与私聊未读重复累加；现有产品是否保留离房未读需固定语义 |
| panic × 邀请迟到 | main面板panic和全局快捷键直接leave，普通leave另有cancelPending | 统一stopRoom(reason)入口，三处都失效化加入意图/入出申请/预约；panic期间拒绝自动加入，好友普通私聊仍可接收；解除panic不自动消费旧同意回复 |
| 手动退出 × 开机/页面重载 | bootJoin另有invite/fired；普通leave未在该分支明确持久化“停止自动加入” | 建立唯一JoinIntent存储，由主动退出清除意图；开机、页面重载、online、resume只能读同一意图，不能各自恢复旧房 |
| 系统效果 × 切房 | PrankRunner可持有执行中的子进程；网络leave不是系统效果取消接口 | 停止旧房运行中的系统效果，恢复窗口/鼠标状态；普通切房不必触发30分钟panic；要新增或复用分级cancel接口，不能全局panic代替普通收尾 |
| 双人动画 × 成员切换 | 替身接触会隐藏本地桌宠，ghost是单独主进程动作 | 切房先取消旧协同和恢复本体，再发布新成员；旧场景finished回调也检查generation，避免恢复/隐藏新场景本体 |
| 好友删除/屏蔽 × 同房 | 删除好友只操作好友关系；房间成员是另一状态 | 删除好友不隐式踢房；屏蔽按现有权限拒绝互动，需踢房时走房主成员变更。三个动作的文案和结果分别定义 |
| 图片/语音 × 清历史/离房 | 房间和私聊共用媒体保存/读取资源 | 先取消引用会话的待传输任务；文件回收依据所有会话引用或现有保留策略，不能直接清空共享目录 |
| 上次房间 × 当前状态 | status缺roomId时会用activeRoomId回填最近房间 | 快照拆成activeRoomId与historyRoomId；前者仅活动会话使用，不能用“为了展示历史”的兼容回退决定网络动作 |
| 房主容量 × 本机设置 | peerMaxPeople目前是本机配置，member表按本机限制构建 | 房主capacity是权威上限，本机另设资源保护上限；超出本机能力应明确拒绝加入，不能悄悄丢掉部分成员 |
| 开机身份 × 房主恢复 | 房主依赖安装身份，身份服务可能尚未就绪 | 复用friends-boot/peer-ready式就绪机制；不在身份失败时生成新身份接管旧房。重装需明确新建房 |
| UI隐私 × 房间发现 | 好友presence和房间成员信息可独立发送 | presence不广播房间secret、完整邀请码或待审批名册；界面隐藏房号不等于消息不泄露 |

#### H3. 上轮计划中需要进一步收紧的三处

**候审通道与准入不能互相等待。** 从好友通道取得短期票据后，客人才连接业务房间。业务传输建立时只允许身份验证、准入提交与必要确认，不能要求先成为正式成员才能发准入提交。若库在握手前可做验证，可研究适配；不得直接假设线上最新API与本地vendor一致。陌生人的候审流程留后续，不在第一版偷用业务群聊广播申请。

**名册必须先于业务授权生效。** 房主确认入席后，新成员与原成员可能在不同时间收到revision。收到未知成员的业务消息先拒绝或短暂有界等待并请求最新签名名册，不能先显示内容再补验签。名册带roomId、epoch、revision、成员指纹、容量及房主签名；签名快照适用于重连同步，增量只是优化。旧revision永不回退。票据验证通过与全房已获悉新成员不是同一个时刻，发送状态应体现同步中。

**席位不能等同于连接数。** 首版同一安装指纹仅允许一个活动房间端点；新连接提交有效恢复凭据后原子替换旧peerId，不另占席，也不能仅凭相同fp就抢占。明确已提交席位、断线保留席位、未完成预约的计数规则，30秒恢复窗口以房主本地单调时间计时；跨机器票据时间仅作带容差的有效性检查。容量缩小不得隐式踢掉已有成员。

#### H4. 统一生命周期，避免重复清理与重连

所有入口（创建、粘贴邀请、好友同意回复、开机恢复、窗口重载、网络恢复、退出、panic）先进入RoomSession，再由它调用一次现有peer-net连接/退出。不要让RoomSession和peer-discovery各自独立按秒重建传输：前者负责用户意图、准入和取消，后者只负责同一次有效意图下的网络恢复。

统一上下文建议`{roomId, epoch, operationId, generation}`，在IPC请求、连接结果、异步媒体完成和访客快照中传递；主进程以自己记录的上下文校验，不信任渲染层自行声明的房主权限。传输内netGen用于识别旧socket回调，业务generation用于识别跨房或取消，两者职责不同，不合并成一个不断重置的sessionId。

销毁顺序：冻结旧房新操作 → 使旧generation失效 → 取消审批/预约/计时器 → 取消互动并恢复本体 → 保存该房视图状态 → 清理媒体待处理引用 → leave传输 → 清旧覆盖层。每步可重复调用；某一步抛错也必须完成后面的释放。不得在网络重连时走“永久离房”的清历史/清未读分支。

#### H5. 落地前的必测联动场景

1. A阅读心跳发出后切到B，迟到心跳不能清B未读；关闭旧面板的off也不影响新面板。
2. 仅开私聊、未进入任何房间，聚焦/失焦仍正确发已读；房间切换不能改变好友私聊的持久化开关。
3. 两个好友同时同意邀请，只允许当前operationId对应的目标切入；panic、退出、重启后旧回复均无效。
4. 双人动画中切房，本体必定恢复；旧动画结束回调不干扰新房动画。
5. 房间A图片写盘未完成就进入B，B不出现A照片，私聊引用的相同媒体文件不被清理。
6. 房主离线恢复、同身份双实例、预约与重连同时竞争最后席位：只出现一个权威成员结果。
7. 旧配置仅有room，迁移后A/B可独立设置背景；friends、上传图片和旧配置备份不丢。
8. 修改中继/TURN只复用已有好友配置重建逻辑，不再加第二个好友重连定时器。
9. 房间满员或目标协议不兼容时不改lastSuccessfulRoom；回到原房失败有明确状态而非假成功。
10. 房间之间切换不重置恶作剧冷却、紧急停止期限，也不提高本机授权等级。

### I. 开源方案对照（2026-11-12查阅）

- [Colyseus 房间访问](https://docs.colyseus.io/matchmaker/visibility)：可发现性、私有性和锁定是不同概念；借鉴语义，不照搬其中心服务器假设。
- [Colyseus 房间](https://docs.colyseus.io/room)：容量与seatReservationTimeout体现“先预留再连接”，适合解决当前并发最后一席问题。
- [Colyseus 重连](https://docs.colyseus.io/room/reconnection)：异常掉线保留席位，主动退出与恢复区分；本项目房主是协调者，无法宣称具有常驻服务器的可用性。
- [Trystero](https://github.com/dmotz/trystero)：password用于握手信息加密及同房发现，不能替代应用层房主审批。
- [Trystero 0.26.0](https://github.com/dmotz/trystero/releases/tag/0.26.0)：action线协议曾变化；必须检查实际vendor版本，不只比较桌宠业务版本。

本修订没有要求立即迁移到Colyseus或搭建服务器。若未来要求“房主离线仍能加入、全局一致成员与强制撤销”，再评估轻量权威协调服务，并独立说明运维与数据边界。

---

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
| `p` | `\|Δn\|>0.002` 或 `st/md/mv` 变，且距上次 ≥100ms；静止 3s keepalive | 10/s |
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
| `peer:mail` | 设置窗/聊天窗 → 主进程 | `(action, arg)`：`status` / `inbox` / `decide` / `send-request` / `card` / `import-card` / `prefs` / `rotate` / `retry` | 事件驱动，主进程白名单 |
| `peer:mail-data` | 主进程 → 覆盖层/聊天窗 | `{mail, inbox, requests, relays, pending}` | ≤2Hz latest-wins |
| `prank:event` | 主进程 → 设置窗 | `{fromNick, kind, level, result}` | 事件驱动 |
| `update:*` | 设置窗 ↔ 主进程 | 见上 | 事件驱动 |

**安全**：所有新 `ipcMain.on/handle` 都校验 `e.sender` 属于已知窗口集合。`peer:mail` 的 `action` 必须是上表枚举，**不接受任意事件对象、不暴露签名 RPC、不把 box 私钥或好友 secret 返回渲染层**。

**`peer:mail-data` 不下发明文正文**：发件箱只给 `{id, to, type, state, at, tries}`；正文由渲染层按需通过 `peer:mail(action='thread')` 拉取，且只在面板可见时拉。理由见 §20.13「UI 只接受安全快照」。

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

/* 文本信箱（§20 起）。以下是用户开关；box 密钥、generation、revision
   不进配置，放 peer-mailbox-v1.enc（§20.11）。 */
peerMailbox: true,        // 文本信箱总开关：关 = 只用 P2P，不连收件中继
peerDiscoverable: false,  // 发布公开绑定，允许别人用短 ID 找到我
peerAcceptRequests: true, // 收陌生人的好友申请（进收件箱，绝不自动通过）
peerKeepPendingText: false, // 退出后保留待投递正文；关 = 只内存排队，退出即丢
peerMailRelays: '',       // 收件中继，逗号分隔 wss；空则用对方 10050 / 内置默认
peerMailBootstrap: '',    // 目录 bootstrap 中继，逗号分隔 wss；空则用内置默认
peerShortId: '',          // 13 位短 ID（显示用，缓存；真源由 Ed 公钥重算）

/* 网络 */
peerRelayUrls: '',        // 自定义 nostr 中继
peerTurn: '',             // turn:user:pass@host

/* 更新 */
peerUpdateMode: 'auto',   // auto | notify | off
peerUpdateEvery: 60       // 分钟：15/60/180/1440/0
```

> **最容易踩的坑**：`settings:save` 是 `Object.assign({}, DEFAULT_CONFIG, cfg)`，而 `cfg` 由渲染层显式枚举。**任何一个键漏一个，用户一保存就被清回默认**。新增 §13 的 7 个邮箱键时，必须同步改 `peer-schema.js` 的 `FIELDS`、`renderer/settings.js` 的 `COLLECT`（或等价枚举）、`tests/peer-schema.test.js` 的键数断言。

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

## 18. 明确不做（0.28 已发布版本）

> 本节描述 **0.28.0 已经在线上跑的版本** 的边界，不是最终目标。
> 最终目标（离线投递、公开发现、统一私聊、换钥）见 §20 起；两节冲突时以 §20 起为准。
> 0.28 的「离线队列」只是 `peer-dm.js` 里的内存 `pending` Map：对方掉线后等心跳回来补发，
> 进程退出即丢，**不是**「对方关机也能收到」。第 2 行说的是后者，不是前者。

| 不做 | 原因 |
|---|---|
| 账号体系 / 云同步 | 与「无服务器」冲突；安装身份即账号，不做多端 |
| 离线消息（对方关机也能收到） | 0.28 没有带存储的中继；只有内存补发队列 |
| 语音 / 视频 | WebRTC 能做，但麦克风权限会吓到用户，与桌宠定位不符 |
| 公开房间广场 | 需要发现服务，等于中心 |
| 真正的双宠物理接触 | 两个窗口没有共享坐标系 |
| 远端桌宠可点击 | 全屏覆盖层关穿透会挡住整个桌面，没有 `mouseleave` 兜底 |
| macOS / Linux | 现有代码是 Windows 专属（`launch.vbs`、PowerShell） |
| manifest 数字签名 | 收益在"防 GitHub 账号被盗"，留作 M8 可选项 |

---

## 19. 当前状态与下一步

> 2026-11-13 更新。原标题是「建议的下一步」，内容停留在 M0.5 / M1 / M2——那是 0.17 时代的路线。项目现在 0.28.0，联机、好友、私聊、照片语音、双人动画、恶作剧、自动更新都已上线，M0.5–M2 早已完成。本节改为**现状盘点 + 后续入口**，历史路径不再赘述。

| 能力 | 0.28 现状 | 缺口 |
|---|---|---|
| 房间联机 | Trystero 0.26 + 公共 Nostr，mesh，4/8 人 | 准入协调层（见 §A） |
| 好友 | 同房相遇 → 申请 → 同意；独立好友通道；40 人上限 | 只能同房加；无备注/置顶/删除同步 |
| 私聊 | 文本/照片/语音、已读、撤回（2 分钟）、内存补发队列 | 无离线投递；无跨路径去重 |
| 群聊 | 单房间，聊天记录按房间加密存本机（20 间 × 200 条） | 无多群列表；无群历史同步 |
| 身份 | Ed25519 安装身份，safeStorage，私钥只在主进程 | 无可分享短 ID；无换钥 |
| 更新 | Ed25519 分离签名 + 增量清单 | 无 |

**下一步不是继续按 M 编号推进，而是执行 §22 的 S0–S9。** 顺序、文件、函数、验收都在 §22；会踩的坑在 §23。§20 是规范，§21 是换钥链的专项设计，两者先读，再动手。

---

## 20. 完整功能技术规范：稳定身份、好友发现、离线投递与统一私聊

> 2026-11-13重整。本节描述全部功能完成后的目标状态，不划发布版本、不省略离线私聊、名片推荐、密钥轮换、认证中继或元数据保护。业务协议中的v是线格式版本，不是产品排期。实现者自行决定分工和实施路径。以下设计尚未全部实现，不能把目标接口视为现成代码。
> 本节是有效规范，不属于前面的历史附录。与旧第20节相关的分期建议全部由本节替代；小房间仍适用前文准入约束，邮件不授予房间权限。

### 20.1 完成状态与技术边界

完整提供：稳定短ID、完整签名名片/链接/二维码、公开发现开关、离线好友申请/同意/拒绝/删除、名片推荐、好友离线文本私聊、接收与阅读回执、撤回、双路径去重、关系删除重建、信箱换钥、中继认证、元数据保护、异常恢复与完整诊断。

现有在线图片/语音、群聊、动作、小房间保持原有能力，不因新增文本信箱退化。离线图片/语音、群历史同步、多设备账号同步不是本节新增需求；这不是“下个版本再做”的排期。若其产品范围发生变化，必须另行定义附件存储/群密钥/设备授权，不能把它们混进文本邮箱当作已支持。

采用Ed25519安装身份作为已有好友关系根；新增secp256k1信箱身份用于Nostr。P2P与信箱是同一业务状态机的两种传输，不是两个聊天产品。公共中继提供尽力存储，客户端完整实现重试、回执与恢复也不能保证恶意或停止服务的中继不丢数据；UI必须如实显示未确认。

### 20.2 技术选型和运行位置

- 身份与业务签名：复用peer-identity.js的PeerIdentity、fingerprintOf、随机数和safeStorage封装；私钥只在主进程。
- Nostr：明确依赖并锁定 `nostr-tools` **2.26.0**（2026-11-13 落地，`package.json` 写确切版本，不用 `^`）。使用事件签名验证、NIP-44、NIP-59 和连接池能力。不依赖 Trystero 的传递依赖，不自行拼近似密码学算法。**已在 P0 冒烟里断言**：`nip44.encrypt/decrypt` 可往返、`nip59.wrapEvent/unwrapEvent` 可往返、`finalizeEvent` 产出的事件能通过 `verifyEvent`、CJS 可直接 `require`。**未验证**：`SimplePool` 在 Electron 主进程下用 `ws` 建连（S5 再做）。
- 连接：主进程使用现有ws并明确适配库的WebSocket实现；信箱连接池与Trystero信令生命周期分离。共享URL校验和诊断格式，不共享订阅、AUTH或重连定时器。
- 持久化：独立加密密钥文件、带恢复日志的业务事务和投递队列；继续使用Friends与Dm作为业务真源，不另建一份好友表或聊天历史。
- 构建：生成独立主进程信箱bundle，更新增量发布清单与整包清单，保留许可证。分别验证系统Node、实际Electron主进程和没有开发node_modules的完整包。ESM可加载性及包体积以构建结果为准。
- UI只接受安全快照和受限命令，不接触box私钥、好友secret、解密前的任意对象或任意URL签名能力。

技术可行：所需密码学、WebSocket和本地存储均有成熟实现；主要复杂度在多路径状态一致性、离线关系代数、扫描完整性和故障恢复，而非界面。以下逐一规定。

### 20.3 身份、地址与绑定

Identity以完整Ed25519指纹为主键；昵称和头像仅展示。shortId由 Ed 公钥的 SHA-256 前 60 bit 编码成 **12 位** Crockford base32，再追加 **1 位 Luhn mod 32 校验**，共 **13 位**；显示时按 4-4-4-1 分组（`ABCD-EFGH-JKLM-N`）。**`d` 标签、本地缓存键、名片文本一律使用 13 位无连字符大写形式**；查询前先做 Luhn 校验，再用前 12 位重算哈希。归一化规则固定为：转大写 → 去掉连字符和空格 → `I`/`L`→`1`、`O`→`0`。校验位只防输错，不防枚举。碰撞时按完整身份分组，要求核对完整指纹，不能按昵称选第一条。同一身份ID稳定，修改昵称不改ID。算法、归一化与测试向量见 §21.1（**不用 Damm：base 32 的 quasigroup 表没有公开标准，手写容易错且难测**）。

Binding字段：`{v, shortId, edPub, boxPub, boxGeneration, revision, issuedAt, expiresAt, revoked, relayHints, capabilities, prev, sigEd}`。`prev` 为 `null`（第一代）或 `{generation, boxPub, rotEventId, rotDigest}`，指向上一代轮换声明；`rotDigest` 是该声明规范串的 SHA-256（完整规则见 §21.2）。所有字段都进入带域前缀 `QC-BIND-1` 的固定结构签名；`prev` 按键名排序序列化，`null` 固定编码成 `null`（不是省略）。relayHints最多3个经过校验的wss地址；capabilities列出mail文本、回执、撤回及封装协议。

目录事件使用kind30078、d=13位shortId、应用标记；content是Binding。校验顺序固定为：外层事件签名 → `event.pubkey === boxPub` → `SHA-256(edPub)` 前 60 bit 重算等于 shortId 前 12 位 → `sigEd` → 字段类型与长度 → 有效期 → 链（§21.3）。**同一 shortId 下按 `(boxGeneration, revision)` 字典序取最大，不是只看 revision**；两个字段都相等但 `boxPub` 不同即视为冲突，进入 `conflict` 状态，要求用户核对完整指纹，不自动选一条。替换范围是kind+作者+d，不是全网shortId；换箱作者变化不能依赖replaceable事件自动淘汰旧箱，所以**不能只信"查到的那一条"**：必须同时向至少 2 个 bootstrap 查询并交叉比对，结果不一致就显示"查询不完整"，而不是挑最新。

目录发现使用独立配置的共同bootstrap中继，不自动回退到仅验证过信令的中继。短ID查询从bootstrap读取候选并验证；完整名片自带地址，不依赖目录。若bootstrap不可用，展示查询不可用并允许导入完整名片，不能把查无结果说成用户不存在。

名片包含完整Binding及签名，文本格式使用有长度上限的版本化base64url载荷；qc://add只承载该载荷，拒绝重复参数、未知协议及非法编码。二维码编码相同文本。接收中继地址也被签名。名片签名证明密钥持有者，不证明现实身份。

解析URL后，在每次连接及DNS解析后拒绝自动访问loopback、私网、链路本地、嵌入凭据及危险端口；不跟随跨地址重定向。用户主动配置的本地测试中继走单独显式设置，不能从陌生名片触发。

### 20.4 公开发现、撤销及密钥轮换

公开发现关闭：同一目录地址发布完整签名revoked=true声明、revision递增；本机停止刷新公开绑定。收件能力和已建立好友不受影响。NIP-09删除请求可辅助清理，但不承诺所有缓存抹除；新客户端第一次查询仅有旧记录时无法证明不存在更新，须展示新鲜度/冲突状态。

信箱轮换是一项可恢复操作。**每一代都留一条不可被覆盖的轮换声明（rot 事件），binding 里带 `prev` 指向上一条声明**，这样"离线很久的好友"也能验证"这一步是真的换钥，不是别人塞进来的新箱子"：

1. 生成新 box 密钥，先加密落盘为 `prepared`；保持旧私钥可用。
2. 构造轮换声明 `Rot = {v, edFp, shortId, oldBox, newBox, oldGeneration, newGeneration, bindingRevision, effectiveAt, oldReceiveUntil, relayHints, prevRotId, prevRotDigest, recovery, sigEd, sigOld, sigNew}`。`sigEd` 是 Ed 身份对 `QC-ROT-1` 规范串的签名；`sigOld`/`sigNew` 分别是旧、新 box 对同一规范串的 schnorr 签名（证明两边都持有私钥，防止只有一边被攻破就伪造轮换）。`recovery` 恒为 `false`，只有 §21.6 的降级恢复才允许 `true`，且那时 `sigOld` 必须为 `null`。
3. 先把 `Rot` 写入本地恢复日志并 flush，再发布成 **kind 1040 普通事件**（不是 replaceable）：`tags: [["d", shortId], ["g", String(newGeneration)], ["t","qc-rot-v1"]]`，`content` 是 `Rot` 的 base64url JSON。普通事件不会被同 `d` 的新事件覆盖，每一代都能查到。
4. 发布新 Binding：`boxGeneration = newGeneration`，`revision = bindingRevision`，`prev = {generation: oldGeneration, boxPub: oldBox, rotEventId, rotDigest}`。`rotEventId` 是上一步事件的 id，`rotDigest = SHA-256("QC-ROT-1" || canonicalRot)`。
5. 更新收件中继声明（kind 10050）与名片缓存；经原好友通道或旧信箱向每位好友投递 `key-update`（载荷里带完整 `Rot` 链尾，不是只带新公钥），并逐个记录 `key-ack`。
6. 新发邮件使用新箱；至少保留"最大业务TTL 7 天 + 外层时间偏移 2 天 + 时钟容差 10 分钟"的旧箱接收与 AUTH 窗口。**离线超过窗口的好友**：重新查目录拿到新 Binding 后，必须先按 §21.3 验证 `prev` 链；链能连到本地记录的旧 binding 就自动接受，连不上就进入 `unverified-rotation`，要求用户核对完整指纹后才能发消息。**不能直接拿新 binding 就发**，也不能声称旧密文能被新钥匙解密。
7. 旧箱冻结发新业务，但仍处理旧投递及必要回执；过渡结束只停止其网络订阅，删除旧私钥是独立明确操作。保留轮换链与已见 `(boxGeneration, revision)`。
8. 任一步失败：按 §20.11 的恢复日志从 `operationId` 续跑；已发布的事件不撤回（撤不掉），但新 binding 不发布，旧箱继续收。**不允许"新箱已发布、旧箱已停订阅、链却没写完"三者同时发生**——顺序必须是「先写链 → 再发 binding → 最后停旧箱」。

轮换重投保持businessId，使用新recipientBox和新密文事件；原业务有效期不延长，跨箱仍按业务ID去重。旧箱丢失时用Ed身份签发恢复绑定并标注“旧钥匙无法证明/历史邮件不可恢复”，已认识身份的好友可校验Ed签名；未知接收者需完整指纹核对。不能伪装为正常双钥证明轮换。

### 20.5 密码学、封装与大小

NIP-44 v2 一律走库，不自拼。为避免"两个人都说按 NIP-44 实现、结果互相解不开"，下面 7 条是**必须逐条断言**的不变量（与库内部实现无关，只看输入输出）：

1. `shared_x = ECDH(priv_a, xonly_b)` 取 32 字节 x 坐标；`xonly` 是 32 字节，送入 `getSharedSecret` 前要补 `0x02` 前缀（偶数 y）。
2. `conv_key = HKDF-Extract(salt = UTF8("nip44-v2"), ikm = shared_x)`，输出 32 字节。
3. `nonce` 是 32 字节随机，**每次加密都新生成**，绝不复用；payload 第 1 字节是版本 `0x02`。
4. `keys = HKDF-Expand(conv_key, nonce || 0x01, 76)`；切分为 `chacha_key = keys[0..32]`、`chacha_nonce = keys[32..44]`、`hmac_key = keys[44..76]`。**不是** ChaCha20-Poly1305，**不是**空 salt 的 `hkdfSync`，**不是**把 nonce 直接当 ChaCha 的 nonce。
5. 明文先做 NIP-44 的填充（2 字节大端长度 + 内容 + `0x00` 填充），填充后长度必须是规范允许的桶；填充前的长度必须 ≤ 65535。
6. `ciphertext = ChaCha20(chacha_key, chacha_nonce, padded_plaintext)`；`mac = HMAC-SHA256(hmac_key, nonce || ciphertext)`；`payload = base64(0x02 || nonce || ciphertext || mac)`。
7. 解密必须**先验 MAC 再解密**，且对 payload 长度、base64 合法性、版本字节做前置检查；任何一步失败返回统一错误，不区分"MAC 错"和"填充错"（避免 padding oracle）。

必须跑 NIP-44 官方测试向量（含 `valid` / `invalid` 两组），并在 `tests/peer-mail-crypto.test.js` 里锁死：同一明文两次加密结果不同（nonce 随机）、篡改 1 字节必失败、错误私钥必失败、空串与 65535 边界。

完整目标使用NIP-59 gift wrap：
- 业务载荷放入应用rumor，rumor无Nostr签名，但content含Ed业务签名；应用kind在实现前核对登记，不冒充标准kind14完整互通。
- rumor经NIP-44加密放入kind13 seal，由当前box签名；seal tags为空，rumor作者必须与seal作者一致。
- seal再次加密进kind1059 gift wrap，用每个收件人每条事件的随机临时密钥签名，外层只保留必要收件p标签。不使用不持久化的21059作离线信箱。
- seal/wrap时间按NIP-59建议做过去两天内随机化，真实业务时间在内层签名载荷。外层时间不得用来判业务过期或聊天排序。
- 接收先做字节预算和外层签名验证，再解封装、验证seal与作者一致性，最后校验Ed身份绑定、业务签名和权限。

gift wrap隐藏公开事件中的真实发件box，但中继通过AUTH、连接IP和时序仍可关联。Ed业务签名也使接收者可证明签名来源，不能宣传完全可否认。NIP-44不提供前向保密，换钥不能追回已泄露私钥保护的历史密文。

预算：业务正文≤1200个Unicode字符，同时整个内层JSON≤8KiB；含签名和两层封装的最终事件≤32KiB。发送前以UTF-8和实际库输出验证，超限不截断已签数据，明确提示缩短；目标中继不接受该预算时显示具体限制。解密前限制外层、标签数量、嵌套深度与base64长度，解密后再核验内层上限。不要继续套用单层8KB预算。

### 20.6 统一业务信封和协议表

MailEnvelope：`{v,type,from,fromPub,to,senderBox,recipientBox,boxGeneration,relationshipId,id,at,exp,data,sig}`。

**`data` 在磁盘和 IPC 里是对象，签名时是定长数组**。签名串由 `canonicalMail(env)` 生成，规则固定：

```
canonicalMail = JSON.stringify([
  "QC-MAIL-1", v, type, from, fromPub, to,
  senderBox, recipientBox, boxGeneration,
  relationshipId, id, at, exp,
  dataTuple(type, data)
])
```

`dataTuple(type, data)` 按 §20.6.1 的字段表顺序取值，缺失字段一律填 `null`，**禁止 `undefined`**（`JSON.stringify` 会把数组里的 `undefined` 变成 `null`，看似等价，但对象里会直接丢键，两种写法产生两个签名）。数组长度必须等于字段表长度，多一个少一个都判非法。整数必须安全且有限（`Number.isSafeInteger`），文本统一 UTF-8 且先做 NFC 归一化，拒绝额外授权字段。覆盖 `v`、`exp` 及 box 绑定，不原样使用不签这些字段的旧 `Friends.canonical`。

**为什么不用对象直接签名**：`JSON.stringify` 的键顺序依赖插入顺序，同一份数据在两端可能序列化出不同字符串。字段表是唯一权威，新增字段必须同时改表、改测试向量、升 `v`。

#### 20.6.1 每类型 data 字段表（签名顺序，不可重排）

| type | dataTuple 顺序 |
|---|---|
| offer | `requestId, proposedRelationId, secret, nick, binding, comment` |
| accept | `requestId, selectedOfferId, relationId, secretCommitment` |
| decline | `requestId, relationId, reasonCode` |
| cancel | `requestId, relationId` |
| remove | `relationId, reasonCode` |
| recommend | `card, comment` |
| dm | `msgId, senderEpoch, seq, text, emoji` |
| received | `refs` |
| read | `refs` |
| recall | `targetId, originalSenderEpoch` |
| key-update | `rotation` |
| key-ack | `rotationId, result` |

`refs` 里每一项也是定长数组：`[type, id, relationId, result]`，`result ∈ {"durable","session","rejected:expired","rejected:quota","rejected:unknown-relation"}`。`refs` 最多 20 项，按 `(type, id)` 字典序排序后签名，避免"同一批回执换个顺序就变成另一条消息"。

| type | 必要data | 权限与幂等 |
|---|---|---|
| offer | requestId, proposedRelationId, secret, nick, binding | 有效自签身份，可进入有界待审批，不等于好友 |
| accept | requestId, selectedOfferId, relationId, secretCommitment | 匹配持久化outgoing及规范申请，不能凭未知accept建关系 |
| decline / cancel | 见 §20.6.1（两者不同：decline 多 `reasonCode`，cancel 没有） | 只结束该轮申请，不影响已建立的新关系 |
| remove | relationId, reasonCode | 仅作用于同代关系；留墓碑 |
| recommend | 完整签名名片、comment | 推荐者必须是当前好友，名片另验签，不自动加好友 |
| dm | msgId, senderEpoch, seq, text, emoji | 当前双方关系代数匹配，复用Dm入库与未读 |
| received | `refs`（定长数组，见 §20.6.1） | 匹配本地发送记录，只确认持久接收或明确会话内接收；`result` 枚举见 §20.6.1 |
| read | `refs`（同一形状） | 实际阅读且用户允许，不能由拉取推断 |
| recall | targetId, originalSenderEpoch | 仅原作者及当前关系可撤回，先到也记录墓碑 |
| key-update / key-ack | 见 §20.6.1（key-update 带完整 `Rot`；key-ack 带 `rotationId` + `result`） | Ed身份连续性验证，不修改好友secret |

申请TTL7天；dm TTL7天；拒绝、删除、撤回的投递TTL亦7天，但已消费/删除/撤回墓碑至少覆盖所有可能有效旧消息并保留关系代数。`0<exp-at<=类型上限`，短时钟容差，不额外宽限一天。回执不触发回执，避免确认循环。一次refs最多20项并受字节上限约束。

### 20.7 好友完整状态机

业务状态：none → outgoing/incoming → accepted → removed；pending有expired/declined/cancelled结果。inbox请求不直接放入Friends.rows，避免现有channels()给所有待审批陌生人建立连接；只有被用户发起的连接协商或已接受关系才进入受控通道集合。

发送offer先持久化requestId、relationId、secret和待发送事件，再发布。接收验证后写inbox，用户同意时以恢复事务提交好友行、消费标记、accept outbox；对方收到accept校验完整匹配后提交同一关系。

同时互加：只在同一对身份尚未建立的、均有效的outgoing/incoming请求集合里按发起者完整fp字典序选择规范offer；相同发起者多次申请再按稳定requestId排序。accept引用规范offer的id（字段名 `selectedOfferId`）；`secretCommitment = SHA-256("QC-SECRET-1" || UTF8(secret))`，接收者用本地持久化的secret重算并比对。域前缀是必须的：没有它，同一个哈希可以被挪到别的协议里当"证明"，也可以被彩虹表反推弱secret。两端同时发起可视为互相同意，但必须保留两条用户发起证据，不以陌生offer自动同意。已accepted关系拒绝历史offer换钥，不清私聊未读。

`offer.data.binding` 是**完整 Binding 对象**（含 `sigEd`、`prev`），不是摘要：接收者要用它核对 shortId、boxPub 和链，摘要不够。大小约 800 字节，在 8KiB 内层预算里占十分之一，可接受；如果未来字段膨胀，先压缩 `relayHints`，不要把 binding 换成摘要。

请求先被cancel/decline：墓碑优先于迟到offer；accept和取消竞态以本机是否仍存在有效加入意图及确定请求状态处理，必要时发送remove结束已提交的同代关系，不能复活。所有控制结果可重投，幂等返回既有结果。

删除：先落removed墓碑和remove outbox，再关活动通道；旧关系消息拒绝且不触发通知。重新添加产生新relationId，旧remove/accept不作用于新关系。连续失败只显示联系失败，不推断对方删好友。

好友上限复用40人；同意时再次检查并原子占用，避免并发超限。incoming仅计入收件箱预算。推荐复用名片解析器，第三方不能代签被推荐者的box绑定。

### 20.8 文本私聊、双路径、回执与撤回

Dm仍是消息、未读、阅读状态和本地历史的唯一真源。新增传输路由器处理P2P与mail，禁止两个模块分别生成消息或重复notify。

发送先生成一个msgId，分配并持久化senderEpoch/seq，创建业务记录与投递任务。在线优先P2P；离线或应用确认超时可使用mail补投，补投同一msgId、relationshipId及内容。不要因P2P send返回true就停投；统一收到应用级received才停止两路业务重试。旧线上dma映射为接收确认，但不能伪造新信箱的关系代数。

接收唯一键为relationId+senderFp+msgId。记录先可靠提交再确认；若关闭聊天持久化，则在内存显示正文，另存最小加密投递/消费元数据，回执标明session-received而非durable。该元数据的保存需在“不保存正文”设置说明中明确；若用户要求零持久化，则重启后去重/离线恢复不作保证，UI显示会话内送达。

未确认离线发送需要保存正文到加密outbox，不能暗中违反“不保存记录”开关：提供独立“保留待投递文本”设置，关闭后发送仅内存排队并明确退出将丢失。收到对端确认后及时清待发密文/正文，仅保留必要状态。

顺序：同一发送者按senderEpoch/seq展示并以id稳定打破平局；seq在事务中递增，重启继续，损坏则生成新epoch。不同发送者不存在天然全局顺序，以业务时间及稳定键展示。2秒等待仅改善乱序展示，不能丢弃缺号后的消息。

状态严格区分queued、relay-accepted、peer-received、read、expired/failed；已读复用peerHideReceipts和实际焦点阅读逻辑，状态单调升级，迟到relay-accepted不能覆盖read。read先于received时可合并提升，不能重复清未读。

撤回使用同一targetId，沿任一路投递；先撤回后正文则正文不展示，留下撤回标记；本地删除不发送撤回且留下本地隐藏索引，重投不得复活。**窗口沿用现有 2 分钟**（`peer-dm.js` 的 recall 判定），以签名原消息的内层 `at` 和当前策略验证，不靠外层随机时间；慢时钟容差 10 分钟只用于"时钟明显不准"的告警，不延长撤回窗口。关闭持久化也要应用撤回到已保存旧历史；撤回不能保证接收者未复制或中继已物理删除。

### 20.9 中继发现、认证与路由

收件地址通过签名 Binding 的 `relayHints` 及 box 签名的 kind 10050 收件中继列表发布。**优先级固定为：kind 10050（作者必须等于 `binding.boxPub`）> `binding.relayHints` > 内置默认收件中继**。两处都有时取并集去重，10050 的排前面；并集超过 3 个只取前 3 个，其余记入诊断。10050 拉取失败或验签失败不阻塞，退回 relayHints；两者都为空就显示"对方未配置收件中继"，**不猜、不静默改用公共中继**。读取与发布都使用收件人认可的中继，不能把私信发到自己的信令中继。列表变化由 binding `revision` / 轮换声明通知好友；目录入口与收件入口分别配置。

**URL 校验对所有来源生效**（binding、10050、名片、用户手填）：`wss` 协议、无嵌入凭据、端口在白名单、解析后拒绝 loopback / 私网 / 链路本地 / 组播地址。DNS 重绑定防护：解析一次拿 IP，**连接时用解析结果建连并校验对端证书的 hostname**，不重新解析；每次新建连接都重做一遍，不缓存超过 5 分钟。用户主动配置的本地测试中继走单独的显式开关，不能被陌生名片触发。

NIP-42 AUTH完整支持：每条WebSocket连接保存当前challenge；收到auth-required时用该箱签kind22242，包含精确relay URL、challenge和当前时间，经AUTH消息发送，不当普通EVENT发布。OK成功后重试受阻REQ/EVENT；challenge变更、断线或箱轮换使旧认证失效。restricted或付费要求明确报错，不无限认证。主进程只签协议限定事件，不能暴露任意签名RPC。

每中继连接状态为disconnected/connecting/authenticating/ready/backoff；超时、失败和指数full-jitter退避由一个调度器管理。online/resume只唤醒调度，不再增加一套定时器。收到OK接受不删除outbox；应用确认才结束业务投递，终止也要保留可见状态。重复发布同一事件，无须重新生成时间或密文。

### 20.10 订阅、补扫与不完整检测

订阅1059及收件p，过滤不构成授权。校验收件人、外层签名和解密预算再处理。不要按随机外层时间判定业务有效期。

启动订阅实时流，同时扫描业务TTL7天加最大封装回溯2天及容差的窗口；每个中继保存已完成扫描区间及同秒seen。实时先到事件不使历史扫描跳过缺口。EOSE只代表本轮返回结束，不证明中继拥有全部事件。

每批limit200，饱和区间递归缩小并重叠查询；同一秒仍饱和时检测并标注“不完整”，尝试其他中继及支持的同步能力，不能until减1跳过剩余。周期全有效窗口补扫处理延迟数小时发布的事件。中继没有可靠分页或已删除事件时无法从客户端恢复，UI保留同步缺口而非宣告全量完成。

下载、解封装、提交三个队列均限并发和总字节；外层eventId缓存只是优化，最终业务幂等索引在有效期内不能因2000条缓存淘汰而失效。扫描游标只在相关批次可靠处理后推进，崩溃重扫安全。

### 20.11 持久化事务与恢复

密钥文件独立于高频mail队列，使用safeStorage加密，绑定安装ownerFp；不可用时暂停而非明文降级，不把解密失败当作空文件。原件备份，禁止自动换钥覆盖。

MailboxStore保存inbox、outbox、请求消费记录、关系墓碑、轮换确认、扫描区间；Friends/Dm保存既有业务。跨文件操作使用恢复日志：写入含operationId和预期revision的加密意图并可靠flush → 幂等写目标业务文件 → 写投递任务/消费状态 → 标记完成。每步原子替换，启动依operationId补全；Windows rename/文件占用失败保留旧文件并反馈。并发写只经单个主进程串行队列，同userData第二实例不能写。

同意、删除、发送、收到消息、应用回执等关键转换不使用1秒延迟合并；诊断和非关键扫描进度可合并。磁盘失败不得先发成功回执或显示持久完成。

outbox最多100项、inbox最多50个待处理申请，并另设字节总预算；满时明确拒绝新任务，不丢最旧未确认消息。过期消息移入可见失败状态，清敏感正文按保留策略执行。历史MAX_MSGS裁剪不删除有效期内幂等墓碑。

### 20.12 开关、隐私和资源隔离

peerMailbox控制网络收发；peerDiscoverable控制目录发布；peerAcceptRequests控制陌生申请；peerKeepPendingText控制退出后继续离线发送；peerHideReceipts继续控制已读。仅打开“名片”不发布公开事件。开关是用户选择，不是功能分期。

关闭mail：作废当前 `mailSession`（8 字节随机，**进程内运行时代号，不持久化**，和 `boxGeneration` 无关），停订阅/连接/重试；所有异步回调在发起时捕获 session，回调执行时不匹配就直接丢弃——旧回调不得更新状态或弹通知；保留钥匙与队列供明确恢复。关闭发现发布撤销但不关闭好友信箱。关闭陌生申请不丢已接受好友消息。

**开关依赖矩阵**（必须按此实现，不允许出现"开关看着开了但实际不工作"）：

| 操作 | 需要同时满足 | 不满足时的行为 |
|---|---|---|
| 连接收件中继 | `peerMailbox` | 完全不连，`status` 显示 `off` |
| 发布公开 binding | `peerMailbox` + `peerDiscoverable` | 不发布；关闭 discoverable 时改为发布 `revoked=true` 并停刷新 |
| 发放短 ID / 二维码 | 恒可读（由 Ed 公钥算出） | — |
| 收陌生 offer | `peerMailbox` + `peerAcceptRequests` | 丢弃并计数，不回 decline（避免给垃圾来源任何反馈） |
| 收好友 accept/remove/key-update/dm | `peerMailbox` | 仍然接收已接受关系的控制消息（好友关系不受陌生申请开关影响） |
| 持久化待投递正文 | `peerKeepPendingText` | 只内存排队，退出即丢；**发送时就要提示**，不能等退出才说 |
| 显示已读 | `peerHideReceipts=false` | 只影响显示，不影响状态机；关掉也要照常回 `received` |
| 轮换 | `peerMailbox` | 不轮换；已排队的 `prepared` 保留，下次开启继续 |

**副作用边界**：关闭 `peerDiscoverable` 不删除本地 `peerShortId` 缓存，也不影响已建立好友的短 ID 显示；只是停止对外发布。关闭 `peerMailbox` 不撤销 binding（撤销需要联网），只在本地标记"待撤销"，下次开启时补发。

按全局字节/CPU/并发、陌生来源与已知关系分别限流；新公钥可无限生成，不能只靠每公钥3次/小时。为已有好友回执和关系控制预留预算。陌生事件不自动弹窗，不改在线状态，不触发语音/动画/房间加入。

日志只记短错误标识、计数和时延，不记正文、密钥、完整名片或邀请码；完整事件ID可与公开中继关联，默认截短。外层随机时间不能用于用户最后在线显示。

### 20.13 接口和复用责任

| 模块 | 完成后的职责 | 复用与改动 |
|---|---|---|
| peer-identity | 安装身份与Ed签名 | 不改已有身份算法；新增规范化mail/binding/rotation编码工具 |
| peer-mail-crypto | Nostr/NIP封装与验证 | 封装锁定库，纯函数测试；不存好友、不执行UI |
| peer-mail-transport | 中继连接、AUTH、投递、扫描 | 使用ws；独立于friend-net的P2P连接 |
| peer-mailbox | 可靠队列、恢复日志、消费/轮换索引 | 不复制Friends/Dm正文历史 |
| peer-shortid/card | ID/名片/二维码解析 | 同一个解析器用于粘贴、深链、推荐 |
| peer-friends | 唯一关系状态机 | 抽出verified业务入口，在线60秒校验保留，mail另验TTL后进入共用转换 |
| peer-dm | 唯一消息与未读/回执/撤回状态机 | 注入传输路由器，新增关系代数与跨路径幂等，不直接伪造旧receive入参 |
| main/preload | 权限、启动、单实例、有限RPC | mail-status/send-request/decide/card/import/preferences；绑定可信窗口，不提供任意事件发布/签名 |
| peer-panel | 状态展示与用户决定 | 不重复运行连接池，不把relay-accepted写成read |

深链在app就绪前排入有限待处理队列，主进程单实例转交后仅展示预览；路径移动注册失败时使用可复制名片文本，不让“协议注册成功”成为好友功能唯一入口。

### 20.14 与现有功能的冲突及处理

1. **房间与好友**：mail好友确认不等于房主准入。60秒房间申请不可包装成7天邮件后自动执行。离线收到房间邀请只展示提示，用户操作时重新申请当前epoch准入。
2. **在线状态**：旧Friends.receive会刷新lastSeen，mail适配不得经过该副作用；只更新lastMailAt，在线仍由实时通道证明。
3. **通道创建**：旧Friends.channels遍历关系行；未审批mail申请单独收件箱，不能先建行再等待用户同意。
4. **私聊未读**：房间切换、secret/box轮换、网络恢复均不清Dm未读；只有阅读动作清理。重复跨路径到达不二次notify。
5. **读取开关**：不保存正文与离线队列持久化分开告知；用户零持久化时保留会话内语义，不暗写正文。
6. **删除重加**：relationId区分关系，旧缓存不能把删除/回执作用于新关系；名单与聊天历史删除分别操作。
7. **密钥轮换**：box换钥不更改Ed身份、现有好友secret、房间邀请码或媒体id；各自代数独立。
8. **撤回/本地删除**：统一Dm处理，保留先到墓碑；旧在线客户端不支持的动作明确显示能力限制，不能假装远端已撤回。
9. **panic**：停止房间互动/自动加入仍由RoomSession处理；mail不得解除panic或因迟到控制回复自动进房，普通私聊可以按用户选择继续。
10. **发布与降级**：新协议先按能力判断，不以好友在线推断支持信箱；老客户端保留P2P。备份旧配置，新字段不能被旧程序反向覆盖；回滚前暂停mail队列并保留钥匙。
11. **媒体**：现有在线媒体不经过文本mail，不因对方离线把base64塞进信箱；离线照片/语音仍按现有明确失败/排队规则展示。
12. **共享设置**：中继、限流、签名、身份等复用工具不等于共享状态；网络修复不能把room、friend、mail三条通道一起无限重建。

### 20.15 完整验收与技术依赖

以下是验证集合，不是版本分期：
- 密码学：NIP-44/事件/NIP-59向量、身份与box错绑、签名字段篡改、作者不一致、超预算密文。
- 发现：共同目录不可达、碰撞、同身份多中继重复、撤销旧缓存、名单更新、完整名片无目录导入、恶意内网地址。
- AUTH：challenge轮换、重连、auth-required重试、restricted退出、错误relay签名、旧钥过渡订阅。
- 关系：双方并发申请、cancel/accept乱序、删除重加旧remove、好友上限并发、accepted后旧offer、推荐伪造。
- 私聊：P2P和mail竞速、同ID重投、先read后received、先recall后正文、关闭持久化、历史裁剪后重放、seq崩溃恢复。
- 存储：事务每一步断电、磁盘满、safeStorage暂不可用、单实例冲突、损坏钥匙保留、队列满和轮换中断。
- 扫描：同秒超过200封、迟到数小时发布、外层倒拨两天、未来时间投毒、EOSE截断、不重叠中继。
- 集成：离房不阻断私聊、panic不被旧回复解除、mail不增加在线人数、不串房未读、打包后依赖完整。

自动测试使用本地ws假中继和可控时钟；公共中继实测另验证目标服务是否接受、保存、AUTH和离线取回。技术依赖是“规范化签名→验证入口；可靠提交→可靠回执；统一业务ID→跨路去重；关系代数→删除重加”，不要求按某发布版本裁减需求。

### 20.16 可行性结论与不可伪造的保证

完整文本信箱、名片发现、关系状态机、双路径私聊及轮换均可由现有Electron主进程加成熟库实现。短ID需要共同发现入口；公共中继存储没有绝对保证；物理删除、隐藏IP、已泄露密文追回、跨设备账号恢复不能由NIP-44或gift wrap自动提供。产品完成意味着每种失败有可观测状态、可恢复路径及测试，不意味着把网络不可用显示为成功。

如产品要求自有保留期SLA，可部署兼容NIP-01/42的受控持久化中继：认证、每收件人配额、索引`(kind,p,created_at,id)`、持久写成功后OK、备份与恢复、监控、删除策略及容量告警；客户端仍保留独立中继配置和端到端验证。此部署不能替客户端完成业务已读，也不能从公共中继撤回所有副本。这是保证等级的技术选择，不是将完整功能留到以后。

### 20.17 一手规范

- [NIP-01](https://github.com/nostr-protocol/nips/blob/master/01.md)：事件及中继消息格式。
- [NIP-44](https://github.com/nostr-protocol/nips/blob/master/44.md)：加密与已知保密边界。
- [NIP-59](https://github.com/nostr-protocol/nips/blob/master/59.md)：rumor/seal/gift wrap分层。
- [NIP-17](https://github.com/nostr-protocol/nips/blob/master/17.md)：收件中继发现及私信封装参考；本应用自定义控制协议不宣称任意Nostr客户端能识别。
- [NIP-42](https://github.com/nostr-protocol/nips/blob/master/42.md)：中继连接认证。
- [NIP-09](https://github.com/nostr-protocol/nips/blob/master/09.md)：删除请求的能力边界。

---

## 21. 换钥链与短 ID：可验证的完整设计

> §20 定了"要能验证轮换"，但没定"怎么验"。这一节把机制写到可以直接编码：
> 短 ID 的校验算法、rot 事件的规范串、`prev` 链的验证伪代码、信任状态机、存储与清理、以及每一环的攻击面。
> **核心决定：选完整方案 A+，不选"只记录最高代数"的简化版。**
> 理由：换钥是唯一一个"做错了会让攻击者永久接管身份"的环节，省掉的每一分复杂度都会变成一个不可检测的接管路径。

### 21.1 短 ID：60 bit + Luhn mod 32

#### 21.1.1 为什么不用 Damm

Damm 在 base 10 有现成表；扩到 base 32 需要构造一个 32 阶弱全反对称 quasigroup，表本身没有公开标准，手写极易错，而错误的表现是"某些输入永远校验不过"或"某些换位检不出"——两者都很难在测试里发现。

**改用 Luhn mod N（N=32）**：有公开标准（ISO/IEC 7812 的通用形式），表由公式生成，不需要硬编码；能检出 100% 的单字符错误和绝大多数相邻换位。**已知的唯一换位盲区是 `0` 与 `Z` 互换**（两者相差 31，恰好等于 N−1），这在 12 位随机数据里可以忽略，但测试里要显式写一条，避免以后有人以为"所有换位都能检出"。

#### 21.1.2 生成

```
ALPHABET = "0123456789ABCDEFGHJKMNPQRSTVWXYZ"   // Crockford，去掉 I L O U
data12   = base32(sha256(edPub)[0..59])          // 60 bit，大端，每 5 bit 一位
check    = luhnMod32(data12)
shortId  = data12 + ALPHABET[check]               // 13 位
display  = "ABCD-EFGH-JKLM-N"                     // 4-4-4-1
```

`luhnMod32`：

```
sum = 0
for (i = data12.length - 1, dbl = true; i >= 0; i--, dbl = !dbl) {
  v = ALPHABET.indexOf(data12[i])
  if (dbl) { v *= 2; if (v >= 32) v -= 31 }
  sum += v
}
check = (32 - (sum % 32)) % 32
```

注意 `dbl` 的第一位是**校验位左边那一位**（从右往左数第 1 个数据位），不是最左。**校验位自身不参与计算。**

#### 21.1.3 归一化与校验

```
normalize(s):
  s = s.trim().toUpperCase()
  s = s.replace(/[\s-]/g, "")
  s = s.replace(/I|L/g, "1").replace(/O/g, "0")
  return s

validate(s):
  s = normalize(s)
  if (s.length !== 13) return { ok:false, reason:"length" }
  if (!/^[0-9A-HJ-NP-TV-Z]{13}$/.test(s)) return { ok:false, reason:"alphabet" }
  if (ALPHABET[luhnMod32(s.slice(0,12))] !== s[12]) return { ok:false, reason:"check" }
  return { ok:true, data:s.slice(0,12), shortId:s }
```

**固定测试向量**（写进 `tests/peer-shortid.test.js`；下表已用脚本实算，改动算法必须重跑并更新这里）：

| sha256 前 60 bit（15 hex） | data12 | shortId |
|---|---|---|
| `000000000000000` | `000000000000` | `0000000000000` |
| `FFFFFFFFFFFFFFF` | `ZZZZZZZZZZZZ` | `ZZZZZZZZZZZZC` |
| `123456789ABCDEF` | `28T5CY4TQKFF` | `28T5CY4TQKFFX` |
| `DEADBEEFCAFEBAB` | `VTPVXVYAZTXB` | `VTPVXVYAZTXBP` |

> 第 2 行的校验位是 `C` 不是 `0`——`ZZZZ…` 的加权和是 372，`372 mod 32 = 20`，`(32-20) mod 32 = 12 = C`。这张表的作用就是抓"把首位当加倍位"这类错误：如果实现从最左开始加倍，第 2 行会算出别的值。

**实现注意**：`sha256` 的输入是 `edPub` 的 **32 字节原始值**（base64url 解码后），不是 base64url 字符串；60 bit 从第 0 字节最高位开始取，等价于取十六进制前 15 个字符。这两点在测试里各写一条断言，否则会出现"同一公钥、两个 ID"。

#### 21.1.4 边界

- **碰撞**：同一 shortId 下出现两个不同 `edPub` 且都能通过 `sigEd` 校验 → `conflict`。UI 必须显示两个候选的完整指纹前 8 位 + 昵称 + 头像，让用户选；**不能按 revision 或时间戳自动选**。
- **枚举**：60 bit 空间 + 公开目录 = 可被扫。这是短 ID 的固有代价，不是 bug。文档和 UI 都不宣传"别人找不到你"；不想被扫就关闭 `peerDiscoverable`，只用名片链接。
- **改名**：shortId 由 Ed 公钥决定，改昵称/头像不变。
- **重装**：Ed 身份重新生成 → shortId 变。**这是产品事实，UI 要在"我的名片"里写明"重装后 ID 会变，好友需要重新添加"**，不能让用户以为是 bug。

### 21.2 Rot 事件：规范串与双签

#### 21.2.1 结构

```json
{
  "v": 1,
  "edFp": "<Ed25519 指纹，22 位 base64url>",
  "edPub": "<Ed25519 公钥 base64url，32 字节>",
  "shortId": "<13 位>",
  "oldBox": "<32 字节 x-only hex>",
  "newBox": "<32 字节 x-only hex>",
  "oldGeneration": 3,
  "newGeneration": 4,
  "bindingRevision": 7,
  "effectiveAt": 1763000000000,
  "oldReceiveUntil": 1764217600000,
  "relayHints": ["wss://..."],
  "prevRotId": "<上一代 rot 事件 id，第一次轮换为 null>",
  "prevRotDigest": "<上一代 rot 规范串的 sha256 hex，第一次轮换为 null>",
  "recovery": false,
  "sigEd": "<Ed25519，base64url>",
  "sigOld": "<schnorr hex，旧 box 签；recovery=true 时为 null>",
  "sigNew": "<schnorr hex，新 box 签>"
}
```

`recovery` 是布尔，正常轮换为 `false`；只有 §21.6 的降级恢复才允许 `true`。它**必须进签名**，否则攻击者可以把一条正常 rot 改成 recovery 来绕过 `sigOld`。

#### 21.2.2 规范串

```
canonicalRot = JSON.stringify([
  "QC-ROT-1", v, edFp, edPub, shortId,
  oldBox, newBox, oldGeneration, newGeneration,
  bindingRevision, effectiveAt, oldReceiveUntil,
  relayHints,                // 排序后的小写数组，最多 3 个
  prevRotId, prevRotDigest,  // 第一次轮换（1→2）这里必须是 null, null
  recovery                   // 布尔，必须进签名
])

rotDigest = hex(sha256(utf8(canonicalRot)))
```

规则：

- `relayHints` 先转小写、去重、字典序排序，再进数组；空数组编码成 `[]`，不是 `null`。
- `prevRotId` / `prevRotDigest` 必须同时为 `null` 或同时为非空；只给一个判非法。
- `oldGeneration >= 1`，`newGeneration === oldGeneration + 1`，**严格 +1，不允许跳号**。
- `bindingRevision >= 1`，且必须大于本地记录的上一次 revision。
- `effectiveAt` 允许比 `issuedAt` 晚（预约轮换），但最多晚 7 天；超过判非法。
- `oldReceiveUntil = effectiveAt + 9 天`（7 天 TTL + 2 天封装回溯）。**10 分钟时钟容差不写进这个值**，验证时另加——否则容差会被当成保留期，旧箱多活 10 分钟而 UI 说已过期。

#### 21.2.3 三个签名

| 签名 | 密钥 | 覆盖 | 目的 |
|---|---|---|---|
| `sigEd` | Ed25519 身份 | `canonicalRot` | 证明是身份本人在换钥，不是拿到旧 box 的人 |
| `sigOld` | 旧 box（schnorr） | `canonicalRot` | 证明旧箱持有者同意交棒 |
| `sigNew` | 新 box（schnorr） | `canonicalRot` | 证明新箱持有者确实持有私钥 |

**正常轮换三者缺一不可**；唯一例外是 `recovery=true`（§21.6），此时 `sigOld` 为 `null`，但必须同时满足：用户在本机显式确认、`recovery` 字段进了签名、该 rot 永久标记、好友侧冻结发消息直到确认。**没有这个例外的任何"缺 sigOld"都判非法**——包括"旧箱暂时打不开"这种理由。

只验 `sigEd` 不够：Ed 私钥可能被偷，但攻击者不一定拿到旧 box；只验 `sigOld` 不够：旧 box 被偷就能把信导到自己的新箱；只验 `sigNew` 不够：谁都能生成新箱。

`sigOld` 在"旧箱已丢失"的恢复场景下无法提供，此时走 §21.6 的**降级恢复**，链上标记 `recovery: true`，UI 明确提示"这次换钥没有旧钥匙签名"。

### 21.3 链验证：从"查到一条"到"能证明"

#### 21.3.1 输入与输出

```
verifyBinding(candidate, ctx) -> {
  state: "trusted" | "first-use" | "unverified-rotation" | "recovered-pending"
       | "conflict" | "revoked" | "invalid",
  reason?: string,
  baseline?: { generation, revision, bindingDigest }
}
```

`recovered-pending` 是 §21.6 的专用状态：链本身验过了，但这条链上有一次 `recovery=true` 的轮换，本机用户还没点"我确认是他"。它**不是 invalid**，允许看历史消息，但不允许发新消息。

`ctx` 包含：本地 `seen[fp]`、本地缓存的 rot 事件（按 shortId）、本轮从各 bootstrap 拿到的候选集合、当前时间、时钟偏移估计。

#### 21.3.2 判定顺序（不可重排）

```
1. 结构校验：字段齐全、类型正确、长度上限、shortId 13 位且 Luhn 通过。
2. 身份绑定：sha256(edPub) 前 60 bit 重算 == shortId 前 12 位。
3. 外层签名：event.sig 有效，event.pubkey == candidate.boxPub。
4. sigEd 有效（QC-BIND-1 规范串）。
5. 有效期：now ∈ [issuedAt - 10min, expiresAt + 10min]。
6. revoked:
   - true → 返回 revoked（不再看链）。
7. 本地 baseline:
   - 无 → 走 8（first-use 或链验证）。
   - 有且 candidate.generation < baseline.generation → invalid("rollback")。
   - 有且 generation == baseline 但 bindingDigest != baseline.digest → conflict。
   - 有且 generation == baseline 且 digest 相同 → trusted（幂等重放）。
8. prev 链:
   - prev == null:
       - generation != 1 → invalid("chain-gap")
       - 本地无 baseline → first-use（要用户核对指纹）
       - 本地有 baseline 且 generation > 1 → unverified-rotation
   - prev != null:
       - prev.generation != candidate.generation - 1 → invalid("chain-gap")
       - 找到 rotEventId 对应事件，验 rotDigest 匹配、shortId/edFp 一致
       - 验签：正常 rot 要 sigEd + sigOld + sigNew 三签；
         recovery=true 要 sigEd + sigNew，且 sigOld 必须为 null
         （有 sigOld 却标 recovery 的判非法——防止"降级"被当正常用，也防止正常轮换被降级）
       - 递归验证 prev 指向的上一条 rot（最多 32 代，防环）
       - 链上任一条 recovery=true 且本机未记录用户确认 → recovered-pending
       - 链能连到本地 baseline → trusted
       - 链完整但本地无 baseline → first-use（链自洽，但起点未核对）
       - 链断（事件缺失/验签失败）→ unverified-rotation，附断点代数
9. 交叉比对：本轮至少 2 个 bootstrap 返回的候选，取 (generation, revision) 最大的一条；
   若两个 bootstrap 返回的最大值不同 → conflict("bootstrap-disagree")，不自动选。
```

**关键点**：`first-use` 不是"可信"，是"链自洽但没人担保起点"。第一次加好友时，UI 必须显示完整指纹让用户核对（微信扫码加好友也是这个逻辑）。`unverified-rotation` 更严格：已知身份但链断了，默认**不允许发消息**，只允许看历史。

#### 21.3.3 为什么这样能防住"中继只给旧 binding"

攻击者控制一个 bootstrap，只返回用户 3 代前的旧 binding：

- 如果本地 baseline 是第 5 代 → `generation 3 < 5` → `invalid("rollback")`。
- 如果本地没有 baseline（新设备/重装）→ 链停在 3，`prev != null` 但本地没有 2 的 rot → 链断 → `unverified-rotation`，不静默接受。
- 如果攻击者伪造一条 generation=6 的 binding → 需要 Ed 签名 + 旧 box 签名，拿不到 → `sigEd` 失败。

**唯一防不住的**：攻击者同时控制所有 bootstrap、且用户是全新设备、且用户不核对指纹。这三条同时成立时，任何去中心化方案都防不住（这等价于"你第一次访问的网站就是钓鱼站"）。文档必须写明这个边界，不吹"绝对安全"。

### 21.4 存储

#### 21.4.1 `seen` 表

```json
{
  "seen": {
    "<fp>": {
      "generation": 4,
      "revision": 7,
      "bindingDigest": "<sha256 hex>",
      "shortId": "<13 位>",
      "firstSeenAt": 1763000000000,
      "lastVerifiedAt": 1763000000000
    }
  }
}
```

- 最多 200 条，按 `lastVerifiedAt` 淘汰；淘汰后该身份退化为 `first-use`（下次要重新核对指纹）。
- **只增不减**：`generation` / `revision` 只能单调上升；写入时若新值更小，拒绝并记 `mail.rollback_blocked` 计数。
- 备份：与 mailbox 同一个恢复日志，避免"binding 写成功、seen 没写"导致下次误判 rollback。

#### 21.4.2 rot 缓存

```
rotCache[shortId] = [{ generation, eventId, digest, canonical, receivedAt }]  // 最多 32 条
```

- 只缓存验签通过的；验签失败的不缓存（避免被垃圾撑满）。
- 超过 32 条丢最旧的，但**不丢 baseline 对应的那条**。
- 清理：`receivedAt` 超过 90 天且不是 baseline 的可删。

#### 21.4.3 和 mailbox 的关系

`peer-mailbox-v1.enc` 里 `owner`、`boxPriv`、`boxPub`、`boxGeneration` 是"我的"；`seen` 是"别人的"。两者放同一个文件，但**分两个顶层键**，恢复日志按 operationId 分别提交。不要把 `seen` 塞进 `Friends`——`Friends` 是业务真源，`seen` 是安全元数据，混在一起会让 `Friends.save()` 的同步写把安全写入也拖进同一个失败面（`save()` 抛错时，安全元数据不该跟着回滚）。

### 21.5 攻击面清单

| # | 攻击 | 前提 | 结果 | 防护 | 测法 |
|---|---|---|---|---|---|
| 1 | 重放旧 binding | 拿到 3 代前的合法 binding | 信被导到已泄露的旧箱 | `seen` 单调 + generation 比较 | 构造 generation 更小的候选 |
| 2 | 伪造新 binding | 无 Ed 私钥 | 冒充身份 | `sigEd` | 改 edPub 一个字节 |
| 3 | 旧箱被偷后换钥 | 拿到 oldBox 私钥 | 把信导到攻击者箱 | 需要 `sigEd`；Ed 私钥不在同一进程外 | 只给 sigOld/sigNew，不给 sigEd |
| 4 | 新箱被偷后伪造轮换 | 拿到 newBox 私钥 | 反向导信 | 需要 `sigOld` | 只给 sigEd/sigNew |
| 5 | 跳代 | 中继删掉中间 rot | 链断但可能被当成正常 | 严格 +1 + 链完整性 → `unverified-rotation` | 删掉第 3 代 rot |
| 6 | 环 | 伪造 prev 指向自己 | 验证死循环 | 最多 32 代 + 记录已访问 eventId | 构造自指 rot |
| 7 | 目录过滤 | 控制单个 bootstrap | 返回旧 binding | 多 bootstrap 交叉 + 本地 baseline | 假 bootstrap 只回旧的 |
| 8 | 短 ID 抢注 | 别人的 edPub 哈希做 d | 查到别人的 binding | `sigEd` + shortId 重算 | 用 A 的 shortId 发 B 的 binding |
| 9 | 短 ID 碰撞 | 60 bit 碰撞 | 两个身份同 ID | 按 edPub 分组 + 用户选 | 构造同前缀 |
| 10 | 时钟回拨 | 本机时间被改 | 有效期误判 | 10 分钟容差 + 单调 `issuedAt` | 注入 -1 天时钟 |
| 11 | 降级恢复伪造 | 旧箱丢失场景被滥用 | 绕过 sigOld | `recovery:true` 必须 Ed 签名 + 用户显式确认 + 链上永久标记 | 伪造 recovery 声明 |
| 12 | 队列毒化 | 塞满 rot 缓存 | 真 rot 被挤掉 | 32 条上限 + baseline 保留 + 验签前置 | 灌 100 条假 rot |

### 21.6 降级恢复（旧箱丢失）

这是唯一允许缺 `sigOld` 的路径，规则必须比正常轮换更严：

1. 用户显式操作："我的旧设备/旧钥匙丢了"，二次确认输入完整指纹前 8 位。
2. 新 `Rot` 带 `"recovery": true`，只有 `sigEd` + `sigNew`，`prevRotId` 指向最后一条已知 rot。
3. 发布后，**所有收到该 rot 的客户端把该身份标记为 `recovered`**，在名片和聊天头部显示"此身份在 X 时间做过一次无旧钥匙签名的恢复"。
4. 该标记**永久保留**，后续正常轮换也不能清除——只能由用户手动"我确认这次恢复是我做的"来消除本地警告。
5. 好友首次收到 `recovery` rot 时，默认**冻结发消息**，直到用户点"我确认是他"。

这条设计的代价是"恢复后会有一次打扰"，收益是"攻击者偷了 Ed 私钥也无法悄悄接管"。对一个桌宠社交产品，这个取舍是对的。

---

## 22. 实施蓝图：从 0.28.0 到完整功能

> 这一节是**执行清单**，不是架构讨论。每个阶段给出：前置、文件、函数签名、数据结构、迁移、测试、完成定义（DoD）、开关状态、回滚点。
> 原则只有四条：
> 1. **每个阶段合并后 `npm start` 必须可用**，未启用的能力用 `peerMailbox=false` 藏起来。
> 2. **每个阶段结束 `npm test` 全绿**，新增测试与代码同批提交。
> 3. **不改现有在线路径的语义**；mail 是"新增一条路"，不是"替换"。
> 4. **密码学、状态机、存储三层的测试不依赖公网**；公网只在 S5 之后的集成测试里出现。

### 22.0 阶段总表

**执行记录（滚动更新，代码为准）**

| 阶段 | 状态 | 产物 | 验证 |
|---|---|---|---|
| S0 | ✅ 2026-11-13 | `peer-mail.bundle.cjs`（350,814 B，内含 nostr-tools 2.26.0） | `tests/peer-mail-build.test.js` 6 项：无 `node_modules` 目录可加载、无运行时 require、幂等 |
| S1 | ✅ 2026-11-13 | `peer-mail-canon.js`、`peer-mail-crypto.js` | `peer-mail-canon` 19 项 + `peer-mail-crypto` 16 项 |
| S2 | ✅ 2026-11-13 | `peer-mailbox.js`（box 钥匙、safeStorage、单实例锁、恢复日志） | `tests/peer-mailbox.test.js` 13 项 |
| S3 | ✅ 2026-11-13 | `peer-shortid.js`、`peer-mail-binding.js`（短 ID、签名绑定、名片） | `peer-shortid` 9 项 + `peer-mail-binding` 11 项 |
| S4 | ✅ 2026-11-13 | `peer-mail-rotate.js`（三签、链验证、信任状态机、轮换计划） | `tests/peer-mail-rotate.test.js` 16 项 |
| S5 | ✅ 2026-11-13 | `peer-mail-transport.js`、`tests/fake-relay.js`（连接、AUTH、发布、订阅、退避） | `tests/peer-mail-transport.test.js` 8 项 |
| S6 | ✅ 2026-11-13 | `peer-mail-inbox.js`、`Friends.adoptRelation/dropLocal/relationOf` | `tests/peer-mail-inbox.test.js` 11 项 |
| S7 | ✅ 2026-11-13 | `peer-mail-dm.js`（P2P 优先、未确认补 mail、同 msgId、回执映射） | `tests/peer-mail-dm.test.js` 7 项 |
| S8 | ✅ 2026-11-13 | `peer-mail-service.js`（编排、绑定发布/查询、事件分派、IPC 白名单）；`peer-panel` 信箱页（短 ID、收件箱、按号加人）；`settings` 五个开关 | `peer-mail-service` 7 项 + `peer-mail-ui` 5 组 + `peer-mail-e2e` 2 项 |
| S9 | ✅ 2026-11-13（默认仍关） | `release-pet.js` 收 `.cjs`、排除 `*.local.*`；`peer-mail-vendor.js` 无 `node_modules` 回退 bundle | `peer-mail-build` 7 项 + `release-files` 2 项 |

> 落地时踩到两个真坑，已修进代码和 §23：nostr-tools 的 NIP-44 **拒绝空串**；`require('nostr-tools/package.json')` 被 `exports` 锁住，版本号只能构建注入或读文件系统。

| 阶段 | 内容 | 依赖 | 可独立合并 | 开关 | 主要风险 |
|---|---|---|---|---|---|
| S0 | 依赖与构建骨架 | — | ✅ | 无 | ESM/CJS、打包漏依赖 |
| S1 | 规范化与密码学 | S0 | ✅ | 无 | 签名串不一致、NIP-44 实现偏差 |
| S2 | 信箱钥匙与存储 | S1 | ✅ | `peerMailbox=false` | safeStorage 不可用、双开覆盖 |
| S3 | 短 ID 与绑定 | S1 | ✅ | 同上 | 校验位错、抢注 |
| S4 | 换钥链 | S3 | ✅ | 同上 | 链断、回滚 |
| S5 | 中继与 AUTH | S2 | ✅ | 同上 | 重连风暴、AUTH 死循环 |
| S6 | 收件箱与好友状态机 | S4/S5 | ⚠️ 需一起 | `peerMailbox=false` 可灰度 | 并发申请、重复投递 |
| S7 | 统一私聊 | S6 | ⚠️ | 同上 | 双路径重复、顺序 |
| S8 | UI | S6 | ✅ | 跟随 | 状态显示错、误报已读 |
| S9 | 打包与灰度 | 全部 | ✅ | 默认值切换 | 回滚不彻底 |

**顺序不能换**：S4 依赖 S3 的 binding 结构，S6 依赖 S4 的验证状态机，S7 依赖 S6 的 relationId。S5 可以和 S3/S4 并行（两边只通过"发布/查询"接口耦合，先用假中继）。

---

### S0 依赖与构建骨架

**前置**：无。

**做什么**

1. `npm i nostr-tools@2`，把 lockfile 里的确切版本写回 §20.2。**不接受 `^` 进入发布包**：`package.json` 写 `"nostr-tools": "2.x.y"`（确切值），并在 `tools/release-pet.js` 的清单里记录。
2. 新建 `tools/build-mail.js`：用 esbuild 把 `peer-mail-crypto.js` 及其依赖打成 **CJS** 单文件 `peer-mail.bundle.cjs`，格式 `cjs`、平台 `node`、target 与 Electron 主进程一致、`external: []`（全部打进去）。产物入库（和 `renderer/vendor/trystero.js` 同一策略）。
3. 新建 `peer-mail-canon.js`（纯 CJS，不依赖 nostr-tools）：`canonicalMail`、`canonicalRot`、`canonicalBinding`、`digest`、`stableStringify`。**单独成文件是为了能 `require` 进单测，不用起 Electron。**
4. `package.json` 加脚本：`"build:mail": "node tools/build-mail.js"`、`"test:mail": "node --test tests/peer-mail*.test.js"`。
5. 检查 `ws` 是否已在依赖里（Trystero 主进程侧用）。没有就 `npm i ws`，并在 transport 里显式 `useWebSocketImplementation(ws)`。

**函数签名（S0 只建骨架，不实现）**

```js
// peer-mail-canon.js
function stableStringify(value)                   // 键排序、拒绝 undefined/NaN/Infinity
function canonicalMail(env)                        // 见 §20.6
function canonicalRot(rot)                         // 见 §21.2.2
function canonicalBinding(binding)                 // QC-BIND-1
function digest(domain, canonical)                 // sha256(domain + "\n" + canonical)
module.exports = { stableStringify, canonicalMail, canonicalRot, canonicalBinding, digest };
```

**测试**

- `tests/peer-mail-build.test.js`：
  - `require('../peer-mail.bundle.cjs')` 成功，且导出的 `nip44` / `nip59` / `finalizeEvent` / `verifyEvent` 都是函数；
  - `node -e` 在**没有 `node_modules` 的临时目录**里加载 bundle 成功（模拟打包后的环境）；
  - bundle 里不含 `require("nostr-tools")` 字样（防止 external 漏打）。

**DoD**

- `npm run build:mail` 幂等（两次产物 sha256 相同，或差异仅在注释）；
- `npm test` 仍全绿；
- 主进程启动时**不加载** bundle（S0 只验证可加载，不接线）。

**回滚**：删掉 bundle 和脚本即可，不影响现有代码。

---

### S1 规范化与密码学

**前置**：S0。

**做什么**

1. 实现 `peer-mail-canon.js` 的五个函数。`stableStringify` 规则：对象键按 UTF-16 码元排序；数组保序；`undefined` 抛错（不静默丢）；`NaN`/`Infinity` 抛错；字符串不做 NFC（NFC 在业务层做，避免同一字符串两种规范化）。
2. `peer-mail-crypto.js`：只做三件事——NIP-44 加解密、NIP-59 封装/解封、事件构造。
3. `tests/peer-mail-canon.test.js` + `tests/peer-mail-crypto.test.js`。

**函数签名**

```js
// peer-mail-crypto.js
function boxFromSeed(seed32) -> { priv: Uint8Array, pub: string /* x-only hex */ }
function signEvent(event, priv32) -> event          // finalizeEvent
function verifyEventSig(event) -> boolean
function nip44Encrypt(priv32, peerPubHex, plaintext) -> string   // base64 v2 payload
function nip44Decrypt(priv32, peerPubHex, payload) -> string
function wrapDM({ rumor, senderPriv, recipientPub }) -> event    // 1059
function unwrapDM(event, recipientPriv) -> { rumor, senderBox, ok, reason }
```

**数据结构**

`rumor`（应用层，不签名）：

```json
{ "kind": 4013, "created_at": <秒>, "tags": [["p","<recipientBox>"]], "content": "<canonicalMail 的 JSON>" }
```

`seal`（kind 13）：`content = nip44Encrypt(senderPriv, recipientPub, JSON.stringify(rumor))`，`tags = []`，`pubkey = senderBox`。

`gift wrap`（kind 1059）：`content = nip44Encrypt(ephemeralPriv, recipientPub, JSON.stringify(seal))`，`tags = [["p", recipientBox]]`，`created_at = now - random(0..172800)`。

**测试（必须逐条）**

| 用例 | 断言 |
|---|---|
| NIP-44 官方向量 | 全部 `valid` 通过、全部 `invalid` 失败 |
| 同一明文两次加密 | 密文不同（nonce 随机） |
| 篡改密文 1 字节 | 解密失败，且错误码不区分 MAC/填充 |
| 错误私钥 | 解密失败 |
| 空串 / 1200 中文字符 / 65535 边界 | 往返一致；超限报错 |
| `canonicalMail` 字段顺序 | 固定向量；多一个字段/少一个字段都变签名 |
| `stableStringify` | 键顺序不同的两个对象产出同一字符串 |
| gift wrap 外层时间 | 落在 `[now-2d, now]`；内层 `at` 不被改写 |
| unwrap 后校验 | `rumor` 的 Ed 签名能验；seal 作者 == rumor 作者；不匹配则拒绝 |

**DoD**

- 密码学层**零业务逻辑**（不读配置、不写文件、不发网络）；
- 所有函数纯同步、可注入随机数（测试用固定 seed）；
- 覆盖率：`peer-mail-canon.js` 100% 行覆盖。

**回滚**：删文件，无副作用。

---

### S2 信箱钥匙与存储

**前置**：S1。

**做什么**

1. `peer-mailbox.js`：生成/加载 box 密钥，safeStorage 加密，绑定 `ownerFp`。
2. 文件：`userData/peer-mailbox-v1.enc`。结构见 §20.9 末尾 + §21.4。
3. 单实例：`userData/peer-mailbox.lock`（`fs.openSync(lock, 'wx')`，写 pid + 启动时间；进程退出删除；启动时若 lock 存在且 pid 存活 → 拒绝启动 mail，UI 提示"已在另一处运行"）。
4. safeStorage 不可用：**暂停 mail**，不写明文，不清空旧文件。
5. 迁移：无旧文件；首次生成 `boxGeneration=1`、`revision=1`。

**数据结构**

```json
{
  "v": 1,
  "owner": "<fp>",
  "boxPriv": "<base64>",
  "boxPub": "<x-only hex>",
  "boxGeneration": 1,
  "revision": 1,
  "createdAt": 1763000000000,
  "seen": {},
  "cursor": {},
  "outbox": [],
  "inbox": [],
  "rotCache": {},
  "recoveryLog": []
}
```

**函数签名**

```js
class Mailbox {
  static open({ dir, safe, ownerFp }) -> { ok, box?, reason? }
  get identity() -> { boxPub, boxGeneration, revision }
  nextRevision() -> number            // 原子 +1，先写恢复日志
  commit(op) -> { ok }                // operationId 幂等
  recover() -> { recovered: number, failed: number }
  close()
}
```

**测试**

- 首次启动生成、重启后同一 box；
- safeStorage 抛错 → `open` 返回 `{ok:false, reason:'nostorage'}`，不写文件；
- 双开：第二个进程 `open` 返回 `{ok:false, reason:'locked'}`；
- 截断文件 → 备份 `.bad`，重建空信箱，`owner` 不匹配则拒绝；
- `nextRevision` 并发 100 次 → 单调无重复；
- 文件里不出现任何明文私钥（grep base64 前缀）。

**DoD**

- `peerMailbox=false` 时**完全不创建文件**；
- 主进程退出时 `close()` 刷盘；
- 恢复日志能重放"写了一半"的操作。

**回滚**：开关关掉 + 保留文件（不删，避免用户下次开启丢身份）。

---

### S3 短 ID 与绑定

**前置**：S1。

**做什么**

1. `peer-shortid.js`：§21.1 的生成/归一化/校验 + `display()`。
2. `peer-mail-binding.js`：构造、签名、校验、发布、查询、撤销。
3. 目录事件：kind 30078，`d = shortId`，`content = JSON.stringify(binding)`（**content 用 stableStringify**，不用普通 JSON.stringify）。
4. 名片：`qc://add?b=<base64url>`，载荷是 `{v, binding, cardSig}`。
5. 撤销：同 d 发 `revoked:true`，`revision+1`。

**函数签名**

```js
// peer-shortid.js
function fromEdPub(edPubB64u) -> { shortId, data12, display }
function normalize(input) -> string
function validate(input) -> { ok, shortId?, data12?, reason? }
function display(shortId) -> "ABCD-EFGH-JKLM-N"

// peer-mail-binding.js
function build({ identity, box, relayHints, capabilities, prev }) -> binding
function sign(binding, identity) -> bindingWithSig
function verify(binding, { now, expectedShortId? }) -> { ok, reason? }
function publish(binding, transport) -> { ok, acked }
function query(shortId, transport) -> { candidates, incomplete }
function makeCard(binding, identity) -> string
function parseCard(text) -> { ok, binding, reason? }
```

**测试**

- §21.1 的 4 组向量；
- 归一化：`abcd-efgh-jklm-n` / `ABCD EFGH JKLM N` / 含 `I` `O` 的输入；
- binding 验签：改 `boxPub`、改 `revision`、改 `prev`、改 `relayHints` 各失败；
- 撤销：`revoked:true` 后查询返回 `revoked`，但本地好友关系不受影响；
- 名片：改 1 字节 → `parseCard` 失败；超长 → 拒绝；重复参数 → 拒绝；
- 查询：两个假 bootstrap 返回不同 binding → `incomplete:true`。

**DoD**

- 短 ID 生成 10 万次无异常，分布均匀（卡方检验粗略通过）；
- 名片文本 ≤ 512 字节（含 `qc://add?`）；
- 所有 URL 过 §20.9 的校验器。

**回滚**：只影响新文件，不影响现有邀请码。

---

### S4 换钥链

**前置**：S3。

**做什么**

1. `peer-mail-rotate.js`：rot 构造、三签、验证、链回溯。
2. `verifyBinding` 状态机（§21.3.2 的 9 步，逐行照抄，不要"优化"顺序）。
3. `seen` 表读写（§21.4.1）。
4. `rotCache`（§21.4.2）。
5. 降级恢复（§21.6）。

**函数签名**

```js
function buildRot({ identity, oldBox, newBox, oldGeneration, newGeneration,
                    bindingRevision, effectiveAt, relayHints, prev, recovery }) -> rot
function signRot(rot, { identity, oldPriv, newPriv }) -> rotWithSigs
function verifyRot(rot) -> { ok, reason?, digest? }
function verifyChain(binding, { rotCache, baseline, now }) -> ChainResult
function verifyBinding(candidate, ctx) -> { state, reason?, baseline? }
function commitSeen(fp, binding) -> { ok, reason? }
function rotate({ mailbox, identity, transport, relayHints }) -> { ok, generation?, reason? }
```

**测试（这是全项目最该多写的一组）**

| 用例 | 期望 |
|---|---|
| 第一代 binding（prev=null, generation=1） | `first-use` |
| 连续 3 代链，本地 baseline=2 | `trusted` |
| 本地 baseline=3，候选 generation=2 | `invalid:rollback` |
| 同 generation、不同 digest | `conflict` |
| 跳代（2→4） | `invalid:chain-gap` |
| 删掉中间 rot | `unverified-rotation`，附断点 |
| 伪造 rot（改 newBox） | `verifyRot` 失败 |
| 只有 sigEd、没有 sigOld | 失败（除非 `recovery:true`） |
| `recovery:true` 但无用户确认 | `recovered-pending`，冻结发消息 |
| 自指 prev | 32 代内终止，`invalid:cycle` |
| 两个 bootstrap 分歧 | `conflict:bootstrap-disagree` |
| 时钟 -1 天 | 有效期仍通过（10 分钟容差内），但 `issuedAt` 倒退被拒 |

**DoD**

- `verifyBinding` 是纯函数（不读文件、不发网络），所有输入显式传入；
- 状态机的 9 步各有至少 1 个测试；
- `rotate()` 失败时旧箱仍可收，新箱不发布。

**回滚**：`peerMailbox=false` 即停用；已发布的 rot 留在中继，不影响旧客户端。

---

### S5 中继与 AUTH

**前置**：S2（需要 box 签名能力）。

**做什么**

1. `peer-mail-transport.js`：连接池、订阅、发布、AUTH、退避。
2. `useWebSocketImplementation(ws)`；每连接状态机 `disconnected → connecting → authenticating → ready → backoff`。
3. 10050 拉取（作者必须 == binding.boxPub）+ relayHints 合并（§20.9 优先级）。
4. 发布：`Promise.allSettled` 到所有目标，**至少 1 个 OK 算成功**；0 个进 outbox 重试。
5. 订阅：`{kinds:[1059], "#p":[boxPub], since:cursor}`；`limit:200`。
6. AUTH：收到 `auth-required` → 用 box 签 kind 22242（含 relay URL + challenge）→ 发 `["AUTH", event]` → 重试原 REQ/EVENT。

**函数签名**

```js
class MailTransport {
  constructor({ mailbox, relays, log })
  async start()
  async stop()
  async publish(event) -> { acked: number, ok: boolean, errors: [] }
  async query(filter) -> { events, eose, incomplete }
  on('event', cb); on('status', cb)
}
function resolveRelays(binding, kind10050Events, defaults) -> { relays, source, diagnostics }
```

**测试**

- 本地 `ws` 假中继（`tests/fake-relay.js`）：
  - 发布 ack 0 / 1 / N；
  - 断线重连（指数退避，1s→30s，full jitter）；
  - 重复事件按 id 去重；
  - AUTH challenge 轮换；
  - `auth-required` 后重试成功；
  - restricted 直接报错，不无限认证。
- 假中继丢 50% → outbox 重试后仍能送达。

**DoD**

- 连续跑 1 小时无内存增长（`process.memoryUsage` 对比）；
- 断网 5 分钟再恢复，不重连风暴（连接数 ≤ 3）；
- 所有 URL 过校验器，DNS 重绑定测试用本地 DNS mock。

**回滚**：`peerMailbox=false` 停连接；transport 不写业务数据。

---

### S6 收件箱与好友状态机

**前置**：S4 + S5。

**做什么**

1. `peer-friends.js` 新增 mail 入口，**不改现有 `receive()` 的 60 秒校验**：
   - `ingestMail(env, { fromPub })`：验 Ed 签名 → 验 TTL → 查黑名单 → 写 inbox；
   - `offerFromMail(...)`：不查 `recent`，用 `fromPub` 建临时行；
   - `decideFromMail(...)`：同意时写 friend 行 + 消费标记 + accept outbox，一个事务。
2. inbox 独立存储（不塞 `Friends.rows`，避免 `channels()` 给陌生人建连）。
3. 并发申请收敛（§20.7）：按 `(发起者 fp, requestId)` 选规范 offer；`secretCommitment` 比对。
4. 删除：写 `removed` 墓碑 → 发 remove → 关通道；重加用新 `relationId`。
5. 推荐：`recommend` 只落名片，不建关系；名片另验签。

**函数签名**

```js
ingestMail(env, meta) -> { ok, reason?, inboxId? }
offerFromMail(env) -> { ok, requestId?, queued? }
decideFromMail(requestId, accept) -> { ok, reason? }
removeRelation(relationId) -> { ok }
ingestRecommend(env) -> { ok, card? }
```

**测试**

- 离线 offer → 上线后 inbox 出现 → 同意 → 双方 accepted；
- 双方同时 offer → 只保留一个 relationId，两端一致；
- accept 先于 offer 到达 → 暂存，offer 到后配对；
- 重复 offer / 重复 accept → 幂等；
- 过期 offer（>7 天）→ 不弹窗，标 expired；
- 删除后旧 remove 迟到 → 不作用于新关系；
- 好友上限 40 并发 → 只有一个成功。

**DoD**

- `Friends.rows` 里**不出现**未审批的陌生人；
- `channels()` 不为 inbox 建连（加断言）；
- 所有状态转换在恢复日志里可重放。

**回滚**：关 mail，inbox 保留但不再收；已接受的好友关系不受影响。

---

### S7 统一私聊

**前置**：S6。

**做什么**

1. `peer-dm.js` 新增 `router`：发送时先 P2P（在线）→ 超时/离线 → mail；**两路用同一 `msgId`**。
2. `msgId = base64url(16B random)`；`senderEpoch = base64url(8B random)`；`seq` 事务内 +1，重启继续，损坏则换 epoch。
3. 接收唯一键：`relationId + senderFp + msgId`。
4. 状态机：`queued → relay-accepted → peer-received → read`，单调升级，迟到不覆盖。
5. 回执：`received` / `read` 批量 refs（≤20），不触发回执。
6. 撤回：2 分钟窗口，按内层 `at` 判；先到墓碑优先。
7. 关闭持久化：内存正文 + 最小元数据，回执标 `session`。

**函数签名**

```js
class DmRouter {
  send(toFp, payload) -> { ok, msgId, path }
  onP2P(msg); onMail(env)
  ackLocal(msgId, result)
  recall(msgId) -> { ok, reason? }
}
```

**测试**

- P2P 在线 → 不发 mail；P2P 超时 → mail 补投，同一 msgId 只显示一条；
- 两路都收到 → 去重；
- 先 read 后 received → 不重复清未读；
- 先 recall 后正文 → 正文不展示；
- 一边离线发 10 条 → 上线后顺序正确、不重复；
- `peerSaveChat=false` → 重启后正文丢，但 `received` 不重复弹。

**DoD**

- `MAX_MSGS=300`、`MAX_TEXT=1200` 不变；
- 现有 P2P 路径的测试一条不改、全过；
- 撤回窗口仍是 2 分钟。

**回滚**：`peerMailbox=false` 后退回纯 P2P；已发 mail 不回滚，但不再补投。

---

### S8 UI

**前置**：S6（S7 可后置）。

**做什么**

1. `renderer/peer-panel.js`：
   - 侧栏加"收件箱"入口（有未处理申请时红点）；
   - 收件箱列表：发件人名片、申请时间、同意/拒绝/拉黑；
   - 名片页：短 ID、二维码、复制、撤销公开；
   - 聊天头部：状态 `已发出 / 中继已收 / 对方已收 / 已读`；
   - 换钥向导：三步（说明 → 确认 → 等待好友 ack）。
2. `renderer/peer-panel.html`：样式复用现有变量，不新增字体。
3. `preload.js`：`peerMail(action, arg)` 白名单。

**DoD**

- `tests/peer-mail-ui.cjs`：收件箱、同意、名片、状态四组断言；
- 截图 4 张进 `docs/`；
- 键盘可达（Tab / Enter / Esc）；
- 不把 `relay-accepted` 写成 `read`。

**回滚**：UI 随开关隐藏，不需要单独回滚。

---

### S9 打包、灰度与回滚

**前置**：S0–S8。

**做什么**

1. `tools/release-pet.js`：清单加 `peer-mail.bundle.cjs`、`nostr-tools` 许可证、bundle sha256。
2. 完整包冒烟：解压到空目录，断网启动，`peerMailbox=true` 时能加载但不崩。
3. 默认值切换：S0–S8 期间 `peerMailbox=false`；S9 起改 `true`，并保留一个 `peerMailbox` 的"仅本地"档（只收不发）。
4. 回滚脚本：`peerMailbox=false` + 停订阅 + 保留钥匙；不删 `peer-mailbox-v1.enc`。

**DoD**

- 安装包体积增量 ≤ 1.5MB；
- 无 `node_modules` 也能启动；
- 回滚后旧版本能读配置（新字段被忽略，不被反向覆盖）；
- 灰度：先 10% 用户 `peerMailbox=true`，观察 `mail.publish_fail` / `mail.decrypt_fail` / `mail.rollback_blocked` 三个计数。

---

### 22.9 执行记录（S8/S9，2026-11-13）

**S8 主进程接线**

- `main.js` 新增 `getMail()` / `syncMail()` / `peer:mail` IPC，构造失败只关信箱，不抛到启动流程。
- 保存设置时只有信箱相关键变化才同步，并异步执行，不阻塞保存响应。
- 退出时 `stop()`，让 `mailbox.close()` 刷盘。
- `dm-send` 在信箱 ready 时走 `MailDm.send`（先 P2P，未确认再排队）；未启用时行为完全不变。

**S8 面板**

- 新增「信箱」页签：短 ID（4-4-4-1）、连接状态、收件箱、按信箱号加好友、名片链接、换钥、重试未送达。
- 申请卡是「头像 / 昵称+说明 / 拒绝+拉黑+同意」三行；横向排三个按钮在 560px 面板里只剩 50px 给文字。
- 查询到多个身份时不自动选，列指纹让人选。
- 关闭信箱时收件箱清空并说明怎么开，不显示残留申请。
- 设置页新增五个开关；关信箱时联动关掉「可被发现」。

**S9 打包**

- `collect()` 收 `.cjs`，并排除所有 `*.local.*`（以前本地预览也会被打进增量包）。
- `peer-mail-vendor.js`：优先 `node_modules`，缺失时回退 `peer-mail.bundle.cjs`。bundle 入口改成 `tools/mail-vendor-entry.js`，只装第三方能力，不装项目代码。
- `peerMailbox` 默认仍是 **false**：公共中继的可用性、限流、留存策略还没有实网验证。

**换钥（S4 收尾）**

- `MailService.rotate()`：写 pendingRotation → 发 kind 1040 rot → 发新 binding（新箱私钥签外层）→ 切本地钥匙 → 旧箱入 `oldBoxes` 保留 9 天 → 重订阅（新旧箱都订）→ 给好友发 `key-update`。
- 任何一步失败都不删旧钥匙；rot 已发但 binding 失败时保留 `pendingRotation`，再点一次复用同一把新钥匙，避免同代分叉。
- `handleEvent` 逐个私钥试解（当前箱 + 未过期旧箱），旧地址在过渡期内仍能收。
- `MailInbox._applyKeyUpdate`：验三签、验身份、验代数严格 +1，更新好友行 `boxPub/boxGeneration`；跳代/倒退直接拒。
- 面板「换一把信箱钥匙」带确认，并显示第几代。

**名片链接**

- `card-link` / `import-card`：`qc://add?b=` 携带完整已签名 binding，不查目录。
- 适合不想被短 ID 搜到的人；导入方自己验签，篡改一字节即拒。
- 面板输入框同时接受 13 位信箱号和 `qc://` 名片链接。

**换钥加固（2026-11-13 收尾）**

- 启动时若发现 `pendingRotation`，自动续跑，不让用户再点一次；旧版本留下的半截状态（缺 `newBoxPriv`）会被忽略并重新规划，避免 `Buffer.from(undefined)` 抛异常。
- 查目录时检测「同一身份、同一代、两个不同信箱」，给候选打 `conflict`；面板遇到冲突直接拒绝添加，提示改用名片链接。
- 失败路径测试：rot 发不出去（不产生 pending）、binding 失败后重试复用同一把新钥匙、伪造 key-update 被拒且好友地址不变。
- 私聊头部按信箱状态区分文案：开信箱是「消息会存到信箱，上线后送达」，没开才是「上线后自动补发」。

**二维码：本轮未做（依赖不可得）**

当前 npm 源已无法拉取新包（`npm view qrcode-generator` 静默返回空），不想为了一个二维码引入未经安装验证的源码。名片链接已经覆盖同一场景：粘到任意二维码生成器即可扫码。等能装包时再加 `qrcode-generator`，渲染放到 `renderer/vendor/qrcode.js`，不依赖主进程。

**未完成的实网验证**

本机出网 443 被阻断（DNS 可解析，damus/nos.lol 的 HTTPS 全部超时），`live-relay.local.js` 无法在当前离线环境跑通。代码路径与假中继行为已覆盖；真实中继的 AUTH 策略、限流、留存仍需在有网机器上跑一次。

**这一阶段发现并修掉的 6 个实现级 bug**

见 §23.4 的 S17–S22。其中 S19（长期订阅在 EOSE 后关闭）和 S20（offer 带错绑定）都会让「看起来一切正常，但永远收不到」——单测不覆盖就发现不了。

### 22.10 明天从哪一行开始

1. 打开 `desktop-pet/package.json`，执行 `npm i nostr-tools@2`，把版本写回 §20.2。
2. 新建 `peer-mail-canon.js`，先写 `stableStringify` 和 `canonicalMail`，用 §20.6.1 的字段表生成向量。
3. 跑 `node --test tests/peer-mail-canon.test.js`，**先让规范化通过，再碰加解密**。
4. 规范化不过，后面所有签名都是错的——这一步不要跳。

---

## 23. 失效模式审计：这套设计会在哪里坏

> 这一节不是"风险提示"，是**逐条可复现的失效模式**。每条给出：触发条件、症状、怎么发现、防护、以及必须写的测试。
> 分五层：23.1 密码学与事件、23.2 身份与链、23.3 中继与网络、23.4 状态机与存储、23.5 与现有代码的冲突。
> 最后一节列出**防不住的边界**——不写清楚，后面一定有人把它当 bug 报。

### 23.1 密码学与事件层

| # | 触发 | 症状 | 检测 | 防护 | 测试 |
|---|---|---|---|---|---|
| C1 | `created_at` 用了毫秒 | 事件被中继拒；或时间显示在 5 万年后 | 断言 `< 2^31` | 统一 `Math.floor(Date.now()/1000)`，封装成 `nowSec()` | 单元测试断言类型与范围 |
| C2 | `finalizeEvent` 之后又改了字段 | 事件 id 与内容不匹配，`verifyEvent` 失败 | 发布前 `verifyEvent` | 事件构造后**冻结**（`Object.freeze`），改动必须重建 | 改 content 后断言 verify 失败 |
| C3 | 序列化用了普通 `JSON.stringify` | 键顺序不同 → 两端签名不一致 | 交叉验证：A 签、B 验 | 只用 `canonicalMail` / `canonicalRot`，代码里禁止直接 `JSON.stringify(env)` | 打乱键顺序后签名仍一致 |
| C4 | `undefined` 进了 data | 数组长度变化，签名错位 | 断言 tuple 长度 | `dataTuple` 对缺失字段填 `null`，遇到 `undefined` 抛错 | 少传一个字段 → 抛错 |
| C5 | 文本没做 NFC | "é" 两种写法算出两个签名 | 同一字符串两种编码 | 业务层 `String.prototype.normalize("NFC")`，在进入 canonical 前做一次 | 组合字符与预组合字符签名相同 |
| C6 | 1200 字符按 `String.length` 判 | emoji 被算 2 个，1200 emoji 被拒 | 边界测试 | 用 `Array.from(text).length` 或 `Intl.Segmenter` 计字素 | 1200 个 emoji 通过、1201 个拒绝 |
| C7 | 8KiB 按字符数判 | 中文 1200 字 = 3600 字节，加签名字段超限 | 边界测试 | 用 `Buffer.byteLength(json, 'utf8')` | 1200 中文 + 满字段 ≤ 8KiB |
| C8 | NIP-44 nonce 复用 | 两次加密同一明文得到相同密文 | 统计重复率 | 库负责；自实现必须每次 `randomBytes(32)` | 加密 1000 次无重复密文 |
| C9 | 解密错误码区分 MAC/填充 | padding oracle | 代码审查 | 统一 `decrypt-failed`，日志不记原因 | 篡改不同位置返回同一错误 |
| C10 | gift wrap 外层 `created_at` 未随机 | 中继能按时间关联发件人 | 统计分布 | `now - random(0..172800)`，内层保留真实 `at` | 100 条事件的外层时间分布均匀 |
| C11 | seal 的 tags 非空 | 违反 NIP-59，部分客户端拒收 | 结构断言 | seal `tags = []`，只在外层放 `p` | 断言 seal.tags.length === 0 |
| C12 | `p` 标签用了大写 hex | 中继过滤不中，收不到 | 订阅测试 | 统一 `toLowerCase()`，`normalizeEvent` 里做 | 大小写混用仍能收到 |
| C13 | 事件超过 32KiB | 中继拒收，用户只看到"发送失败" | 发布前 `Buffer.byteLength` | 发送前预算检查，超限明确提示缩短，不截断 | 4KB/8KB/32KB 边界 |
| C14 | `OK` 只看存在不看布尔 | 中继拒绝被当成成功 | 假中继返回 `["OK",id,false,"blocked"]` | 必须读第三个元素；`false` 进失败分支 | 假中继全部返回 false |
| C15 | 空明文直接进 NIP-44 | nostr-tools 抛笼统 `encrypt`，排查时看不出是空串 | 空串测试 | `nip44Encrypt` 显式拒绝空串（`empty-plaintext`）；业务层发送前先 trim | 空串抛 `empty-plaintext` |
| C16 | `require('nostr-tools/package.json')` 取版本 | `ERR_PACKAGE_PATH_NOT_EXPORTED`，启动即崩 | 加载测试 | 构建时 esbuild `define` 注入 `__QC_NOSTR_VERSION__`，运行期回退到读文件系统；两者都失败返回空串，不抛 | 开发环境与 bundle 都能拿到版本 |

### 23.2 身份与换钥链

| # | 触发 | 症状 | 检测 | 防护 | 测试 |
|---|---|---|---|---|---|
| I1 | shortId 校验位参与哈希 | 同一公钥算出两个 ID | 向量测试 | 前 12 位算哈希，第 13 位只校验 | §21.1 的 4 组向量 |
| I2 | 从最左开始加倍 | `ZZZZ…` 的校验位算成别的 | 向量测试 | 从右往左，第一位数据位加倍 | 同上 |
| I3 | 归一化漏了 `I/L/O` | 用户输入的 ID 校验不过 | 模糊输入测试 | `normalize()` 固定四步 | `O0`、`I1`、`Ll` 混输 |
| I4 | binding 只信"查到的那条" | 中继给旧 binding，信被导到旧箱 | 回滚测试 | `seen` 单调 + 链验证 + 多 bootstrap | 候选 generation 更小 |
| I5 | `prev` 只验存在不验 digest | 伪造 prev 指向别的 rot | 改 digest 测试 | `rotDigest` 必须匹配 canonical | 改 rot 一个字节 |
| I6 | 链回溯没有上限 | 自指 rot 死循环 | 构造环 | 最多 32 代 + 访问集合 | 自指 2 次即终止 |
| I7 | 跳代被当成正常 | 中继删了中间 rot，用户无感 | 断链测试 | 严格 `+1`，断链 → `unverified-rotation` | 删第 3 代 |
| I8 | 同代不同 digest 自动选新的 | 攻击者用同代伪造替换 | 构造同代冲突 | `conflict`，要用户核对指纹 | 同 generation 两个 box |
| I9 | `recovery:true` 可被随意使用 | 绕过 `sigOld` | 伪造 recovery | 用户显式确认 + 永久标记 + 好友冻结 | 无确认的 recovery 被拒 |
| I10 | 换钥只发 binding 不发 rot | 好友只能看到新箱，无法验证 | 链完整性检查 | **先发 rot，再发 binding，最后停旧箱**；顺序写死 | 中断在第二步，旧箱仍可收 |
| I11 | 旧私钥提前删 | 过期邮件解不开 | 轮换后 9 天内发旧箱邮件 | `oldReceiveUntil` 之前不删 | 第 8 天仍能解 |
| I12 | `seen` 只写内存 | 重启后退化为 first-use，可能接受回滚 | 重启测试 | `seen` 落盘，与 mailbox 同一恢复日志 | 重启后仍拒绝旧 binding |
| I13 | 短 ID 碰撞自动选第一条 | 加错人 | 构造碰撞 | 按 edPub 分组，UI 让用户选 | 两个 edPub 同 shortId |
| I14 | 名片里的 binding 被篡改 | 可伪造"某某的名片" | 改一字节 | 名片不额外签名，但 binding 自带 `sigEd`；导入时验 | 篡改后 parseCard 失败 |
| I16 | offer 的 `nick` 取了对方的 profile | 对面收到后看到的是自己的名字，还以为申请人是自己 | 收件箱列表的昵称 | offer 里的 nick 必须是发起者自己的（`friends.nick` / `myNick`），不是对方的 | A 申请 B，B 看到「A 想加你」而不是「B 想加你」 |
| I15 | rot 只带 `edFp`、不带 `edPub` | 验签时拿不到公钥，Ed 签名根本验不了；实现者可能临时从别处取，导致验的不是同一个身份 | 断点调试 | rot 结构必须同时带 `edPub`，进签名串，并校验 `fingerprintOf(edPub) === edFp` | 改 edPub 一个字节 → `edpub-mismatch` |

### 23.3 中继与网络层

| # | 触发 | 症状 | 检测 | 防护 | 测试 |
|---|---|---|---|---|---|
| R1 | 断线后立即重连 | 中继限流/封 IP | 连接计数 | 指数退避 1s→30s + full jitter | 断网 5 分钟，重连次数 ≤ 10 |
| R2 | 每个中继一个定时器 | 定时器泄漏，CPU 升高 | `process._getActiveHandles` | 单个调度器，`online/resume` 只唤醒 | 1 小时内存/句柄稳定 |
| R3 | `EOSE` 当成"全量完成" | 漏掉迟到事件 | 假中继延迟 3 小时发布 | EOSE 只表示本轮结束；周期补扫 | 迟到事件能被补到 |
| R4 | `until - 1` 跳秒 | 同秒超过 200 条时漏事件 | 构造同秒 500 条 | 递归缩小 + 重叠查询；同秒饱和标"不完整" | 500 条同秒全收到 |
| R5 | 游标在批处理前推进 | 崩溃后漏一批 | 在第 100 条时 kill | 处理完再推进；崩溃重扫安全 | 中途 kill 后重启不丢 |
| R6 | AUTH 失败后无限重试 | CPU 打满、被封 | 假中继一直 `auth-required` | 3 次失败进 backoff，restricted 直接停 | 计数 ≤ 3 |
| R7 | 所有中继都挂时假装成功 | 用户以为发出去了 | 发布返回 0 ack | 进 outbox，UI 显示"未确认" | 全挂时状态是 queued |
| R8 | 只发 1 个中继 | 该中继丢数据就没了 | 假中继丢 100% | 发所有目标，1 个 ack 算成功，outbox 继续补 | 一个挂一个通 |
| R9 | 订阅 filter 用了自己的 boxPub | 收不到别人的信 | 双实例互发 | filter 用**自己的** `#p`，这是收件箱 | 双实例互发 |
| R10 | 10050 作者没校验 | 别人伪造你的收件中继 | 伪造 10050 | 作者必须 == `binding.boxPub` | 伪造事件被拒 |
| R11 | relayHints 与 10050 简单覆盖 | 丢失其中一个的有效地址 | 两处都配 | 并集去重，10050 优先，最多 3 个 | 两处不同 → 取并集 |
| R12 | URL 校验只做一次 | DNS 重绑定绕过 | 本地 DNS mock | 每次连接重校验，用解析结果建连 | 第二次解析到 127.0.0.1 被拒 |

### 23.4 状态机与存储层

| # | 触发 | 症状 | 检测 | 防护 | 测试 |
|---|---|---|---|---|---|
| S1 | 复用 `Friends.receive()` 的 60 秒窗口 | 几小时前的 offer 被丢 | 构造 `at = now-6h` | mail 走 `ingestMail`，按 `exp` 判，不碰 60 秒 | 离线 6 小时 offer 能收 |
| S2 | mail offer 走 `Friends.offer()` | 陌生人不在 `recent`，直接丢 | 清空 recent 后投递 | `offerFromMail` 用 `fromPub` 建临时行 | recent 为空仍能收 |
| S3 | accept 走好友通道发 | 通道未建立，静默失败 | 关闭通道后同意 | 无通道走 mail，accept 进 outbox | 通道关闭仍能同意 |
| S4 | 双方同时 offer 各留 secret | 各连一个房间，消息互相收不到 | 双向同时 offer | 规范 offer + `secretCommitment`；fp 小者胜 | 两端 relationId 一致 |
| S5 | accept 先于 offer 到达 | 找不到 requestId，丢弃 | 乱序注入 | 按 requestId 暂存，offer 到后配对 | 先 accept 后 offer |
| S6 | 重复投递 | 两条一样的申请/消息 | 同一事件发两次 | 载荷 `id` + 事件 id 双层去重，持久化 | 重发不产生第二条 |
| S7 | `seen` 只在内存 | 重启后旧申请重弹 | 重启 | 持久化 2000 条/30 天 | 重启后不重弹 |
| S8 | 删除后旧 remove 迟到 | 把新关系删掉 | 删除→重加→旧 remove 到 | `relationId` 隔离；旧 remove 不匹配新关系 | 重加后旧 remove 无效 |
| S9 | 好友上限并发 | 41 个好友 | 41 个同时同意 | 原子占用 + 事务 | 只有 40 个成功 |
| S10 | inbox 塞进 `Friends.rows` | `channels()` 给陌生人建连，泄露在线状态 | 检查 channels 数量 | inbox 独立存储 | 待审批时 channels 不含陌生人 |
| S11 | `Friends.save()` 抛错后内存已改 | 显示加上了，重启没了 | 磁盘只读测试 | 先写盘再改内存，失败回滚（现有代码已这么做） | 只读目录下 add 失败 |
| S12 | outbox 满了丢最旧 | 未确认消息静默消失 | 灌 101 条 | 明确拒绝新任务，不丢旧的 | 第 101 条报错 |
| S13 | 历史裁剪删掉墓碑 | 重投复活已删消息 | 300 条后重放 | 墓碑独立于 `MAX_MSGS` | 裁剪后重投不复活 |
| S14 | 关闭持久化仍写正文 | 违反用户设置 | 检查磁盘 | outbox 正文与聊天正文分开；关了就只内存 | 关持久化后磁盘无正文 |
| S15 | 状态倒退覆盖 | 已读被 relay-accepted 覆盖 | 乱序回执 | 状态单调升级；迟到不降级 | 先 read 后 received |
| S17 | 中继消息用 `String(event)` 解析 | Node 全局 WebSocket 给的是 MessageEvent，转字符串得到 `[object MessageEvent]`，JSON 解析失败被静默吞掉；表现为「发得出去、收不到 OK」 | 假中继只测过 `ws` 包 | `_onMessage` 兼容 Buffer / ArrayBuffer / MessageEvent | 用全局 WebSocket 跑一遍收发 |
| S18 | 并发 `connect()` 开两条 socket | 第一条还在 CONNECTING 时第二次调用会新建，`this.ws` 只指向后一条，前一条的 OK 永远对不上 pending | 表现为「发布超时」 | 复用 `_connecting` Promise；打开即 READY（AUTH 帧再切 AUTHING） | 同时发起 publish 与 subscribe |
| S19 | 长期订阅复用 `query()` | `query` 收到 EOSE 就 CLOSE，之后中继推送全丢 | 首屏能收到、新消息永远收不到 | 新增 `subscribeLive()`，EOSE 不关，重连自动重发 REQ | EOSE 之后再发布一条，必须收到 |
| S20 | offer 里放的是收件人的绑定 | 对方回 accept 时按这个绑定寄回，等于寄给自己，发起方永远等不到 | 「点了同意没反应」 | offer 必须带**发起者自己的**签名绑定（`service.ownBinding()`） | 两端 e2e：B 收到 accept 并建行 |
| S21 | 撤销后仍能查到旧绑定 | 公共中继不一定实现 replaceable；本地也不该只依赖它 | 关掉「可被发现」后仍被人搜到 | 撤销也参与「取最高 revision」，胜出者 revoked 就不返回 | 发布→撤销→再查，候选为 0 |
| S23 | 换钥后新私钥存成逗号数字串 | `Uint8Array.toString('base64')` 不认参数，存进去的不是 base64 | 下一封信 `wrap-failed`，换钥后整个信箱发不出消息 | 一律 `Buffer.from(priv).toString('base64')` | 换钥后立刻发一封信 |
| S25 | 半截 `pendingRotation` 让换钥抛异常 | 旧版本只写了 rot、没写新私钥；重试时 `Buffer.from(undefined)` | 换钥按钮永久失败 | 启动/重试前校验 `newBoxPriv`，缺失就当没有 pending，重新规划 | 手工删掉字段后重试 |
| S24 | 换钥重试生成第三把钥匙 | 只发到 rot、binding 失败后重试，重新 plan 会造同代分叉 | 链上两条同代 rot，好友各信一条 | 失败时把 `pendingRotation`（含新私钥）落盘，重试复用 | 注入 binding 发布失败后重试 |
| S22 | 增量包漏 `.cjs` / 带 `*.local.*` | `collect()` 只收 `.js` / `.vbs` / `.cmd` / `.json`，bundle 被漏；本地预览被打进包 | 老用户更新后信箱静默不可用；包变大 | 收 `.cjs`；统一排除 `*.local.*` | `release-files` 断言清单 |
| S16 | 解密失败被当成文件损坏 | 换 Windows 用户或 DPAPI 丢失后，重建把唯一一份密文覆盖，身份永久丢失 | 构造 decrypt 抛错 | **只有 JSON/base64 结构坏才备份重建**；合法 base64 但解不开 → `decrypt-failed`，原文件一字节不动 | 解密失败后文件字节不变、无 `.bad` 文件 |

### 23.5 与现有代码的冲突（逐条带行号）

这一节是**真正会咬人的地方**——不是设计问题，是"照着设计写，撞上现有实现"。

| # | 现有代码 | 现状 | 冲突 | 怎么改 |
|---|---|---|---|---|
| X1 | `peer-dm.js:883` `recall()` | **对方不在线直接返回 `{ok:false,reason:'offline'}`** | §20.8 要求"撤回沿任一路投递"，离线时 mail 恰恰是唯一路径 | 把 `recall` 拆成「校验窗口」和「投递」两步；投递交给 router，离线走 mail。**不能直接改 `recall` 的返回值语义**，否则现有 UI 的失败提示会变 |
| X2 | `peer-dm.js:889` `Date.now() - msg.at > 120000` | 2 分钟窗口 | 与 §20.8 一致；但 mail 的 `at` 是内层时间，不是本地收到时间 | 撤回判定用**原消息的内层 `at`**；本地 `msg.at` 是收到时间，两者在离线补投时会差几小时 |
| X3 | `peer-friends.js:118` `Math.abs(Date.now()-m.at)>60000` | 好友消息 60 秒窗口 | 离线 offer 天然超 60 秒 | `ingestMail` 不复用 `receive`；`receive` 保持原样 |
| X4 | `peer-friends.js:99` `this.recent.get(fp)` | `offer()` 要求同房见过 | 通过 ID 加好友不在 `recent` | 新增 `offerFromMail`，不查 `recent` |
| X5 | `peer-friends.js:77` `channels()` | 遍历 `rows` 全部 | 未审批申请若进 `rows`，会给陌生人建好友通道 | inbox 独立；`channels()` 只读 `rows` |
| X6 | `peer-friends.js:47` `save()` | 同步 `writeFileSync` + `rename`；`touch()` 另有 60 秒节流，但那只写 `lastSeen` | §20.11 的"不使用 1 秒延迟合并"是对**未来 mailbox 写入**的要求，不是现状 | 保持同步写；不要为了性能给 `save()` 加节流，否则 `add`/`accept` 的落盘保证会退化 |
| X7 | `peer-friends.js:54` `touch()` | `lastSeen` 最多 60 秒落盘一次 | mail 收到消息如果调 `touch`，会把"信箱收到"当成"在线" | mail 路径只更新 `lastMailAt`，不碰 `lastSeen` |
| X8 | `peer-friends.js:122` `r.lastSeen=Date.now()` | `receive()` 对所有消息刷新在线 | 离线 offer 走 `receive` 会让对方显示在线 | 同 X7；`ingestMail` 不走 `receive` |
| X9 | `peer-friends.js:230` `remove()` | **已有 `remove`**（发 `removed` + 删行 + `setTimeout(sync,300)`） | 旧版本文档写过"目前没有 remove()"，已被本节纠正；真正缺的是 mail 侧 `removed` 的可靠投递、墓碑和 `relationId` 隔离 | 扩展现有 `remove`，不改它的返回结构；mail 侧另加 `removeRelation` 与墓碑 |
| X10 | `peer-dm.js:138` `pending` Map | 内存发送队列，重启清空 | mail 的 outbox 如果复用它，重启丢 | outbox 独立持久化；`pending` 只保留在线补发 |
| X11 | `peer-dm.js:384` `queueReceipts` | 400ms 合并、每批 20、内存 Set | mail 的 read 回执如果只进 `receipts`，重启丢 | `received`/`read` 进 outbox；`receipts` 只做在线快路径 |
| X12 | `peer-dm.js:50` `MAX_TEXT=1200` | `String.length` 判 | emoji 算 2，与 §20.5"1200 Unicode 字符"不一致 | 统一改成字素数；改的时候要同步 `peer-room-chat` 的同类判断 |
| X13 | `peer-dm.js:190` `MAX_MSGS=300` | 每好友 300 条 | mail 的 dm 走同一存储，会被裁 | 裁剪不删墓碑；幂等索引独立 |
| X14 | `peer-schema.js` `FIELDS` | 30+ 字段，`publicSnapshot` 去 secret | 新增 7 个邮箱键漏一个就被 `settings:save` 清回默认 | 加字段 + 改设置页枚举 + 改 schema 测试 |
| X15 | `main.js` `peer:command` | 单个大 if 链，有 `fromPanel`/`fromMain` 校验 | `peer:mail` 如果复用入口但不校验来源，覆盖层可伪造"同意" | 单独 `ipcMain.handle('peer:mail')`，来源校验照抄 |
| X16 | `peer-identity.js:83` `parseInvite` | 只认 `QC2`，拒绝 `QC1` | `qc://add` 是另一个协议，不能塞进 `parseInvite` | 新建 `parseCard`；两个解析器互不复用 |
| X17 | `renderer/peer-panel.js` `syncReading` | 同时同步房间和私聊已读 | mail 申请如果走这里，打开面板就把陌生申请标已读 | 收件箱的"已读"必须由用户点开决定；不复用 `syncReading` |
| X18 | `peer-hub.status()` `peers` | 只有房间成员 | mail 好友不在 `peers`，UI 按 `peers` 渲染会看不见 | 新增 `mailContacts` 快照；不混进 `peers` |
| X19 | `Friends.isOnline()` 45 秒 | 只反映好友通道 | mail 可达但 P2P 离线时显示"离线"，却能发消息 | UI 分开显示"在线"和"可达"；不把 `isOnline` 当唯一判据 |
| X20 | `main.js:1023` `friends`/`dm` 是模块级单例 | 启动时构造 | mail 初始化失败如果把异常抛到主流程，会拖垮整个桌宠 | mail 初始化包在 try/catch，失败只关 mail |

### 23.6 时序与并发

| # | 场景 | 会发生什么 | 防护 |
|---|---|---|---|
| T1 | 用户点同意，同时对方撤回申请 | 两端状态分叉 | 同意前重读 requestId 是否仍有效；无效则返回 `gone`，不写好友行 |
| T2 | 轮换进行到一半，用户退出 | 新箱已发布、链未写完 | 顺序固定：写链 → 发 binding → 停旧箱；启动按 `operationId` 续跑 |
| T3 | 收到 offer 时正在轮换 | 用旧箱还是新箱解密 | 按事件的 `recipientBox` 选私钥；两把都保留 9 天 |
| T4 | 同时收到 accept 和 remove | 关系被删又被加 | `relationId` 隔离；remove 只作用于同代 |
| T5 | 发送时 P2P 成功、mail 也成功 | 两条都到 | 同一 `msgId`，接收端去重 |
| T6 | 撤回和正文同时到达 | 先显示后消失 | 先到墓碑优先；正文到达时查墓碑 |
| T7 | 面板轮询和 mail 推送同时更新 | UI 闪回旧状态 | 状态单调；推送带 `revision`，旧 revision 丢弃 |
| T8 | 双开同一 userData | 两把 box 互相覆盖 | lock 文件 + owner 校验；第二个实例只读 |

### 23.7 防不住的边界（必须写进 UI 和文档）

| 边界 | 为什么防不住 | 怎么诚实表达 |
|---|---|---|
| 所有 bootstrap 都被控制 + 全新设备 + 用户不核对指纹 | 等价于"第一次访问就是钓鱼站"，任何去中心化方案都一样 | 首次加好友显示完整指纹，要求核对 |
| 中继静默丢事件 | 公共中继没有 SLA | UI 显示"未确认"，不显示"已送达" |
| 中继看到元数据（收件人、时间、大小） | gift wrap 只隐藏发件人，不隐藏收件人 | 文档写明；提供自建中继选项 |
| 已泄露的旧密文 | NIP-44 无前向保密 | 换钥不宣称"历史消息安全了" |
| 对方已复制消息后撤回 | 客户端无法控制 | 撤回文案写"仅从聊天中移除" |
| 删除好友后对方继续发 | 对方可以不理 remove | 本地丢弃 + 30 天无响应提示"可能已删除你" |
| 重装后 shortId 变 | 身份是安装级的 | 名片页写明；提供导出/导入身份的后续项（本版不做） |
| 对方用旧版本客户端 | 不认识 mail | 能力位判断；老客户端保持 P2P |

### 23.8 上线前红队清单（按顺序执行）

1. **假中继全挂**：`peerMailbox=true`，发 offer → 状态必须是 `queued`，不是"已发送"。
2. **假中继只回旧的 binding**：加好友必须走 `invalid:rollback` 或 `unverified-rotation`，不能静默接受。
3. **构造一个真实的 3 代轮换**：用两个临时身份跑完整流程，检查 `seen`、`rotCache`、UI 三处一致。
4. **删掉中间 rot 再查询**：必须是 `unverified-rotation`，且 UI 不给"发消息"按钮。
5. **双开**：第二个实例必须拒绝启动 mail，不覆盖第一个的钥匙。
6. **只读 userData**：`add` / 同意 / 删除都必须失败并回滚，不能"显示成功"。
7. **时钟拨快 1 天 / 拨慢 1 天**：offer 仍能收（TTL 宽），但 `issuedAt` 倒退被拒。
8. **1200 个 emoji**：发送成功；1201 个失败且提示明确。
9. **对方离线时撤回**：必须能走 mail（X1 修好之后），不能返回 `offline`。
10. **关闭 `peerSaveChat`**：磁盘上不能出现正文，但 `received` 不能重复弹。
11. **关闭 `peerMailbox` 再打开**：钥匙、outbox、seen 都还在，不重新生成身份。
12. **回滚到 0.28**：旧版本能启动、能联机、配置不被新字段破坏。
