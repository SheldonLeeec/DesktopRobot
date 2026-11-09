/**
 * 内置食物库（精简版）
 * ------------------------------------------------------------
 * 每 100g 可食部的营养值，参考《中国食物成分表（第6版）》常见条目整理。
 * 只覆盖日常最常吃的部分，**不追求全**；用户可以在设置里导入完整的
 * 1677 条 JSON（格式见 importFoods()）。
 *
 * 字段：
 *   k  能量 kcal    p 蛋白 g    f 脂肪 g    c 碳水 g    fi 膳食纤维 g
 *   ca 钙 mg        fe 铁 mg    zn 锌 mg    va 维A μgRAE  vc 维C mg   ka 钾 mg
 *   u  常用单位（碗/个/杯…）   g 一个单位约多少克   grp 分类（算蔬果/奶豆时用）
 *
 * 注意：所有热量、营养都由这份数据乘出来，模型不许自己算。
 */

const FOODS = [
  // ---------- 主食 ----------
  { id: 'rice', n: '米饭', a: '白米饭,大米饭,白饭', k: 116, p: 2.6, f: 0.3, c: 25.9, fi: 0.3, ca: 7, fe: 1.3, zn: 0.9, va: 0, vc: 0, ka: 30, u: '碗', g: 200, grp: '主食' },
  { id: 'congee', n: '白粥', a: '稀饭,大米粥', k: 46, p: 1.1, f: 0.2, c: 9.9, fi: 0.1, ca: 7, fe: 0.1, zn: 0.1, va: 0, vc: 0, ka: 18, u: '碗', g: 300, grp: '主食' },
  { id: 'mantou', n: '馒头', a: '白馒头', k: 223, p: 7, f: 1.1, c: 47, fi: 1.3, ca: 38, fe: 1.8, zn: 0.7, va: 0, vc: 0, ka: 138, u: '个', g: 100, grp: '主食' },
  { id: 'noodle', n: '面条', a: '挂面,汤面,煮面', k: 110, p: 2.7, f: 0.2, c: 24.3, fi: 0.4, ca: 4, fe: 0.5, zn: 0.2, va: 0, vc: 0, ka: 15, u: '碗', g: 300, grp: '主食' },
  { id: 'wholebread', n: '全麦面包', a: '全麦吐司', k: 246, p: 8.8, f: 3.5, c: 45, fi: 6, ca: 80, fe: 2.5, zn: 1.5, va: 0, vc: 0, ka: 250, u: '片', g: 35, grp: '主食' },
  { id: 'bread', n: '面包', a: '白面包,吐司', k: 313, p: 8.3, f: 5.1, c: 58.6, fi: 0.5, ca: 49, fe: 1.5, zn: 0.8, va: 0, vc: 0, ka: 100, u: '片', g: 35, grp: '主食' },
  { id: 'oats', n: '燕麦片', a: '燕麦,麦片', k: 377, p: 15, f: 6.7, c: 61.6, fi: 5.3, ca: 186, fe: 7, zn: 2.6, va: 0, vc: 0, ka: 214, u: '份', g: 40, grp: '主食' },
  { id: 'corn', n: '玉米', a: '甜玉米,玉米棒', k: 112, p: 4, f: 1.2, c: 22.8, fi: 2.9, ca: 0, fe: 1.1, zn: 0.9, va: 0, vc: 16, ka: 238, u: '根', g: 200, grp: '主食' },
  { id: 'sweetpotato', n: '红薯', a: '地瓜,番薯', k: 106, p: 1.1, f: 0.2, c: 24.7, fi: 1.6, ca: 23, fe: 0.5, zn: 0.15, va: 125, vc: 26, ka: 130, u: '个', g: 200, grp: '主食' },
  { id: 'potato', n: '土豆', a: '马铃薯', k: 81, p: 2, f: 0.2, c: 17.8, fi: 0.7, ca: 8, fe: 0.8, zn: 0.37, va: 0, vc: 27, ka: 342, u: '个', g: 200, grp: '主食' },
  { id: 'ricenoodle', n: '米粉', a: '米线,河粉', k: 109, p: 2.3, f: 0.2, c: 24, fi: 0.3, ca: 4, fe: 0.3, zn: 0.2, va: 0, vc: 0, ka: 20, u: '碗', g: 300, grp: '主食' },
  { id: 'dumpling', n: '水饺', a: '饺子,速冻饺子', k: 220, p: 8, f: 9, c: 26, fi: 1.2, ca: 20, fe: 1.5, zn: 0.8, va: 15, vc: 5, ka: 180, u: '个', g: 20, grp: '主食' },
  { id: 'baozi', n: '包子', a: '肉包,肉包子', k: 227, p: 8.5, f: 9.5, c: 28, fi: 1.2, ca: 30, fe: 1.5, zn: 1, va: 10, vc: 3, ka: 160, u: '个', g: 100, grp: '主食' },
  { id: 'baoziVeg', n: '素包子', a: '菜包', k: 180, p: 6, f: 5, c: 28, fi: 1.5, ca: 40, fe: 1.5, zn: 0.7, va: 60, vc: 8, ka: 150, u: '个', g: 100, grp: '主食' },
  { id: 'youtiao', n: '油条', a: '', k: 388, p: 6.9, f: 17.6, c: 51, fi: 0.9, ca: 6, fe: 1, zn: 0.8, va: 0, vc: 0, ka: 80, u: '根', g: 60, grp: '主食' },
  { id: 'jianbing', n: '煎饼果子', a: '煎饼', k: 250, p: 8, f: 11, c: 30, fi: 1.5, ca: 40, fe: 2, zn: 1.2, va: 30, vc: 5, ka: 180, u: '个', g: 250, grp: '主食' },
  { id: 'friedrice', n: '蛋炒饭', a: '炒饭', k: 180, p: 5.5, f: 6.5, c: 25, fi: 0.6, ca: 20, fe: 1, zn: 0.8, va: 40, vc: 2, ka: 80, u: '份', g: 300, grp: '主食' },
  { id: 'zhajiang', n: '炸酱面', a: '', k: 150, p: 5.5, f: 4.5, c: 22, fi: 1, ca: 20, fe: 1.5, zn: 1, va: 15, vc: 3, ka: 120, u: '碗', g: 400, grp: '主食' },
  { id: 'lanzhou', n: '兰州拉面', a: '拉面,牛肉拉面', k: 105, p: 5, f: 2.2, c: 17, fi: 0.7, ca: 15, fe: 1, zn: 0.8, va: 8, vc: 2, ka: 60, u: '碗', g: 450, grp: '主食' },
  { id: 'niuroufen', n: '牛肉粉', a: '牛肉米粉', k: 120, p: 5, f: 2.5, c: 19, fi: 0.7, ca: 15, fe: 1.2, zn: 1, va: 8, vc: 2, ka: 70, u: '碗', g: 450, grp: '主食' },
  { id: 'liangpi', n: '凉皮', a: '', k: 130, p: 4, f: 3.5, c: 21, fi: 0.5, ca: 15, fe: 1, zn: 0.5, va: 5, vc: 2, ka: 60, u: '份', g: 300, grp: '主食' },
  { id: 'roujiamo', n: '肉夹馍', a: '', k: 280, p: 11, f: 12, c: 32, fi: 1.5, ca: 25, fe: 2, zn: 1.5, va: 10, vc: 3, ka: 180, u: '个', g: 200, grp: '主食' },
  { id: 'shouzhuabing', n: '手抓饼', a: '', k: 330, p: 7, f: 18, c: 35, fi: 1.2, ca: 30, fe: 1.5, zn: 1, va: 20, vc: 3, ka: 120, u: '个', g: 130, grp: '主食' },
  { id: 'chaomian', n: '炒面', a: '', k: 180, p: 5.5, f: 6.5, c: 25, fi: 1, ca: 20, fe: 1.2, zn: 0.9, va: 10, vc: 5, ka: 110, u: '份', g: 300, grp: '主食' },
  { id: 'chaohefen', n: '炒河粉', a: '', k: 190, p: 5, f: 7, c: 27, fi: 0.8, ca: 15, fe: 1, zn: 0.7, va: 8, vc: 4, ka: 90, u: '份', g: 300, grp: '主食' },
  { id: 'luosifen', n: '螺蛳粉', a: '', k: 130, p: 5, f: 4.5, c: 18, fi: 1, ca: 30, fe: 1.5, zn: 1, va: 15, vc: 5, ka: 120, u: '碗', g: 450, grp: '主食' },
  { id: 'suantfen', n: '酸辣粉', a: '', k: 140, p: 3.5, f: 5.5, c: 20, fi: 0.8, ca: 20, fe: 1, zn: 0.6, va: 10, vc: 4, ka: 90, u: '碗', g: 400, grp: '主食' },
  { id: 'zongzi', n: '粽子', a: '肉粽', k: 195, p: 5, f: 6, c: 30, fi: 0.8, ca: 20, fe: 1.2, zn: 0.8, va: 10, vc: 2, ka: 120, u: '个', g: 150, grp: '主食' },
  { id: 'tangyuan', n: '汤圆', a: '元宵', k: 311, p: 4.5, f: 12, c: 46, fi: 0.6, ca: 20, fe: 1, zn: 0.6, va: 0, vc: 0, ka: 60, u: '个', g: 20, grp: '主食' },
  { id: 'niangao', n: '年糕', a: '', k: 154, p: 3.3, f: 0.6, c: 34.7, fi: 0.8, ca: 20, fe: 0.8, zn: 0.5, va: 0, vc: 0, ka: 60, u: '份', g: 200, grp: '主食' },
  { id: 'pasta', n: '意大利面', a: '意面', k: 158, p: 5.8, f: 0.9, c: 30.9, fi: 1.8, ca: 15, fe: 1.2, zn: 0.9, va: 0, vc: 0, ka: 44, u: '份', g: 250, grp: '主食' },
  { id: 'sushi', n: '寿司', a: '', k: 150, p: 5, f: 2.5, c: 27, fi: 0.5, ca: 15, fe: 0.8, zn: 0.7, va: 10, vc: 2, ka: 80, u: '个', g: 30, grp: '主食' },
  { id: 'fanTuan', n: '饭团', a: '', k: 180, p: 4.5, f: 3.5, c: 32, fi: 0.6, ca: 15, fe: 0.8, zn: 0.6, va: 10, vc: 2, ka: 60, u: '个', g: 120, grp: '主食' },
  { id: 'changfen', n: '肠粉', a: '', k: 110, p: 4, f: 2.5, c: 18, fi: 0.5, ca: 15, fe: 0.8, zn: 0.6, va: 10, vc: 2, ka: 50, u: '份', g: 250, grp: '主食' },
  { id: 'xiaolongbao', n: '小笼包', a: '', k: 230, p: 9, f: 10, c: 26, fi: 1, ca: 25, fe: 1.5, zn: 1, va: 10, vc: 3, ka: 150, u: '个', g: 25, grp: '主食' },
  { id: 'shaomai', n: '烧麦', a: '', k: 240, p: 8, f: 10, c: 29, fi: 1, ca: 25, fe: 1.5, zn: 1, va: 10, vc: 3, ka: 150, u: '个', g: 30, grp: '主食' },

  // ---------- 肉蛋 ----------
  { id: 'chickenBreast', n: '鸡胸肉', a: '鸡胸', k: 133, p: 19.4, f: 5, c: 2.5, fi: 0, ca: 3, fe: 0.6, zn: 0.51, va: 16, vc: 0, ka: 338, u: '块', g: 100, grp: '肉' },
  { id: 'chickenLeg', n: '鸡腿', a: '鸡腿肉', k: 181, p: 16, f: 13, c: 0, fi: 0, ca: 6, fe: 1.5, zn: 1.12, va: 44, vc: 0, ka: 242, u: '个', g: 100, grp: '肉' },
  { id: 'chickenWing', n: '鸡翅', a: '鸡中翅', k: 202, p: 17.4, f: 14.6, c: 0, fi: 0, ca: 8, fe: 1.3, zn: 1.1, va: 30, vc: 0, ka: 205, u: '个', g: 50, grp: '肉' },
  { id: 'chickenFeet', n: '鸡爪', a: '凤爪', k: 254, p: 23.9, f: 16.4, c: 2.7, fi: 0, ca: 36, fe: 1.4, zn: 0.9, va: 37, vc: 0, ka: 108, u: '个', g: 30, grp: '肉' },
  { id: 'porkLoin', n: '猪里脊', a: '里脊肉,猪瘦肉', k: 155, p: 20.2, f: 7.9, c: 0.7, fi: 0, ca: 6, fe: 1.5, zn: 2.3, va: 5, vc: 0, ka: 317, u: '份', g: 100, grp: '肉' },
  { id: 'porkBelly', n: '五花肉', a: '猪五花', k: 518, p: 7.7, f: 53, c: 0, fi: 0, ca: 6, fe: 1, zn: 1.1, va: 10, vc: 0, ka: 150, u: '份', g: 100, grp: '肉' },
  { id: 'porkRib', n: '排骨', a: '猪排骨', k: 278, p: 16.7, f: 23.1, c: 0.7, fi: 0, ca: 14, fe: 1.4, zn: 2.2, va: 12, vc: 0, ka: 230, u: '份', g: 150, grp: '肉' },
  { id: 'porkTrotter', n: '猪蹄', a: '猪手', k: 260, p: 22.6, f: 18.8, c: 0, fi: 0, ca: 33, fe: 1.1, zn: 1.2, va: 3, vc: 0, ka: 54, u: '个', g: 200, grp: '肉' },
  { id: 'beefLean', n: '牛肉', a: '瘦牛肉,牛里脊', k: 106, p: 20.2, f: 2.3, c: 1.2, fi: 0, ca: 9, fe: 2.8, zn: 3.7, va: 7, vc: 0, ka: 284, u: '份', g: 100, grp: '肉' },
  { id: 'braisedBeef', n: '酱牛肉', a: '卤牛肉,牛腱子', k: 220, p: 31, f: 8.5, c: 3, fi: 0, ca: 20, fe: 3.2, zn: 5, va: 0, vc: 0, ka: 280, u: '份', g: 100, grp: '肉' },
  { id: 'steak', n: '牛排', a: '', k: 190, p: 21, f: 11, c: 0, fi: 0, ca: 15, fe: 2.5, zn: 3.5, va: 8, vc: 0, ka: 300, u: '份', g: 150, grp: '肉' },
  { id: 'lamb', n: '羊肉', a: '羊腿肉', k: 203, p: 19, f: 14.1, c: 0, fi: 0, ca: 6, fe: 2.3, zn: 3.2, va: 22, vc: 0, ka: 232, u: '份', g: 100, grp: '肉' },
  { id: 'grassCarp', n: '草鱼', a: '鱼', k: 113, p: 16.6, f: 5.2, c: 0, fi: 0, ca: 38, fe: 0.8, zn: 0.87, va: 11, vc: 0, ka: 312, u: '份', g: 100, grp: '肉' },
  { id: 'bass', n: '鲈鱼', a: '', k: 105, p: 18.6, f: 3.4, c: 0, fi: 0, ca: 138, fe: 2, zn: 2.83, va: 19, vc: 0, ka: 205, u: '条', g: 300, grp: '肉' },
  { id: 'salmon', n: '三文鱼', a: '鲑鱼', k: 139, p: 17.2, f: 7.8, c: 0, fi: 0, ca: 13, fe: 0.3, zn: 0.4, va: 45, vc: 0, ka: 361, u: '份', g: 100, grp: '肉' },
  { id: 'hairtail', n: '带鱼', a: '', k: 127, p: 17.7, f: 4.9, c: 3.1, fi: 0, ca: 28, fe: 1.2, zn: 0.7, va: 29, vc: 0, ka: 280, u: '段', g: 80, grp: '肉' },
  { id: 'croaker', n: '黄鱼', a: '黄花鱼', k: 97, p: 17.7, f: 2.5, c: 0.8, fi: 0, ca: 53, fe: 0.7, zn: 0.58, va: 10, vc: 0, ka: 260, u: '条', g: 250, grp: '肉' },
  { id: 'crucian', n: '鲫鱼', a: '', k: 108, p: 17.1, f: 2.7, c: 3.8, fi: 0, ca: 79, fe: 1.3, zn: 1.94, va: 17, vc: 0, ka: 290, u: '条', g: 250, grp: '肉' },
  { id: 'shrimp', n: '虾', a: '基围虾,白虾,虾仁', k: 93, p: 18.6, f: 0.8, c: 2.8, fi: 0, ca: 62, fe: 1.5, zn: 1.5, va: 15, vc: 0, ka: 215, u: '只', g: 10, grp: '肉' },
  { id: 'squid', n: '鱿鱼', a: '', k: 84, p: 17.4, f: 1.6, c: 0, fi: 0, ca: 44, fe: 0.7, zn: 1.4, va: 16, vc: 0, ka: 290, u: '份', g: 100, grp: '肉' },
  { id: 'crab', n: '螃蟹', a: '蟹', k: 103, p: 17.5, f: 2.6, c: 2.3, fi: 0, ca: 126, fe: 2.9, zn: 3.6, va: 30, vc: 0, ka: 181, u: '只', g: 150, grp: '肉' },
  { id: 'clam', n: '蛤蜊', a: '花蛤', k: 62, p: 10.1, f: 1.1, c: 2.8, fi: 0, ca: 133, fe: 10.9, zn: 2.4, va: 21, vc: 0, ka: 140, u: '份', g: 150, grp: '肉' },
  { id: 'scallop', n: '扇贝', a: '', k: 60, p: 11.1, f: 0.6, c: 2.6, fi: 0, ca: 142, fe: 7.2, zn: 11.7, va: 0, vc: 0, ka: 122, u: '个', g: 50, grp: '肉' },
  { id: 'duck', n: '鸭肉', a: '', k: 240, p: 15.5, f: 19.7, c: 0.2, fi: 0, ca: 6, fe: 2.2, zn: 1.33, va: 52, vc: 0, ka: 191, u: '份', g: 100, grp: '肉' },
  { id: 'roastDuck', n: '烤鸭', a: '北京烤鸭', k: 436, p: 16.6, f: 38.4, c: 6, fi: 0, ca: 20, fe: 2.4, zn: 1.5, va: 60, vc: 0, ka: 200, u: '份', g: 100, grp: '肉' },
  { id: 'liver', n: '猪肝', a: '肝', k: 129, p: 19.3, f: 3.5, c: 5, fi: 0, ca: 6, fe: 22.6, zn: 5.78, va: 4972, vc: 20, ka: 235, u: '份', g: 50, grp: '肉' },
  { id: 'blood', n: '鸭血', a: '猪血,血豆腐', k: 108, p: 13.6, f: 0.4, c: 12.4, fi: 0, ca: 5, fe: 30.5, zn: 0.7, va: 0, vc: 0, ka: 88, u: '份', g: 100, grp: '肉' },
  { id: 'sausage', n: '香肠', a: '腊肠', k: 508, p: 24.1, f: 40.7, c: 11.2, fi: 0, ca: 14, fe: 2.5, zn: 2, va: 0, vc: 0, ka: 400, u: '根', g: 50, grp: '肉' },
  { id: 'hamSausage', n: '火腿肠', a: '', k: 212, p: 14, f: 10.4, c: 15.9, fi: 0, ca: 20, fe: 1.5, zn: 1.5, va: 0, vc: 0, ka: 220, u: '根', g: 45, grp: '肉' },
  { id: 'bacon', n: '培根', a: '', k: 350, p: 17, f: 32, c: 2.5, fi: 0, ca: 10, fe: 1.2, zn: 1.5, va: 10, vc: 0, ka: 300, u: '片', g: 20, grp: '肉' },
  { id: 'fishBall', n: '鱼丸', a: '', k: 107, p: 10, f: 3.5, c: 8, fi: 0, ca: 40, fe: 0.8, zn: 0.6, va: 5, vc: 0, ka: 120, u: '个', g: 15, grp: '肉' },
  { id: 'egg', n: '鸡蛋', a: '水煮蛋,煮鸡蛋,蛋', k: 144, p: 13.3, f: 8.8, c: 2.8, fi: 0, ca: 56, fe: 2, zn: 1.1, va: 234, vc: 0, ka: 154, u: '个', g: 50, grp: '蛋' },
  { id: 'friedEgg', n: '煎蛋', a: '荷包蛋', k: 200, p: 13, f: 15, c: 1, fi: 0, ca: 50, fe: 2, zn: 1.1, va: 200, vc: 0, ka: 140, u: '个', g: 55, grp: '蛋' },
  { id: 'braisedEgg', n: '卤蛋', a: '茶叶蛋', k: 160, p: 13, f: 10, c: 3, fi: 0, ca: 50, fe: 2, zn: 1.1, va: 200, vc: 0, ka: 200, u: '个', g: 50, grp: '蛋' },
  { id: 'eggWhite', n: '蛋清', a: '蛋白液,鸡蛋白', k: 60, p: 11.6, f: 0.1, c: 3.1, fi: 0, ca: 9, fe: 1.6, zn: 0.02, va: 0, vc: 0, ka: 132, u: '个', g: 30, grp: '蛋' },
  /* 蛋白粉单独一条：以前「蛋白」是蛋清的别名，50g 蛋白粉会被算成 30 kcal，
     真实值差了 6 倍。名字必须整串匹配，不能用「蛋白」去碰。 */
  { id: 'whey', n: '蛋白粉', a: '乳清蛋白粉,增肌粉,乳清蛋白', k: 380, p: 78, f: 4, c: 8, fi: 0, ca: 450, fe: 2, zn: 3, va: 0, vc: 0, ka: 600, u: '勺', g: 30, grp: '补剂' },
  { id: 'quailEgg', n: '鹌鹑蛋', a: '', k: 160, p: 12.8, f: 11.1, c: 2.1, fi: 0, ca: 47, fe: 3.2, zn: 1.6, va: 337, vc: 0, ka: 138, u: '个', g: 10, grp: '蛋' },

  // ---------- 奶豆 ----------
  { id: 'milk', n: '牛奶', a: '纯牛奶,鲜奶', k: 54, p: 3, f: 3.2, c: 3.4, fi: 0, ca: 104, fe: 0.3, zn: 0.42, va: 24, vc: 1, ka: 109, u: '杯', g: 250, grp: '奶' },
  { id: 'strawberryMilk', n: '草莓牛奶', a: '草莓奶,草莓味牛奶', k: 62, p: 2.6, f: 2.2, c: 8.5, fi: 0, ca: 90, fe: 0.2, zn: 0.3, va: 20, vc: 2, ka: 130, u: '杯', g: 250, grp: '奶' },
  { id: 'yogurt', n: '无糖酸奶', a: '酸奶,原味酸奶', k: 72, p: 2.5, f: 2.7, c: 9.3, fi: 0, ca: 118, fe: 0.4, zn: 0.53, va: 26, vc: 1, ka: 150, u: '杯', g: 150, grp: '奶' },
  { id: 'yogurtSweet', n: '含糖酸奶', a: '风味酸奶,果味酸奶', k: 96, p: 2.8, f: 2.7, c: 15, fi: 0, ca: 110, fe: 0.4, zn: 0.5, va: 20, vc: 1, ka: 150, u: '杯', g: 150, grp: '奶' },
  { id: 'cheese', n: '奶酪', a: '芝士', k: 328, p: 25.7, f: 23.5, c: 3.5, fi: 0, ca: 799, fe: 2.4, zn: 6.97, va: 152, vc: 0, ka: 75, u: '片', g: 20, grp: '奶' },
  { id: 'milkPowder', n: '奶粉', a: '', k: 478, p: 20.1, f: 21.2, c: 51.7, fi: 0, ca: 676, fe: 1.2, zn: 3.1, va: 150, vc: 2, ka: 450, u: '勺', g: 25, grp: '奶' },
  { id: 'soyMilk', n: '豆浆', a: '无糖豆浆', k: 16, p: 1.8, f: 0.7, c: 1.1, fi: 0.4, ca: 10, fe: 0.5, zn: 0.24, va: 0, vc: 0, ka: 48, u: '杯', g: 250, grp: '豆' },
  { id: 'tofuN', n: '北豆腐', a: '老豆腐,豆腐', k: 116, p: 12.2, f: 4.8, c: 2, fi: 0.5, ca: 138, fe: 1.5, zn: 0.63, va: 0, vc: 0, ka: 106, u: '块', g: 100, grp: '豆' },
  { id: 'tofuS', n: '南豆腐', a: '嫩豆腐', k: 87, p: 6.2, f: 3.1, c: 3.4, fi: 0.4, ca: 116, fe: 1.5, zn: 0.55, va: 0, vc: 0, ka: 95, u: '块', g: 100, grp: '豆' },
  { id: 'tofuDry', n: '豆干', a: '香干,豆腐干', k: 140, p: 16.2, f: 3.6, c: 11.5, fi: 0.8, ca: 308, fe: 4.9, zn: 1.76, va: 0, vc: 0, ka: 140, u: '块', g: 50, grp: '豆' },
  { id: 'yuba', n: '腐竹', a: '', k: 461, p: 44.6, f: 21.7, c: 22.3, fi: 1, ca: 77, fe: 16.5, zn: 3.69, va: 0, vc: 0, ka: 553, u: '份', g: 30, grp: '豆' },
  { id: 'soybean', n: '黄豆', a: '大豆', k: 390, p: 35, f: 16, c: 34.2, fi: 15.5, ca: 191, fe: 8.2, zn: 3.34, va: 37, vc: 0, ka: 1503, u: '份', g: 30, grp: '豆' },
  { id: 'edamame', n: '毛豆', a: '枝豆', k: 131, p: 13.1, f: 5, c: 10.5, fi: 4, ca: 135, fe: 3.5, zn: 1.73, va: 22, vc: 27, ka: 478, u: '份', g: 100, grp: '豆' },

  // ---------- 蔬菜 ----------
  { id: 'broccoli', n: '西兰花', a: '绿花菜', k: 36, p: 4.1, f: 0.6, c: 4.3, fi: 1.6, ca: 67, fe: 1, zn: 0.78, va: 1202, vc: 51, ka: 17, u: '份', g: 200, grp: '蔬菜' },
  { id: 'spinach', n: '菠菜', a: '', k: 28, p: 2.6, f: 0.3, c: 4.5, fi: 1.7, ca: 66, fe: 2.9, zn: 0.85, va: 487, vc: 32, ka: 311, u: '份', g: 200, grp: '蔬菜' },
  { id: 'greens', n: '小油菜', a: '油菜,青菜,上海青', k: 25, p: 1.8, f: 0.5, c: 3.8, fi: 1.1, ca: 108, fe: 1.2, zn: 0.33, va: 103, vc: 36, ka: 210, u: '份', g: 200, grp: '蔬菜' },
  { id: 'cabbage', n: '大白菜', a: '白菜', k: 20, p: 1.5, f: 0.1, c: 3.2, fi: 0.8, ca: 50, fe: 0.7, zn: 0.38, va: 20, vc: 31, ka: 130, u: '份', g: 200, grp: '蔬菜' },
  { id: 'carrot', n: '胡萝卜', a: '', k: 39, p: 1, f: 0.2, c: 8.8, fi: 1.1, ca: 32, fe: 1, zn: 0.23, va: 688, vc: 13, ka: 190, u: '根', g: 150, grp: '蔬菜' },
  { id: 'tomato', n: '番茄', a: '西红柿', k: 20, p: 0.9, f: 0.2, c: 4, fi: 0.5, ca: 10, fe: 0.4, zn: 0.13, va: 92, vc: 19, ka: 163, u: '个', g: 150, grp: '蔬菜' },
  { id: 'cucumber', n: '黄瓜', a: '', k: 16, p: 0.8, f: 0.2, c: 2.9, fi: 0.5, ca: 24, fe: 0.5, zn: 0.18, va: 15, vc: 9, ka: 102, u: '根', g: 200, grp: '蔬菜' },
  { id: 'eggplant', n: '茄子', a: '', k: 23, p: 1.1, f: 0.2, c: 4.9, fi: 1.3, ca: 24, fe: 0.5, zn: 0.23, va: 8, vc: 5, ka: 142, u: '份', g: 200, grp: '蔬菜' },
  { id: 'pepper', n: '青椒', a: '柿子椒,彩椒', k: 22, p: 1.4, f: 0.3, c: 5.4, fi: 1.4, ca: 14, fe: 0.8, zn: 0.19, va: 57, vc: 72, ka: 209, u: '个', g: 80, grp: '蔬菜' },
  { id: 'lotus', n: '莲藕', a: '藕', k: 73, p: 1.9, f: 0.2, c: 16.4, fi: 1.2, ca: 39, fe: 1.4, zn: 0.23, va: 3, vc: 44, ka: 243, u: '份', g: 200, grp: '蔬菜' },
  { id: 'mushroom', n: '香菇', a: '蘑菇', k: 26, p: 2.2, f: 0.3, c: 5.2, fi: 3.3, ca: 2, fe: 0.3, zn: 0.66, va: 0, vc: 1, ka: 20, u: '份', g: 100, grp: '蔬菜' },
  { id: 'woodEar', n: '木耳', a: '黑木耳', k: 27, p: 1.5, f: 0.2, c: 6, fi: 2.6, ca: 34, fe: 5.5, zn: 0.53, va: 3, vc: 1, ka: 52, u: '份', g: 50, grp: '蔬菜' },
  { id: 'kelp', n: '海带', a: '', k: 14, p: 1.2, f: 0.1, c: 2.1, fi: 0.5, ca: 46, fe: 0.9, zn: 0.16, va: 0, vc: 0, ka: 246, u: '份', g: 100, grp: '蔬菜' },
  { id: 'beanSprout', n: '豆芽', a: '绿豆芽,黄豆芽', k: 18, p: 2.1, f: 0.1, c: 2.9, fi: 0.8, ca: 9, fe: 0.6, zn: 0.35, va: 3, vc: 8, ka: 68, u: '份', g: 200, grp: '蔬菜' },
  { id: 'winterMelon', n: '冬瓜', a: '', k: 12, p: 0.4, f: 0.2, c: 2.6, fi: 0.7, ca: 19, fe: 0.2, zn: 0.07, va: 13, vc: 18, ka: 78, u: '份', g: 200, grp: '蔬菜' },
  { id: 'pumpkin', n: '南瓜', a: '', k: 23, p: 0.7, f: 0.1, c: 5.3, fi: 0.8, ca: 16, fe: 0.4, zn: 0.14, va: 148, vc: 8, ka: 145, u: '份', g: 200, grp: '蔬菜' },
  { id: 'onion', n: '洋葱', a: '', k: 40, p: 1.1, f: 0.2, c: 9, fi: 0.9, ca: 24, fe: 0.6, zn: 0.23, va: 3, vc: 8, ka: 147, u: '个', g: 150, grp: '蔬菜' },
  { id: 'lettuce', n: '生菜', a: '', k: 15, p: 1.3, f: 0.3, c: 2, fi: 0.7, ca: 34, fe: 0.9, zn: 0.27, va: 298, vc: 13, ka: 170, u: '份', g: 100, grp: '蔬菜' },
  { id: 'cauliflower', n: '菜花', a: '花菜,西兰花白', k: 24, p: 2.1, f: 0.2, c: 4.6, fi: 1.2, ca: 23, fe: 1.1, zn: 0.38, va: 5, vc: 61, ka: 200, u: '份', g: 200, grp: '蔬菜' },
  { id: 'asparagus', n: '芦笋', a: '', k: 22, p: 2.6, f: 0.1, c: 4.9, fi: 1.9, ca: 10, fe: 1.4, zn: 0.41, va: 38, vc: 45, ka: 213, u: '份', g: 150, grp: '蔬菜' },
  { id: 'okra', n: '秋葵', a: '', k: 25, p: 1.8, f: 0.2, c: 6.2, fi: 1.8, ca: 45, fe: 0.6, zn: 0.6, va: 26, vc: 21, ka: 200, u: '份', g: 150, grp: '蔬菜' },
  { id: 'celery', n: '芹菜', a: '', k: 22, p: 1.2, f: 0.2, c: 4.5, fi: 1.2, ca: 80, fe: 1.2, zn: 0.24, va: 57, vc: 8, ka: 206, u: '份', g: 150, grp: '蔬菜' },
  { id: 'leek', n: '韭菜', a: '', k: 26, p: 2.4, f: 0.4, c: 4.6, fi: 1.4, ca: 42, fe: 1.6, zn: 0.43, va: 235, vc: 24, ka: 247, u: '份', g: 150, grp: '蔬菜' },
  { id: 'bitterMelon', n: '苦瓜', a: '凉瓜', k: 22, p: 1, f: 0.1, c: 4.9, fi: 1.4, ca: 14, fe: 0.7, zn: 0.36, va: 17, vc: 56, ka: 256, u: '份', g: 200, grp: '蔬菜' },
  { id: 'loofah', n: '丝瓜', a: '', k: 20, p: 1, f: 0.2, c: 4.2, fi: 0.6, ca: 14, fe: 0.4, zn: 0.21, va: 15, vc: 5, ka: 115, u: '份', g: 200, grp: '蔬菜' },
  { id: 'zucchini', n: '西葫芦', a: '', k: 19, p: 0.8, f: 0.2, c: 3.8, fi: 0.6, ca: 15, fe: 0.3, zn: 0.12, va: 5, vc: 6, ka: 92, u: '份', g: 200, grp: '蔬菜' },
  { id: 'yam', n: '山药', a: '', k: 57, p: 1.9, f: 0.2, c: 12.4, fi: 0.8, ca: 16, fe: 0.3, zn: 0.27, va: 3, vc: 5, ka: 213, u: '份', g: 150, grp: '蔬菜' },
  { id: 'taro', n: '芋头', a: '', k: 79, p: 2.2, f: 0.2, c: 18.1, fi: 1, ca: 36, fe: 1, zn: 0.49, va: 27, vc: 6, ka: 378, u: '份', g: 150, grp: '蔬菜' },
  { id: 'pea', n: '豌豆', a: '', k: 105, p: 7.4, f: 0.3, c: 21.2, fi: 3, ca: 21, fe: 1.7, zn: 1.29, va: 37, vc: 14, ka: 332, u: '份', g: 100, grp: '蔬菜' },
  { id: 'cabbagePurple', n: '紫甘蓝', a: '紫包菜', k: 25, p: 1.2, f: 0.2, c: 6.2, fi: 3, ca: 31, fe: 0.6, zn: 0.25, va: 12, vc: 26, ka: 243, u: '份', g: 150, grp: '蔬菜' },
  { id: 'crownDaisy', n: '茼蒿', a: '', k: 24, p: 1.9, f: 0.3, c: 3.9, fi: 1.2, ca: 73, fe: 2.5, zn: 0.35, va: 252, vc: 18, ka: 220, u: '份', g: 150, grp: '蔬菜' },
  { id: 'waterSpinach', n: '空心菜', a: '', k: 20, p: 2.2, f: 0.3, c: 3.6, fi: 1.4, ca: 99, fe: 2.3, zn: 0.39, va: 253, vc: 25, ka: 243, u: '份', g: 200, grp: '蔬菜' },
  { id: 'radish', n: '白萝卜', a: '萝卜', k: 23, p: 0.9, f: 0.1, c: 5, fi: 1, ca: 36, fe: 0.5, zn: 0.3, va: 3, vc: 21, ka: 173, u: '份', g: 200, grp: '蔬菜' },
  { id: 'bamboo', n: '竹笋', a: '笋', k: 23, p: 2.6, f: 0.2, c: 3.6, fi: 1.8, ca: 9, fe: 0.5, zn: 0.33, va: 0, vc: 5, ka: 389, u: '份', g: 150, grp: '蔬菜' },
  { id: 'greenBean', n: '四季豆', a: '豆角', k: 31, p: 2, f: 0.4, c: 5.7, fi: 1.5, ca: 42, fe: 1.5, zn: 0.23, va: 35, vc: 6, ka: 123, u: '份', g: 200, grp: '蔬菜' },
  { id: 'snowPea', n: '荷兰豆', a: '', k: 30, p: 2.5, f: 0.3, c: 4.9, fi: 1.4, ca: 51, fe: 0.9, zn: 0.5, va: 80, vc: 16, ka: 116, u: '份', g: 150, grp: '蔬菜' },

  // ---------- 水果 ----------
  { id: 'apple', n: '苹果', a: '', k: 53, p: 0.2, f: 0.2, c: 13.5, fi: 1.2, ca: 4, fe: 0.6, zn: 0.19, va: 3, vc: 4, ka: 119, u: '个', g: 200, grp: '水果' },
  { id: 'banana', n: '香蕉', a: '', k: 93, p: 1.4, f: 0.2, c: 22, fi: 1.2, ca: 7, fe: 0.4, zn: 0.18, va: 10, vc: 8, ka: 256, u: '根', g: 120, grp: '水果' },
  { id: 'orange', n: '橙子', a: '', k: 48, p: 0.8, f: 0.2, c: 11.1, fi: 0.6, ca: 20, fe: 0.4, zn: 0.14, va: 27, vc: 33, ka: 159, u: '个', g: 200, grp: '水果' },
  { id: 'mandarin', n: '橘子', a: '柑橘,桔子', k: 51, p: 0.7, f: 0.2, c: 11.9, fi: 0.4, ca: 35, fe: 0.2, zn: 0.08, va: 148, vc: 28, ka: 154, u: '个', g: 100, grp: '水果' },
  { id: 'kiwi', n: '猕猴桃', a: '奇异果', k: 61, p: 0.8, f: 0.6, c: 14.5, fi: 2.6, ca: 27, fe: 1.2, zn: 0.57, va: 22, vc: 62, ka: 144, u: '个', g: 100, grp: '水果' },
  { id: 'grape', n: '葡萄', a: '', k: 45, p: 0.5, f: 0.2, c: 10.3, fi: 0.4, ca: 5, fe: 0.4, zn: 0.18, va: 8, vc: 25, ka: 104, u: '份', g: 150, grp: '水果' },
  { id: 'watermelon', n: '西瓜', a: '', k: 31, p: 0.6, f: 0.1, c: 7.9, fi: 0.3, ca: 8, fe: 0.3, zn: 0.1, va: 75, vc: 6, ka: 87, u: '份', g: 300, grp: '水果' },
  { id: 'pear', n: '梨', a: '雪梨', k: 51, p: 0.4, f: 0.2, c: 13.3, fi: 3.1, ca: 9, fe: 0.5, zn: 0.46, va: 6, vc: 6, ka: 92, u: '个', g: 200, grp: '水果' },
  { id: 'peach', n: '桃', a: '桃子', k: 42, p: 0.9, f: 0.1, c: 12.2, fi: 1.3, ca: 6, fe: 0.8, zn: 0.34, va: 3, vc: 7, ka: 166, u: '个', g: 150, grp: '水果' },
  { id: 'strawberry', n: '草莓', a: '', k: 32, p: 1, f: 0.2, c: 7.1, fi: 1.1, ca: 18, fe: 1.8, zn: 0.14, va: 5, vc: 47, ka: 131, u: '份', g: 150, grp: '水果' },
  { id: 'blueberry', n: '蓝莓', a: '', k: 57, p: 0.7, f: 0.3, c: 14.5, fi: 2.4, ca: 6, fe: 0.3, zn: 0.16, va: 3, vc: 9.7, ka: 77, u: '份', g: 100, grp: '水果' },
  { id: 'mango', n: '芒果', a: '', k: 35, p: 0.6, f: 0.2, c: 8.3, fi: 1.3, ca: 0, fe: 0.2, zn: 0.09, va: 150, vc: 23, ka: 138, u: '个', g: 200, grp: '水果' },
  { id: 'dragon', n: '火龙果', a: '', k: 55, p: 1.1, f: 0.2, c: 13.3, fi: 1.6, ca: 7, fe: 0.3, zn: 0.29, va: 0, vc: 3, ka: 20, u: '个', g: 300, grp: '水果' },
  { id: 'litchi', n: '荔枝', a: '', k: 71, p: 0.9, f: 0.2, c: 16.6, fi: 0.5, ca: 2, fe: 0.4, zn: 0.17, va: 2, vc: 41, ka: 151, u: '份', g: 100, grp: '水果' },
  { id: 'pomelo', n: '柚子', a: '', k: 42, p: 0.8, f: 0.2, c: 9.5, fi: 0.4, ca: 4, fe: 0.3, zn: 0.4, va: 2, vc: 23, ka: 119, u: '份', g: 200, grp: '水果' },
  { id: 'cantaloupe', n: '哈密瓜', a: '甜瓜', k: 34, p: 0.5, f: 0.1, c: 7.9, fi: 0.2, ca: 4, fe: 0, zn: 0.13, va: 153, vc: 12, ka: 190, u: '份', g: 200, grp: '水果' },
  { id: 'pineapple', n: '菠萝', a: '凤梨', k: 44, p: 0.5, f: 0.1, c: 10.8, fi: 1.3, ca: 12, fe: 0.6, zn: 0.14, va: 3, vc: 18, ka: 113, u: '份', g: 150, grp: '水果' },
  { id: 'cherry', n: '樱桃', a: '车厘子', k: 46, p: 1.1, f: 0.2, c: 10.2, fi: 0.3, ca: 11, fe: 0.4, zn: 0.23, va: 35, vc: 10, ka: 232, u: '份', g: 100, grp: '水果' },
  { id: 'pomegranate', n: '石榴', a: '', k: 72, p: 1.4, f: 0.2, c: 18.7, fi: 4.8, ca: 9, fe: 0.3, zn: 0.19, va: 0, vc: 9, ka: 231, u: '个', g: 200, grp: '水果' },
  { id: 'persimmon', n: '柿子', a: '', k: 74, p: 0.4, f: 0.1, c: 18.5, fi: 1.4, ca: 9, fe: 0.2, zn: 0.08, va: 20, vc: 30, ka: 151, u: '个', g: 150, grp: '水果' },
  { id: 'hawthorn', n: '山楂', a: '', k: 102, p: 0.5, f: 0.6, c: 25.1, fi: 3.1, ca: 52, fe: 0.9, zn: 0.28, va: 8, vc: 53, ka: 299, u: '份', g: 100, grp: '水果' },
  { id: 'lemon', n: '柠檬', a: '', k: 37, p: 1.1, f: 1.2, c: 6.2, fi: 1.3, ca: 101, fe: 0.8, zn: 0.65, va: 3, vc: 22, ka: 209, u: '个', g: 100, grp: '水果' },
  { id: 'avocado', n: '牛油果', a: '鳄梨', k: 171, p: 2, f: 15.3, c: 7.4, fi: 2.1, ca: 11, fe: 0.6, zn: 0.6, va: 11, vc: 8, ka: 599, u: '个', g: 150, grp: '水果' },
  { id: 'coconut', n: '椰子', a: '', k: 241, p: 4, f: 12.1, c: 31.3, fi: 4.7, ca: 14, fe: 1.8, zn: 0.92, va: 0, vc: 6, ka: 356, u: '份', g: 100, grp: '水果' },

  // ---------- 坚果 ----------
  { id: 'peanut', n: '花生', a: '花生米', k: 574, p: 24.8, f: 44.3, c: 21.7, fi: 5.5, ca: 39, fe: 2.1, zn: 2.5, va: 5, vc: 2, ka: 587, u: '份', g: 20, grp: '坚果' },
  { id: 'walnut', n: '核桃', a: '', k: 646, p: 14.9, f: 58.8, c: 19.1, fi: 9.5, ca: 56, fe: 2.7, zn: 2.17, va: 5, vc: 1, ka: 385, u: '个', g: 10, grp: '坚果' },
  { id: 'almond', n: '杏仁', a: '巴旦木', k: 578, p: 22.5, f: 45.4, c: 23.9, fi: 8, ca: 97, fe: 2.2, zn: 3.5, va: 0, vc: 0, ka: 733, u: '份', g: 20, grp: '坚果' },
  { id: 'sunflower', n: '瓜子', a: '葵花子', k: 606, p: 22.6, f: 52.8, c: 17.3, fi: 4.5, ca: 72, fe: 5.9, zn: 6.1, va: 5, vc: 0, ka: 562, u: '份', g: 20, grp: '坚果' },
  { id: 'cashew', n: '腰果', a: '', k: 559, p: 17.3, f: 36.7, c: 41.6, fi: 3.6, ca: 26, fe: 4.8, zn: 4.3, va: 8, vc: 0, ka: 503, u: '份', g: 20, grp: '坚果' },
  { id: 'sesame', n: '芝麻酱', a: '', k: 630, p: 19.2, f: 52.7, c: 22.7, fi: 5.9, ca: 1170, fe: 50.3, zn: 4, va: 3, vc: 0, ka: 342, u: '勺', g: 15, grp: '坚果' },

  // ---------- 饮料 ----------
  { id: 'cola', n: '可乐', a: '汽水', k: 43, p: 0, f: 0, c: 10.8, fi: 0, ca: 4, fe: 0.1, zn: 0.02, va: 0, vc: 0, ka: 2, u: '罐', g: 330, grp: '饮料' },
  { id: 'sprite', n: '雪碧', a: '七喜', k: 40, p: 0, f: 0, c: 10, fi: 0, ca: 2, fe: 0, zn: 0, va: 0, vc: 0, ka: 2, u: '罐', g: 330, grp: '饮料' },
  { id: 'milkTea', n: '奶茶', a: '珍珠奶茶', k: 70, p: 1.2, f: 2, c: 12, fi: 0, ca: 30, fe: 0.2, zn: 0.2, va: 10, vc: 0, ka: 60, u: '杯', g: 500, grp: '饮料' },
  { id: 'juice', n: '果汁', a: '橙汁', k: 45, p: 0.7, f: 0.2, c: 10.4, fi: 0.1, ca: 10, fe: 0.2, zn: 0.05, va: 8, vc: 30, ka: 180, u: '杯', g: 250, grp: '饮料' },
  { id: 'beer', n: '啤酒', a: '', k: 32, p: 0.4, f: 0, c: 3.1, fi: 0, ca: 9, fe: 0.1, zn: 0.05, va: 0, vc: 0, ka: 40, u: '瓶', g: 500, grp: '饮料' },
  { id: 'baijiu', n: '白酒', a: '', k: 298, p: 0, f: 0, c: 0, fi: 0, ca: 0, fe: 0, zn: 0, va: 0, vc: 0, ka: 0, u: '两', g: 50, grp: '饮料' },
  { id: 'coffee', n: '美式咖啡', a: '黑咖啡,咖啡', k: 2, p: 0.1, f: 0, c: 0.3, fi: 0, ca: 2, fe: 0, zn: 0, va: 0, vc: 0, ka: 50, u: '杯', g: 300, grp: '饮料' },
  { id: 'latte', n: '拿铁', a: '牛奶咖啡', k: 55, p: 2.8, f: 3, c: 4.5, fi: 0, ca: 80, fe: 0.1, zn: 0.3, va: 20, vc: 0, ka: 150, u: '杯', g: 350, grp: '饮料' },
  { id: 'tea', n: '茶', a: '绿茶,红茶,无糖茶', k: 1, p: 0, f: 0, c: 0.2, fi: 0, ca: 3, fe: 0, zn: 0, va: 0, vc: 0, ka: 10, u: '杯', g: 300, grp: '饮料' },
  { id: 'energyDrink', n: '功能饮料', a: '能量饮料', k: 45, p: 0, f: 0, c: 11, fi: 0, ca: 5, fe: 0, zn: 0, va: 0, vc: 0, ka: 10, u: '罐', g: 250, grp: '饮料' },
  { id: 'coconutWater', n: '椰汁', a: '椰子水', k: 60, p: 0.6, f: 2.5, c: 8.5, fi: 0.2, ca: 20, fe: 0.3, zn: 0.2, va: 0, vc: 2, ka: 200, u: '杯', g: 250, grp: '饮料' },

  // ---------- 零食 ----------
  { id: 'chips', n: '薯片', a: '', k: 548, p: 6.6, f: 37.6, c: 49.7, fi: 4.7, ca: 50, fe: 1.5, zn: 1.2, va: 0, vc: 10, ka: 1000, u: '袋', g: 70, grp: '零食' },
  { id: 'biscuit', n: '饼干', a: '', k: 435, p: 9, f: 12.7, c: 70, fi: 2, ca: 70, fe: 2, zn: 1, va: 0, vc: 0, ka: 150, u: '块', g: 10, grp: '零食' },
  { id: 'chocolate', n: '巧克力', a: '', k: 589, p: 4.3, f: 40.1, c: 51.9, fi: 3.4, ca: 111, fe: 1.7, zn: 1.5, va: 0, vc: 0, ka: 400, u: '块', g: 20, grp: '零食' },
  { id: 'cake', n: '蛋糕', a: '', k: 348, p: 6, f: 13.9, c: 51, fi: 0.9, ca: 60, fe: 1.5, zn: 0.8, va: 60, vc: 0, ka: 120, u: '块', g: 80, grp: '零食' },
  { id: 'iceCream', n: '冰淇淋', a: '雪糕', k: 207, p: 3.5, f: 11, c: 23.6, fi: 0, ca: 126, fe: 0.5, zn: 0.6, va: 50, vc: 0, ka: 200, u: '个', g: 100, grp: '零食' },
  { id: 'instantNoodle', n: '方便面', a: '泡面', k: 473, p: 9.5, f: 21.1, c: 61.6, fi: 1.5, ca: 50, fe: 4.1, zn: 1.5, va: 0, vc: 0, ka: 120, u: '包', g: 100, grp: '零食' },
  { id: 'cracker', n: '苏打饼干', a: '', k: 408, p: 8.4, f: 7.7, c: 76, fi: 1.5, ca: 60, fe: 2, zn: 0.9, va: 0, vc: 0, ka: 130, u: '片', g: 8, grp: '零食' },
  { id: 'popcorn', n: '爆米花', a: '', k: 387, p: 8, f: 4.5, c: 78, fi: 10, ca: 10, fe: 2, zn: 1.5, va: 0, vc: 0, ka: 300, u: '份', g: 50, grp: '零食' },
  { id: 'seaweed', n: '海苔', a: '', k: 177, p: 26.7, f: 1.1, c: 19.4, fi: 10, ca: 264, fe: 12, zn: 2.5, va: 200, vc: 20, ka: 1790, u: '包', g: 5, grp: '零食' },
  { id: 'raisin', n: '葡萄干', a: '', k: 341, p: 2.5, f: 0.4, c: 83.4, fi: 1.6, ca: 52, fe: 9.1, zn: 0.18, va: 0, vc: 5, ka: 995, u: '份', g: 30, grp: '零食' },
  { id: 'driedMango', n: '芒果干', a: '', k: 320, p: 2, f: 1, c: 76, fi: 2.5, ca: 30, fe: 0.8, zn: 0.4, va: 100, vc: 10, ka: 500, u: '份', g: 30, grp: '零食' },
  { id: 'jelly', n: '果冻', a: '', k: 60, p: 0.3, f: 0, c: 15, fi: 0.2, ca: 10, fe: 0.1, zn: 0, va: 0, vc: 0, ka: 10, u: '个', g: 30, grp: '零食' },
  { id: 'mooncake', n: '月饼', a: '', k: 420, p: 6, f: 18, c: 58, fi: 1, ca: 40, fe: 2, zn: 1, va: 30, vc: 0, ka: 150, u: '个', g: 100, grp: '零食' },
  { id: 'yolkPastry', n: '蛋黄酥', a: '', k: 400, p: 7, f: 22, c: 44, fi: 1, ca: 40, fe: 1.5, zn: 1, va: 80, vc: 0, ka: 120, u: '个', g: 60, grp: '零食' },

  // ---------- 常见菜 ----------
  { id: 'tomatoEgg', n: '番茄炒蛋', a: '西红柿炒鸡蛋', k: 86, p: 4.5, f: 6.2, c: 3.5, fi: 0.8, ca: 30, fe: 1.2, zn: 0.6, va: 120, vc: 12, ka: 200, u: '份', g: 250, grp: '菜' },
  { id: 'braisedPork', n: '红烧肉', a: '', k: 480, p: 8.5, f: 46, c: 6, fi: 0.2, ca: 10, fe: 1.2, zn: 1.1, va: 10, vc: 0, ka: 120, u: '份', g: 150, grp: '菜' },
  { id: 'kungpao', n: '宫保鸡丁', a: '', k: 180, p: 12, f: 12, c: 6, fi: 1, ca: 25, fe: 1.5, zn: 1, va: 20, vc: 5, ka: 200, u: '份', g: 200, grp: '菜' },
  { id: 'yuxiang', n: '鱼香肉丝', a: '', k: 175, p: 10, f: 12, c: 7, fi: 1, ca: 30, fe: 1.8, zn: 1.2, va: 25, vc: 6, ka: 180, u: '份', g: 200, grp: '菜' },
  { id: 'mapo', n: '麻婆豆腐', a: '', k: 120, p: 7, f: 8.5, c: 4.5, fi: 0.8, ca: 90, fe: 2, zn: 0.9, va: 10, vc: 2, ka: 150, u: '份', g: 250, grp: '菜' },
  { id: 'huangmenji', n: '黄焖鸡', a: '黄焖鸡米饭', k: 150, p: 13, f: 9, c: 5, fi: 0.5, ca: 20, fe: 1.5, zn: 1.3, va: 30, vc: 3, ka: 180, u: '份', g: 350, grp: '菜' },
  { id: 'beefNoodle', n: '牛肉面', a: '', k: 110, p: 5.5, f: 2.5, c: 17, fi: 0.8, ca: 15, fe: 1.2, zn: 1, va: 8, vc: 2, ka: 80, u: '碗', g: 450, grp: '菜' },
  { id: 'malatang', n: '麻辣烫', a: '', k: 90, p: 5, f: 5.5, c: 6, fi: 1, ca: 40, fe: 2, zn: 1.2, va: 40, vc: 10, ka: 150, u: '份', g: 400, grp: '菜' },
  { id: 'hotpot', n: '火锅', a: '清汤火锅', k: 110, p: 8, f: 7, c: 4, fi: 1, ca: 40, fe: 2, zn: 1.5, va: 30, vc: 8, ka: 180, u: '份', g: 300, grp: '菜' },
  { id: 'friedChicken', n: '炸鸡', a: '炸鸡块', k: 279, p: 19, f: 18, c: 10, fi: 0.5, ca: 20, fe: 1.5, zn: 1.4, va: 30, vc: 0, ka: 240, u: '份', g: 150, grp: '菜' },
  { id: 'burger', n: '汉堡', a: '汉堡包', k: 250, p: 12, f: 10, c: 28, fi: 1.5, ca: 60, fe: 2, zn: 1.5, va: 20, vc: 3, ka: 200, u: '个', g: 150, grp: '菜' },
  { id: 'pizza', n: '披萨', a: '比萨', k: 266, p: 11, f: 10, c: 33, fi: 1.8, ca: 180, fe: 2, zn: 1.4, va: 60, vc: 5, ka: 180, u: '块', g: 100, grp: '菜' },
  { id: 'sandwich', n: '三明治', a: '', k: 240, p: 10, f: 9, c: 29, fi: 1.5, ca: 80, fe: 2, zn: 1.2, va: 30, vc: 5, ka: 150, u: '个', g: 120, grp: '菜' },
  { id: 'salad', n: '蔬菜沙拉', a: '沙拉', k: 60, p: 2, f: 4, c: 4, fi: 1.5, ca: 40, fe: 1, zn: 0.5, va: 150, vc: 20, ka: 250, u: '份', g: 200, grp: '菜' },
  { id: 'stirVeg', n: '清炒时蔬', a: '炒青菜', k: 70, p: 2, f: 5, c: 4, fi: 1.5, ca: 50, fe: 1, zn: 0.5, va: 100, vc: 20, ka: 200, u: '份', g: 200, grp: '菜' },
  { id: 'braisedFish', n: '红烧鱼', a: '', k: 130, p: 14, f: 7, c: 3, fi: 0.3, ca: 40, fe: 1, zn: 1, va: 20, vc: 0, ka: 250, u: '份', g: 200, grp: '菜' },
  { id: 'steamedFish', n: '清蒸鱼', a: '', k: 105, p: 17, f: 4, c: 1, fi: 0.2, ca: 50, fe: 1, zn: 1.2, va: 15, vc: 0, ka: 280, u: '份', g: 200, grp: '菜' },
  { id: 'chickenSoup', n: '鸡汤', a: '', k: 45, p: 4, f: 3, c: 1, fi: 0, ca: 10, fe: 0.5, zn: 0.4, va: 10, vc: 0, ka: 80, u: '碗', g: 300, grp: '菜' },
  { id: 'eggSoup', n: '蛋花汤', a: '', k: 30, p: 2, f: 1.5, c: 2, fi: 0, ca: 20, fe: 0.5, zn: 0.3, va: 30, vc: 0, ka: 60, u: '碗', g: 300, grp: '菜' },
  { id: 'porkCongee', n: '皮蛋瘦肉粥', a: '', k: 60, p: 3, f: 2, c: 8, fi: 0.2, ca: 15, fe: 1, zn: 0.5, va: 20, vc: 0, ka: 60, u: '碗', g: 350, grp: '菜' },
  { id: 'riceNoodleSoup', n: '米线', a: '过桥米线', k: 110, p: 4, f: 2.5, c: 18, fi: 0.8, ca: 15, fe: 1, zn: 0.7, va: 10, vc: 3, ka: 70, u: '碗', g: 450, grp: '菜' },
  { id: 'whiteCutChicken', n: '白切鸡', a: '', k: 190, p: 20, f: 12, c: 0, fi: 0, ca: 10, fe: 1.2, zn: 1.4, va: 40, vc: 0, ka: 250, u: '份', g: 150, grp: '菜' },
  { id: 'twiceCookedPork', n: '回锅肉', a: '', k: 380, p: 10, f: 35, c: 6, fi: 0.8, ca: 20, fe: 1.5, zn: 1.3, va: 30, vc: 8, ka: 200, u: '份', g: 150, grp: '菜' },
  { id: 'diSanXian', n: '地三鲜', a: '', k: 180, p: 2.5, f: 13, c: 13, fi: 2, ca: 30, fe: 1, zn: 0.4, va: 60, vc: 25, ka: 300, u: '份', g: 250, grp: '菜' },
  { id: 'sourFish', n: '酸菜鱼', a: '水煮鱼', k: 140, p: 13, f: 8, c: 4, fi: 0.8, ca: 40, fe: 1.2, zn: 1, va: 20, vc: 5, ka: 250, u: '份', g: 300, grp: '菜' },
  { id: 'curryChicken', n: '咖喱鸡', a: '', k: 150, p: 11, f: 9, c: 6, fi: 1, ca: 25, fe: 1.3, zn: 1.1, va: 60, vc: 4, ka: 200, u: '份', g: 250, grp: '菜' },
  { id: 'skewer', n: '烤串', a: '烧烤', k: 250, p: 18, f: 17, c: 5, fi: 0.5, ca: 20, fe: 2, zn: 2, va: 15, vc: 0, ka: 250, u: '串', g: 30, grp: '菜' },
  { id: 'oden', n: '关东煮', a: '', k: 80, p: 6, f: 4, c: 5, fi: 0.8, ca: 30, fe: 1, zn: 0.8, va: 15, vc: 3, ka: 180, u: '份', g: 200, grp: '菜' },

  // ---------- 调味 / 补记 ----------
  { id: 'oil', n: '烹调油', a: '食用油,植物油,花生油,菜籽油,橄榄油', k: 899, p: 0, f: 99.9, c: 0, fi: 0, ca: 9, fe: 0.1, zn: 0, va: 0, vc: 0, ka: 1, u: '勺', g: 10, grp: '调味' },
  { id: 'sugar', n: '白糖', a: '白砂糖,糖', k: 400, p: 0, f: 0, c: 99.9, fi: 0, ca: 20, fe: 0.6, zn: 0.1, va: 0, vc: 0, ka: 5, u: '勺', g: 10, grp: '调味' },
  { id: 'dressing', n: '沙拉酱', a: '蛋黄酱', k: 700, p: 1, f: 76, c: 3, fi: 0, ca: 10, fe: 0.3, zn: 0.2, va: 50, vc: 0, ka: 30, u: '勺', g: 15, grp: '调味' }
];

