export const BASIC_PRIMES = [2, 3, 5, 7, 11, 13, 17, 19];
/** 基本の素数と同じ「下3桁で区切る」計算で、ついでにわかる素数。 */
export const BONUS_PRIMES = [37, 53, 59];
export const PRIMES = [...BASIC_PRIMES, ...BONUS_PRIMES];
/** 上級で扱う、20以上100未満の素数。 */
export const ADVANCED_PRIMES = [23, 29, 31, 37, 41, 43, 47, 53, 59, 61, 67, 71, 73, 79, 83, 89, 97];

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
// 999 = 27×37、1001 = 7×11×13、1003 = 17×59、1007 = 19×53、
// 989 = 23×43、1005 = 15×67、1022 = 14×73、996 = 12×83。
// ここにない素数は、4桁以上でも下の ONES / HUNDREDS だけで縮める。
const CUTS = [
  { times: 1, scope: [3, 37] },
  { times: -1, scope: [7, 11, 13] },
  { times: -3, scope: [17, 59] },
  { times: -7, scope: [19, 53] },
  { times: 11, scope: [23, 43] },
  { times: -5, scope: [67] },
  { times: -22, scope: [73] },
  { times: 4, scope: [83] },
];

// 10t + u を t + u×times に縮める。10k−1 の素数は +k、10k+1 の素数は −k になる。
const ONES = { 13: 4, 17: -5, 19: 2, 23: 7, 29: 3, 31: -3, 41: -4, 59: 6, 61: -6, 71: -7, 79: 8, 89: 9 };
// 100h + r を r + h×times に縮める。
const HUNDREDS = { 37: -11, 43: 14, 47: 6, 53: -6, 67: -34, 73: 27, 83: 17, 97: 3 };

function reduceHundreds(v, p) {
  const tens = Math.floor(v / 10);
  const one = v % 10;
  const hundreds = Math.floor(v / 100);
  const low = v % 100;
  if (p === 7) return { expr: `${hundreds}×2 + ${low}`, value: hundreds * 2 + low };
  if (p === 11) return { expr: `${hundreds} + ${one} − ${tens % 10}`, value: hundreds + one - (tens % 10) };
  const [base, part, times] = p in ONES ? [tens, one, ONES[p]] : [low, hundreds, HUNDREDS[p]];
  if (!times) throw new RangeError(`unsupported prime: ${p}`);
  return { expr: `${base} ${times > 0 ? '+' : '−'} ${part}×${Math.abs(times)}`, value: base + part * times };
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
  const cut = CUTS.find(({ scope }) => scope.includes(p));
  if (value >= 1000 && cut) {
    const a = Math.floor(value / 1000);
    const b = value % 1000;
    const { times, scope } = cut;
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
