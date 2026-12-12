#!/usr/bin/env node
/* 证明「壳 / 资产分缓存」真的让改代码不再重下资产。
   做法：自建服务统计每个路径被请求了几次。
     阶段 A：装 CACHE=candy-shell-vN 的 worker → 资产应当被预缓存（GLB 请求 ≈11）
     阶段 B：只把壳的缓存名 bump（模拟「改了一行页面代码」）→ **GLB 请求必须为 0**
             （旧写法只有一个缓存名，bump 会让整份清单重下 ≈4.6MB）
     阶段 C：断网后仍能离线进游戏（说明没把资产缓存删掉）
   用法：node scripts/verify-candy-sw-split.mjs [站点根]
*/
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = path.resolve(process.argv[2] || path.dirname(path.dirname(fileURLToPath(import.meta.url))));
const PORT = Number(process.env.SPLIT_PORT || 8087);
const count = new Map();
let shellBump = 0;

const MIME = { '.js': 'text/javascript; charset=utf-8', '.html': 'text/html; charset=utf-8', '.json': 'application/json; charset=utf-8', '.glb': 'model/gltf-binary', '.png': 'image/png', '.jpg': 'image/jpeg', '.css': 'text/css' };
const server = http.createServer((req, res) => {
  const u = new URL(req.url, `http://127.0.0.1:${PORT}`);
  const rel = decodeURIComponent(u.pathname).replace(/^\/+/, '') || 'index.html';
  const key = rel.replace(/\?.*$/, '');
  count.set(key, (count.get(key) || 0) + 1);
  if (key === 'sw.js') {
    let src = fs.readFileSync(path.join(ROOT, 'sw.js'), 'utf8');
    if (shellBump) src = src.replace(/const CACHE = '([^']+)'/, (m, n) => `const CACHE = '${n}-bumped'`);
    res.writeHead(200, { 'content-type': MIME['.js'], 'cache-control': 'no-store' }).end(src);
    return;
  }
  const file = path.join(ROOT, rel.split('?')[0]);
  if (!file.startsWith(ROOT + path.sep) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) { res.writeHead(404).end('nf'); return; }
  /* 缓存头按真实部署给：GitHub Pages 对带版本参数的资产给的是可缓存响应。
     这里若一律 no-store，`Cache.add()` 会遵守 HTTP 语义直接不存——那测的是我的头，不是分缓存逻辑。 */
  const cacheable = /\.(glb|png|jpg)$/.test(rel) || rel.includes('/design/');
  res.writeHead(200, {
    'content-type': MIME[path.extname(file)] || 'application/octet-stream',
    'cache-control': cacheable ? 'public, max-age=31536000, immutable' : 'no-cache',
  }).end(fs.readFileSync(file));
});

const glbHits = () => [...count].filter(([k]) => k.endsWith('.glb')).reduce((a, [, v]) => a + v, 0);
const bytesOf = (k) => (count.get(k) || 0);
let pass = 0, fail = 0;
const ok = (c, m) => { c ? (pass++, console.log('  PASS ' + m)) : (fail++, console.log('  FAIL ' + m)); };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function loadPlaywright() {
  for (const g of ['/tmp/qwenwork/node_modules/playwright/index.mjs']) { try { return await import(pathToFileURL(g).href); } catch (e) {} }
  try { return await import('playwright'); } catch (e) { console.error('缺 playwright：cd /tmp/qwenwork && npm i playwright@1.65.2'); process.exit(3); }
}