/* ---------------- 匹配 ---------------- */

function normKey(s) {
  return String(s == null ? '' : s)
    .toLowerCase()
    .replace(/[\s\u3000]+/g, '')
    .replace(/[（(].*?[）)]/g, '')
    .replace(/[，,。.、!！?？:：;；'"“”‘’]/g, '');
}

/* 去掉「清炒」「红烧」这类做法词，但保留「番茄炒蛋」这种本身是菜名的 */
const COOK_WORDS = ['清炒', '爆炒', '小炒', '干煸', '红烧', '清蒸', '水煮', '油炸', '香煎', '凉拌', '卤', '烤', '炖', '焖'];

function variants(name) {
  const base = normKey(name);
  const out = new Set([base]);
  for (const w of COOK_WORDS) {
    if (base.length > w.length + 1 && base.startsWith(w)) out.add(base.slice(w.length));
    if (base.length > w.length + 1 && base.endsWith(w)) out.add(base.slice(0, -w.length));
  }
  // 「一份黄焖鸡米饭」这种带量词的，去掉前缀
  const m = base.match(/^[一二两三四五六七八九十几半\d]+(份|碗|个|杯|盘|根|串|块|片|袋|包|瓶|罐|只|条|勺)?/);
  if (m && m[0].length < base.length - 1) out.add(base.slice(m[0].length));
  return [...out].filter(Boolean);
}

function makeIndex() {
  const index = new Map();
  for (const f of FOODS) {
    index.set(normKey(f.n), f);
    for (const a of String(f.a || '').split(',')) {
      const k = normKey(a);
      if (k) index.set(k, f);
    }
    index.set(normKey(f.id), f);
  }
  return index;
}
const INDEX = makeIndex();

/**
 * 找一个食物。命中返回 {food, score}，score 0~1。
 * 先精确（含别名），再「包含关系」，最后退回最长公共子串比例。
 */

/* 词根后面再接这些字，基本就是另一种产品了：
   「蛋白」+「粉」= 蛋白粉，不是蛋清；「鸡蛋」+「饼」= 鸡蛋饼，不是鸡蛋。 */
const FORM_TAIL = /[粉浆露饮汁奶粉水茶酒膏丸片棒饼糕卷酱精干]$/;

/* key 能不能出现在更长的 k 里。两种必须断开：
   ① 词根 + 产品形态（蛋白粉 / 鸡蛋饼 / 土豆片）
   ② 两段各自都是食物名，是复合词（草莓牛奶 / 鸡胸肉沙拉 / 牛肉汉堡） */
function embedOk(k, key) {
  if (k === key) return true;
  const extra = k.replace(key, '');
  if (!extra) return true;
  if (FORM_TAIL.test(k) && !FORM_TAIL.test(key) && extra.length <= 2) return false;
  if (extra.length >= 2 && INDEX.has(extra)) return false;
  return true;
}

function lookup(name) {
  const keys = variants(name);
  for (const k of keys) {
    const hit = INDEX.get(k);
    if (hit) return { food: hit, score: 1 };
  }

  /* 比的是「重合比例」而不是加权后的分。混着比会退化成「先遍历到谁就用谁」，
     比如「牛肉厚蛋全麦三明治」会先命中「牛肉」，而不是更像的「三明治」。 */
  let best = null;
  for (const k of keys) {
    if (k.length < 2) continue;
    for (const [key, food] of INDEX) {
      if (key.length < 2) continue;
      if (k === key) return { food, score: 1 };
      if ((k.includes(key) || key.includes(k)) && embedOk(k, key)) {
        const ratio = Math.min(key.length, k.length) / Math.max(key.length, k.length);
        if (!best || ratio > best.ratio) best = { food, ratio };
      }
    }
  }
  return best ? { food: best.food, score: 0.6 + best.ratio * 0.3 } : null;
}

module.exports = { FOODS, lookup, normKey, variants, COOK_WORDS };
