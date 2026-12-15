# 交接（糖果 MR）

> 2026-12-15 更新。工作主目录 = 本仓（独立仓），Pages 从这里发布。主仓 `starcore-ascension` 保留历史副本，并行会话占着 `webxr/index.html` 与主仓 `sw.js`——**提交只用显式路径，禁止 `git add -A`**。

## 当前状态（HEAD = `71273a1`，已推送，线上 = 本仓）

- 清理完成：pipeline 重复 GLB 去重、废弃脚本删除、死代码清除、README 重写、docs 截图压缩；`sw.js` 补 three 依赖闭包（`candy-shell-v11`），**线上离线冷启动 ALL PASS、视觉回归零错位**（上轮已验）。
- **头等工作 = 真机验收「VR/MR 里手柄与手势全无操作」**。用户报「按了不行」，现有证据（`fps:1+worstFrameMs:1` 节流指纹、旧标签页假象）指向旧文档/后台 tab，但**未定论**——因为真 XR 会话至今没在头显上成功建立过。上轮已把三处输入接线修好（关节名 `-metacarpal`、squeeze 挂事件 target、监听移出 sessionstart 防重复绑定），全在 Chromium 合成位姿下 24/36/85 条断言绿，真机差最后一步。
- 三步定论流程（戴上头显后）：① `node scripts/quest-cdp-diag.mjs --open`（会先杀浏览器冷启动 + 轮询等就绪）；② 头显里**先看把手右下角钢印 `orient-1213`**——没有就是旧壳，退出图标再点一次（第二次打开才吃新壳）；③ 按顺序点脉动按钮→扳机放置→握持键转腕→捏板边转腕，看 `session_start / board_placed / orient_grab / orient_apply / orient_no_pose / loop_error / inputs / xr_input`，哪条断在哪段就修哪段。
- `.codely-cli/` 是 IDE 本地配置，已 gitignore，勿提交。

## 一分钟上手

```bash
node scripts/serve-with-probes.mjs 8080
node scripts/verify-candy-pwa.mjs http://localhost:8080        # 全套见 README「验证」
# 真机（戴上头显再跑，摘下时浏览器不加载页面）：
node scripts/quest-cdp-diag.mjs --open                          # CDP 直读页面内部状态
node scripts/quest-acceptance.mjs --coldstart --seconds=180    # 冷启动+判分，落 docs/quest-acceptance.json
```

线上：`https://cpufreestyle.github.io/candy-match3-mr/webxr/candy.html`（sw = `candy-shell-v11`，含 three 依赖闭包）。

## 结构

- `webxr/candy.html` 页面/接线层（版本钢印 `orient-1213` 画在 3D 把手上）
- `webxr/candy-engine.js` 规则 / `candy-fx.js` 特效池 / `candy-hand.js` 捏合判定 / `candy-device.js` 运行时能力与降级 / `xr-orient.js` 三轴旋转+搬动共享逻辑
- `assets/web/` 压缩 GLB（页面实际加载）· `assets/export/` 原始导出 · `pipeline/candy/` 候选图 + `tripo.lock.json` 积分台账（final.glb 与 export 逐字节相同，已去重并 gitignore）
- `scripts/` 全部回归 + 构建（compress/deploy/acceptance/cdp-diag），依赖在 `scripts/package.json`
- 文档：`docs/candy-reposition.md`（重定位+分缓存）· `docs/candy-hand-interaction.md` · `docs/pico-compat.md` · `docs/quest-update-path.md`（旧 worker 挡住新版的三层兜底）

## 已验证（有测试/设备证据）

- 规则 500 局 + 稀有链路定点；手势 31；姿态 36（与 three 对拍 420 组四元数）；抓取端到端 24（真 Chrome 合成控制器/关节）；重定位 17；兼容层 85；兜底 18；视觉回归最大错位 0；离线冷启动全绿（含项目页前缀）；改壳不重下 GLB；挂死旧 SW 的自愈升级链 12。
- Quest 3 真机：Chromium 156、`ar=true vr=true`、压缩资产 4.63MB 走 `assets/web`、2D 窗口 90fps、**浏览器规则：无用户手势不得进沉浸式**（`ladder_try denied: requires user activation`）。
- PICO swan 模拟器：UA 含「like Quest」（识别必须 PICO 优先）；`requestSession('immersive-ar')` 挂死（透视管线未开），会话超时分类已防。

## 未验证（下一位别当成已完成）

1. **真 XR 会话从未在头显上成功建立过**——`environmentBlendMode`、`enabledFeatures`（hit-test/hand-tracking 给不给）、XR 内帧率、真手柄 squeeze、真手捏板边，全部未知。验收就看 `session_start / board_placed / orient_grab / orient_apply / orient_no_pose / loop_error / xr_input / inputs`。
2. Quest 桌面图标：APK 已装（`com.cpufreestyle.candy.mr[.dev]`），但首次「非官方应用」确认框必须戴着头显点一次；`com.oculus.supportedDevices=all` 已声明，能否出坞未证实。
3. 星核页 `index.html` 未换 `xr-orient.js`（并行会话在写 pitch，会撞车）；主仓 `sw.js` 也没有 vendor 闭包修复——他们提交后把这两处移植过去。
4. 捏住把手棋盘实时跟手的「拖拽式」搬动未做（现为点→瞄→点两段式）；锤子道具实体化未做（依赖同一手势原语）。

## 血泪坑（都会静默失效，改动前必读）

- **WebXR 关节名是 `*-finger-metacarpal`**，写成 `-mcp` 不报错、只是永远 null。
- **three 的 `getController(i)` 索引按 inputSource 注册顺序**——开手 tracking 时手占槽，squeeze 要挂在事件 `target` 的对象上。
- **`Cache.has()` 不存在**（只有 match/add/addAll/delete/keys）；误用 = 预缓存全部 reject。
- **`am start -d URL` 的 `&` 必须整体加引号**（否则参数被截，之前几轮 autoxr 根本没执行）；**同一 URL 只切前台不重载**（验收已加 nonce + `--coldstart`）。
- **probe 长行会跨 stdout chunk 被切**——按行解析必须留残余缓冲，否则「有 perf 没 device_info」。
- **`fps:1 + worstFrameMs:1` = 后台标签被节流**，不是渲染慢；先怀疑看的是旧标签。
- **探针宁可少报不可谎报**：Quest 拒绝会话时 Promise 照常 resolve，`autoxr_ok` 必须以 `isPresenting` 为准。
- UA 嗅探（like Quest / OculusBrowser）在 PICO 上必错；机型字符串只做日志标签。

## Tripo 台账

累计消耗约 1,400 积分（余额约 21,345，见 `pipeline/candy/tripo.lock.json` 逐条记录）。faceLimit 是近似值，超 900 面的按 750–800 重跑过。
