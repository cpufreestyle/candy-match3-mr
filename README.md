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

- **MR（immersive-ar）**：进入后 hit-test 蓝环贴合桌面，`select` 放置棋盘，之后射线点选两格交换。
- **VR（immersive-vr）**：棋盘自动摆在面前 1.0 m。
- **桌面 / 手机浏览器**：鼠标或手指点选两格。

## 验证

```bash
node scripts/verify-candy-engine.mjs      # 500 局随机对局：可终局、无死局、无死循环
node scripts/verify-candy-scenarios.mjs   # 定点用例：cross / 双彩弹 / 彩弹换色 / 非法交换
```

## 本地跑

```bash
python3 -m http.server 8080
# 打开 http://localhost:8080/webxr/candy.html
# 头显同一局域网打开后加 ?probe=1 可把设备能力写进服务器日志
```

three 已 vendoring（`webxr/vendor/`），不依赖 CDN。
## 多头显兼容（Quest / PICO）

同一份页面按运行时能力适配，不认机型字符串：

- 会话特性 5 档降级梯；参考空间按实际授权退 `local-floor → local`
- 没有 `hit-test`（PICO OS 5 一类）时自动把棋盘摆到视线前方，水平距离夹在 0.42–1.15 m
- Space Pro 默认眼动+捏合、手柄选配：`select + targetRaySpace` 这条路无手柄也能点选换糖
- 性能一律保守基线，`?particles=1.4` 可自行声明加密

```bash
node scripts/verify-candy-device.mjs        # 兼容层 52 断言（三种假运行时）
node scripts/verify-candy-fallback.mjs      # 无 hit-test 路径 16 断言（真实 Chrome）
node scripts/deploy-quest.mjs               # 自动挑 Quest / PICO 的浏览器包名
```

依据与未验证项见 `docs/pico-compat.md`。
