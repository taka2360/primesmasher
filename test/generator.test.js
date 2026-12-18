import test from 'node:test';
import assert from 'node:assert/strict';
import { ADVANCED_PRIMES, BASIC_PRIMES, MEMORY_NUMBERS, PRIMES, factorize } from '../js/math.js';
import {
  MAX_FACTOR, canGenerate, generateMemorySet, generateSet, getPools, replaceMemoryQuestion, replaceQuestion, weaknessWeight,
} from '../js/generator.js';

function seeded(seed) {
  let s = seed;
  return () => {
    s = (s + 0x6d2b79f5) | 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 2 ** 32;
  };
}

function verify(set, digits, primes) {
  const label = `${digits}桁 ${primes}`;
  assert.equal(set.length, 20, label);
  assert.equal(new Set(set.map((q) => q.n)).size, 20, label);
  assert.equal(set.filter((q) => q.answer).length, 10, label);
  for (const { n, answer, group } of set) {
    const factors = factorize(n);
    assert.equal(String(n).length, digits, label);
    assert.ok(!primes.includes(n), label);
    assert.ok(factors.length === 1 || factors.at(-1) <= MAX_FACTOR, `${label}: ${n}`);
    assert.equal(answer, primes.some((p) => n % p === 0), `${label}: ${n}`);
    if (answer) assert.equal(group, primes.find((p) => n % p === 0));
    else assert.deepEqual([group, factors.length], ['prime', 1], `${label}: ${n}`);
  }
}

const extreme = Object.fromEntries(PRIMES.map((p) => [p, { n: 1000, ok: p === 13 ? 0 : 1000 }]));
const push = (recent, set) => [...recent, ...set.map((q) => q.n)].slice(-100);

test('基本の6個と全9個で、2〜4桁のセットが常に条件を満たす', () => {
  for (const primes of [BASIC_PRIMES, PRIMES]) {
    for (const digits of [2, 3, 4]) {
      const rng = seeded(digits);
      let recent = [];
      for (let i = 0; i < 150; i++) {
        const set = generateSet({ digits, primes, recent, stats: i % 2 ? extreme : {}, rng });
        verify(set, digits, primes);
        const hard = set.filter((q) => q.answer && q.group >= 7).length;
        assert.equal(hard, digits === 2 ? 3 : 8);
        recent = push(recent, set);
      }
    }
  }
});

test('素数のあらゆる組み合わせで、出題できるか事前に断るかのどちらか', () => {
  for (const digits of [2, 3, 4]) {
    for (let bits = 0; bits < 2 ** PRIMES.length; bits++) {
      const primes = PRIMES.filter((_, i) => bits & (1 << i));
      if (canGenerate(digits, primes)) verify(generateSet({ digits, primes, rng: seeded(bits) }), digits, primes);
      else if (digits > 2) assert.equal(primes.length, 0, `${digits}桁 ${primes}`);
    }
  }
  assert.equal(canGenerate(2, [13]), false);
  assert.equal(canGenerate(2, [7]), true);
});

test('11だけを選ぶと、11の倍数と素数だけが出る', () => {
  for (const digits of [3, 4]) {
    const rng = seeded(11);
    for (let i = 0; i < 100; i++) {
      for (const { n } of generateSet({ digits, primes: [11], rng })) {
        assert.ok(n % 11 === 0 || factorize(n).length === 1, String(n));
      }
    }
  }
});

test('選んでいない2, 3, 5の倍数は、両側とも出さない', () => {
  for (const { n } of generateSet({ digits: 4, primes: [7, 59], rng: seeded(3) })) assert.ok(n % 2 && n % 3 && n % 5);
  for (const { n } of generateSet({ digits: 4, primes: [3], rng: seeded(3) })) assert.ok(n % 2 && n % 5);
});

test('全候補が出題済みでも破綻せず、古い数から使う', () => {
  for (const digits of [2, 3]) {
    const all = Array.from({ length: 9 * 10 ** (digits - 1) }, (_, i) => 10 ** (digits - 1) + i);
    const set = generateSet({ digits, primes: BASIC_PRIMES, recent: all, stats: extreme, rng: seeded(1) });
    verify(set, digits, BASIC_PRIMES);
    if (digits === 2) {
      const no = set.filter((q) => !q.answer).map((q) => q.n).sort((a, b) => a - b);
      assert.deepEqual(no, getPools(2, BASIC_PRIMES).prime.slice(0, 10));
    }
  }
});

test('4桁の基本6個では、直近100問の数を避ける', () => {
  const rng = seeded(9);
  let recent = [];
  for (let i = 0; i < 200; i++) {
    const set = generateSet({ digits: 4, primes: BASIC_PRIMES, recent, rng });
    assert.ok(set.every((q) => !recent.includes(q.n)));
    recent = push(recent, set);
  }
});

