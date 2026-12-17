import { BASIC_PRIMES, PRIMES } from './math.js';
import { SET_SIZE } from './generator.js';

export const STORAGE_KEY = 'primesmash-trainer:v1';
export const DIGITS = [2, 3, 4, 5];
export const LIMITS = [0, 10, 5, 3];
export const CLEAR_LIMIT = 3;
export const CLEAR_SCORE = 18;
const RECENT_SIZE = 100;
// 以前の「素数別」練習の対象。新しい記録は増えないが、残っている成績は表示する。
export const OLD_DRILL_PRIMES = [3, 7, 11, 13, 17, 19];

const tally = () => ({ n: 0, ok: 0, timed: 0, ms: 0 });
const tallies = (keys) => Object.fromEntries(keys.map((k) => [k, tally()]));

export function createState() {
  return {
    cleared: Object.fromEntries(DIGITS.map((d) => [d, false])),
    digits: tallies(DIGITS),
    yes: tallies(PRIMES),
    no: tallies(['prime', 'rough']),
    drill: tallies(OLD_DRILL_PRIMES),
    recent: Object.fromEntries(DIGITS.map((d) => [d, []])),
    settings: { digits: 2, limit: 10, primes: [...BASIC_PRIMES] },
  };
}

const isCount = (x) => Number.isInteger(x) && x >= 0;

function restoreTallies(target, saved) {
  for (const key of Object.keys(target)) {
    const t = saved?.[key];
    if (!t || ![t.n, t.ok, t.timed].every(isCount) || !Number.isFinite(t.ms)) continue;
    if (t.ok > t.n || t.timed > t.n || t.ms < 0) continue;
    target[key] = { n: t.n, ok: t.ok, timed: t.timed, ms: t.ms };
  }
}

/** 保存データを項目ごとに検査し、壊れた部分だけ初期値に戻す。 */
export function restoreState(saved) {
  const state = createState();
  if (!saved || typeof saved !== 'object') return state;
  for (const group of ['digits', 'yes', 'no', 'drill']) restoreTallies(state[group], saved[group]);
  for (const d of DIGITS) {
    state.cleared[d] = saved.cleared?.[d] === true;
    const recent = saved.recent?.[d];
    if (Array.isArray(recent)) state.recent[d] = recent.filter(isCount).slice(-RECENT_SIZE);
  }
  const s = saved.settings ?? {};
  if (DIGITS.includes(s.digits)) state.settings.digits = s.digits;
  if (LIMITS.includes(s.limit)) state.settings.limit = s.limit;
  if (Array.isArray(s.primes)) state.settings.primes = PRIMES.filter((p) => s.primes.includes(p));
  return state;
}

export function loadState(storage) {
  try {
    return restoreState(JSON.parse(storage.getItem(STORAGE_KEY)));
  } catch {
    return createState();
  }
}

/** 保存できない環境(プライベートモードなど)では false。練習自体は続けられる。 */
export function saveState(storage, state) {
  try {
    storage.setItem(STORAGE_KEY, JSON.stringify(state));
    return true;
  } catch {
    return false;
  }
}

export function rememberNumber(state, digits, n) {
  state.recent[digits] = [...state.recent[digits].filter((x) => x !== n), n].slice(-RECENT_SIZE);
}

/**
 * group は「ある」なら選んだ素数のうち最小の約数、「ない」なら 'prime' か 'rough'。
 * ms は回答時間。時間切れは null で、平均時間には含めない。
 */
export function recordAnswer(state, { digits, answer, group, correct, ms }) {
  for (const t of [state.digits[digits], (answer ? state.yes : state.no)[group]]) {
    t.n += 1;
    if (correct) t.ok += 1;
    if (ms !== null) {
      t.timed += 1;
      t.ms += Math.round(ms);
    }
  }
}

export const coversBasics = (primes) => BASIC_PRIMES.every((p) => primes.includes(p));

/** 2〜19をすべて含む3秒設定の20問セットだけが、クリアの対象。 */
export function finishSet(state, { retry, digits, limit, primes, total, correct }) {
  const clear = !retry && limit === CLEAR_LIMIT && total === SET_SIZE
    && correct >= CLEAR_SCORE && coversBasics(primes);
  if (clear) state.cleared[digits] = true;
  return clear;
}
