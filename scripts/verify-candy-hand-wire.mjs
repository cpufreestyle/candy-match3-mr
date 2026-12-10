import { chromium } from 'playwright';
const b = await chromium.launch({ channel: 'chrome' });
const p = await b.newPage({ viewport: { width: 900, height: 700 } });
const errs = []; p.on('pageerror', e => errs.push(e.message));
await p.goto('http://localhost:8931/webxr/candy.html?debug=1', { waitUntil: 'load', timeout: 90000 });
await p.waitForFunction(() => !!window.__candyDebug, null, { timeout: 60000 });

// 合成一只手的「世界坐标」关节表：捏合点落在棋盘格 (r,c) 上方 5cm
const script = async ([rotY, boardPos, r0, c0, r1, c1]) => {
  const D = window.__candyDebug;
  const CELL = 0.15, GRID = 8;
  // boardRoot 局部坐标里第 (r,c) 格中心
  const local = (r, c) => ({ x: (c - (GRID - 1) / 2) * CELL, y: 0.05, z: (r - (GRID - 1) / 2) * CELL });
  // 局部 → 世界（模拟 head-set 里棋盘被锚定/旋转后，关节给的是世界坐标）
  const toWorld = (v) => {
    const y = v.y * Math.cos(rotY) - 0;
    return {
      x: v.x * Math.cos(rotY) + v.z * Math.sin(rotY) + boardPos[0],
      y: v.y + boardPos[1],
      z: -v.x * Math.sin(rotY) + v.z * Math.cos(rotY) + boardPos[2],
    };
  };
  const mk = (r, c, gap) => {
    const anchor = toWorld(local(r, c));
    // 捏合点 = 拇指尖/食指尖中点，所以两点关于 anchor 对称、间距 gap
    return {
      wrist: { x: anchor.x, y: anchor.y + 0.05, z: anchor.z - 0.09 },
      'thumb-metacarpal': { x: anchor.x + 0.03, y: anchor.y + 0.04, z: anchor.z - 0.06 },
      'thumb-phalanx-proximal': { x: anchor.x + 0.04, y: anchor.y + 0.03, z: anchor.z - 0.03 },
      'thumb-phalanx-distal': { x: anchor.x + 0.03, y: anchor.y + 0.02, z: anchor.z - 0.01 },
      'thumb-tip': { x: anchor.x - gap / 2 + 0.0, y: anchor.y + 0.02, z: anchor.z + 0.0 },
      'index-finger-metacarpal': { x: anchor.x + 0.018, y: anchor.y + 0.04, z: anchor.z - 0.05 },
      'index-finger-phalanx-proximal': { x: anchor.x + 0.02, y: anchor.y + 0.03, z: anchor.z - 0.01 },
      'index-finger-phalanx-distal': { x: anchor.x + 0.02, y: anchor.y + 0.025, z: anchor.z + 0.02 },
      'index-finger-tip': { x: anchor.x + gap / 2, y: anchor.y + 0.02, z: anchor.z + 0.0 },
      'middle-finger-metacarpal': { x: anchor.x, y: anchor.y + 0.04, z: anchor.z - 0.06 },
      'middle-finger-phalanx-proximal': { x: anchor.x, y: anchor.y + 0.03, z: anchor.z - 0.02 },
      'middle-finger-phalanx-distal': { x: anchor.x, y: anchor.y + 0.025, z: anchor.z + 0.01 },
      'middle-finger-tip': { x: anchor.x, y: anchor.y + 0.02, z: anchor.z + 0.04 },
      'ring-finger-metacarpal': { x: anchor.x - 0.018, y: anchor.y + 0.04, z: anchor.z - 0.055 },
      'ring-finger-phalanx-proximal': { x: anchor.x - 0.02, y: anchor.y + 0.03, z: anchor.z - 0.02 },
      'ring-finger-phalanx-distal': { x: anchor.x - 0.02, y: anchor.y + 0.025, z: anchor.z + 0.01 },
      'ring-finger-tip': { x: anchor.x - 0.02, y: anchor.y + 0.02, z: anchor.z + 0.035 },
      'pinky-finger-metacarpal': { x: anchor.x - 0.034, y: anchor.y + 0.04, z: anchor.z - 0.05 },
      'pinky-finger-phalanx-proximal': { x: anchor.x - 0.036, y: anchor.y + 0.03, z: anchor.z - 0.02 },
      'pinky-finger-phalanx-distal': { x: anchor.x - 0.036, y: anchor.y + 0.025, z: anchor.z },
      'pinky-finger-tip': { x: anchor.x - 0.036, y: anchor.y + 0.02, z: anchor.z + 0.025 },
    };
  };
  const slot = D.makeHandSlot();
  const events = [];
  const sync = () => new Promise(r => setTimeout(r, 400));   // trySwap 是异步的，帧间给它一点时间
  events.push(...D.driveHandFull(slot, mk(r0, c0, 0.004)));
  events.push(...D.driveHandFull(slot, mk(r0, c0, 0.004)));
  events.push(...D.driveHandFull(slot, mk(r1, c1, 0.004)));
  events.push(...D.driveHandFull(slot, mk(r1, c1, 0.004)));
  events.push(...D.driveHandFull(slot, mk(r1, c1, 0.16)));
  events.push(...D.driveHandFull(slot, mk(r1, c1, 0.16)));
  await sync();
  return { events: events.map(e => ({ type: e.type, cell: e.cell, swap: e.swap })), pinch: slot.pinch, cursorVisible: slot.cursor.visible };
};

