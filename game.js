'use strict';
{
const $ = (id) => document.getElementById(id);
const rand = (a, b) => a + Math.random() * (b - a);
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

// ---------- 可以随意调的数值 ----------
const GUNS = [
  { name: '手枪', dmg: 34, mag: 12, reserve: Infinity, wait: 0.17, reload: 1.1, spread: 0.006, kick: 0.018, pellets: 1, auto: false },
  { name: '步枪', dmg: 22, mag: 30, reserve: 120, wait: 0.095, reload: 1.8, spread: 0.014, kick: 0.011, pellets: 1, auto: true },
  { name: '霰弹枪', dmg: 15, mag: 6, reserve: 24, wait: 0.75, reload: 2.2, spread: 0.055, kick: 0.05, pellets: 8, auto: false },
];
const ENEMIES = {
  grunt: { hp: 90, speed: 3, dmg: 9, wait: 1.6, range: 16, size: 1, color: 0xe8e4d8, points: 100 },
  runner: { hp: 55, speed: 5.4, dmg: 7, wait: 1.1, range: 8, size: 0.85, color: 0xf28f3b, points: 150 },
  heavy: { hp: 260, speed: 1.9, dmg: 18, wait: 2.1, range: 20, size: 1.35, color: 0x59516b, points: 300 },
};
const LEVELS = [{ dmg: 0.6, aim: 0.09 }, { dmg: 1, aim: 0.05 }, { dmg: 1.4, aim: 0.025 }]; // aim 越小敌人越准
const MAX_ALIVE = 8;
const BULLET_SPEED = 24;
const EYE = 1.6;

// ---------- 场景 ----------
const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(75, 1, 0.05, 400);
camera.rotation.order = 'YXZ';
scene.add(camera);
// 画质档位：自动模式会从高往低降，直到画面流畅
const TIERS = [{ px: 1.5, shadow: true }, { px: 1, shadow: false }, { px: 0.7, shadow: false }, { px: 0.45, shadow: false }];
const store = {
  get(k) { try { return localStorage.getItem('dock-' + k); } catch (e) { return null; } },
  set(k, v) { try { localStorage.setItem('dock-' + k, v); } catch (e) { /* 存不了就算了 */ } },
};
let tier = clamp(Number(store.get('tier')) || 0, 0, TIERS.length - 1);
let renderer;
try {
  renderer = new THREE.WebGLRenderer({ antialias: tier < 2, powerPreference: 'high-performance' });
} catch (e) {
  $('sub').textContent = '这个浏览器打不开 3D 画面。请换用最新版 Chrome 或 Edge，并打开硬件加速。';
  throw e;
}
renderer.shadowMap.enabled = true;
document.body.prepend(renderer.domElement);
const canvas = renderer.domElement;

function resize() {
  renderer.setPixelRatio(Math.min(devicePixelRatio, TIERS[tier].px));
  renderer.setSize(innerWidth, innerHeight);
  camera.aspect = innerWidth / innerHeight;
  camera.updateProjectionMatrix();
}
addEventListener('resize', resize);

function texture(w, h, draw, rx = 1, ry = 1) {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  draw(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(rx, ry);
  t.anisotropy = 4;
  return t;
}
const mat = (color, extra) => new THREE.MeshLambertMaterial({ color, ...extra });
const boxGeo = new THREE.BoxGeometry(1, 1, 1);
// 不会动的方块先攒起来，最后按贴图合并成几个大模型，显卡一次画完，快很多
const batches = new Map();
function mergeStatic() {
  const src = boxGeo.attributes, idx = boxGeo.index.array;
  for (const { map, shadow, list } of batches.values()) {
    const n = list.length, pos = new Float32Array(n * 72), nor = new Float32Array(n * 72), col = new Float32Array(n * 72), uv = new Float32Array(n * 48), index = [];
    list.forEach(({ color, at, size }, k) => {
      for (let i = 0; i < 24; i++) {
        for (let a = 0; a < 3; a++) {
          pos[k * 72 + i * 3 + a] = src.position.array[i * 3 + a] * size[a] + at[a];
          nor[k * 72 + i * 3 + a] = src.normal.array[i * 3 + a];
        }
        color.toArray(col, k * 72 + i * 3);
        uv[k * 48 + i * 2] = src.uv.array[i * 2];
        uv[k * 48 + i * 2 + 1] = src.uv.array[i * 2 + 1];
      }
      for (const v of idx) index.push(v + k * 24);
    });
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    g.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
    g.setAttribute('color', new THREE.BufferAttribute(col, 3));
    g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
    g.setIndex(index);
    const m = new THREE.Mesh(g, new THREE.MeshLambertMaterial({ map, vertexColors: true }));
    m.castShadow = m.receiveShadow = shadow;
    scene.add(m);
  }
}
function block(parent, material, x, y, z, w, h, d, shadow = true) {
  if (parent === scene) {
    const map = material.map || null, key = (map ? map.uuid : '-') + shadow;
    if (!batches.has(key)) batches.set(key, { map, shadow, list: [] });
    batches.get(key).list.push({ color: material.color, at: [x, y, z], size: [w, h, d] });
    return null;
  }
  const m = new THREE.Mesh(boxGeo, material);
  m.position.set(x, y, z);
  m.scale.set(w, h, d);
  m.castShadow = shadow;
  m.receiveShadow = shadow;
  parent.add(m);
  return m;
}

scene.background = texture(4, 512, (g, w, h) => {
  const s = g.createLinearGradient(0, 0, 0, h);
  s.addColorStop(0, '#2f7f9e'); s.addColorStop(0.45, '#9fd0cf'); s.addColorStop(0.62, '#ffe1b0'); s.addColorStop(1, '#ffc98a');
  g.fillStyle = s; g.fillRect(0, 0, w, h);
});
scene.fog = new THREE.Fog(0xf3d9b1, 45, 190);
scene.add(new THREE.HemisphereLight(0xcfeaf2, 0x8c7a66, 0.68));
const sun = new THREE.DirectionalLight(0xffe2b3, 0.75);
sun.position.set(-28, 40, 18);
sun.shadow.mapSize.set(1024, 1024);
Object.assign(sun.shadow.camera, { left: -44, right: 44, top: 44, bottom: -44, near: 1, far: 110 });
sun.shadow.bias = -0.0015;
scene.add(sun);

let slow = 0, frames = 0;
function setTier(t) {
  tier = t;
  sun.castShadow = TIERS[t].shadow;
  slow = frames = 0;
  resize();
}
setTier(tier);
function watchSpeed(ms) { // 每 30 帧看一次平均耗时，低于约每秒 40 帧就降一档
  if (ms > 1000) return;  // 切换标签页回来，不算
  slow += ms;
  if (++frames < 30) return;
  const avg = slow / frames;
  slow = frames = 0;
  if ($('quality').value === 'auto' && avg > 25 && tier < TIERS.length - 1) { setTier(tier + 1); store.set('tier', tier); }
}

{ // 地面、海面、围墙和背景
  const concrete = texture(256, 256, (g) => {
    g.fillStyle = '#b9b2a5'; g.fillRect(0, 0, 256, 256);
    for (let i = 0; i < 900; i++) { g.fillStyle = `rgba(${Math.random() < 0.5 ? '60,55,50' : '255,250,240'},.07)`; g.fillRect(Math.random() * 256, Math.random() * 256, 3, 3); }
    g.strokeStyle = '#948d80'; g.lineWidth = 3; g.strokeRect(0, 0, 256, 256);
  }, 10, 10);
  const ground = new THREE.Mesh(new THREE.PlaneGeometry(64, 64), mat(0xffffff, { map: concrete }));
  ground.rotation.x = -Math.PI / 2;
  ground.receiveShadow = true;
  scene.add(ground);
  const sea = new THREE.Mesh(new THREE.PlaneGeometry(700, 700), mat(0x3f8fa3));
  sea.rotation.x = -Math.PI / 2;
  sea.position.y = -1.5;
  scene.add(sea);
  const line = mat(0xf4c542);
  for (const s of [-1, 1]) {
    block(scene, line, s * 24.5, 0.01, 0, 0.18, 0.02, 56);
    block(scene, line, 0, 0.01, s * 22.5, 49, 0.02, 0.18);
  }
  const wall = mat(0xd9d3c4), stripe = mat(0xd1495b);
  for (const s of [-1, 1]) {
    block(scene, wall, s * 30.4, 0.9, 0, 0.8, 1.8, 61.6);
    block(scene, wall, 0, 0.9, s * 30.4, 60, 1.8, 0.8);
    block(scene, stripe, s * 30.4, 1.9, 0, 0.86, 0.2, 61.6);
    block(scene, stripe, 0, 1.9, s * 30.4, 61.6, 0.2, 0.86);
  }
  // 龙门吊
  const steel = mat(0xd1495b), dark = mat(0x2b3a42);
  for (const [cx, cz] of [[-34, -58], [30, -66]]) {
    for (const sx of [-7, 7]) for (const sz of [-5, 5]) block(scene, steel, cx + sx, 14, cz + sz, 1.2, 31, 1.2, false);
    block(scene, steel, cx, 29, cz, 16, 1.6, 12, false);
    block(scene, steel, cx, 31, cz + 12, 3, 1.6, 48, false);
    block(scene, dark, cx, 28.4, cz + 20, 3.4, 3, 4, false);
  }
  // 货轮
  block(scene, mat(0x26465a), 0, 2, -110, 110, 9, 16, false);
  block(scene, mat(0xf2ede0), 42, 13, -110, 14, 14, 12, false);
  const cs = [0x1f7a8c, 0xedae49, 0xd1495b, 0x2a9d6f, 0x3d5a80];
  for (let i = 0; i < 11; i++) for (let j = 0; j < 1 + ((i * 7) % 4); j++) block(scene, mat(cs[(i + j * 2) % 5]), -48 + i * 7.4, 8.5 + j * 3.2, -110, 6.8, 3, 12, false);
}

{ // 掩体
  const ribs = texture(64, 64, (g) => {
    g.fillStyle = '#fff'; g.fillRect(0, 0, 64, 64);
    g.fillStyle = '#c4c4c4'; g.fillRect(0, 0, 26, 64);
    g.fillStyle = '#8f8f8f'; g.fillRect(26, 0, 6, 64);
  }, 14, 1);
  const wood = texture(128, 128, (g) => {
    g.fillStyle = '#b98a54'; g.fillRect(0, 0, 128, 128);
    g.strokeStyle = '#7d5a33'; g.lineWidth = 3;
    for (let y = 0; y < 128; y += 26) { g.beginPath(); g.moveTo(0, y); g.lineTo(128, y); g.stroke(); }
    g.strokeStyle = '#8f683b'; g.lineWidth = 16; g.strokeRect(6, 6, 116, 116);
    g.beginPath(); g.moveTo(10, 118); g.lineTo(118, 10); g.stroke();
  });
  const crate = mat(0xffffff, { map: wood });
  for (const b of BOXES) {
    if (b.crate) { block(scene, crate, b.x, b.h / 2, b.z, b.w, b.h, b.d); continue; }
    const side = mat(b.color, { map: ribs }), plain = mat(b.color);
    const tiers = Math.round(b.h / 2.7);
    for (let i = 0; i < tiers; i++) {
      block(scene, side, b.x, 2.7 * i + 1.35, b.z, b.w - 0.08, 2.62, b.d - 0.08);
      for (const y of [0.09, 2.61]) block(scene, plain, b.x, 2.7 * i + y, b.z, b.w, 0.18, b.d);
      for (const sx of [-1, 1]) for (const sz of [-1, 1]) block(scene, plain, b.x + sx * (b.w / 2 - 0.09), 2.7 * i + 1.35, b.z + sz * (b.d / 2 - 0.09), 0.18, 2.7, 0.18);
    }
  }
}

mergeStatic();

// ---------- 手里的枪 ----------
const gunRoot = new THREE.Group();
camera.add(gunRoot);
const flash = new THREE.PointLight(0xffc36b, 0, 14);
const gunModels = (() => {
  const steel = mat(0x39434a), dark = mat(0x1d2429), wood = mat(0x9a6234), hand = mat(0x2f5d50);
  const make = (parts, tip) => {
    const g = new THREE.Group();
    for (const p of parts) block(g, ...p, false);
    const f = new THREE.Mesh(new THREE.OctahedronGeometry(0.07), new THREE.MeshBasicMaterial({ color: 0xffe19a }));
    f.position.set(0, 0.02, tip);
    f.visible = false;
    g.add(f);
    g.flash = f;
    g.visible = false;
    gunRoot.add(g);
    return g;
  };
  return [
    make([[steel, 0, 0.02, -0.1, 0.045, 0.05, 0.26], [dark, 0, -0.06, 0, 0.04, 0.12, 0.055], [dark, 0, 0.052, -0.21, 0.01, 0.014, 0.01], [hand, 0, -0.09, 0.03, 0.065, 0.08, 0.09]], -0.29),
    make([[steel, 0, 0, -0.1, 0.055, 0.08, 0.36], [dark, 0, 0.015, -0.4, 0.024, 0.024, 0.3], [dark, 0, -0.12, -0.14, 0.04, 0.17, 0.07], [dark, 0, -0.08, 0.05, 0.04, 0.11, 0.05], [steel, 0, -0.01, 0.17, 0.045, 0.09, 0.2], [dark, 0, 0.065, -0.08, 0.03, 0.04, 0.09], [hand, 0, -0.045, -0.3, 0.07, 0.06, 0.1]], -0.6),
    make([[steel, 0, 0.02, -0.3, 0.04, 0.04, 0.62], [dark, 0, -0.025, -0.28, 0.034, 0.034, 0.5], [wood, 0, -0.028, -0.32, 0.062, 0.055, 0.2], [steel, 0, 0, 0.03, 0.055, 0.085, 0.2], [wood, 0, -0.035, 0.2, 0.05, 0.1, 0.2], [hand, 0, -0.07, 0.06, 0.06, 0.07, 0.08]], -0.66),
  ];
})();
flash.position.set(0.2, -0.1, -0.8);
camera.add(flash);

// ---------- 声音（全部现场合成，没有音频文件） ----------
let audio = null, muted = false, noiseBuf = null;
function startAudio() {
  try {
    audio = audio || new (window.AudioContext || window.webkitAudioContext)();
    audio.resume();
    if (!noiseBuf) {
      noiseBuf = audio.createBuffer(1, audio.sampleRate * 0.5, audio.sampleRate);
      const d = noiseBuf.getChannelData(0);
      for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    }
  } catch (e) { audio = null; }
}
function envelope(vol, len) {
  const g = audio.createGain();
  g.gain.setValueAtTime(vol, audio.currentTime);
  g.gain.exponentialRampToValueAtTime(0.001, audio.currentTime + len);
  g.connect(audio.destination);
  return g;
}
function noise(vol, len, freq) {
  if (!audio || muted) return;
  const s = audio.createBufferSource(), f = audio.createBiquadFilter();
  s.buffer = noiseBuf;
  f.type = 'lowpass'; f.frequency.value = freq;
  s.connect(f).connect(envelope(vol, len));
  s.start(); s.stop(audio.currentTime + len);
}
function tone(vol, len, from, to = from, type = 'sine') {
  if (!audio || muted) return;
  const o = audio.createOscillator();
  o.type = type;
  o.frequency.setValueAtTime(from, audio.currentTime);
  o.frequency.exponentialRampToValueAtTime(to, audio.currentTime + len);
  o.connect(envelope(vol, len));
  o.start(); o.stop(audio.currentTime + len);
}

// ---------- 游戏状态 ----------
let state = 'menu';          // menu | playing | paused | over
let mode = 'survive';        // survive | range
let game = null;
const player = { x: 0, y: 0, z: 0, vy: 0, yaw: 0, pitch: 0 };
const keys = {};
let firing = false, aiming = false, zoom = 0, kick = 0, bob = 0;
let enemies = [], bullets = [], effects = [], pickups = [], targets = [];

function reset() {
  for (const list of [enemies, bullets, effects, pickups, targets]) for (const o of list) scene.remove(o.mesh);
  enemies = []; bullets = []; effects = []; pickups = []; targets = [];
  Object.assign(player, { ...PLAYER_START, y: 0, vy: 0, yaw: 0, pitch: 0 });
  if (mode === 'range') player.z = 23;
  firing = aiming = false;
  zoom = kick = 0;
  game = {
    time: 0, hp: 100, score: 0, wave: 0, queue: [], spawnIn: 0, breakFor: 1.5, kills: 0,
    shots: 0, hits: 0, left: 60, gun: mode === 'range' ? 0 : 1, wait: 0, reloading: 0, hurt: 0, hit: 0, msgFor: 0,
    ammo: GUNS.map((g) => ({ mag: g.mag, reserve: mode === 'range' ? Infinity : g.reserve })),
    field: flowField(player.x, player.z), fieldIn: 0, level: LEVELS[$('level').value],
  };
  if (mode === 'range') for (let i = 0; i < 3; i++) addTarget();
  say(mode === 'range' ? '打中尽可能多的靶子' : '准备战斗');
}
function say(text, secs = 2) { $('msg').textContent = text; game.msgFor = secs; }

// ---------- 敌人 ----------
const eyeMat = new THREE.MeshBasicMaterial({ color: 0x2de2e6 });
const eyeHot = new THREE.MeshBasicMaterial({ color: 0xff3b30 });
const jointMat = mat(0x2b3338);
const enemyMats = {};
for (const k in ENEMIES) enemyMats[k] = { body: mat(ENEMIES[k].color), hit: mat(0xffffff, { emissive: 0xff6655 }) };

function addEnemy(kind) {
  const def = ENEMIES[kind];
  const away = SPAWNS.filter(([x, z]) => Math.hypot(x - player.x, z - player.z) > 18);
  const hidden = away.filter(([x, z]) => !canSee([player.x, player.y + EYE, player.z], [x, 1.4, z]));
  const from = hidden.length ? hidden : away;
  const [sx, sz] = from[Math.floor(Math.random() * from.length)];
  const g = new THREE.Group(), m = enemyMats[kind].body;
  const legs = [-0.17, 0.17].map((x) => {
    const leg = new THREE.Group();
    leg.position.set(x, 0.75, 0);
    block(leg, jointMat, 0, -0.33, 0, 0.13, 0.66, 0.15);
    block(leg, m, 0, -0.68, 0.05, 0.19, 0.13, 0.32);
    g.add(leg);
    return leg;
  });
  const skin = [
    block(g, m, 0, 1.1, 0, 0.62, 0.62, 0.4),
    block(g, m, 0, 1.66, 0, 0.36, 0.32, 0.36),
    block(g, m, -0.42, 1.18, 0, 0.18, 0.4, 0.22),
    block(g, m, 0.42, 1.18, 0, 0.18, 0.4, 0.22),
  ];
  block(g, jointMat, 0, 1.46, 0, 0.16, 0.12, 0.16);
  block(g, jointMat, 0, 1.08, 0.21, 0.34, 0.26, 0.04);
  block(g, jointMat, 0.42, 1.05, 0.34, 0.1, 0.12, 0.62);
  block(g, jointMat, 0.1, 1.93, -0.06, 0.03, 0.24, 0.03);
  const eye = block(g, eyeMat, 0, 1.68, 0.185, 0.27, 0.08, 0.02, false);
  g.scale.setScalar(def.size);
  g.position.set(sx + rand(-1.5, 1.5), 0, sz + rand(-1.5, 1.5));
  scene.add(g);
  enemies.push({ kind, def, mesh: g, legs, skin, eye, hp: def.hp, wait: rand(0.6, def.wait), aim: 0, side: Math.random() < 0.5 ? 1 : -1, sideFor: rand(1, 2), flash: 0, walk: rand(0, 6), dead: 0 });
}

function updateEnemy(e, dt) {
  const p = e.mesh.position, s = e.def.size;
  if (e.dead) { // 向后倒下，然后沉入地面
    e.dead += dt;
    e.mesh.rotation.x = -Math.min(1, e.dead * 3.5) * Math.PI / 2;
    if (e.dead > 1.2) p.y -= dt * 1.2;
    return e.dead < 2;
  }
  const dx = player.x - p.x, dz = player.z - p.z, dist = Math.hypot(dx, dz) || 1e-6;
  const sees = canSee([p.x, 1.6 * s, p.z], [player.x, player.y + 1.3, player.z]);
  let mx = 0, mz = 0;
  if (!sees || dist > e.def.range) {
    const n = nextStep(game.field, p.x, p.z);
    mx = n.x - p.x; mz = n.z - p.z;
  } else {
    e.sideFor -= dt;
    if (e.sideFor < 0) { e.side *= -1; e.sideFor = rand(0.8, 2.2); }
    const back = dist < e.def.range * 0.45 ? -0.7 : 0.15;
    mx = (-dz / dist) * e.side + (dx / dist) * back;
    mz = (dx / dist) * e.side + (dz / dist) * back;
  }
  for (const o of enemies) { // 互相保持距离
    if (o === e || o.dead) continue;
    const ox = p.x - o.mesh.position.x, oz = p.z - o.mesh.position.z, d = Math.hypot(ox, oz);
    if (d < 1.3 && d > 1e-6) { mx += (ox / d) * 0.8; mz += (oz / d) * 0.8; }
  }
  const len = Math.hypot(mx, mz);
  const speed = e.aim > 0 ? e.def.speed * 0.25 : e.def.speed;
  if (len > 0.05) {
    p.x += (mx / len) * speed * dt;
    p.z += (mz / len) * speed * dt;
    e.walk += speed * dt * 3;
  }
  pushOut(p, 0.42 * s, 0);
  e.mesh.rotation.y = Math.atan2(dx, dz);
  e.legs[0].rotation.x = Math.sin(e.walk) * 0.55;
  e.legs[1].rotation.x = -Math.sin(e.walk) * 0.55;

  // 开火前眼睛变红，给玩家躲避的时间
  if (e.aim > 0) {
    e.aim -= dt;
    if (e.aim <= 0) {
      e.wait = e.def.wait * rand(0.8, 1.3);
      if (sees) enemyShoot(e);
    }
  } else if (sees && dist < 32) {
    e.wait -= dt;
    if (e.wait <= 0) e.aim = 0.45;
  }
  e.eye.material = e.aim > 0 ? eyeHot : eyeMat;
  e.flash -= dt;
  const m = e.flash > 0 ? enemyMats[e.kind].hit : enemyMats[e.kind].body;
  for (const b of e.skin) b.material = m;
  return true;
}

const bulletGeo = new THREE.SphereGeometry(0.11, 8, 6);
const bulletMat = new THREE.MeshBasicMaterial({ color: 0xff5a3c });
function enemyShoot(e) {
  const p = e.mesh.position, s = e.def.size;
  const mesh = new THREE.Mesh(bulletGeo, bulletMat);
  mesh.scale.setScalar(e.kind === 'heavy' ? 1.8 : 1);
  mesh.position.set(p.x, 1.45 * s, p.z);
  const a = game.level.aim;
  const v = new THREE.Vector3(player.x, player.y + 1.25, player.z).sub(mesh.position).normalize();
  v.x += rand(-a, a); v.y += rand(-a, a); v.z += rand(-a, a);
  v.normalize();
  scene.add(mesh);
  bullets.push({ mesh, v, dmg: e.def.dmg * game.level.dmg, life: 3 });
  noise(0.12, 0.15, 1500);
}
function updateBullet(b, dt) {
  const p = b.mesh.position, o = [p.x, p.y, p.z], d = [b.v.x, b.v.y, b.v.z], step = BULLET_SPEED * dt;
  const wall = rayWorld(o, d);
  const body = rayBox(o, d, [player.x - 0.35, player.y, player.z - 0.35], [player.x + 0.35, player.y + 1.75, player.z + 0.35]);
  if (body <= step && body < wall) { hurt(b.dmg); return false; }
  if (wall <= step) { p.addScaledVector(b.v, wall); sparks(p, 0xff9d5c, 4); return false; }
  p.addScaledVector(b.v, step);
  b.life -= dt;
  return b.life > 0;
}
function hurt(dmg) {
  if (state !== 'playing') return;
  game.hp = Math.max(0, game.hp - dmg);
  game.hurt = 1;
  tone(0.25, 0.18, 160, 60, 'square');
  if (game.hp <= 0) finish();
}

// ---------- 靶子和补给 ----------
const targetTex = texture(128, 128, (g) => {
  [['#d1495b', 64], ['#fff', 50], ['#d1495b', 35], ['#fff', 21], ['#edae49', 10]].forEach(([c, r]) => { g.fillStyle = c; g.beginPath(); g.arc(64, 64, r, 0, 7); g.fill(); });
});
const targetGeo = new THREE.CircleGeometry(0.45, 32);
const targetMat = new THREE.MeshBasicMaterial({ map: targetTex, side: THREE.DoubleSide });
function addTarget() {
  const eye = [player.x, EYE, player.z];
  for (let i = 0; i < 200; i++) {
    const a = rand(-0.6, 0.6), r = rand(5, 13);
    const p = [player.x + Math.sin(a) * r, rand(0.8, 4), player.z - Math.cos(a) * r];
    if (!canSee(eye, p) || targets.some((t) => t.mesh.position.distanceTo(new THREE.Vector3(...p)) < 1.4)) continue;
    // 靶子不能嵌进集装箱
    if (BOXES.some((b) => p[1] < b.h + 0.5 && Math.abs(p[0] - b.x) < b.w / 2 + 0.5 && Math.abs(p[2] - b.z) < b.d / 2 + 0.5)) continue;
    const mesh = new THREE.Mesh(targetGeo, targetMat);
    mesh.position.set(...p);
    mesh.lookAt(...eye);
    scene.add(mesh);
    targets.push({ mesh, age: 0 });
    return;
  }
}
const pickMats = { hp: mat(0xffffff, { emissive: 0x333333 }), ammo: mat(0x4a7c3f, { emissive: 0x112200 }) };
const redMat = new THREE.MeshBasicMaterial({ color: 0xe0202f }), brass = mat(0xedae49, { emissive: 0x553300 });
function addPickup(kind, x, z) {
  const g = new THREE.Group();
  block(g, pickMats[kind], 0, 0, 0, 0.5, 0.36, 0.36);
  if (kind === 'hp') { block(g, redMat, 0, 0, 0, 0.26, 0.09, 0.38, false); block(g, redMat, 0, 0, 0, 0.09, 0.26, 0.38, false); }
  else for (const i of [-0.13, 0, 0.13]) block(g, brass, i, 0.22, 0, 0.07, 0.14, 0.07, false);
  g.position.set(x, 0.5, z);
  scene.add(g);
  pickups.push({ kind, mesh: g, life: 25 });
}
function updatePickup(k, dt) {
  k.life -= dt;
  k.mesh.rotation.y += dt * 1.8;
  k.mesh.position.y = 0.5 + Math.sin(game.time * 3) * 0.08;
  k.mesh.visible = k.life > 4 || Math.sin(k.life * 14) > 0;
  if (Math.hypot(k.mesh.position.x - player.x, k.mesh.position.z - player.z) < 1.2 && player.y < 1.2) {
    if (k.kind === 'hp') { if (game.hp >= 100) return k.life > 0; game.hp = Math.min(100, game.hp + 30); say('生命 +30', 1); }
    else { game.ammo[1].reserve += 45; game.ammo[2].reserve += 8; say('弹药补给', 1); }
    tone(0.2, 0.2, 500, 900);
    return false;
  }
  return k.life > 0;
}

// ---------- 特效 ----------
const sparkMats = {};
function sparks(pos, color, n) {
  const m = sparkMats[color] = sparkMats[color] || new THREE.MeshBasicMaterial({ color });
  for (let i = 0; i < n; i++) {
    const mesh = new THREE.Mesh(boxGeo, m);
    mesh.scale.setScalar(rand(0.03, 0.08));
    mesh.position.copy(pos);
    scene.add(mesh);
    effects.push({ mesh, v: new THREE.Vector3(rand(-3, 3), rand(0.5, 4), rand(-3, 3)), life: rand(0.2, 0.5) });
  }
}
const tracerMat = new THREE.MeshBasicMaterial({ color: 0xfff0b8, transparent: true, opacity: 0.7 });
function tracer(from, to) {
  const len = from.distanceTo(to);
  if (len < 1.5) return;
  const mesh = new THREE.Mesh(boxGeo, tracerMat);
  mesh.position.copy(from).lerp(to, 0.5);
  mesh.scale.set(0.015, 0.015, len);
  mesh.lookAt(to);
  scene.add(mesh);
  effects.push({ mesh, life: 0.05 });
}
function updateEffect(f, dt) {
  f.life -= dt;
  if (f.v) { f.v.y -= 12 * dt; f.mesh.position.addScaledVector(f.v, dt); }
  return f.life > 0;
}

// ---------- 玩家开枪 ----------
function shoot() {
  const gun = GUNS[game.gun], ammo = game.ammo[game.gun];
  if (game.wait > 0 || game.reloading > 0) return;
  if (ammo.mag <= 0) { reload(); if (!game.reloading) { tone(0.1, 0.05, 900); firing = false; } return; }
  ammo.mag--;
  game.wait = gun.wait;
  game.shots++;
  if (!gun.auto) firing = false;
  const eye = camera.position, o = [eye.x, eye.y, eye.z];
  const moving = keys.KeyW || keys.KeyA || keys.KeyS || keys.KeyD;
  const spread = gun.spread * (1 - zoom * 0.6) * (moving ? 1.5 : 1) * (mode === 'range' ? 0.3 : 1);
  const muzzle = new THREE.Vector3(0.2 * (1 - zoom), -0.13, -0.8).applyMatrix4(camera.matrixWorld);
  let hit = false, head = false;
  for (let i = 0; i < gun.pellets; i++) {
    const v = new THREE.Vector3(rand(-spread, spread), rand(-spread, spread), -1).normalize().applyQuaternion(camera.quaternion);
    const d = [v.x, v.y, v.z];
    let t = Math.min(rayWorld(o, d), 120), who = null, isHead = false;
    for (const e of enemies) {
      if (e.dead) continue;
      const p = e.mesh.position, s = e.def.size;
      const th = raySphere(o, d, [p.x, 1.66 * s, p.z], 0.27 * s);
      const tb = rayBox(o, d, [p.x - 0.42 * s, 0, p.z - 0.42 * s], [p.x + 0.42 * s, 1.42 * s, p.z + 0.42 * s]);
      if (Math.min(th, tb) < t) { t = Math.min(th, tb); who = e; isHead = th <= tb; }
    }
    for (const k of targets) {
      const p = k.mesh.position, tt = raySphere(o, d, [p.x, p.y, p.z], 0.45);
      if (tt < t) { t = tt; who = k; }
    }
    const end = eye.clone().addScaledVector(v, t);
    tracer(muzzle, end);
    if (!who) { sparks(end, 0xe9dcc0, gun.pellets > 1 ? 1 : 3); continue; }
    hit = true;
    if (who.def) { head = head || isHead; damage(who, gun.dmg * (isHead ? 2 : 1), end, isHead); }
    else if (targets.includes(who)) {
      sparks(end, 0xedae49, 10);
      scene.remove(who.mesh);
      targets = targets.filter((k) => k !== who);
      game.score += Math.round(50 + 100 * Math.max(0, 1.5 - who.age) / 1.5); // 越快打中分越高
      game.kills++;
      addTarget();
    }
  }
  if (hit) { game.hits++; game.hit = 0.15; $('hit').style.color = head ? '#ffce3a' : '#fff'; tone(0.12, 0.07, head ? 1500 : 950); }
  kick = Math.min(1.4, kick + 0.6 + gun.kick * 8);
  player.pitch = clamp(player.pitch + gun.kick * (1 - zoom * 0.4) * (mode === 'range' ? 0.3 : 1), -1.5, 1.5);
  player.yaw += rand(-0.3, 0.3) * gun.kick * (mode === 'range' ? 0.3 : 1);
  gunModels[game.gun].flash.visible = true;
  gunModels[game.gun].flash.rotation.z = rand(0, 3);
  flash.intensity = 1.4;
  noise(gun.pellets > 1 ? 0.5 : 0.32, gun.pellets > 1 ? 0.35 : 0.18, gun.pellets > 1 ? 1300 : 2600);
  tone(0.3, 0.1, 170, 50);
}
function damage(e, dmg, at, isHead) {
  if (e.dead) return;
  e.hp -= dmg;
  e.flash = 0.07;
  sparks(at, 0x2de2e6, 3);
  if (e.hp > 0) return;
  e.dead = 0.001;
  for (const b of e.skin) b.material = enemyMats[e.kind].body;
  e.eye.material = jointMat;
  sparks(at, 0xffa94d, 12);
  game.kills++;
  game.score += e.def.points + (isHead ? 50 : 0);
  if (isHead) say('爆头 +50', 0.8);
  noise(0.3, 0.4, 700);
  if (Math.random() < 0.4) addPickup(game.hp < 60 && Math.random() < 0.6 ? 'hp' : 'ammo', e.mesh.position.x, e.mesh.position.z);
}
function reload() {
  const gun = GUNS[game.gun], a = game.ammo[game.gun];
  if (game.reloading > 0 || a.mag >= gun.mag || a.reserve <= 0) return;
  game.reloading = gun.reload;
  tone(0.12, 0.06, 420, 260, 'square');
}
function switchGun(i) {
  if (i === game.gun) return;
  game.gun = i;
  game.reloading = 0;
  game.wait = 0.25;
  kick = 1;
  tone(0.08, 0.05, 600, 400, 'square');
}

// ---------- 每一帧 ----------
function updatePlayer(dt) {
  const f = (keys.KeyW ? 1 : 0) - (keys.KeyS ? 1 : 0), r = (keys.KeyD ? 1 : 0) - (keys.KeyA ? 1 : 0);
  const len = Math.hypot(f, r);
  if (len && mode !== 'range') {
    const run = (keys.ShiftLeft || keys.ShiftRight) && f > 0 && !aiming;
    const speed = ((run ? 7.6 : 5) * (aiming ? 0.6 : 1) * dt) / len;
    const s = Math.sin(player.yaw), c = Math.cos(player.yaw);
    player.x += (-s * f + c * r) * speed;
    player.z += (-c * f - s * r) * speed;
    if (player.y <= floorAt(player.x, player.z, player.y) + 0.01) bob += dt * (run ? 13 : 9);
  }
  pushOut(player, 0.4, player.y);
  const floor = floorAt(player.x, player.z, player.y);
  if (player.y <= floor + 0.001 && keys.Space && mode !== 'range') player.vy = 6.8;
  player.vy -= 18 * dt;
  player.y += player.vy * dt;
  if (player.y <= floor) { player.y = floor; player.vy = 0; }

  zoom += ((aiming ? 1 : 0) - zoom) * Math.min(1, dt * 14);
  const fov = 75 - 30 * zoom;
  if (Math.abs(camera.fov - fov) > 0.01) { camera.fov = fov; camera.updateProjectionMatrix(); }
  camera.position.set(player.x, player.y + EYE + Math.sin(bob * 2) * 0.03, player.z);
  camera.rotation.set(player.pitch, player.yaw, 0);
  camera.updateMatrixWorld();

  const gun = GUNS[game.gun], a = game.ammo[game.gun];
  game.wait -= dt;
  if (game.reloading > 0) {
    game.reloading -= dt;
    if (game.reloading <= 0) {
      const n = Math.min(gun.mag - a.mag, a.reserve);
      a.mag += n; a.reserve -= n;
      tone(0.12, 0.06, 300, 520, 'square');
    }
  }
  flash.intensity = Math.max(0, flash.intensity - dt * 25);
  gunModels.forEach((m, i) => { m.visible = i === game.gun; if (flash.intensity < 0.8) m.flash.visible = false; });
  if (firing) shoot();
  kick = Math.max(0, kick - dt * 7);
  const dip = game.reloading > 0 ? Math.sin(Math.PI * clamp(game.reloading / gun.reload, 0, 1)) : 0;
  gunRoot.position.set(0.2 * (1 - zoom) + Math.cos(bob) * 0.008, -0.19 + zoom * 0.075 + Math.abs(Math.sin(bob)) * 0.008 - dip * 0.22, -0.56 + kick * 0.05);
  gunRoot.rotation.set(kick * 0.09 - dip * 0.7, 0, 0);
}

function updateWave(dt) {
  if (game.breakFor > 0) {
    game.breakFor -= dt;
    if (game.breakFor <= 0) {
      game.wave++;
      game.queue = waveEnemies(game.wave);
      say(`第 ${game.wave} 波`);
      tone(0.2, 0.5, 220, 440, 'triangle');
    }
    return;
  }
  const alive = enemies.filter((e) => !e.dead).length;
  game.spawnIn -= dt;
  if (game.queue.length && alive < MAX_ALIVE && game.spawnIn <= 0) { addEnemy(game.queue.pop()); game.spawnIn = 0.7; }
  if (!game.queue.length && !alive) {
    game.breakFor = 5;
    game.score += game.wave * 200;
    game.hp = Math.min(100, game.hp + 25);
    game.ammo[1].reserve += 30; game.ammo[2].reserve += 6;
    say(`第 ${game.wave} 波清除！生命和弹药已补充`, 3);
  }
}

const show = (id, v) => { const e = $(id); if (e.textContent !== v) e.textContent = v; };
function updateHud(dt) {
  const a = game.ammo[game.gun], gun = GUNS[game.gun];
  game.msgFor -= dt;
  if (game.msgFor <= 0) show('msg', '');
  game.hurt = Math.max(0, game.hurt - dt * 2);
  game.hit -= dt;
  $('hurt').style.opacity = Math.max(game.hurt, game.hp < 30 && mode === 'survive' ? 0.35 : 0);
  $('hit').style.opacity = game.hit > 0 ? 1 : 0;
  $('cross').style.setProperty('--gap', `${4 + gun.spread * 260 * (1 - zoom * 0.6) + kick * 7}px`);
  $('life').style.display = mode === 'range' ? 'none' : '';
  show('hp', String(Math.ceil(game.hp)));
  $('bar').firstElementChild.style.cssText = `width:${game.hp}%;background:${game.hp < 30 ? '#ff5a4d' : '#fff'}`;
  show('gun', game.reloading > 0 ? '换弹中…' : gun.name);
  show('mag', String(a.mag));
  show('reserve', `/ ${a.reserve === Infinity ? '∞' : a.reserve}`);
  show('score', `得分 ${game.score}`);
  show('info', mode === 'range' ? `剩余 ${Math.ceil(game.left)} 秒` : `第 ${Math.max(1, game.wave)} 波　剩余敌人 ${enemies.filter((e) => !e.dead).length + game.queue.length}`);
}

function keep(list, fn, dt) {
  return list.filter((o) => { const ok = fn(o, dt); if (!ok) scene.remove(o.mesh); return ok; });
}
function update(dt) {
  game.time += dt;
  updatePlayer(dt);
  if (mode === 'survive') {
    game.fieldIn -= dt;
    if (game.fieldIn <= 0) { game.field = flowField(player.x, player.z); game.fieldIn = 0.3; }
    enemies = keep(enemies, updateEnemy, dt);
    bullets = keep(bullets, updateBullet, dt);
    pickups = keep(pickups, updatePickup, dt);
    updateWave(dt);
  } else {
    for (const t of targets) { t.age += dt; t.mesh.scale.setScalar(Math.min(1, t.age * 8 + 0.1)); }
    game.left -= dt;
  }
  effects = keep(effects, updateEffect, dt);
  updateHud(dt);
  if (mode === 'range' && game.left <= 0 && state === 'playing') finish();
}

let last = 0, menuTime = 0;
function frame(now) {
  requestAnimationFrame(frame);
  const ms = now - last || 0, dt = Math.min(0.15, ms / 1000);
  last = now;
  watchSpeed(ms);
  if (state === 'playing') { // 帧数低时分几小步算，游戏不会变慢动作
    edgeTurn(dt);
    const n = Math.max(1, Math.ceil(dt / 0.04));
    for (let i = 0; i < n && state === 'playing'; i++) update(dt / n);
  }
  else if (state === 'menu') { // 菜单背景：镜头绕场地慢慢转
    menuTime += dt;
    const a = menuTime * 0.05 + 0.5;
    camera.position.set(Math.sin(a) * 27, 11, Math.cos(a) * 27);
    camera.lookAt(0, 1, 0);
  }
  renderer.render(scene, camera);
}

// ---------- 菜单 ----------
function setState(s) {
  state = s;
  document.body.className = s;
  $('resume').hidden = s !== 'paused';
  if (s !== 'playing') { firing = aiming = false; for (const k in keys) keys[k] = false; }
}
function showBest() { $('best').textContent = `最高分　枪战 ${store.get('survive') || 0}　练枪 ${store.get('range') || 0}`; }
function begin(m) {
  mode = m;
  startAudio();
  reset();
  setState('playing');
  if (document.activeElement) document.activeElement.blur();
  lock();
}
function pause() {
  if (state !== 'playing') return;
  setState('paused');
  $('title').textContent = '已暂停';
  $('sub').textContent = `当前得分 ${game.score}`;
}
function finish() {
  setState('over');
  if (document.exitPointerLock) document.exitPointerLock();
  const record = game.score > Number(store.get(mode) || 0);
  if (record) store.set(mode, game.score);
  const acc = game.shots ? Math.round((game.hits / game.shots) * 100) : 0;
  $('title').textContent = mode === 'range' ? '时间到' : `你撑到了第 ${Math.max(1, game.wave)} 波`;
  $('sub').textContent = `${record ? '新纪录！' : ''}得分 ${game.score}，${mode === 'range' ? '打中' : '击倒'} ${game.kills} 个，命中率 ${acc}%`;
  showBest();
}

// ---------- 键盘和鼠标 ----------
// 正常情况下锁定鼠标。锁不了时（比如内嵌预览窗口）照样能转视角，鼠标移到画面边缘会持续转向。
let edge = [0, 0];
function lock() {
  try {
    const p = canvas.requestPointerLock();
    if (p && p.catch) p.catch(() => {});
  } catch (e) { /* 不支持锁定 */ }
}
const locked = () => document.pointerLockElement === canvas;
document.addEventListener('pointerlockchange', () => { edge = [0, 0]; if (!locked()) pause(); });
function look(dx, dy) {
  const k = 0.0022 * Number($('sens').value) * (1 - zoom * 0.5);
  player.yaw -= dx * k;
  player.pitch = clamp(player.pitch - dy * k, -1.5, 1.5);
}
function edgeTurn(dt) {
  if (!locked()) look(edge[0] * 900 * dt, edge[1] * 500 * dt);
}
document.addEventListener('mousemove', (e) => {
  if (state !== 'playing') return;
  look(clamp(e.movementX, -250, 250), clamp(e.movementY, -250, 250));
  const push = (v, size) => { const n = (v / size) * 2 - 1; return Math.abs(n) > 0.7 ? Math.sign(n) * (Math.abs(n) - 0.7) / 0.3 : 0; };
  edge = [push(e.clientX, innerWidth), push(e.clientY, innerHeight)];
});
document.addEventListener('mouseleave', () => { edge = [0, 0]; });
canvas.addEventListener('mousedown', (e) => {
  if (state !== 'playing') return;
  if (!locked()) lock();
  if (e.button === 0) firing = true;
  if (e.button === 2) aiming = true;
});
addEventListener('mouseup', (e) => { if (e.button === 0) firing = false; if (e.button === 2) aiming = false; });
addEventListener('contextmenu', (e) => { if (state === 'playing') e.preventDefault(); });
addEventListener('wheel', (e) => { if (state === 'playing') switchGun((game.gun + (e.deltaY > 0 ? 1 : 2)) % 3); }, { passive: true });
addEventListener('keydown', (e) => {
  if (e.code === 'KeyM' && !e.repeat) muted = !muted;
  if (state !== 'playing') return;
  if (e.code === 'Escape') { pause(); return; }
  if (e.ctrlKey || e.metaKey) return;
  if (/^(Key[WASD]|Space|Shift|Arrow)/.test(e.code)) e.preventDefault();
  keys[e.code] = true;
  if (e.code === 'KeyR') reload();
  if (/^Digit[123]$/.test(e.code)) switchGun(Number(e.code[5]) - 1);
});
addEventListener('keyup', (e) => { keys[e.code] = false; });
addEventListener('blur', pause);
$('survive').addEventListener('click', () => begin('survive'));
$('range').addEventListener('click', () => begin('range'));
$('resume').addEventListener('click', () => { startAudio(); setState('playing'); lock(); });
$('sens').value = store.get('sens') || 1;
$('level').value = store.get('level') || 1;
$('sens').addEventListener('change', () => store.set('sens', $('sens').value));
$('quality').value = store.get('quality') || 'auto';
$('quality').addEventListener('change', () => {
  const v = $('quality').value;
  store.set('quality', v);
  setTier(v === 'auto' ? 0 : Number(v));
  store.set('tier', tier);
});
$('level').addEventListener('change', () => store.set('level', $('level').value));

// 万一出错，直接显示出来，而不是画面停住
addEventListener('error', (e) => {
  if (state === 'playing') setState('over');
  $('title').textContent = '游戏出错了';
  $('sub').textContent = `请把这行字发给 Claude：${e.message}（第 ${e.lineno} 行）`;
});

// 供自动测试使用
window.dock = { player, get game() { return game; }, get state() { return state; }, get enemies() { return enemies; }, get targets() { return targets; }, update, shoot, get tier() { return tier; }, get calls() { return renderer.info.render.calls; } };

showBest();
setState('menu');
requestAnimationFrame(frame);
}
