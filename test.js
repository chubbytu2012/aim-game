// 运行：node test.js
const assert = require('node:assert');
const L = require('./logic.js');

// 射线
assert.strictEqual(L.rayBox([0, 0, 5], [0, 0, -1], [-1, -1, -1], [1, 1, 1]), 4);
assert.strictEqual(L.rayBox([3, 0, 5], [0, 0, -1], [-1, -1, -1], [1, 1, 1]), Infinity);
assert.strictEqual(L.raySphere([0, 0, 5], [0, 0, -1], [0, 0, 0], 1), 4);
assert.strictEqual(L.raySphere([0, 0, 5], [0, 0, 1], [0, 0, 0], 1), Infinity);

// 集装箱挡视线
assert.ok(!L.canSee([0, 1.5, -10], [0, 1.5, -18]));
assert.ok(L.canSee([0, 1.5, 25], [0, 1.5, 20]));

// 任何位置都会被推出掩体
for (const b of L.BOXES) {
  for (const [ox, oz] of [[0, 0], [0.3, 0.2], [b.w / 2, 0], [0, -b.d / 2]]) {
    const p = { x: b.x + ox, z: b.z + oz };
    L.pushOut(p, 0.4, 0);
    const dx = Math.max(0, Math.abs(p.x - b.x) - b.w / 2), dz = Math.max(0, Math.abs(p.z - b.z) - b.d / 2);
    assert.ok(Math.hypot(dx, dz) >= 0.399);
  }
}

// 从每个出生点都能走到玩家身边
for (const [px, pz] of [[L.PLAYER_START.x, L.PLAYER_START.z], [0, -8], [-20, 10], [28, -28]]) {
  const field = L.flowField(px, pz);
  for (const [sx, sz] of L.SPAWNS) {
    const p = { x: sx, z: sz };
    let steps = 0;
    while (Math.hypot(p.x - px, p.z - pz) > 2.5) {
      assert.ok(steps++ < 4000, `卡住了：${sx},${sz} -> ${p.x},${p.z}`);
      const n = L.nextStep(field, p.x, p.z), d = Math.hypot(n.x - p.x, n.z - p.z) || 1;
      p.x += ((n.x - p.x) / d) * 0.06; p.z += ((n.z - p.z) / d) * 0.06;
      L.pushOut(p, 0.57, 0);
    }
  }
}

assert.strictEqual(L.waveEnemies(1).length, 5);
assert.ok(L.waveEnemies(3).includes('heavy'));
assert.strictEqual(L.waveEnemies(50).length, 24);
console.log('全部通过');
