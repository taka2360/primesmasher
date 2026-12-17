import test from 'node:test';
import assert from 'node:assert/strict';
import { classify } from '../js/math.js';
import { DRILL_PRIMES, generateDrillSet, generateJudgeSet, getPools, replaceQuestion, weaknessWeight } from '../js/generator.js';

function seeded(seed) {
  let s = seed;
  return () => {
    s = (s + 0x6d2b79f5) | 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 2 ** 32;
  };
}

function verifyJudge(set, digits) {
  assert.equal(set.length, 20);
  assert.equal(new Set(set.map((q) => q.n)).size, 20);
  assert.equal(set.filter((q) => q.answer).length, 10);
  let rough = 0;
  let hard = 0;
  for (const { n, answer } of set) {
    assert.equal(String(n).length, digits);
    assert.ok(n > 19 || !classify(n).isPrime);
    const c = classify(n);
    assert.equal(answer, c.hasSmall);
    if (!c.hasSmall && !c.isPrime) rough++;
    if (c.smallest >= 7) hard++;
  }
  if (digits === 2) assert.ok(rough === 0 && hard === 3);
  else assert.equal(hard, 8);
  if (digits === 3) assert.ok(rough <= 1);
  if (digits >= 4) assert.equal(rough, 2);
}

const extreme = {
  19: { n: 1000, ok: 0 },
  ...Object.fromEntries([2, 3, 5, 7, 11, 13, 17].map((p) => [p, { n: 1000, ok: 1000 }])),
};

test('2〜5桁の判定セットが常に条件を満たす', () => {
  for (const digits of [2, 3, 4, 5]) {
    const rng = seeded(digits);
    let recent = [];
    for (let i = 0; i < 300; i++) {
      const set = generateJudgeSet({ digits, recent, stats: i % 2 ? extreme : {}, rng });
      verifyJudge(set, digits);
      recent = [...recent, ...set.map((q) => q.n)].slice(-100);
    }
  }
});

test('全候補が出題済みでも破綻せず、古い数から使う', () => {
  for (const digits of [2, 3]) {
    const all = Array.from({ length: 9 * 10 ** (digits - 1) }, (_, i) => 10 ** (digits - 1) + i);
    verifyJudge(generateJudgeSet({ digits, recent: all, stats: extreme, rng: seeded(1) }), digits);
  }
  const set = generateJudgeSet({ digits: 2, recent: Array.from({ length: 90 }, (_, i) => 10 + i), rng: seeded(2) });
  assert.deepEqual(set.filter((q) => !q.answer).map((q) => q.n).sort((a, b) => a - b), getPools(2).prime.slice(0, 10));
});

test('4桁では直近100問の数を避ける', () => {
  const rng = seeded(9);
  let recent = [];
  for (let i = 0; i < 200; i++) {
    const set = generateJudgeSet({ digits: 4, recent, rng });
    assert.ok(set.every((q) => !recent.includes(q.n)));
    recent = [...recent, ...set.map((q) => q.n)].slice(-100);
  }
});

test('苦手の重みは平滑化され、下限がある', () => {
  assert.equal(weaknessWeight(), 0.5);
  assert.equal(weaknessWeight({ n: 1000, ok: 1000 }), 0.25);
  assert.ok(weaknessWeight({ n: 10, ok: 2 }) > weaknessWeight({ n: 10, ok: 5 }));
});

test('ドリルは両側とも同じ条件で選ぶ', () => {
  for (const digits of [3, 4, 5]) {
    for (const prime of DRILL_PRIMES) {
      const rng = seeded(prime);
      let recent = [];
      for (let i = 0; i < 30; i++) {
        const set = generateDrillSet({ digits, prime, recent, rng });
        assert.equal(new Set(set.map((q) => q.n)).size, 20);
        assert.equal(set.filter((q) => q.answer).length, 10);
        for (const { n, answer } of set) {
          assert.equal(answer, n % prime === 0);
          assert.ok(n % 2 && n % 5 && (prime === 3 || n % 3));
        }
        recent = [...recent, ...set.map((q) => q.n)].slice(-100);
      }
    }
  }
});

test('差し替え問題は答えが同じで、セット内と重複しない', () => {
  for (const digits of [2, 3, 4, 5]) {
    const questions = generateJudgeSet({ digits, rng: seeded(5) });
    for (const question of questions) {
      const next = replaceQuestion({ question, questions, digits, rng: seeded(6) });
      assert.equal(next.answer, question.answer);
      assert.equal(next.answer, classify(next.n).hasSmall);
      assert.ok(!questions.some((q) => q.n === next.n));
    }
  }
});
