export const BASIC_PRIMES = [2, 3, 5, 7, 11, 13, 17, 19];
/** 基本の素数と同じ「下3桁で区切る」計算で、ついでにわかる素数。 */
export const BONUS_PRIMES = [37, 53, 59];
export const PRIMES = [...BASIC_PRIMES, ...BONUS_PRIMES];

export function factorize(n) {
  const factors = [];
  let rest = n;
  for (let p = 2; p * p <= rest; p += p === 2 ? 1 : 2) {
    while (rest % p === 0) {
      factors.push(p);
      rest /= p;
    }
  }
  if (rest > 1) factors.push(rest);
  return factors;
}

/**
 * 3の倍数の判定を「足さずに消す」手順に分解する。
 * removed は消した桁の位置(左から0始まり)。
 */
export function eliminateForThree(n) {
  const digits = String(n).split('').map(Number);
  const alive = new Set(digits.keys());
  const steps = [];
  const remove = (kind, removed) => {
    removed.forEach((i) => alive.delete(i));
    steps.push({ kind, removed, digits: removed.map((i) => digits[i]) });
  };
  const group = (r) => [...alive].filter((i) => digits[i] % 3 === r);

  const multiples = group(0);
  if (multiples.length) remove('multiple', multiples);

  for (const d of new Set(digits)) {
    const same = [...alive].filter((i) => digits[i] === d);
    if (same.length >= 3) remove('same', same.slice(0, 3));
  }
  while (group(1).length && group(2).length) {
    remove('pair', [group(1)[0], group(2)[0]].sort((x, y) => x - y));
  }
  for (const r of [1, 2]) {
    while (group(r).length >= 3) remove('triple', group(r).slice(0, 3));
  }

  const remaining = [...alive].map((i) => digits[i]);
  return { digits, steps, remaining, divisible: remaining.length === 0 };
}

// 1000a + b を b + a×times に縮める。
// 999 = 27×37、1001 = 7×11×13、1003 = 17×59、1007 = 19×53。
const CUTS = [
  { times: 1, scope: [3, 37] },
  { times: -1, scope: [7, 11, 13] },
  { times: -3, scope: [17, 59] },
  { times: -7, scope: [19, 53] },
];

function reduceHundreds(v, p) {
  const tens = Math.floor(v / 10);
  const one = v % 10;
  switch (p) {
    case 7: {
      const h = Math.floor(v / 100);
      return { expr: `${h}×2 + ${v % 100}`, value: h * 2 + (v % 100) };
    }
    case 11: {
      const h = Math.floor(v / 100);
      const t = tens % 10;
      return { expr: `${h} + ${one} − ${t}`, value: h + one - t };
    }
    case 13:
      return { expr: `${tens} + ${one}×4`, value: tens + one * 4 };
    case 17:
      return { expr: `${tens} − ${one}×5`, value: tens - one * 5 };
    case 19:
      return { expr: `${tens} + ${one}×2`, value: tens + one * 2 };
    case 37:
    case 53: {
      const h = Math.floor(v / 100);
      const times = p === 37 ? 11 : 6;
      return { expr: `${v % 100} − ${h}×${times}`, value: (v % 100) - h * times };
    }
    case 59:
      return { expr: `${tens} + ${one}×6`, value: tens + one * 6 };
    default:
      throw new RangeError(`unsupported prime: ${p}`);
  }
}

/**
 * n が p で割れるかを、暗算用の手順つきで返す。
 * steps[].scope は「その値で判定してよい素数」。他の約数は元の数と無関係。
 */
export function checkDivisibility(n, p) {
  if (p === 2 || p === 5) {
    return { prime: p, kind: 'ones', ones: n % 10, divisible: n % p === 0 };
  }
  if (p === 3) return { prime: p, kind: 'eliminate', ...eliminateForThree(n) };

  const steps = [];
  let value = n;
  if (value >= 1000) {
    const a = Math.floor(value / 1000);
    const b = value % 1000;
    const { times, scope } = CUTS.find((cut) => cut.scope.includes(p));
    const next = b + a * times;
    const product = Math.abs(times) === 1 ? a : `${a}×${Math.abs(times)}`;
    steps.push({ expr: `${b} ${times > 0 ? '+' : '−'} ${product}`, value: next, scope });
    value = Math.abs(next);
  }
  while (value >= 100) {
    const step = reduceHundreds(value, p);
    steps.push({ ...step, scope: [p] });
    value = Math.abs(step.value);
  }
  return { prime: p, kind: 'reduce', steps, final: value, divisible: value % p === 0 };
}
