import { SMALL_PRIMES, classify } from './math.js';

export const SET_SIZE = 20;
export const DRILL_PRIMES = [3, 7, 11, 13, 17, 19];
const HALF = SET_SIZE / 2;
const EASY = [2, 3, 5];
const HARD = [7, 11, 13, 17, 19];

const poolCache = new Map();

/** 桁ごとの候補を、最小素因数・素数・23以上だけの合成数に分けて返す。 */
export function getPools(digits) {
  if (poolCache.has(digits)) return poolCache.get(digits);
  const pools = { yes: Object.fromEntries(SMALL_PRIMES.map((p) => [p, []])), prime: [], rough: [] };
  for (let n = 10 ** (digits - 1); n < 10 ** digits; n++) {
    const c = classify(n);
    if (c.isPrime) {
      if (n > 19) pools.prime.push(n);
    } else if (c.hasSmall) {
      pools.yes[c.smallest].push(n);
    } else {
      pools.rough.push(n);
    }
  }
  poolCache.set(digits, pools);
  return pools;
}

const drillCache = new Map();

/** 割れる側も割れない側も同じ条件で選び、2や5の倍数かどうかで見抜けないようにする。 */
export function getDrillPools(digits, prime) {
  const key = `${digits}:${prime}`;
  if (drillCache.has(key)) return drillCache.get(key);
  const pools = { yes: [], no: [] };
  for (let n = 10 ** (digits - 1); n < 10 ** digits; n++) {
    if (n % 2 === 0 || n % 5 === 0 || (prime !== 3 && n % 3 === 0)) continue;
    pools[n % prime === 0 ? 'yes' : 'no'].push(n);
  }
  drillCache.set(key, pools);
  return pools;
}

/** 苦手な素数ほど重くする。記録がなければ全素数が同じ重み。 */
export function weaknessWeight({ ok = 0, n = 0 } = {}) {
  return Math.max(0.25, 1 - (ok + 1) / (n + 2));
}

function pickWeighted(items, weightOf, rng) {
  let r = rng() * items.reduce((sum, item) => sum + weightOf(item), 0);
  for (const item of items) {
    r -= weightOf(item);
    if (r < 0) return item;
  }
  return items[items.length - 1];
}

/** 出題履歴(古い順)を避けて選ぶ。避けられなければ最も古く出た数を使う。 */
function createPicker(recent, used, rng) {
  const lastSeen = new Map(recent.map((n, i) => [n, i]));
  const unused = (pool) => pool.filter((n) => !used.has(n));
  const fresh = (pool) => pool.filter((n) => !used.has(n) && !lastSeen.has(n));
  return {
    hasUnused: (pool) => pool.some((n) => !used.has(n)),
    hasFresh: (pool) => pool.some((n) => !used.has(n) && !lastSeen.has(n)),
    take(pool) {
      const candidates = fresh(pool);
      let n;
      if (candidates.length) {
        n = candidates[Math.floor(rng() * candidates.length)];
      } else {
        const rest = unused(pool);
        if (!rest.length) return null;
        n = rest.reduce((old, x) => (lastSeen.get(x) < lastSeen.get(old) ? x : old));
      }
      used.add(n);
      return n;
    },
  };
}

function shuffle(items, rng) {
  for (let i = items.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [items[i], items[j]] = [items[j], items[i]];
  }
  return items;
}

export function generateJudgeSet({ digits, stats = {}, recent = [], rng = Math.random }) {
  const pools = getPools(digits);
  const picker = createPicker(recent, new Set(), rng);
  const numbers = [];

  const takeYes = (primes) => {
    const open = primes.filter((p) => picker.hasUnused(pools.yes[p]));
    if (!open.length) return false;
    const unseen = open.filter((p) => picker.hasFresh(pools.yes[p]));
    const p = pickWeighted(unseen.length ? unseen : open, (q) => weaknessWeight(stats[q]), rng);
    numbers.push(picker.take(pools.yes[p]));
    return true;
  };
  for (let i = 0; i < HALF; i++) {
    if (i < 8 && takeYes(HARD)) continue;
    takeYes(EASY);
  }

  let roughCount = 0;
  if (digits === 3) roughCount = rng() < 0.5 ? 1 : 0;
  else if (digits >= 4) roughCount = 2;
  for (let i = 0; i < HALF; i++) {
    numbers.push(picker.take(i < roughCount ? pools.rough : pools.prime));
  }
  return shuffle(numbers.map((n) => ({ n, answer: classify(n).hasSmall })), rng);
}

export function generateDrillSet({ digits, prime, recent = [], rng = Math.random }) {
  const pools = getDrillPools(digits, prime);
  const picker = createPicker(recent, new Set(), rng);
  const questions = [];
  for (let i = 0; i < HALF; i++) {
    questions.push({ n: picker.take(pools.yes), answer: true });
    questions.push({ n: picker.take(pools.no), answer: false });
  }
  return shuffle(questions, rng);
}

/** 中断した問題の代わりに、同じ種類でセット内にない数を出す。 */
export function replaceQuestion({ question, questions, digits, prime = null, recent = [], rng = Math.random }) {
  const picker = createPicker(recent, new Set(questions.map((q) => q.n)), rng);
  let candidates;
  if (prime) {
    candidates = [getDrillPools(digits, prime)[question.answer ? 'yes' : 'no']];
  } else {
    const pools = getPools(digits);
    const c = classify(question.n);
    candidates = c.hasSmall
      ? [pools.yes[c.smallest], ...EASY.map((p) => pools.yes[p])]
      : [c.isPrime ? pools.prime : pools.rough, pools.prime];
  }
  for (const pool of candidates) {
    const n = picker.take(pool);
    if (n !== null) return { n, answer: question.answer };
  }
  return question;
}
