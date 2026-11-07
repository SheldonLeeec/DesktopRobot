/* ============================================================
 * 场景登记表（纯数据）
 * ------------------------------------------------------------
 * 每个场景只声明元信息，具体怎么动在 peer-scenes.js。
 * 导演按 priority 决定能不能打断；数值越大越强势。
 * ms 是总时长，也是导演给场景的硬超时（到点强制收尾）。
 * ============================================================ */
(function () {
  const Q = (window.__QC = window.__QC || {});

  Q.sceneRegistry = {
    entrance_portal: { ms: 1600, priority: 30, interrupt: 'cancel', fallback: 'entrance_fade' },
    entrance_door:   { ms: 1900, priority: 30, interrupt: 'cancel', fallback: 'entrance_fade' },
    entrance_edge:   { ms: 2600, priority: 30, interrupt: 'cancel', fallback: 'entrance_fade' },
    entrance_comet: { ms: 2200, priority: 30, fallback: "entrance_fade" },
    entrance_beam: { ms: 2000, priority: 30, fallback: "entrance_fade" },
    entrance_bloom: { ms: 2400, priority: 30, fallback: "entrance_fade" },
    duo_gift: { ms: 2800, priority: 60, fallback: "duo_wave" },
    duo_constellation: { ms: 3200, priority: 60, fallback: "duo_wave" },
    entrance_fade:   { ms: 260,  priority: 10, interrupt: 'cancel', fallback: '' },

    exit_fade:       { ms: 620,  priority: 50, interrupt: 'cancel', fallback: '' },

    duo_highfive:    { ms: 2200, priority: 60, interrupt: 'cancel', fallback: 'duo_wave' },
    duo_passball:    { ms: 2800, priority: 60, interrupt: 'cancel', fallback: 'duo_wave' },
    duo_dance:       { ms: 3600, priority: 60, interrupt: 'cancel', fallback: 'duo_wave' },
    duo_wave:        { ms: 1400, priority: 55, interrupt: 'cancel', fallback: '' },

    /* L1 恶作剧：优先级高于协同，低于离场 */
    prank_fakecursor:{ ms: 1800, priority: 70, interrupt: 'cancel', fallback: 'prank_peek' },
    prank_giant:     { ms: 1800, priority: 70, interrupt: 'cancel', fallback: 'prank_peek' },
    prank_runby:     { ms: 1600, priority: 70, interrupt: 'cancel', fallback: 'prank_peek' },
    prank_peek:      { ms: 1400, priority: 70, interrupt: 'cancel', fallback: '' }
  };
})();
