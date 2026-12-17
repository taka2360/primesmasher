import test from 'node:test';
import assert from 'node:assert/strict';
import { ADVANCED_PRIMES, BASIC_PRIMES, PRIMES, factorize } from '../js/math.js';
import { MAX_FACTOR, canGenerate, generateSet, getPools, replaceQuestion, weaknessWeight } from '../js/generator.js';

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
    else assert.equal(group, factors.length === 1 ? 'prime' : 'rough');
  }
}

const extreme = Object.fromEntries(PRIMES.map((p) => [p, { n: 1000, ok: p === 19 ? 0 : 1000 }]));
const push = (recent, set) => [...recent, ...set.map((q) => q.n)].slice(-100);

test('基本の8個と全11個で、2〜5桁のセットが常に条件を満たす', () => {
  for (const primes of [BASIC_PRIMES, PRIMES]) {
    for (const digits of [2, 3, 4, 5]) {
      const rng = seeded(digits);
      let recent = [];
      for (let i = 0; i < 150; i++) {
        const set = generateSet({ digits, primes, recent, stats: i % 2 ? extreme : {}, rng });
        verify(set, digits, primes);
        const hard = set.filter((q) => q.answer && q.group >= 7).length;
        assert.equal(hard, digits === 2 ? 3 : 8);
        if (digits >= 4 && primes === BASIC_PRIMES) assert.ok(set.filter((q) => q.group === 'rough').length >= 2);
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
  for (const p of PRIMES) verify(generateSet({ digits: 5, primes: [p], rng: seeded(p) }), 5, [p]);
  assert.equal(canGenerate(2, [19]), false);
  assert.equal(canGenerate(2, [7]), true);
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

test('4桁の基本8個では、直近100問の数を避ける', () => {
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
  for (const [digits, primes] of [[2, BASIC_PRIMES], [3, BASIC_PRIMES], [4, PRIMES], [5, [59]]]) {
    const questions = generateSet({ digits, primes, rng: seeded(5) });
    questions.forEach((question, i) => {
      const next = replaceQuestion({ question, questions, digits, primes, rng: seeded(6) });
      assert.ok(!questions.some((q) => q.n === next.n));
      verify(questions.with(i, next), digits, primes);
    });
  }
});

test('上級は2〜19の倍数を出さず、全部選ぶと「ない」は素数だけ', () => {
  for (const digits of [4, 5]) {
    const rng = seeded(digits);
    let recent = [];
    for (let i = 0; i < 100; i++) {
      const set = generateSet({ digits, primes: ADVANCED_PRIMES, skip: BASIC_PRIMES, recent, rng });
      verify(set, digits, ADVANCED_PRIMES);
      assert.ok(set.every((q) => BASIC_PRIMES.every((p) => q.n % p)));
      assert.ok(set.every((q) => q.answer || q.group === 'prime'));
      assert.ok(set.every((q) => !recent.includes(q.n)));
      recent = push(recent, set);
    }
    for (const p of ADVANCED_PRIMES) {
      const config = { digits, primes: [p], skip: BASIC_PRIMES };
      if (digits === 5 && p === 97) assert.equal(canGenerate(digits, [p], BASIC_PRIMES), false);
      else {
        const questions = generateSet({ ...config, rng });
        verify(questions, digits, [p]);
        const next = replaceQuestion({ ...config, question: questions[0], questions, rng });
        assert.ok(BASIC_PRIMES.every((q) => next.n % q));
      }
    }
  }
  assert.equal(canGenerate(3, ADVANCED_PRIMES, BASIC_PRIMES), false);
});

test('4桁までで2〜19で割れない合成数は、23〜97どうしの積153個だけ', () => {
  const products = ADVANCED_PRIMES.flatMap((p) => ADVANCED_PRIMES.filter((q) => q >= p).map((q) => p * q));
  const found = [3, 4].flatMap((d) => getPools(d, BASIC_PRIMES).rough);
  assert.equal(products.length, 153);
  assert.deepEqual(products.sort((a, b) => a - b), found);
});