server.listen(PORT, async () => {
  console.log(`站点根 ${ROOT} · 端口 ${PORT}`);
  const { chromium } = await loadPlaywright();
  const browser = await chromium.launch({ channel: 'chrome' });
  const ctx = await browser.newContext({ viewport: { width: 1200, height: 760 } });
  const swLog = [];
  ctx.on('serviceworker', (w) => { w.on('console', (m) => swLog.push(m.text().slice(0, 200))); swLog.push('sw:' + (w.url() || '').split('/').pop()); });
  const tab = await ctx.newPage();
  const url = `http://localhost:${PORT}/webxr/candy.html?debug=1`;

  console.log('\n[A] 首次安装：壳与资产都应预缓存');
  await tab.goto(url, { waitUntil: 'domcontentloaded' });
  await tab.waitForFunction(() => !!window.__candyDebug, null, { timeout: 90000 }).catch(() => {});
  const readCaches = () => tab.evaluate(async () => {
    const keys = await caches.keys();
    const out = {};
    for (const k of keys) { const c = await caches.open(k); out[k] = (await c.keys()).map((r) => r.url.split('/').pop().split('?')[0]); }
    return { keys, out };
  });
  /* 轮询而不是死等 9 秒：装完 11 个 GLB（约 4.6MB）在本地也要好几秒，
     只 sleep 一次会把「还在预缓存中」误读成「预缓存没做」。 */
  let A = null, waited = 0;
  for (let i = 0; i < 30; i++) {
    A = await readCaches().catch(() => A);
    const ak = A && A.keys.find((k) => /asset/.test(k));
    if (ak && (A.out[ak] || []).filter((f) => f.endsWith('.glb')).length === 11) break;
    await sleep(1000); waited++;
  }
  console.log(`  · 预缓存收敛用了 ${waited + 1}s`);
  /* 装不满就直接查因：把 worker 状态 + 手工 add/put 的差别打到测试里。
     （本例真实原因见输出：install 期 fetch 与页面自身请求撞在一起时，
       某些条目会被 abort，而运行期回填不受影响。） */
  const diag = await tab.evaluate(async () => {
    const reg = await navigator.serviceWorker.getRegistration();
    const u = new URL('../assets/web/candy-red.glb?v=2', location.href).href;
    const out = { state: reg ? { installing: !!reg.installing, waiting: !!reg.waiting, active: reg.active && reg.active.state } : 'none' };
    const ca = await caches.open('candy-assets-v1');
    out.beforeManual = (await ca.keys()).length;
    try { await ca.add(new Request(u, { cache: 'reload' })); out.manualAdd = 'ok'; } catch (e) { out.manualAdd = 'THROW ' + e.name + ': ' + e.message; }
    out.afterManual = (await ca.keys()).length;
    return out;
  }).catch((e) => ({ err: String(e).slice(0, 120) }));
  console.log('  · 诊断:', JSON.stringify(diag));
  console.log('  · SW 日志:', swLog.join(' || ') || '(没抓到)');

  const shellKey = A.keys.find((k) => /shell/.test(k)), assetKey = A.keys.find((k) => /asset/.test(k));
  ok(!!shellKey && !!assetKey, `两个缓存都在：${JSON.stringify(A.keys)}`);
  ok(shellKey && A.out[shellKey].some((f) => f === 'candy.html'), '壳里是页面与脚本');
  const glbInAssetCache = assetKey ? A.out[assetKey].filter((f) => f.endsWith('.glb')).length : 0;
  ok(glbInAssetCache === 11, `资产缓存里 11 个 GLB（实际 ${glbInAssetCache}）`);
  const glbA = glbHits();
  ok(glbA >= 11, `阶段 A 真的下过资产：GLB 请求 ${glbA} 次`);

  console.log('\n[B] 只 bump 壳缓存名（模拟改了一行页面代码后重新发布）');
  const before = glbHits();
  shellBump = 1;
  await tab.evaluate(() => navigator.serviceWorker.getRegistrations().then((rs) => Promise.all(rs.map((r) => r.update()))));
  await tab.reload({ waitUntil: 'domcontentloaded' });
  /* 必须先确认「页面真的又加载了一遍 11 颗糖」，否则 GLB 网络计数为 0 只是因为它压根没请求——
     那是假阳性，比没测更糟。 */
  let bGlb = 0;
  for (let i = 0; i < 45; i++) {
    await sleep(1000);
    bGlb = await tab.evaluate(() => ({ hook: !!window.__candyDebug, glb: performance.getEntriesByType('resource').filter((r) => r.name.includes('.glb')).length })).then((x) => (x.hook && x.glb === 11 ? 11 : 0)).catch(() => 0);
    if (bGlb === 11) break;
  }
  const bState = await tab.evaluate(() => ({ hook: !!window.__candyDebug, glb: performance.getEntriesByType('resource').filter((r) => r.name.includes('.glb')).length })).catch(() => null);
  console.log(`  · B 阶段页面状态: ${JSON.stringify(bState)}`);
  ok(bState && bState.hook && bState.glb === 11, 'B 阶段确实重新加载了完整棋盘（0 重下不是「没请求」造成的）');
  await sleep(3000);
  const B = await tab.evaluate(async () => {
    const keys = await caches.keys();
    const out = {};
    for (const k of keys) { const c = await caches.open(k); out[k] = (await c.keys()).map((r) => r.url.split('/').pop().split('?')[0]); }
    return { keys, out };
  });
  const glbB = glbHits() - before;
  const newShell = B.keys.find((k) => /shell.*bumped/.test(k));
  ok(!!newShell, `新壳缓存已建（${newShell || '没有'}）`);
  ok(B.keys.filter((k) => /shell/.test(k)).length === 1, `旧壳缓存已删（现存壳 ${JSON.stringify(B.keys.filter((k) => /shell/.test(k)))}）`);
  const stillThere = B.out[assetKey] ? B.out[assetKey].filter((f) => f.endsWith('.glb')).length : 0;
  ok(stillThere === 11, `资产缓存没被动（${stillThere}/11 仍在）`);
  ok(glbB === 0, `**bump 后 GLB 重新下载次数 = ${glbB}**（旧写法这里是 11 次 / 约 4.6MB）`);

  console.log('\n[C] 断网后仍能离线进入');
  await ctx.setOffline(true);
  await tab.reload({ waitUntil: 'domcontentloaded' }).catch(() => {});
  let offline = false, oc = {};
  for (let i = 0; i < 25; i++) {
    await sleep(1000);
    if (await tab.evaluate(() => !!window.__candyDebug).catch(() => false)) { offline = true; break; }
    oc = await tab.evaluate(() => ({
      url: location.href.slice(-40), ready: document.readyState,
      res: performance.getEntriesByType('resource').length,
      glb: performance.getEntriesByType('resource').filter((r) => r.name.includes('.glb')).length,
      body: (document.body ? document.body.innerText : '').replace(/\s+/g, ' ').slice(0, 46),
    })).catch((e) => ({ evalErr: String(e).slice(0, 70) }));
  }
  ok(offline, '断网冷启动可进入游戏（资产确实还在缓存里，不是靠网络兜回来的）');
  console.log('  · 断网细节:', JSON.stringify(oc));
  console.log('  · 断网细节:', JSON.stringify(oc));
  await ctx.setOffline(false);

  await browser.close(); server.close();
  console.log(`\n合计 ${pass} 通过 / ${fail} 失败`);
  console.log(`GLB 请求总数：阶段A ${glbA} + 阶段B ${glbB} = ${glbHits()}`);
  process.exit(fail ? 1 : 0);
});
