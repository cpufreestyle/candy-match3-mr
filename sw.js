/* 糖果消消乐 MR · PWA service worker
 *
 * 目标：Quest「添加到库」后从桌面冷启动可离线进游戏（约 15MB 资产预缓存）。
 * 策略：
 *   - 导航请求（HTML）：network-first —— 保证站点更新后首次打开就拿到新版，
 *     离线时回落缓存的 index.html。
 *   - 其它同源 GET：cache-first + 回填。GLB 的 URL 带页面拼的 ?v=CANDY_ASSET_V，
 *     清单必须与页面一致：升级资产时同时改 CANDY_ASSET_V。
 *   - 跨版本：activate 删除非当前版本的缓存，避免存储翻倍。
 *
 * 壳与资产分成两个缓存，是为了「改一行代码不要重下 4.6MB」：
 *   原先只有一个缓存名，改页面也必须 bump → 整份清单（含 11 个 GLB）重新预缓存，
 *   在头显的 Wi-Fi 上这就是一次明显的等待。拆开后 bump 壳只重下 ~200KB；
 *   资产缓存长期不变，新旧资产靠 URL 上的 ?v= 天然区分（缓存键含查询串）。
 */
const CACHE = 'candy-shell-v11';   // 壳：页面/脚本/图标/清单 —— 改了这些就 bump（v11：补上 three vendor 依赖闭包，此前离线首开必挂）
const ASSETS = 'candy-assets-v1'; // 资产：GLB 与真源 —— 只有换 GLB / 改数值才 bump
const CANDY_ASSET_V = 2;          // 与 webxr/candy.html 的 ASSET_V 保持一致（改了 GLB 两边同时 +1）
/* 站点根从 worker 自身位置推导：仓库站点是 '/'，GitHub 项目页是 '/candy-match3-mr/'。
   写死绝对路径会在项目页下整份预缓存错位——离线首开表现为「断网进不去」。 */
const ROOT = new URL('./', self.location).href;
const U = (p) => ROOT + p.replace(/^\//, '');
const CV = (p) => `${U(p)}?v=${CANDY_ASSET_V}`;

const SHELL = [
  U('/webxr/candy.html'),
  U('/webxr/candy.manifest.json'),
  U('/webxr/icons/candy-192.png'),
  U('/webxr/icons/candy-512.png'),
  U('/webxr/icons/candy-maskable-512.png'),
  U('/webxr/candy-engine.js'),
  U('/webxr/candy-fx.js'),
  U('/webxr/candy-hand.js'),
  U('/webxr/candy-device.js'),
  U('/webxr/xr-orient.js'),   // 棋盘三轴旋转/搬动的共享逻辑（缺了它离线时整个旋转通道不存在）
  // three 依赖闭包（页面 importmap + GLTFLoader→BufferGeometryUtils）：
  // 首次在线加载时 SW 尚未接管，这些模块不会被回填——必须显式预缓存，否则离线首开模块图断裂。
  U('/webxr/vendor/three/build/three.module.js'),
  U('/webxr/vendor/three/examples/jsm/loaders/GLTFLoader.js'),
  U('/webxr/vendor/three/examples/jsm/environments/RoomEnvironment.js'),
  U('/webxr/vendor/three/examples/jsm/utils/BufferGeometryUtils.js'),
];

const ASSET_LIST = [
  CV('/design/candy.shared.json'),   // 版本参数必须与页面请求一致，否则离线首开 fetch 失败
  ...['candy-red', 'candy-blue', 'candy-green', 'candy-yellow', 'candy-purple', 'candy-orange',
      'candy-special-striped-h', 'candy-special-striped-v', 'candy-special-wrapped',
      'candy-special-cross', 'candy-special-color-bomb'].map((n) => CV(`assets/web/${n}.glb`)),
];

self.addEventListener('install', (e) => {
  e.waitUntil((async () => {
    const c = await caches.open(CACHE);
    const ca = await caches.open(ASSETS);
    const results = await Promise.allSettled([
      ...SHELL.map((u) => c.add(new Request(u, { cache: 'reload' }))),      // 壳：总是重取，保证新版本落地
      // Cache 接口没有 has()（只有 match/matchAll/add/addAll/delete/keys）。
      // 用错会 12 项全部 reject：离线首开只能靠运行时回填，真断网就进不去。
      ...ASSET_LIST.map(async (u) => ((await ca.match(u)) ? 'cached' : ca.add(new Request(u, { cache: 'reload' })))), 
    ]);
    const all = [...SHELL, ...ASSET_LIST];
    const failed = all.filter((_, i) => results[i].status === 'rejected');
    // 缺文件要能被发现——离线清单悄悄漏项是最难查的一类问题
    if (failed.length) console.warn('[sw] 预缓存缺失：', failed.map((u) => String(u).split('/').pop()).join(', '));
    console.log(`[sw] install 完成：壳 ${SHELL.length} 项 / 资产 ${ASSET_LIST.length} 项 / 缺 ${failed.length} / 首个资产错误 ${String((results[SHELL.length] || {}).reason || 'none').slice(0, 120)}`);
    self.skipWaiting();
  })());
});

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE && k !== ASSETS).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET' || !req.url.startsWith(self.location.origin)) return;
  const url = new URL(req.url);
  // 只接管游戏相关路径，站点其它内容不受影响
  if (!/(^|\/)(webxr|design|assets)\//.test(url.pathname)) return;   // 项目页站点根是 /candy-match3-mr/，不能写死行首 /

  if (req.mode === 'navigate') {
    const navKey = url.pathname;   // 按页面自身路径缓存：写死 index.html 会让糖果页覆盖星核页
    e.respondWith(
      fetch(req)
        .then((res) => {
          const copy = res.clone();
          caches.open(CACHE).then((c) => c.put(navKey, copy));   // 导航响应属于壳
          return res;
        })
        .catch(() => race(caches.match(navKey), 2500).then((hit) => hit || race(caches.match(U('webxr/index.html')), 2500)))
    );
    return;
  }
  // PICO 浏览器（Chromium 138 / WebLayer）实测：force-stop 之后旧进程写入的缓存条目，
  // 读体可能永不 resolve——命中一旦挂住整页就卡死。所以命中必须限时，超时即退回网络。
  /* 命中上限按体量给：小文件 2.5s 足够，而 400KB 的 GLB 冷读存储（尤其头显的闪存）
     实测会超 2.5s——超了就退网络，离线时直接变成「糖一颗都不出」。 */
  const isBig = /\.(glb|wasm)$/i.test(url.pathname);
  e.respondWith(
    race(caches.match(req), isBig ? 9000 : 2500).then(
      (hit) =>
        hit ||
        race(fetch(req), 12000).then((res) => {
          if (res && res.ok) {
            const copy = res.clone();
            caches.open(pickCache(req.url)).then((c) => c.put(req, copy).catch(() => {}));
          }
          return res;
        })
    )
  );
});

/** 资产走资产缓存，其余走壳缓存 */
function pickCache(u) {
  const p = new URL(u).pathname;
  return /\.(glb|png|jpg)$/.test(p) && !p.includes('/icons/') ? ASSETS
    : /\/design\//.test(p) ? ASSETS : CACHE;
}

/** 给 Cache/Network 操作套一个上限：宁可多走一次网络，也不要永远不返回 */
function race(p, ms) {
  return Promise.race([
    Promise.resolve(p).catch(() => null),
    new Promise((res) => setTimeout(() => res(null), ms)),
  ]);
}
