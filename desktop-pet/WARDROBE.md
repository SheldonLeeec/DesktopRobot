# 衣橱升级

## 设计参考

- [VPet.Plugin.Wardrobe](https://github.com/Juzlus/VPet.Plugin.Wardrobe)：独立换装入口与服装搭配。
- [Avataaars](https://github.com/fangpenlin/avataaars)：SVG 分层组合，以及单部件预览。

本轮只借鉴交互与分层思路，未复制第三方人物、图形或代码。新增配饰是本项目的 SVG 绘制。

## 新功能

衣橱改为独立可调整大小的窗口：大预览、分类缩略图、机身颜色、六套推荐搭配、一键撤销、最多八套命名收藏。
新增贝雷帽、渔夫帽、小花发饰、派对帽；三角巾、星星项链、小奖章；飞行夹克、水手服、牛仔背带、星夜披肩。
原有配饰全部保留。颈饰统一挂在下巴，帽子与脑袋共用锚点，跟随原有呼吸和歪头动作。
选中立即穿戴，换装时桌宠做整理动作并说一句短台词。关闭衣橱保留当前穿搭，想撤销请点“撤销”。
机身和衣服在重启时恢复。屏幕边缘额外计算帽尖与颈饰伸出的空间。

## 验证

`tests/wardrobe-ui.cjs` 用独立 Electron 档案验证：套装同步到桌宠、撤销、收藏、衣橱刷新恢复、桌宠重启恢复、所有颈饰位于眼睛下方、渲染无错误。
正常与窄窗口截图、逐件配饰图用于视觉检查。测试不会修改用户实际穿搭。

运行：清空 ELECTRON_RUN_AS_NODE 后，用本项目 node_modules/electron/dist/electron.exe 启动 tests/wardrobe-ui.cjs。
