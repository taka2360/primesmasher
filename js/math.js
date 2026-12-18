export const BASIC_PRIMES = [2, 3, 5, 7, 11, 13];
/** 基本の素数と同じ「下3桁で区切る」計算で、ついでにわかる素数。 */
export const BONUS_PRIMES = [37, 53, 59];
export const PRIMES = [...BASIC_PRIMES, ...BONUS_PRIMES];
/**
 * 上級で扱う、17以上100未満の素数。計算より、倍数(MEMORY_NUMBERS)を覚えて見分ける。
 * 17, 19 は以前は基本だった。
 */
export const ADVANCED_PRIMES = [17, 19, 23, 29, 31, 37, 41, 43, 47, 53, 59, 61, 67, 71, 73, 79, 83, 89, 97];

/**
 * 暗記モードで覚える数。4桁までで2〜13で割れず、素因数がすべて17〜97の合成数(201個)。
 * 17×17×17 = 4913 のように、3つの積もある。
 */
export const MEMORY_NUMBERS = Array.from({ length: 9999 }, (_, i) => i + 1).filter((n) => {
  const factors = factorize(n);
  return factors.length > 1 && factors[0] >= ADVANCED_PRIMES[0] && factors.at(-1) <= ADVANCED_PRIMES.at(-1);
});

/**
 * 3秒で見る順番。同じ引き算を使い回せる 7, 11, 13 は1回で調べる。
 * 4桁までの「ある」の約9割は、最初の2組(2, 5 と 3)で決まる。
 * ここまでで割れなければ、上級では MEMORY_NUMBERS を覚えて見分ける。
 */
export const FLOW = [[2, 5], [3], [7, 11, 13]];

/**
 * 縮めるのをやめて、倍数を覚えて見分ける上限。
 * 7, 11, 13 は下3桁の引き算のあと、最大で 99 + 9×2 = 117 になるので、117 までの倍数を覚える。
 */
export const knownMax = (p) => ([7, 11, 13].includes(p) ? 117 : 99);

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
  { times: -3, scope: [59] },
  { times: -7, scope: [19, 53] },
  { times: 11, scope: [23, 43] },
  { times: -5, scope: [67] },
  { times: -22, scope: [73] },
  { times: 4, scope: [83] },
];

// 10t + u を t + u×times に縮める。10k−1 の素数は +k、10k+1 の素数は −k になる。
const ONES = { 23: 7, 29: 3, 31: -3, 41: -4, 59: 6, 61: -6, 71: -7, 79: 8, 89: 9 };
// 100h + r を r + h×times に縮める。2〜19はすべてこの形なので、順番に見ても区切り方が変わらない。
const HUNDREDS = { 7: 2, 11: 1, 13: -4, 17: -2, 19: 5, 37: -11, 43: 14, 47: 6, 53: -6, 67: -34, 73: 27, 83: 17, 97: 3 };

/** p の縮め方。cut は4桁以上を下3桁で、rest は残りを下1桁か下2桁(size)で区切る。 */
export function getMethod(p) {
  const cut = CUTS.find(({ scope }) => scope.includes(p)) ?? null;
  const rest = p in ONES ? { size: 1, times: ONES[p] } : { size: 2, times: HUNDREDS[p] };
  if (!rest.times) throw new RangeError(`unsupported prime: ${p}`);
  return { cut, rest };
}

/**
 * from を上下に区切って縮める。下1桁で区切るときは一の位を、
 * それ以外は上の数を times 倍して、もう一方に足す。
 */
function reduce(from, size, times, scope) {
  const high = Math.floor(from / 10 ** size);
  const low = from % 10 ** size;
  const [base, part] = size === 1 ? [high, low] : [low, high];
  const product = Math.abs(times) === 1 ? part : `${part}×${Math.abs(times)}`;
  return {
    from, size, times, scope, high, low,
    expr: `${base} ${times > 0 ? '+' : '−'} ${product}`,
    value: base + part * times,
  };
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

  const { cut, rest } = getMethod(p);
  const steps = [];
  let value = n;
  while (value > knownMax(p)) {
    const step = value >= 1000 && cut && !steps.length
      ? reduce(value, 3, cut.times, cut.scope)
      : reduce(value, rest.size, rest.times, [p]);
    steps.push(step);
    value = Math.abs(step.value);
  }
  return { prime: p, kind: 'reduce', steps, final: value, divisible: value % p === 0 };
}
