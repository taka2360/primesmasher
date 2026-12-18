import { MEMORY_NUMBERS, factorize } from './math.js';

export const SET_SIZE = 20;
/** ゲームに出る合成数は、素因数がすべて100未満とみなす。 */
export const MAX_FACTOR = 97;
const HALF = SET_SIZE / 2;
const EASY = [2, 3, 5];
const EASY_COUNT = 2;

const baseCache = new Map();

/** その桁で出題できる数(素数と、素因数がすべて MAX_FACTOR 以下の合成数)。 */
function getBase(digits) {
  if (!baseCache.has(digits)) {
    const base = [];
    for (let n = 10 ** (digits - 1); n < 10 ** digits; n++) {
      const factors = factorize(n);
      const isPrime = factors.length === 1;
      if (isPrime || factors[factors.length - 1] <= MAX_FACTOR) base.push({ n, isPrime });
    }
    baseCache.set(digits, base);
  }
  return baseCache.get(digits);
}

function buildPools(digits, primes, excluded) {
  const yes = Object.fromEntries(primes.map((p) => [p, []]));
  const prime = [];
  const rough = [];
  for (const { n, isPrime } of getBase(digits)) {
    if (primes.includes(n) || excluded.some((p) => n % p === 0)) continue;
    const hit = primes.find((p) => n % p === 0);
    if (hit) yes[hit].push(n);
    else (isPrime ? prime : rough).push(n);
  }
  return { yes, prime, rough };
}

const countYes = (pools) => Object.values(pools.yes).reduce((sum, pool) => sum + pool.length, 0);

let lastPools = { key: '' };

/**
 * 候補を、選んだ素数のうち最小の約数ごと・素数・どれでも割れない合成数に分ける。
 * 2, 3, 5 を選んでいないときは、その倍数を除く。「ない」は素数なので、
 * 除かないと偶数というだけで「ある」と見抜けてしまう。候補が足りないときだけ除かない。
 * skip の倍数は、候補が足りなくても出さない(上級では2〜19)。
 */
export function getPools(digits, primes, skip = []) {
  const sorted = [...primes].sort((a, b) => a - b);
  const key = `${digits}:${sorted}:${skip}`;
  if (lastPools.key === key) return lastPools;
  const excluded = EASY.filter((p) => !sorted.includes(p) && !skip.includes(p));
  let pools = buildPools(digits, sorted, [...excluded, ...skip]);
  const relaxed = excluded.length > 0 && countYes(pools) < HALF;
  if (relaxed) pools = buildPools(digits, sorted, skip);
  lastPools = { key, ...pools };
  return lastPools;
}