// 场景 A：先用引擎给出的合法相邻对，避免「无效交换」被误判成 bug
const legal = await p.evaluate(() => {
  const D = window.__candyDebug;
  for (let r = 0; r < 8; r++) for (let c = 0; c < 7; c++) if (D.game.canSwap(r, c, r, c + 1)) return { r, c };
});
let res = await p.evaluate(script, [0, [0, 0, 0], legal.r, legal.c, legal.r, legal.c + 1]);
const grab = res.events.find(e => e.type === 'grab');
const rel = res.events.find(e => e.type === 'release');
console.log('A 无旋转:', JSON.stringify({ grab: grab && grab.cell, swap: rel && rel.swap, pinch: res.pinch.toFixed(2) }));
await p.evaluate(() => window.__candyDebug.settle());
let stateA = await p.evaluate(() => ({ moves: window.__candyDebug.game.moves, bad: window.__candyDebug.desync().bad }));
console.log('A 之后:', JSON.stringify(stateA));

// 场景 B：棋盘偏移 + 绕 Y 转 35°（模拟 AR 里贴在斜桌面上）——手势必须还能对上格子
await p.evaluate(() => window.__candyDebug.restart());
await p.waitForTimeout(200);
const before = await p.evaluate(() => {
  const D = window.__candyDebug;
  // 找一个当前合法相邻对，交给下面按格驱动
  for (let r = 0; r < 8; r++) for (let c = 0; c < 7; c++) if (D.game.canSwap(r, c, r, c + 1)) return { r, c, moves: D.game.moves };
  return null;
});
const br = await p.evaluate(() => {
  const D = window.__candyDebug;
  // 直接搬动并旋转 boardRoot（等价于锚定后的位姿）
  D.candyMesh[0][0]; // touch
  const root = D.candyMesh.flat().find(Boolean)?.parent;
  root.position.set(0.15, 0.02, -0.1);
  root.rotation.y = 35 * Math.PI / 180;
  root.updateMatrixWorld(true);
  return !!root;
});
res = await p.evaluate(script, [35 * Math.PI / 180, [0.15, 0.02, -0.1], before.r, before.c, before.r, before.c + 1]);
const relB = res.events.find(e => e.type === 'release');
console.log('B 旋转+偏移:', JSON.stringify({ grab: res.events.find(e => e.type === 'grab')?.cell, want: { r: before.r, c: before.c }, swap: relB && relB.swap }));
await p.evaluate(() => window.__candyDebug.settle());
const stateB = await p.evaluate(() => ({ moves: window.__candyDebug.game.moves, bad: window.__candyDebug.desync().bad, score: window.__candyDebug.game.score }));
console.log('B 之后:', JSON.stringify(stateB), '(步数应从', before.moves, '减 1)');
console.log('JS errors:', errs.length ? errs.join('; ') : 'none');
await b.close();
