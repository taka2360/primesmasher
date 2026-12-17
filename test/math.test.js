import test from 'node:test';
import assert from 'node:assert/strict';
import { ADVANCED_PRIMES, BASIC_PRIMES, checkDivisibility, eliminateForThree, factorize } from '../js/math.js';

const MAX = 99999;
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
        assert.ok(c.steps.length <= 5 && c.final < 100, `${n} / ${p}`);
        for (const s of c.steps) {
          assert.ok(s.scope.includes(p));
          for (const q of s.scope) if ((s.value % q === 0) !== (n % q === 0)) assert.fail(`${n} scope ${q}`);
        }
      }
    }
  }
});

test('式の文字列を計算すると表示値になる', () => {
  for (let n = 10; n <= MAX; n += 7) {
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
  assert.deepEqual(c.steps.map((s) => s.value), [195, 39]);
  assert.deepEqual(c.steps[0].scope, [7, 11, 13]);
  assert.deepEqual(checkDivisibility(4199, 59).steps[0], checkDivisibility(4199, 17).steps[0]);
  assert.deepEqual(checkDivisibility(4199, 53).steps[0], checkDivisibility(4199, 19).steps[0]);
  assert.deepEqual(checkDivisibility(4199, 37).steps[0], { expr: '199 + 4', value: 203, scope: [3, 37] });
});
