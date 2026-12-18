import test from 'node:test';
import assert from 'node:assert/strict';
import {
  ADVANCED_PRIMES, BASIC_PRIMES, FLOW, MEMORY_NUMBERS, checkDivisibility, eliminateForThree, factorize, getMethod, knownMax,
} from '../js/math.js';

const MAX = 9999;
const ALL = [...BASIC_PRIMES, ...ADVANCED_PRIMES];
const composite = new Uint8Array(MAX + 1);
for (let i = 2; i * i <= MAX; i++) {
  if (!composite[i]) for (let j = i * i; j <= MAX; j += i) composite[j] = 1;
}

test('全数で素因数の積が元に戻り、各因数が素数', () => {
  for (let n = 2; n <= MAX; n++) {
    const f = factorize(n);
    assert.equal(f.reduce((a, b) => a * b, 1), n);
    assert.ok(f.every((p) => !composite[p]), `${n}: ${f}`);
  }
});

test('全数で見抜き方の結論が割り算と一致し、有限回で終わる', () => {
  for (let n = 10; n <= MAX; n++) {
    for (const p of ALL) {
      const c = checkDivisibility(n, p);
      if (c.divisible !== (n % p === 0)) assert.fail(`${n} / ${p}`);
      if (c.kind === 'reduce') {
        assert.ok(c.steps.length <= 5 && c.final <= knownMax(p), `${n} / ${p}`);
        for (const s of c.steps) {
          assert.ok(s.scope.includes(p));
          // 解説の「なぜ」で使う数が、p の倍数になっている
          const multiple = s.size > 1 ? 10 ** s.size - s.times : 10 * s.times - 1;
          if (multiple % p) assert.fail(`${n} / ${p}: ${multiple}`);
          if (s.size > 1 ? s.from - multiple * s.high !== s.value : s.from + multiple * s.low !== s.value * 10) assert.fail(`${n} / ${p}: ${s.expr}`);
          for (const q of s.scope) if ((s.value % q === 0) !== (n % q === 0)) assert.fail(`${n} scope ${q}`);
        }
      }
    }
  }
});

test('式の文字列を計算すると表示値になる', () => {
  for (let n = 10; n <= MAX; n++) {
    for (const p of ALL.slice(3)) {
      for (const { expr, value } of checkDivisibility(n, p).steps) {
        const total = expr.replaceAll('−', '+ -').split('+').reduce((sum, term) => {
          const compact = term.replaceAll(' ', '');
          return sum + compact.split('×').map(Number).reduce((a, b) => a * b, 1);
        }, 0);
        assert.equal(total, value, `${n}: ${expr}`);
      }
    }
  }
});

test('3の消去法の例', () => {
  assert.deepEqual(eliminateForThree(4731).steps.map((s) => s.kind), ['multiple', 'triple']);
  assert.deepEqual(eliminateForThree(77723).steps.map((s) => s.kind), ['multiple', 'same']);
  assert.deepEqual(eliminateForThree(77723).remaining, [2]);
  assert.equal(eliminateForThree(12).steps[0].kind, 'pair');
});

test('4199 の解説と、ついでにわかる素数の範囲', () => {
  const c = checkDivisibility(4199, 13);
  assert.deepEqual(c.steps.map((s) => s.value), [195, 91]);
  assert.deepEqual(c.steps[0].scope, [7, 11, 13]);
  assert.deepEqual(checkDivisibility(4199, 53).steps[0], checkDivisibility(4199, 19).steps[0]);
  const { expr, value, scope } = checkDivisibility(4199, 37).steps[0];
  assert.deepEqual({ expr, value, scope }, { expr: '199 + 4', value: 203, scope: [3, 37] });
});

test('下3桁で区切れない素数は、残りの縮め方だけで判定する', () => {
  assert.equal(getMethod(47).cut, null);
  assert.deepEqual(getMethod(79), { cut: null, rest: { size: 1, times: 8 } });
  assert.deepEqual(checkDivisibility(2291, 79).steps.map((s) => s.value), [237, 79]);
  assert.throws(() => getMethod(101), RangeError);
});

test('見る順番は基本の2〜13で、上級は17から。7, 11, 13 は最初の引き算を共有する', () => {
  assert.deepEqual(FLOW.flat().sort((a, b) => a - b), BASIC_PRIMES);
  assert.deepEqual(ADVANCED_PRIMES.slice(0, 2), [17, 19]);
  // 4桁までで2〜13で割れない合成数は、17〜97だけの積201個(素因数が100以上のものは出題しない)
  for (let n = 10; n <= MAX; n++) {
    const f = factorize(n);
    const memorized = f.length > 1 && f[0] >= 17 && f.at(-1) <= 97;
    if (memorized !== MEMORY_NUMBERS.includes(n)) assert.fail(String(n));
  }
  assert.equal(MEMORY_NUMBERS.length, 201);
  for (let n = 1000; n <= MAX; n++) {
    const [seven, eleven, thirteen] = [7, 11, 13].map((p) => checkDivisibility(n, p).steps[0].value);
    assert.ok(seven === eleven && eleven === thirteen);
  }
});

test('見抜き方のページに載せた 6859 の例', () => {
  const values = (p) => checkDivisibility(6859, p).steps.map((s) => s.value);
  assert.deepEqual([7, 11, 13].map(values), [[853, 69], [853, 61], [853, 21]]);
  assert.ok(MEMORY_NUMBERS.includes(6859));
  let easy = 0;
  let all = 0;
  for (let n = 1000; n <= MAX; n++) {
    if ([2, 3, 5].some((p) => n % p === 0)) easy++;
    if (BASIC_PRIMES.some((p) => n % p === 0)) all++;
  }
  assert.equal(Math.round((easy / all) * 10), 9);
});

test('117 までの 7, 11, 13 の倍数は2, 3, 5で割ると、素数そのものか 49, 77, 91 だけが残る', () => {
  const left = new Set();
  for (const p of [7, 11, 13]) {
    for (let n = p; n <= knownMax(p); n += p) {
      const rest = factorize(n).filter((q) => q > 5).reduce((a, b) => a * b, 1);
      if (rest !== p) left.add(rest);
    }
  }
  assert.deepEqual([...left].sort((a, b) => a - b), [49, 77, 91]);
});