test('苦手の重みは平滑化され、下限がある', () => {
  assert.equal(weaknessWeight(), 0.5);
  assert.equal(weaknessWeight({ n: 1000, ok: 1000 }), 0.25);
  assert.ok(weaknessWeight({ n: 10, ok: 2 }) > weaknessWeight({ n: 10, ok: 5 }));
});

test('差し替え問題は答えが同じで、セット内と重複しない', () => {
  for (const [digits, primes] of [[2, BASIC_PRIMES], [3, BASIC_PRIMES], [4, PRIMES], [4, [59]]]) {
    const questions = generateSet({ digits, primes, rng: seeded(5) });
    questions.forEach((question, i) => {
      const next = replaceQuestion({ question, questions, digits, primes, rng: seeded(6) });
      assert.ok(!questions.some((q) => q.n === next.n));
      verify(questions.with(i, next), digits, primes);
    });
  }
});

test('上級は2〜13の倍数を出さず、履歴の数も避ける', () => {
  for (const digits of [4]) {
    const rng = seeded(digits);
    let recent = [];
    for (let i = 0; i < 100; i++) {
      const set = generateSet({ digits, primes: ADVANCED_PRIMES, skip: BASIC_PRIMES, recent, rng });
      verify(set, digits, ADVANCED_PRIMES);
      assert.ok(set.every((q) => BASIC_PRIMES.every((p) => q.n % p)));
      assert.ok(set.every((q) => !recent.includes(q.n)));
      recent = push(recent, set);
    }
    for (const p of ADVANCED_PRIMES) {
      const config = { digits, primes: [p], skip: BASIC_PRIMES };
      const questions = generateSet({ ...config, rng });
      verify(questions, digits, [p]);
      const next = replaceQuestion({ ...config, question: questions[0], questions, rng });
      assert.ok(BASIC_PRIMES.every((q) => next.n % q));
    }
  }
});

test('4桁までで2〜13で割れない合成数は、覚える201個だけ', () => {
  const found = [3, 4].flatMap((d) => getPools(d, BASIC_PRIMES).rough);
  assert.equal(MEMORY_NUMBERS.length, 201);
  assert.deepEqual(MEMORY_NUMBERS, found);
  // 上級の「ある」は、そのうち4桁の数
  const yes = Object.values(getPools(4, ADVANCED_PRIMES, BASIC_PRIMES).yes).flat().sort((a, b) => a - b);
  assert.deepEqual(yes, MEMORY_NUMBERS.filter((n) => n >= 1000));
});

test('暗記は覚える201個と同じ桁の素数を10問ずつ出し、苦手な数を多く出す', () => {
  const rng = seeded(11);
  let recent = [];
  for (let i = 0; i < 100; i++) {
    const set = generateMemorySet({ recent, rng });
    assert.equal(new Set(set.map((q) => q.n)).size, 20);
    const yes = set.filter((q) => q.answer);
    const no = set.filter((q) => !q.answer);
    assert.equal(yes.length, 10);
    for (const q of yes) {
      assert.ok(MEMORY_NUMBERS.includes(q.n));
      assert.equal(q.group, factorize(q.n)[0]);
    }
    for (const q of no) assert.ok(factorize(q.n).length === 1 && q.n >= 289 && q.n <= 9999 && q.group === 'prime');
    // 桁数だけで答えがわからない
    const digitsOf = (qs) => qs.map((q) => String(q.n).length).sort().join();
    assert.equal(digitsOf(yes), digitsOf(no));
    assert.ok(set.every((q) => !recent.includes(q.n)));
    recent = push(recent, set);
  }
  // 9409 だけを何度も間違えていると、記録がないときの2倍以上出る
  const stats = { 9409: { n: 1000, ok: 0 } };
  for (const n of MEMORY_NUMBERS) if (n !== 9409) stats[n] = { n: 1000, ok: 1000 };
  const count = (options) => Array.from({ length: 400 }, () => generateMemorySet({ ...options, rng }))
    .filter((set) => set.some((q) => q.n === 9409)).length;
  const [weak, plain] = [count({ stats }), count({})];
  assert.ok(weak > plain * 2, `${weak} / ${plain}`);
});

test('暗記の差し替えは答えと桁数が同じで、セット内と重複しない', () => {
  const questions = generateMemorySet({ rng: seeded(12) });
  for (const question of questions) {
    const next = replaceMemoryQuestion({ question, questions, rng: seeded(13) });
    assert.ok(!questions.some((q) => q.n === next.n));
    assert.equal(next.answer, question.answer);
    assert.equal(String(next.n).length, String(question.n).length);
    assert.equal(next.answer, MEMORY_NUMBERS.includes(next.n));
  }
});
