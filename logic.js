'use strict';
// 地图、碰撞、射线和寻路。不涉及画面，所以可以单独测试。

const HALF = 30;           // 场地是 60×60 米，中心在原点
const CELL_COUNT = HALF * 2;

// 掩体：中心 x、z，宽 w（x 方向），深 d（z 方向），高 h
const BOXES = [
  { x: -14, z: 12, w: 7, d: 2.6, h: 2.7, color: 0x1f7a8c },
  { x: 14, z: 12, w: 7, d: 2.6, h: 2.7, color: 0xd1495b },
  { x: 0, z: 9, w: 2.6, d: 7, h: 2.7, color: 0xedae49 },
  { x: -20, z: -1, w: 2.6, d: 7, h: 5.4, color: 0xd1495b },
  { x: 20, z: -1, w: 2.6, d: 7, h: 5.4, color: 0x1f7a8c },
  { x: -8, z: -3, w: 7, d: 2.6, h: 2.7, color: 0x3d5a80 },
  { x: 8, z: -3, w: 7, d: 2.6, h: 2.7, color: 0x2a9d6f },
  { x: 0, z: -14, w: 7, d: 2.6, h: 5.4, color: 0x1f7a8c },
  { x: -15, z: -16, w: 2.6, d: 7, h: 2.7, color: 0xedae49 },
  { x: 15, z: -16, w: 2.6, d: 7, h: 2.7, color: 0xd1495b },
  // 木箱：可以跳上去
  { x: -5, z: 17, w: 1.6, d: 1.6, h: 1, crate: true },
  { x: 6, z: 17, w: 1.6, d: 1.6, h: 1, crate: true },
  { x: -10, z: 4, w: 1.6, d: 1.6, h: 1, crate: true },
  { x: 11, z: 4, w: 1.6, d: 1.6, h: 1, crate: true },
  { x: 0, z: -8, w: 1.6, d: 1.6, h: 1, crate: true },
  { x: -23, z: 20, w: 1.6, d: 1.6, h: 1, crate: true },
  { x: 23, z: 20, w: 1.6, d: 1.6, h: 1, crate: true },
  { x: -7, z: -20, w: 1.6, d: 1.6, h: 1, crate: true },
  { x: 7, z: -20, w: 1.6, d: 1.6, h: 1, crate: true },
];

const PLAYER_START = { x: 0, z: 25 };
const SPAWNS = [[-26, -26], [0, -27], [26, -26], [-27, 5], [27, 5], [-26, 26], [26, 26]];

// 射线与长方体。返回距离，没打中返回 Infinity。o、d 是 [x,y,z]，d 为单位向量。
function rayBox(o, d, min, max) {
  let near = 0, far = Infinity;
  for (let i = 0; i < 3; i++) {
    if (Math.abs(d[i]) < 1e-9) {
      if (o[i] < min[i] || o[i] > max[i]) return Infinity;
      continue;
    }
    const a = (min[i] - o[i]) / d[i], b = (max[i] - o[i]) / d[i];
    near = Math.max(near, Math.min(a, b));
    far = Math.min(far, Math.max(a, b));
    if (near > far) return Infinity;
  }
  return near;
}

function raySphere(o, d, c, r) {
  const m = [o[0] - c[0], o[1] - c[1], o[2] - c[2]];
  const b = m[0] * d[0] + m[1] * d[1] + m[2] * d[2];
  const q = m[0] * m[0] + m[1] * m[1] + m[2] * m[2] - r * r;
  if (q > 0 && b > 0) return Infinity;
  const disc = b * b - q;
  return disc < 0 ? Infinity : Math.max(0, -b - Math.sqrt(disc));
}

// 射线打到地图（掩体、地面、围墙）的距离
function rayWorld(o, d) {
  let t = d[1] < 0 ? -o[1] / d[1] : Infinity;
  for (const b of BOXES) {
    t = Math.min(t, rayBox(o, d, [b.x - b.w / 2, 0, b.z - b.d / 2], [b.x + b.w / 2, b.h, b.z + b.d / 2]));
  }
  for (const i of [0, 2]) {
    if (d[i] > 0) t = Math.min(t, (HALF - o[i]) / d[i]);
    if (d[i] < 0) t = Math.min(t, (-HALF - o[i]) / d[i]);
  }
  return t;
}

function canSee(a, b) {
  const v = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
  const len = Math.hypot(...v) || 1e-6;
  return rayWorld(a, v.map((n) => n / len)) >= len - 0.01;
}

