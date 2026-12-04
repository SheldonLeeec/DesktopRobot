/* ============================================================
 * 联机配置 schema（纯逻辑）
 * ------------------------------------------------------------
 * 设置页、主进程、渲染层共用同一份字段定义：
 *   - DEFAULT_PEER_CONFIG  主进程补默认值
 *   - validatePatch         IPC 入口做白名单与范围校验
 *   - publicSnapshot        去掉密钥，给访客层/诊断用
 * 这里不 require 任何东西，Node 与渲染层都能加载。
 * ============================================================ */
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else (root.__QC = root.__QC || {}).schema = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  /* 字段定义。secret:true 的字段不进 publicSnapshot。
     peerLastRoom 里装着邀请码（房间钥匙 + 口令），所以也算密钥。 */
  const FIELDS = {
    peerNick:       { type: 'string', max: 24,  def: '' },
    /* 桌面木牌上的留言。空字符串 = 不立牌子。 */
    peerNote:       { type: 'string', max: 24,  def: '' },
    /* 名片上的个性签名与标签。标签用 | 分隔（标签内不允许 |），
       最多 5 个、每个 8 字；这里只做总长兜底，细规则在 peer-proto。 */
    peerBio:        { type: 'string', max: 80,  def: '' },
    peerTags:       { type: 'string', max: 120, def: '' },
    /* 预设头像 id；空串 = 用昵称首字兜底。照片头像不入配置，
       文件在 userData/peer-avatar/<fp>.jpg，版本由内容哈希算。 */
    peerAvatar:     { type: 'enum', values: ['', 'cat', 'fox', 'bear', 'rabbit', 'panda',
                      'penguin', 'frog', 'owl', 'chick', 'whale', 'clover', 'moon'], def: '' },
    peerLastRoom:   { type: 'string', max: 512, def: '', secret: true },
    peerAutoJoin:   { type: 'bool',   def: true },
    /* 启动时先进公共大厅。大厅不写 peerLastRoom，关掉后仍回上次的群。 */
    peerLobbyAuto:  { type: 'bool',   def: true },
    /* 「下次开机自动进上次的房间」的意图。和 peerAutoJoin 是两件事：
       peerAutoJoin 是用户在设置里的总开关，这个是「我上次是自己退出的」这一事实。
       主动退房 / 紧急停止会把它清掉，peerLastRoom 仍然保留 ——
       用户还能在面板里手动再进，只是不会被自动带回去。
       以前没有这个字段，退房后重启（或面板页面重载）又会被开机流程拉回原房间。 */
    peerJoinIntent: { type: 'bool',   def: true },
    /* 开机自启：写进系统的登录项，不是写注册表 Run 键的私有格式。 */
    peerAutoStart:  { type: 'bool',   def: true },
    peerMaxPeople:  { type: 'int',    min: 2, max: 8, def: 4 },
    peerShowPeers:  { type: 'bool',   def: true },
    /* 收起自己的桌宠（Ctrl+Alt+H）时，朋友们的桌宠和特效也一起收起来。
       默认开：想「清空屏幕」的时候，只剩别人的宠物在桌面上晃是最烦的。
       关掉的人保留旧行为 —— 只藏自己。 */
    peerHideAll:    { type: 'bool',   def: true },
    peerNoCapture:  { type: 'bool',   def: true },
    peerIdleHide:   { type: 'bool',   def: true },
    peerEntrance:   { type: 'enum',   values: ['random', 'portal', 'door', 'edge', 'comet', 'beam', 'bloom'], def: 'random' },
    peerGreet:      { type: 'bool',   def: true },
    peerShowName:   { type: 'bool',   def: true },
    /* 互动回执是「已提交/已接收/未收到」这类系统消息，不是聊天内容。
       人多时每发一次动作都刷一条，太吵；给一个总开关。 */
    peerHideReceipts:{ type: 'bool',  def: false },
    /* 恶作剧频率：0 表示不限。由接收方决定，默认放开，朋友之间连着玩不会被挡。
       这两个字段的取值是数字（下拉框里也是数字），必须按 int 校验；
       以前写成 enum 会把收到的 120 判成 type 错，整份设置保存失败。 */
    peerPrankCooldown:{ type: 'int',    values: [0, 30, 60, 120, 300], def: 0 },
    peerPrankHourly:{ type: 'int',    values: [0, 5, 10, 20, 50], def: 0 },
    peerAllowPat:   { type: 'bool',   def: true },
    /* 允许别人「叮」我：对方点铃铛，我这边响一声。跟着 allowPat 走会让
       「关掉摸头」顺手把提醒也关掉，所以单独一个开关。 */
    peerAllowDing:  { type: 'bool',   def: true },
    /* 让朋友看到我正在用什么软件。只发软件名/类别，不发窗口标题。
       默认开 —— 这是这个功能存在的意义；介意的人可以一键关掉。 */
    peerShareActivity:{ type: 'bool', def: true },
    /* 提醒响的时候给朋友一个铃铛（不带标题） */
    peerShareNotice:{ type: 'bool',   def: true },
    peerDuoContact: { type: 'bool',   def: true },
    peerPrankLevel: { type: 'int',    min: 0, max: 3, def: 1 },
    peerPrankFrom:  { type: 'enum',   values: ['room', 'none'], def: 'room' },
    peerSaveChat:   { type: 'bool',   def: false },
    peerRelayUrls:  { type: 'string', max: 512, def: '' },
    /* ---------- 文本信箱（Nostr 加密投递） ----------
       默认全关：功能还在灰度，关着时完全不创建文件、不连中继。
       打开后才有短 ID、收件箱和离线申请。 */
    peerMailbox:    { type: 'bool',   def: false },
    /* 允许别人通过短 ID 找到我（发布签名绑定）。关掉只保留名片链接。 */
    peerDiscoverable:{ type: 'bool',  def: false },
    /* 收到陌生人的好友申请时是否提醒；关掉仍然收，只是不冒泡。 */
    peerAcceptRequests:{ type: 'bool', def: true },
    /* 对方离线时把正文留在本地队列（加密）。关掉则只留元数据。 */
    peerKeepPendingText:{ type: 'bool', def: false },
    /* 信箱中继，逗号分隔；留空用内置的两个。 */
    peerMailRelays: { type: 'string', max: 512, def: '' },
    peerTurn:       { type: 'string', max: 512, def: '', secret: true },
    peerUpdateMode: { type: 'enum',   values: ['auto', 'notify', 'off'], def: 'auto' },
    peerUpdateEvery:{ type: 'int',    values: [0, 15, 60, 180, 1440], def: 60 },
    /* 留空 = 用内置公开更新源。只收 https，避免把 file:// / 内网地址塞进后台请求 */
    peerUpdateBase: { type: 'url',    max: 512, def: '' },
    peerUpdateSkip: { type: 'string', max: 32,  def: '' },
    peerBeta:       { type: 'bool',   def: false },
    /* ---- 聊天外观 ----
       只影响观感，不进协议。背景存预设 id（dusk/mint/...）或自定义图的
       文件名（bg-xxxx），空串 = 默认无背景。 */
    peerBubbleSkin: { type: 'enum',   values: ["plain", "cat", "dog", "cloud", "pixel", "linen", "jade", "rose", "noir", "frost"], def: 'plain' },
    peerChatBg:     { type: 'string', max: 48, def: '' },
    peerChatBgBlur: { type: 'int',    min: 0, max: 24, def: 6 },
    /* 暗化遮罩：自定义图偏亮时靠它把文字拉回可读范围，默认 42%。 */
    peerChatBgDim:  { type: 'int',    min: 0, max: 80, def: 20 },
    peerChatBgFit:  { type: 'enum',   values: ['cover', 'contain', 'tile'], def: 'cover' },
    peerChatFont:   { type: 'enum',   values: ['s', 'm', 'l'], def: 'm' }
  };

  const KEYS = Object.keys(FIELDS);
  const SECRET_KEYS = KEYS.filter((k) => FIELDS[k].secret);

  const DEFAULT_PEER_CONFIG = Object.freeze(
    KEYS.reduce((o, k) => { o[k] = FIELDS[k].def; return o; }, {})
  );

  function isPlainObject(v) {
    return !!v && typeof v === 'object' && !Array.isArray(v);
  }

  /* 按字素计数：中文、emoji、组合字符都算一个 */
  const seg = (typeof Intl !== 'undefined' && Intl.Segmenter)
    ? new Intl.Segmenter('zh', { granularity: 'grapheme' })
    : null;
  function graphemes(s) {
    if (seg) return Array.from(seg.segment(s), (x) => x.segment);
    return Array.from(s);
  }

  function checkOne(key, value, spec) {
    if (spec.type === 'bool') {
      if (typeof value !== 'boolean') return { reason: 'type' };
      return { value };
    }
    if (spec.type === 'int') {
      if (typeof value !== 'number' || !Number.isFinite(value) || !Number.isInteger(value)) {
        return { reason: 'type' };
      }
      if (spec.values && spec.values.indexOf(value) < 0) return { reason: 'value', allowed: spec.values };
      if (spec.min != null && value < spec.min) return { reason: 'range', min: spec.min, max: spec.max };
      if (spec.max != null && value > spec.max) return { reason: 'range', min: spec.min, max: spec.max };
      return { value };
    }
    if (spec.type === 'enum') {
      if (typeof value !== 'string') return { reason: 'type' };
      if (spec.values.indexOf(value) < 0) return { reason: 'value', allowed: spec.values };
      return { value };
    }
    if (spec.type === 'url') {
      if (typeof value !== 'string') return { reason: 'type' };
      const u = value.replace(/[\u0000-\u001f\u007f]/g, '').trim();
      if (!u) return { value: '' };
      if (graphemes(u).length > spec.max) return { reason: 'too-long', max: spec.max };
      let parsed;
      try { parsed = new URL(u); } catch (e) { return { reason: 'url' }; }
      if (parsed.protocol !== 'https:' || parsed.username || parsed.password || /\s/.test(u)) {
        return { reason: 'url' };
      }
      return { value: u };
    }
    // string
    if (typeof value !== 'string') return { reason: 'type' };
    const t = value.replace(/[\u0000-\u001f\u007f]/g, '').trim();
    if (graphemes(t).length > spec.max) return { reason: 'too-long', max: spec.max };
    return { value: t };
  }

  /**
   * 校验一份 peer 补丁。
   * - 未知键不报错，只丢进 unknown（设置页可能带着旧字段）
   * - 已知键类型/范围不对 → ok:false，调用方应整份拒绝
   * - 返回的 value 只含通过校验的已知键
   */
  function validatePatch(patch) {
    const value = {};
    const errors = [];
    const unknown = [];
    if (!isPlainObject(patch)) {
      return { ok: false, value, errors: [{ key: '', reason: 'not-object' }], unknown };
    }
    for (const key of Object.keys(patch)) {
      if (!FIELDS[key]) { unknown.push(key); continue; }
      const r = checkOne(key, patch[key], FIELDS[key]);
      if (r.reason) errors.push({ key, reason: r.reason, allowed: r.allowed, min: r.min, max: r.max });
      else value[key] = r.value;
    }
    return { ok: errors.length === 0, value, errors, unknown };
  }

  /* 只挑出 peer* 字段，避免把 answerCfg / apiKey 一起卷进联机逻辑 */
  function pickPeerFields(cfg) {
    const out = {};
    if (!isPlainObject(cfg)) return out;
    for (const k of KEYS) if (k in cfg) out[k] = cfg[k];
    return out;
  }

  /* 给访客层、诊断面板、日志用的脱敏快照 */
  function publicSnapshot(cfg) {
    const out = {};
    for (const k of KEYS) if (!FIELDS[k].secret) out[k] = cfg[k];
    return out;
  }

  /**
   * 这次启动该不该自动进上次的房间。
   * 三个条件缺一不可：总开关没关、上次不是主动退出、并且真的存着邀请码。
   * 开机、面板页面重载、网络恢复都只能读这一个判断，
   * 否则「我明明退出了，一重载又进去了」会从别的入口漏回来。
   */
  function shouldAutoJoin(cfg) {
    if (!isPlainObject(cfg)) return false;
    if (cfg.peerAutoJoin === false) return false;
    if (cfg.peerJoinIntent === false) return false;
    return typeof cfg.peerLastRoom === 'string' && cfg.peerLastRoom.length > 0;
  }

  return {
    FIELDS, KEYS, SECRET_KEYS, DEFAULT_PEER_CONFIG,
    isPlainObject, graphemes, validatePatch, pickPeerFields, publicSnapshot, shouldAutoJoin
  };
});
