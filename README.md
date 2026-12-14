# 糖果消消乐 MR（Candy Match 3 MR）

8×8 三消的 Mixed-Reality 原型：WebXR（Quest / PICO 浏览器）+ 桌面回退，全部 3D 糖果资产由 Tripo API 生成。

- 在线试玩（开启 GitHub Pages 后）：`/webxr/candy.html`
- 数值真源：`design/candy.shared.json`（WebXR / 移动端 / Kotlin 三端共读，改数值只改这里）
- 规则引擎：`webxr/candy-engine.js`（纯逻辑，无 DOM 依赖，可单测）
- 资产：`assets/export/candy_*.glb` + `candy.manifest.json`（11 个：6 基础糖 + 5 特殊糖，全部 ≤900 三角面）
- 生成管线：`manifests/candy.json` + `pipeline/candy/`（含 `tripo.lock.json` 逐条积分台账，Tripo 规则要求 API 用量可核验）
- 设计拆解：`docs/`

## 玩法规则（与 2D 版逐条对齐，出处见 shared.json 的 `$src` 行号）

| 事件 | 效果 | 计分 |
|---|---|---|
| 3 连 | 消除 | 30/颗 × combo |
| 4 连 | 消除 + 生成条纹糖 | 120 × combo |
| 5+ 连 | 消除 + 生成彩弹 | 500 × combo |
| 条纹（横/纵） | 清整行 / 整列 | 40/格 × combo |
| 十字糖 | 行 + 列 | 40/格 × combo |
| 包装糖 | 3×3 | 40/格 × combo |
| 特殊糖被波及 | 链式扩散（BFS） | 累加 |
| 双彩弹 | 全屏爆炸 | 40/格 |
| 彩弹 + 条纹 | 同色全体变条纹引爆 | — |
| 无可合对 | 自动洗牌 | — |

单局 30 步，目标 1,000 分；combo 上限 50。非法交换回弹且不消耗步数。

## 交互

- **进入游戏**：Quest 浏览器要求用户手势才能进沉浸式——冷启动会自动尝试，被拦时入口按钮变脉动的「👉 点我进入 MR」，点一次即可。
- **MR（immersive-ar）**：hit-test 蓝环贴桌面，扣扳机放置；没给 hit-test 的运行时自动摆到视线前方。
- **VR（immersive-vr）**：棋盘自动摆在面前 1.0 m、视平线下方。
- **三轴旋转/搬动棋盘**（手柄与手势共用 `webxr/xr-orient.js`）：
  - 手柄：按住**握持键（grip/squeeze）**转手腕即转棋盘（yaw/pitch/roll 全轴），移动即搬动，松开保持姿态；
  - 手势：**捏住棋盘边缘（没糖处）**同样三轴转 + 搬动，张开即放下；
  - 把手：点棋盘近侧「⇄ 移动我」条 → 重新贴面放置（MR 走蓝环，VR 摆视线前方）；
  - 桌面调试键 `M` = 重定位。握着期间扳机/点击不会误落到格子。
- **换糖**：射线/手指点选两格，或捏一颗糖拖到相邻格；规则不因棋盘姿态改变（取格走棋盘局部系）。

## 验证

```bash
# 规则
node scripts/verify-candy-engine.mjs        # 500 局随机对局：可终局、无死局、无死循环
node scripts/verify-candy-scenarios.mjs     # 定点用例：cross / 双彩弹 / 彩弹换色 / 非法交换
# 输入与姿态（全部可在无头显环境跑）
node scripts/verify-candy-hand.mjs          # 手势捏合判定 31 断言（含关节噪声/毛刺/丢失释放）
node scripts/verify-xr-orient.mjs           # 三轴姿态数学 36 断言（与 vendored three 对拍 420 组四元数）
node scripts/verify-xr-grab.mjs             # 抓取→旋转→换糖端到端 24 断言（真 Chrome + 合成控制器/关节）
node scripts/verify-candy-reposition.mjs    # 重定位 17 断言（把手几何/落点/棋局保留）
node scripts/verify-candy-device.mjs        # 兼容层 85 断言（三种假运行时 + Quest 实测行为）
# 页面与部署（需先起服务，见下）
node scripts/verify-candy-fallback.mjs http://localhost:8080/webxr/candy.html   # 无 hit-test 路径
node scripts/verify-candy-visual.mjs  "http://localhost:8080/webxr/candy.html?debug=1" 60  # 真实点击 mesh 一致性
node scripts/verify-candy-pwa.mjs     http://localhost:8080    # 预缓存清单/离线冷启动（清单含 three 依赖闭包）
node scripts/verify-candy-sw-split.mjs                         # 改壳不重下 GLB
node scripts/verify-candy-sw-heal.mjs                          # 挂死旧 SW 的升级自愈链
node scripts/compare-candy-assets.mjs http://localhost:8080    # 压缩资产像素 A/B
```

浏览器类脚本依赖 playwright（`cd scripts && npm i playwright`，脚本自动用系统 Chrome）。

## 本地跑 / 部署

```bash
node scripts/serve-with-probes.mjs 8080      # 静态服务 + probe 汇聚日志
# 打开 http://localhost:8080/webxr/candy.html（?debug=1 暴露测试钩子，?probe=1 上报设备能力）
node scripts/deploy-quest.mjs                # adb 拉起头显浏览器（Quest/PICO 自动挑包名）
node scripts/quest-acceptance.mjs --coldstart --seconds=180   # 真机一键验收：冷启动+判分+落 docs/quest-acceptance.json
node scripts/quest-cdp-diag.mjs --open       # 不依赖探针，直接 CDP 读设备页内部状态
```

**发布约定**：改页面/JS → bump `sw.js` 的 `candy-shell-vN`（只重下 ~200KB 壳）；换 GLB → 同步 `CANDY_ASSET_V`(sw.js) 与页面 `ASSET_V`（重下 4.63MB 资产一次）。GitHub Pages 从 `main` 发布，`webxr/vendor/` 已 vendoring。

three 已 vendoring（`webxr/vendor/`），不依赖 CDN。
## 多头显兼容（Quest / PICO）

同一份页面按运行时能力适配，不认机型字符串：

- 会话特性 5 档降级梯；参考空间按实际授权退 `local-floor → local`
- 没有 `hit-test`（PICO OS 5 一类）时自动把棋盘摆到视线前方，水平距离夹在 0.42–1.15 m
- Space Pro 默认眼动+捏合、手柄选配：`select + targetRaySpace` 这条路无手柄也能点选换糖
- 性能一律保守基线，`?particles=1.4` 可自行声明加密

```bash
node scripts/verify-candy-device.mjs        # 兼容层 85 断言（三种假运行时 + Quest 用户手势规则）
node scripts/verify-candy-fallback.mjs      # 无 hit-test 路径 18 断言（真实 Chrome）
```

依据与未验证项见 `docs/pico-compat.md`。
