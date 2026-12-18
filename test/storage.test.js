import test from 'node:test';
import assert from 'node:assert/strict';
import { ADVANCED_PRIMES, BASIC_PRIMES, PRIMES } from '../js/math.js';
import { createState, finishSet, loadState, recordAnswer, rememberNumber, saveState, STORAGE_KEY } from '../js/storage.js';

const result = { level: 'basic', retry: false, digits: 4, limit: 3, primes: BASIC_PRIMES, total: 20, correct: 18 };
const fakeStorage = (value = null) => {
  const data = { [STORAGE_KEY]: value };
  return { getItem: (k) => data[k] ?? null, setItem: (k, v) => { data[k] = v; } };
};

test('2〜13を含む3秒の通常セットで、18問以上のときだけクリア', () => {
  for (const change of [{ correct: 17 }, { retry: true }, { limit: 5 }, { limit: 0 }, { total: 18 }, { primes: [7, 11] }]) {
    const state = createState();
    assert.equal(finishSet(state, { ...result, ...change }), false, JSON.stringify(change));
    assert.equal(state.cleared[4], false);
  }
  for (const primes of [BASIC_PRIMES, PRIMES]) {
    const state = createState();
    assert.equal(finishSet(state, { ...result, primes }), true);
    assert.equal(state.cleared[4], true);
  }
});

test('上級のクリアと成績は、基本と別に保存する', () => {
  const state = createState();
  const advanced = { ...result, level: 'advanced', primes: ADVANCED_PRIMES };
  assert.equal(finishSet(state, { ...advanced, primes: ADVANCED_PRIMES.slice(1) }), false);
  assert.equal(finishSet(state, advanced), true);
  assert.deepEqual([state.cleared[4], state.advanced.cleared[4]], [false, true]);
  state.level = 'advanced';
  state.advanced.settings = { digits: 4, limit: 3, primes: [23, 97] };
  recordAnswer(state.advanced, { digits: 4, answer: true, group: 97, correct: true, ms: 900 });
  rememberNumber(state.advanced, 4, 9409);
  assert.equal(state.digits[4].n, 0);
  const storage = fakeStorage();
  saveState(storage, state);
  assert.deepEqual(loadState(storage), state);
});

test('記録を種類ごとに分ける', () => {
  const state = createState();
  recordAnswer(state, { digits: 4, answer: true, group: 59, correct: true, ms: 1500 });
  recordAnswer(state, { digits: 4, answer: false, group: 'rough', correct: false, ms: null });
  recordAnswer(state, { digits: 4, answer: false, group: 'prime', correct: true, ms: 1500 });
  assert.deepEqual(state.digits[4], { n: 3, ok: 2, timed: 2, ms: 3000 });
  assert.equal(state.yes[59].ok, 1);
  assert.deepEqual([state.no.rough.n, state.no.rough.ok, state.no.prime.ok], [1, 0, 1]);
});

test('保存して読み戻せる。履歴は100件まで', () => {
  const state = createState();
  for (let n = 1000; n < 1150; n++) rememberNumber(state, 4, n);
  finishSet(state, result);
  state.settings.primes = [7, 59];
  const storage = fakeStorage();
  assert.equal(saveState(storage, state), true);
  assert.deepEqual(loadState(storage), state);
  assert.equal(state.recent[4].length, 100);
});

test('統合前の保存データから記録を引き継ぐ', () => {
  const t = { n: 4, ok: 3, timed: 4, ms: 8000 };
  const old = {
    cleared: { 4: true }, digits: { 4: t }, yes: { 7: t }, no: { prime: t }, drill: { 7: t }, recent: { 4: [1001] },
    settings: { digits: 4, limit: 3, drillDigits: 3, drillLimit: 10, drillPrime: 7 },
  };
  const state = loadState(fakeStorage(JSON.stringify(old)));
  for (const kept of [state.digits[4], state.yes[7], state.no.prime, state.drill[7]]) assert.deepEqual(kept, t);
  assert.equal(state.cleared[4], true);
  assert.equal(state.yes[59].n, 0);
  assert.equal(state.level, 'basic');
  assert.deepEqual(state.advanced, createState().advanced);
  assert.deepEqual(state.settings, { digits: 4, limit: 3, primes: [...BASIC_PRIMES] });
});

test('5桁があったころの成績は残し、設定は4桁に直す', () => {
  const t = { n: 4, ok: 3, timed: 4, ms: 8000 };
  const state = loadState(fakeStorage(JSON.stringify({
    digits: { 5: t }, cleared: { 5: true }, settings: { digits: 5 }, advanced: { digits: { 5: t }, settings: { digits: 5 } },
  })));
  assert.deepEqual([state.digits[5], state.advanced.digits[5]], [t, t]);
  assert.equal(state.cleared[5], true);
  assert.deepEqual([state.settings.digits, state.advanced.settings.digits], [4, 4]);
});

test('壊れた保存データや使えないストレージでも起動する', () => {
  for (const bad of ['{', 'null', '[]', '1', '{"advanced":3,"level":"toString"}', '{"digits":{"4":{"n":-1}},"recent":{"4":"x"},"cleared":1,"settings":{"primes":7}}']) {
    assert.deepEqual(loadState(fakeStorage(bad)), createState(), bad);
  }
  const blocked = { getItem() { throw new Error(); }, setItem() { throw new Error(); } };
  assert.deepEqual(loadState(blocked), createState());
  assert.equal(saveState(blocked, createState()), false);
});

test('答え方を保存し、知らない値はボタンに戻す', () => {
  assert.equal(createState().input, 'buttons');
  const state = createState();
  state.input = 'gesture';
  const storage = fakeStorage();
  saveState(storage, state);
  assert.equal(loadState(storage).input, 'gesture');
  assert.equal(loadState(fakeStorage(JSON.stringify({ input: 'voice' }))).input, 'buttons');
});

test('暗記の成績は数ごとにも残し、ほかのレベルと分ける', () => {
  const state = createState();
  recordAnswer(state.memory, { n: 2021, digits: 4, answer: true, group: 43, correct: false, ms: 1200 });
  recordAnswer(state.memory, { n: 2027, digits: 4, answer: false, group: 'prime', correct: true, ms: 800 });
  assert.deepEqual(state.memory.memo[2021], { n: 1, ok: 0, timed: 1, ms: 1200 });
  assert.equal(state.memory.memo[2027], undefined);
  assert.equal(state.memory.digits[4].n, 2);
  assert.equal(state.advanced.digits[4].n, 0);
  assert.equal(finishSet(state, { ...result, level: 'memory', primes: ADVANCED_PRIMES }), true);
  assert.equal(state.memory.cleared[4], true);
  state.level = 'memory';
  const storage = fakeStorage();
  saveState(storage, state);
  assert.deepEqual(loadState(storage), state);
  // 暗記がなかったころの保存データでも読める
  assert.equal(loadState(fakeStorage(JSON.stringify({ level: 'advanced' }))).memory.memo[2021].n, 0);
});
