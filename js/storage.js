import { SMALL_PRIMES, classify } from './math.js';
import { DRILL_PRIMES, SET_SIZE } from './generator.js';

export const STORAGE_KEY = 'primesmash-trainer:v1';
export const DIGITS = [2, 3, 4, 5];
export const LIMITS = [0, 10, 5, 3];
export const CLEAR_LIMIT = 3;
export const CLEAR_SCORE = 18;
const RECENT_SIZE = 100;

const tally = () => ({ n: 0, ok: 0, timed: 0, ms: 0 });
const tallies = (keys) => Object.fromEntries(keys.map((k) => [k, tally()]));

export function createState() {
  return {
    cleared: Object.fromEntries(DIGITS.map((d) => [d, false])),
    digits: tallies(DIGITS),
    yes: tallies(SMALL_PRIMES),
    no: tallies(['prime', 'rough']),
    drill: tallies(DRILL_PRIMES),
    recent: Object.fromEntries(DIGITS.map((d) => [d, []])),
    settings: { digits: 2, limit: 10, drillDigits: 3, drillLimit: 10, drillPrime: 7 },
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
  const keep = (key, allowed) => {
    if (allowed.includes(s[key])) state.settings[key] = s[key];
  };
  keep('digits', DIGITS);
  keep('limit', LIMITS);
  keep('drillDigits', [3, 4, 5]);
  keep('drillLimit', LIMITS);
  keep('drillPrime', DRILL_PRIMES);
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

export function isUnlocked(state, digits, debugUnlock = false) {
  return digits < 5 || state.cleared[4] || debugUnlock;
}

export function rememberNumber(state, digits, n) {
  state.recent[digits] = [...state.recent[digits].filter((x) => x !== n), n].slice(-RECENT_SIZE);
}

/** ms は回答時間。時間切れは null で、平均時間には含めない。 */
export function recordAnswer(state, { mode, digits, prime, n, correct, ms }) {
  if (mode === 'retry') return;
  const add = (t) => {
    t.n += 1;
    if (correct) t.ok += 1;
    if (ms !== null) {
      t.timed += 1;
      t.ms += Math.round(ms);
    }
  };
  if (mode === 'drill') {
    add(state.drill[prime]);
    return;
  }
  const c = classify(n);
  add(state.digits[digits]);
  if (c.hasSmall) add(state.yes[c.smallest]);
  else add(state.no[c.isPrime ? 'prime' : 'rough']);
}

export function isClear({ mode, limit, total, correct }) {
  return mode === 'judge' && limit === CLEAR_LIMIT && total === SET_SIZE && correct >= CLEAR_SCORE;
}

/** クリアならtrueを記録し、初めて5桁を解放したかどうかも返す。 */
export function finishSet(state, result) {
  const clear = isClear(result);
  const unlockedFive = clear && result.digits === 4 && !state.cleared[4];
  if (clear) state.cleared[result.digits] = true;
  return { clear, unlockedFive };
}