// 把半径 r 的圆形角色推出掩体和围墙。feet 高于箱顶时不碰撞（站在箱子上）。
function pushOut(p, r, feet) {
  for (const b of BOXES) {
    if (feet >= b.h - 0.05) continue;
    const hx = b.w / 2, hz = b.d / 2;
    const dx = p.x - b.x, dz = p.z - b.z;
    const cx = Math.max(-hx, Math.min(hx, dx)), cz = Math.max(-hz, Math.min(hz, dz));
    const ex = dx - cx, ez = dz - cz, dist = Math.hypot(ex, ez);
    if (dist >= r) continue;
    if (dist > 1e-6) {
      p.x = b.x + cx + (ex / dist) * r;
      p.z = b.z + cz + (ez / dist) * r;
    } else if (hx - Math.abs(dx) < hz - Math.abs(dz)) {
      p.x = b.x + (dx < 0 ? -1 : 1) * (hx + r);
    } else {
      p.z = b.z + (dz < 0 ? -1 : 1) * (hz + r);
    }
  }
  p.x = Math.max(-HALF + r, Math.min(HALF - r, p.x));
  p.z = Math.max(-HALF + r, Math.min(HALF - r, p.z));
}

// 脚下的高度：地面或箱顶
function floorAt(x, z, feet) {
  let h = 0;
  for (const b of BOXES) {
    if (b.h <= feet + 0.05 && Math.abs(x - b.x) < b.w / 2 + 0.2 && Math.abs(z - b.z) < b.d / 2 + 0.2) h = Math.max(h, b.h);
  }
  return h;
}

// 寻路：从玩家位置向外扩散，记录每个格子到玩家的步数，敌人往步数小的格子走
const cellOf = (v) => Math.max(0, Math.min(CELL_COUNT - 1, Math.floor(v + HALF)));
const centre = (i) => i - HALF + 0.5;
const BLOCKED = new Uint8Array(CELL_COUNT * CELL_COUNT);
for (let j = 0; j < CELL_COUNT; j++) {
  for (let i = 0; i < CELL_COUNT; i++) {
    const x = centre(i), z = centre(j);
    if (BOXES.some((b) => Math.abs(x - b.x) < b.w / 2 + 0.6 && Math.abs(z - b.z) < b.d / 2 + 0.6)) BLOCKED[j * CELL_COUNT + i] = 1;
  }
}

function flowField(x, z) {
  const dist = new Int16Array(CELL_COUNT * CELL_COUNT).fill(-1);
  const start = cellOf(z) * CELL_COUNT + cellOf(x);
  const queue = [start];
  dist[start] = 0;
  for (let q = 0; q < queue.length; q++) {
    const c = queue[q], i = c % CELL_COUNT, j = (c - i) / CELL_COUNT;
    for (const [di, dj] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const ni = i + di, nj = j + dj, n = nj * CELL_COUNT + ni;
      if (ni < 0 || nj < 0 || ni >= CELL_COUNT || nj >= CELL_COUNT || dist[n] >= 0) continue;
      // 玩家可能站在箱子上：允许从被挡的格子走出来，但不能走进去
      if (BLOCKED[n] && !BLOCKED[c]) continue;
      dist[n] = dist[c] + 1;
      queue.push(n);
    }
  }
  return dist;
}

// 返回下一步要去的格子中心
function nextStep(dist, x, z) {
  const i = cellOf(x), j = cellOf(z);
  const at = (a, b) => (a < 0 || b < 0 || a >= CELL_COUNT || b >= CELL_COUNT ? -1 : dist[b * CELL_COUNT + a]);
  let best = at(i, j) < 0 ? Infinity : at(i, j), bi = i, bj = j;
  for (let dj = -1; dj <= 1; dj++) {
    for (let di = -1; di <= 1; di++) {
      const v = at(i + di, j + dj);
      if (v < 0 || v >= best) continue;
      if (di && dj && (at(i + di, j) < 0 || at(i, j + dj) < 0)) continue; // 不斜穿墙角
      best = v; bi = i + di; bj = j + dj;
    }
  }
  return { x: centre(bi), z: centre(bj) };
}

// 第 n 波的敌人名单
function waveEnemies(n) {
  const list = [];
  const total = Math.min(3 + n * 2, 24);
  for (let i = 0; i < total; i++) {
    if (n >= 3 && i % 6 === 5) list.push('heavy');
    else if (n >= 2 && i % 3 === 2) list.push('runner');
    else list.push('grunt');
  }
  return list;
}

if (typeof module !== 'undefined') {
  module.exports = { HALF, BOXES, PLAYER_START, SPAWNS, rayBox, raySphere, rayWorld, canSee, pushOut, floorAt, flowField, nextStep, cellOf, waveEnemies, CELL_COUNT };
}
