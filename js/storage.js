import { ADVANCED_PRIMES, BASIC_PRIMES, MEMORY_NUMBERS, PRIMES } from './math.js';
import { SET_SIZE } from './generator.js';

export const STORAGE_KEY = 'primesmash-trainer:v1';
// 以前は5桁も練習できた。新しい記録は増えないが、残っている成績は消さずに表示する。
export const OLD_DIGITS = 5;
/**
 * primes は選べる素数、clear はクリアに必要な素数、skip は倍数を出さない素数。
 * old は以前このレベルで選べた素数。新しい記録は増えないが、残っている成績は表示する。
 * ゲームの上限は9999。上級の3桁は候補が9個しかないので、4桁だけにする。
 * 暗記は3桁と4桁を混ぜて出すが、記録は4桁の欄にまとめる。2〜13の倍数は出さない。
 */
export const LEVELS = {
  basic: {
    digits: [2, 3, 4], primes: PRIMES, clear: BASIC_PRIMES, skip: [], old: [17, 19], settings: { digits: 2, limit: 10 },
  },
  advanced: {
    digits: [4], primes: ADVANCED_PRIMES, clear: ADVANCED_PRIMES, skip: BASIC_PRIMES, settings: { digits: 4, limit: 0 },
  },
  memory: {
    digits: [4], primes: ADVANCED_PRIMES, clear: ADVANCED_PRIMES, skip: BASIC_PRIMES, settings: { digits: 4, limit: 0 },
  },
};
export const LIMITS = [0, 10, 5, 3];
export const CLEAR_LIMIT = 3;
export const CLEAR_SCORE = 18;
/** 答え方。buttons は「ある / ない」ボタン、gesture はタップ(ない)とスワイプ(ある)。 */
export const INPUTS = ['buttons', 'gesture'];
const RECENT_SIZE = 100;
// 以前の「素数別」練習の対象。新しい記録は増えないが、残っている成績は表示する。
export const OLD_DRILL_PRIMES = [3, 7, 11, 13, 17, 19];

const tally = () => ({ n: 0, ok: 0, timed: 0, ms: 0 });
const tallies = (keys) => Object.fromEntries(keys.map((k) => [k, tally()]));

/** 1つのレベルの成績・出題履歴・設定。 */
function createBook({ digits: current, primes, clear, old = [], settings }) {
  const digits = [...current, OLD_DIGITS];
  return {
    cleared: Object.fromEntries(digits.map((d) => [d, false])),
    digits: tallies(digits),
    yes: tallies([...primes, ...old]),
    no: tallies(['prime', 'rough']),
    recent: Object.fromEntries(digits.map((d) => [d, []])),
    settings: { ...settings, primes: [...clear] },
  };
}

/** 基本の成績は、上級を追加する前の保存データと同じ場所に置く。 */
export function createState() {
  return {
    ...createBook(LEVELS.basic),
    drill: tallies(OLD_DRILL_PRIMES),
    level: 'basic',
    input: 'buttons',
    advanced: createBook(LEVELS.advanced),
    // memo は暗記で覚える153個それぞれの成績
    memory: { ...createBook(LEVELS.memory), memo: tallies(MEMORY_NUMBERS) },
  };
}

export const getBook = (state, level) => (level === 'basic' ? state : state[level]);

const isCount = (x) => Number.isInteger(x) && x >= 0;

function restoreTallies(target, saved) {
  for (const key of Object.keys(target)) {
    const t = saved?.[key];
    if (!t || ![t.n, t.ok, t.timed].every(isCount) || !Number.isFinite(t.ms)) continue;
    if (t.ok > t.n || t.timed > t.n || t.ms < 0) continue;
    target[key] = { n: t.n, ok: t.ok, timed: t.timed, ms: t.ms };
  }
}

function restoreBook(book, saved, { digits, primes }) {
  for (const group of ['digits', 'yes', 'no', 'memo']) if (book[group]) restoreTallies(book[group], saved?.[group]);
  for (const d of [...digits, OLD_DIGITS]) {
    book.cleared[d] = saved?.cleared?.[d] === true;
    const recent = saved?.recent?.[d];
    if (Array.isArray(recent)) book.recent[d] = recent.filter(isCount).slice(-RECENT_SIZE);
  }
  const s = saved?.settings ?? {};
  if (digits.includes(s.digits)) book.settings.digits = s.digits;
  else if (s.digits === OLD_DIGITS) book.settings.digits = 4;
  if (LIMITS.includes(s.limit)) book.settings.limit = s.limit;
  if (Array.isArray(s.primes)) book.settings.primes = primes.filter((p) => s.primes.includes(p));
}

/** 保存データを項目ごとに検査し、壊れた部分だけ初期値に戻す。 */
export function restoreState(saved) {
  const state = createState();
  if (!saved || typeof saved !== 'object') return state;
  restoreTallies(state.drill, saved.drill);
  for (const level of Object.keys(LEVELS)) restoreBook(getBook(state, level), getBook(saved, level), LEVELS[level]);
  if (Object.hasOwn(LEVELS, saved.level)) state.level = saved.level;
  if (INPUTS.includes(saved.input)) state.input = saved.input;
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

export function rememberNumber(book, digits, n) {
  book.recent[digits] = [...book.recent[digits].filter((x) => x !== n), n].slice(-RECENT_SIZE);
}

/**
 * group は「ある」なら選んだ素数のうち最小の約数、「ない」なら 'prime' か 'rough'。
 * ms は回答時間。時間切れは null で、平均時間には含めない。
 * 暗記では、出た数 n ごとの成績も残す。
 */
export function recordAnswer(book, { n, digits, answer, group, correct, ms }) {
  const memo = answer ? book.memo?.[n] : undefined;
  for (const t of [book.digits[digits], (answer ? book.yes : book.no)[group], memo].filter(Boolean)) {
    t.n += 1;
    if (correct) t.ok += 1;
    if (ms !== null) {
      t.timed += 1;
      t.ms += Math.round(ms);
    }
  }
}

export const coversLevel = (level, primes) => LEVELS[level].clear.every((p) => primes.includes(p));

/** そのレベルの素数をすべて含む、3秒設定の20問セットだけがクリアの対象。 */
export function finishSet(state, { level, retry, digits, limit, primes, total, correct }) {
  const clear = !retry && limit === CLEAR_LIMIT && total === SET_SIZE
    && correct >= CLEAR_SCORE && coversLevel(level, primes);
  if (clear) getBook(state, level).cleared[digits] = true;
  return clear;
}