export function canGenerate(digits, primes, skip = []) {
  return primes.length > 0 && countYes(getPools(digits, primes, skip)) >= HALF;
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
  return {
    hasUnused: (pool) => pool.some((n) => !used.has(n)),
    hasFresh: (pool) => pool.some((n) => !used.has(n) && !lastSeen.has(n)),
    take(pool) {
      const unused = pool.filter((n) => !used.has(n));
      if (!unused.length) return null;
      const fresh = unused.filter((n) => !lastSeen.has(n));
      const n = fresh.length
        ? fresh[Math.floor(rng() * fresh.length)]
        : unused.reduce((old, x) => (lastSeen.get(x) < lastSeen.get(old) ? x : old));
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

/** 「ある」は選んだ素数の倍数、「ない」は素数だけ。選んでいない素数どうしの積は出さない。 */
export function generateSet({ digits, primes, skip = [], stats = {}, recent = [], rng = Math.random }) {
  if (!canGenerate(digits, primes, skip)) throw new RangeError('出題できる数が足りません');
  const pools = getPools(digits, primes, skip);
  const picker = createPicker(recent, new Set(), rng);
  const easy = primes.filter((p) => EASY.includes(p));
  const hard = primes.filter((p) => !EASY.includes(p));
  const questions = [];
  // 上級は候補が1個だけの素数(97なら9409)もあるので、候補の数に比例させて同じ数の連発を防ぐ。
  const weightOf = (p) => weaknessWeight(stats[p]) * (skip.length ? pools.yes[p].length : 1);

  const takeYes = (group) => {
    const open = group.filter((p) => picker.hasUnused(pools.yes[p]));
    if (!open.length) return false;
    const unseen = open.filter((p) => picker.hasFresh(pools.yes[p]));
    const p = pickWeighted(unseen.length ? unseen : open, weightOf, rng);
    questions.push({ n: picker.take(pools.yes[p]), answer: true, group: p });
    return true;
  };
  const hardCount = easy.length ? HALF - EASY_COUNT : HALF;
  for (let i = 0; i < HALF; i++) {
    const order = i < hardCount ? [hard, easy] : [easy, hard];
    if (!takeYes(order[0])) takeYes(order[1]);
  }

  for (let i = 0; i < HALF; i++) {
    questions.push({ n: picker.take(pools.prime), answer: false, group: 'prime' });
  }
  return shuffle(questions, rng);
}

/** 中断した問題の代わりに、答えが同じでセット内にない数を出す。なるべく同じ種類から選ぶ。 */
export function replaceQuestion({
  question, questions, digits, primes, skip = [], recent = [], rng = Math.random,
}) {
  const pools = getPools(digits, primes, skip);
  const picker = createPicker(recent, new Set(questions.map((q) => q.n)), rng);
  const groups = question.answer ? pools.yes : { prime: pools.prime };
  for (const group of [question.group, ...Object.keys(groups)]) {
    const n = picker.take(groups[group]);
    if (n !== null) return { n, answer: question.answer, group: question.answer ? Number(group) : group };
  }
  return question;
}

/* ---------- 暗記 ---------- */

const digitsOf = (n) => String(n).length;
const memoryPrimeCache = new Map();

/** 暗記の「ない」に使う素数。「ある」と見た目で区別できないよう、最小の積 289 以上で桁をそろえる。 */
function memoryPrimes(digits) {
  if (!memoryPrimeCache.has(digits)) {
    const from = Math.max(MEMORY_NUMBERS[0], 10 ** (digits - 1));
    const primes = [];
    for (let n = from; n < 10 ** digits; n++) if (factorize(n).length === 1) primes.push(n);
    memoryPrimeCache.set(digits, primes);
  }
  return memoryPrimeCache.get(digits);
}

const memoryQuestion = (n) => ({ n, answer: true, group: factorize(n)[0] });

/** 重みつきで1つ選ぶ。直近に出た数はなるべく避ける。 */
function takeWeighted(pool, used, recent, weightOf, rng) {
  const unused = pool.filter((n) => !used.has(n));
  if (!unused.length) return null;
  const fresh = unused.filter((n) => !recent.includes(n));
  const n = pickWeighted(fresh.length ? fresh : unused, weightOf, rng);
  used.add(n);
  return n;
}

/**
 * 暗記モード: 「ある」は覚える201個から、間違えた数・まだ出ていない数ほど多く出す。
 * 「ない」は「ある」と同じ桁の素数を同じ数だけ出し、桁数で答えがわからないようにする。
 * stats は数ごとの成績。
 */
export function generateMemorySet({ stats = {}, recent = [], rng = Math.random } = {}) {
  const used = new Set();
  const weightOf = (n) => weaknessWeight(stats[n]);
  const questions = [];
  for (let i = 0; i < HALF; i++) {
    const n = takeWeighted(MEMORY_NUMBERS, used, recent, weightOf, rng);
    questions.push(memoryQuestion(n));
    const prime = takeWeighted(memoryPrimes(digitsOf(n)), used, recent, () => 1, rng);
    questions.push({ n: prime, answer: false, group: 'prime' });
  }
  return shuffle(questions, rng);
}

/** 暗記モードで中断した問題の代わり。答えと桁数が同じで、セット内にない数。 */
export function replaceMemoryQuestion({ question, questions, recent = [], rng = Math.random }) {
  const used = new Set(questions.map((q) => q.n));
  const digits = digitsOf(question.n);
  const pool = question.answer ? MEMORY_NUMBERS.filter((n) => digitsOf(n) === digits) : memoryPrimes(digits);
  const n = takeWeighted(pool, used, recent, () => 1, rng);
  if (n === null) return question;
  return question.answer ? memoryQuestion(n) : { n, answer: false, group: 'prime' };
}
