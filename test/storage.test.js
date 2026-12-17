import test from 'node:test';
import assert from 'node:assert/strict';
import { createState, finishSet, isUnlocked, loadState, recordAnswer, rememberNumber, saveState, STORAGE_KEY } from '../js/storage.js';

const result = { mode: 'judge', digits: 4, limit: 3, total: 20, correct: 18 };
const fakeStorage = (value = null) => {
  const data = { [STORAGE_KEY]: value };
  return { getItem: (k) => data[k] ?? null, setItem: (k, v) => { data[k] = v; } };
};

test('3秒の通常セットで18問以上のときだけ5桁を解放', () => {
  for (const change of [{ correct: 17 }, { mode: 'drill' }, { mode: 'retry' }, { limit: 5 }, { limit: 0 }, { total: 18 }, { digits: 3 }]) {
    const state = createState();
    finishSet(state, { ...result, ...change });
    assert.equal(isUnlocked(state, 5), false, JSON.stringify(change));
  }
  const state = createState();
  assert.deepEqual(finishSet(state, result), { clear: true, unlockedFive: true });
  assert.equal(isUnlocked(state, 5), true);
  assert.deepEqual(finishSet(state, result), { clear: true, unlockedFive: false });
});

test('デバッグ解放は状態を変えない', () => {
  const state = createState();
  assert.equal(isUnlocked(state, 5, true), true);
  assert.equal(state.cleared[4], false);
});

test('記録を種類ごとに分け、間違い直しは数えない', () => {
  const state = createState();
  const base = { mode: 'judge', digits: 4, correct: true, ms: 1500 };
  recordAnswer(state, { ...base, n: 4199 });
  recordAnswer(state, { ...base, n: 2021, correct: false, ms: null });
  recordAnswer(state, { ...base, n: 2027 });
  recordAnswer(state, { ...base, n: 2027, mode: 'retry' });
  recordAnswer(state, { ...base, n: 1001, mode: 'drill', prime: 7 });
  assert.deepEqual(state.digits[4], { n: 3, ok: 2, timed: 2, ms: 3000 });
  assert.equal(state.yes[13].ok, 1);
  assert.deepEqual([state.no.rough.n, state.no.rough.ok, state.no.prime.ok], [1, 0, 1]);
  assert.equal(state.drill[7].n, 1);
  assert.equal(state.yes[7].n, 0);
});

test('保存して読み戻せる。履歴は100件まで', () => {
  const state = createState();
  for (let n = 1000; n < 1150; n++) rememberNumber(state, 4, n);
  finishSet(state, result);
  const storage = fakeStorage();
  assert.equal(saveState(storage, state), true);
  assert.deepEqual(loadState(storage), state);
  assert.equal(state.recent[4].length, 100);
});

test('壊れた保存データや使えないストレージでも起動する', () => {
  for (const bad of ['{', 'null', '[]', '1', '{"digits":{"4":{"n":-1}},"recent":{"4":"x"},"cleared":1,"settings":null}']) {
    assert.deepEqual(loadState(fakeStorage(bad)), createState(), bad);
  }
  const blocked = { getItem() { throw new Error(); }, setItem() { throw new Error(); } };
  assert.deepEqual(loadState(blocked), createState());
  assert.equal(saveState(blocked, createState()), false);
});
